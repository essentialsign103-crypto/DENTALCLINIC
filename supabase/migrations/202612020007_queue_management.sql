-- ============================================================================
-- Phase 3 (Step 7): Digital Queue Management, Hybrid Department Authorization,
-- Atomic Branch/Dept Queue Counters, Privacy-Safe Waiting Room Displays & RLS
-- Portable standard PostgreSQL (Supabase + PostgreSQL 17)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Department Queue Prefixes, Configurable Settings & Role Default Types
-- ----------------------------------------------------------------------------

ALTER TABLE public.departments
  ADD COLUMN IF NOT EXISTS queue_prefix text;

ALTER TABLE public.departments
  DROP CONSTRAINT IF EXISTS chk_departments_queue_prefix_format;

ALTER TABLE public.departments
  ADD CONSTRAINT chk_departments_queue_prefix_format
  CHECK (queue_prefix IS NULL OR queue_prefix ~ '^[A-Z0-9]{2,10}$');

-- Seed recognizable default queue prefixes for seeded standard clinic departments
UPDATE public.departments
SET queue_prefix = CASE upper(code)
  WHEN 'RECEPTION' THEN 'REC'
  WHEN 'TRIAGE' THEN 'TRI'
  WHEN 'DENTAL' THEN 'DEN'
  WHEN 'INVESTIGATION' THEN 'XRAY'
  WHEN 'TREATMENT' THEN 'TRT'
  WHEN 'PHARMACY' THEN 'PHM'
  WHEN 'CASHIER' THEN 'CSH'
  ELSE left(regexp_replace(upper(code), '[^A-Z0-9]', '', 'g'), 6)
END
WHERE queue_prefix IS NULL;

-- Configurable queue defaults (no hardcoded frontend queue rules)
INSERT INTO public.system_settings (key, value, description, is_public)
VALUES
  (
    'queue.number_template',
    '"{BRANCH}-{DEPT}-{SEQ}"'::jsonb,
    'Configurable template for per-branch daily department queue numbers',
    false
  ),
  (
    'queue.number_seq_padding',
    '3'::jsonb,
    'Minimum zero-padded digits for daily department queue sequence',
    false
  ),
  (
    'queue.auto_enqueue_on_check_in',
    'true'::jsonb,
    'Whether transactional patient check-in creates an initial queue entry automatically by default',
    true
  )
ON CONFLICT (key) DO UPDATE
  SET value = EXCLUDED.value,
      description = EXCLUDED.description,
      is_public = EXCLUDED.is_public;

-- Add configurable department type defaults on roles for hybrid department access
ALTER TABLE public.roles
  ADD COLUMN IF NOT EXISTS default_department_type text;

ALTER TABLE public.roles
  DROP CONSTRAINT IF EXISTS chk_roles_default_department_type;

ALTER TABLE public.roles
  ADD CONSTRAINT chk_roles_default_department_type
  CHECK (
    default_department_type IS NULL
    OR default_department_type IN (
      'reception',
      'triage',
      'dental',
      'investigation',
      'treatment',
      'pharmacy',
      'cashier',
      'other'
    )
  );

UPDATE public.roles
SET default_department_type = CASE upper(code)
  WHEN 'TRIAGE_STAFF' THEN 'triage'
  WHEN 'DENTIST' THEN 'dental'
  WHEN 'DENTAL_ASSISTANT' THEN 'dental'
  WHEN 'NURSE' THEN 'dental'
  WHEN 'INVESTIGATION_XRAY_STAFF' THEN 'investigation'
  WHEN 'TREATMENT_STAFF' THEN 'treatment'
  WHEN 'PHARMACIST' THEN 'pharmacy'
  WHEN 'CASHIER' THEN 'cashier'
  ELSE default_department_type
END
WHERE upper(code) IN (
  'TRIAGE_STAFF',
  'DENTIST',
  'DENTAL_ASSISTANT',
  'NURSE',
  'INVESTIGATION_XRAY_STAFF',
  'TREATMENT_STAFF',
  'PHARMACIST',
  'CASHIER'
);

-- ----------------------------------------------------------------------------
-- 2. Employee Department Assignments (Branch-Scoped Hybrid Department Access)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.employee_department_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL
    REFERENCES public.employees(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL
    REFERENCES public.branches(id) ON DELETE RESTRICT,
  department_id uuid NOT NULL,
  is_primary boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  assigned_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_employee_dept_pair
    UNIQUE (employee_id, branch_id, department_id),
  CONSTRAINT fk_emp_dept_same_branch
    FOREIGN KEY (department_id, branch_id)
    REFERENCES public.departments(id, branch_id)
    ON DELETE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_employee_one_primary_dept_per_branch
  ON public.employee_department_assignments (employee_id, branch_id)
  WHERE is_primary = true AND is_active = true;

CREATE INDEX IF NOT EXISTS idx_emp_dept_assignments_branch_dept
  ON public.employee_department_assignments (branch_id, department_id, is_active);

DROP TRIGGER IF EXISTS trg_employee_department_assignments_updated_at
  ON public.employee_department_assignments;
CREATE TRIGGER trg_employee_department_assignments_updated_at
  BEFORE UPDATE ON public.employee_department_assignments
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.validate_employee_department_assignment()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.is_active THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.employee_branch_assignments eba
      WHERE eba.employee_id = NEW.employee_id
        AND eba.branch_id = NEW.branch_id
        AND eba.is_active = true
    ) THEN
      RAISE EXCEPTION 'Employee must hold an active branch assignment before assigning a department in that branch.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_employee_department_assignment
  ON public.employee_department_assignments;
CREATE TRIGGER trg_validate_employee_department_assignment
  BEFORE INSERT OR UPDATE ON public.employee_department_assignments
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_employee_department_assignment();

ALTER TABLE public.employee_department_assignments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.employee_department_assignments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.employee_department_assignments TO authenticated;

DROP POLICY IF EXISTS employee_department_assignments_select_authorized
  ON public.employee_department_assignments;
CREATE POLICY employee_department_assignments_select_authorized
  ON public.employee_department_assignments
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_user()
    AND (
      EXISTS (
        SELECT 1
        FROM public.employees self_e
        WHERE self_e.id = employee_department_assignments.employee_id
          AND self_e.user_id = auth.uid()
      )
      OR (
        public.has_branch_access(branch_id)
        AND (
          public.has_permission('employees.view', branch_id)
          OR public.has_permission('departments.manage', branch_id)
        )
      )
    )
  );

-- ----------------------------------------------------------------------------
-- 3. Composite Integrity Keys on Visits & Rooms + Atomic Queue Counters
-- ----------------------------------------------------------------------------

ALTER TABLE public.visits
  DROP CONSTRAINT IF EXISTS uq_visits_id_patient_branch;
ALTER TABLE public.visits
  ADD CONSTRAINT uq_visits_id_patient_branch
  UNIQUE (id, patient_id, branch_id);

ALTER TABLE public.rooms
  DROP CONSTRAINT IF EXISTS uq_rooms_id_branch_dept;
ALTER TABLE public.rooms
  ADD CONSTRAINT uq_rooms_id_branch_dept
  UNIQUE (id, branch_id, department_id);

CREATE TABLE IF NOT EXISTS public.queue_counters (
  branch_id uuid NOT NULL
    REFERENCES public.branches(id) ON DELETE RESTRICT,
  department_id uuid NOT NULL,
  queue_date date NOT NULL,
  last_value bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (branch_id, department_id, queue_date),
  CONSTRAINT fk_queue_counters_dept_same_branch
    FOREIGN KEY (department_id, branch_id)
    REFERENCES public.departments(id, branch_id)
    ON DELETE RESTRICT
);

ALTER TABLE public.queue_counters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.queue_counters FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.next_queue_sequence(
  p_branch_id uuid,
  p_department_id uuid,
  p_queue_date date
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_next bigint;
BEGIN
  INSERT INTO public.queue_counters (
    branch_id,
    department_id,
    queue_date,
    last_value,
    updated_at
  )
  VALUES (
    p_branch_id,
    p_department_id,
    p_queue_date,
    1,
    now()
  )
  ON CONFLICT (branch_id, department_id, queue_date) DO UPDATE
    SET last_value = public.queue_counters.last_value + 1,
        updated_at = now()
  RETURNING last_value INTO v_next;

  RETURN v_next;
END;
$$;

REVOKE ALL ON FUNCTION public.next_queue_sequence(uuid, uuid, date) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.format_queue_number(
  p_branch_code text,
  p_dept_code text,
  p_queue_prefix text,
  p_sequence bigint
)
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_padding integer := 3;
  v_prefix text;
  v_seq_str text;
BEGIN
  SELECT COALESCE(NULLIF((value #>> '{}')::integer, 0), 3)
  INTO v_padding
  FROM public.system_settings
  WHERE key = 'queue.number_seq_padding';

  v_padding := GREATEST(2, LEAST(COALESCE(v_padding, 3), 8));

  v_prefix := COALESCE(
    NULLIF(upper(trim(COALESCE(p_queue_prefix, ''))), ''),
    NULLIF(left(regexp_replace(upper(COALESCE(p_dept_code, '')), '[^A-Z0-9]', '', 'g'), 6), ''),
    'GEN'
  );

  v_seq_str := lpad(p_sequence::text, v_padding, '0');
  RETURN upper(trim(p_branch_code)) || '-' || v_prefix || '-' || v_seq_str;
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. Queue Tables: queue_entries, queue_status_history, queue_calls, queue_display_tokens
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.queue_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  queue_number text NOT NULL,
  queue_sequence bigint NOT NULL,
  branch_id uuid NOT NULL
    REFERENCES public.branches(id) ON DELETE RESTRICT,
  visit_id uuid NOT NULL,
  patient_id uuid NOT NULL
    REFERENCES public.patients(id) ON DELETE RESTRICT,
  department_id uuid NOT NULL,
  room_id uuid,
  queue_date date NOT NULL,
  priority text NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('normal', 'priority', 'urgent', 'emergency')),
  priority_weight integer NOT NULL DEFAULT 100,
  priority_reason text,
  priority_changed_by_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  priority_changed_at timestamptz,
  queue_status text NOT NULL DEFAULT 'waiting'
    CHECK (
      queue_status IN (
        'waiting',
        'called',
        'recalled',
        'arrived',
        'in_service',
        'completed',
        'skipped',
        'cancelled',
        'transferred'
      )
    ),
  call_count integer NOT NULL DEFAULT 0 CHECK (call_count >= 0),
  queued_at timestamptz NOT NULL DEFAULT now(),
  called_at timestamptz,
  recalled_at timestamptz,
  arrived_at timestamptz,
  arrival_acknowledged_by_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  service_started_at timestamptz,
  completed_at timestamptz,
  skipped_at timestamptz,
  cancelled_at timestamptz,
  transferred_at timestamptz,
  transferred_from_queue_entry_id uuid
    REFERENCES public.queue_entries(id) ON DELETE SET NULL,
  transferred_to_department_id uuid,
  assigned_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  room_assigned_by_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  room_assigned_at timestamptz,
  created_by_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  created_by_user_id uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  status_reason text,
  notes text,
  idempotency_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_queue_number_format
    CHECK (queue_number ~ '^[A-Z0-9]{2,10}-[A-Z0-9]{2,10}-[0-9]{2,}$'),
  CONSTRAINT fk_queue_entries_visit_patient_branch
    FOREIGN KEY (visit_id, patient_id, branch_id)
    REFERENCES public.visits(id, patient_id, branch_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_queue_entries_dept_same_branch
    FOREIGN KEY (department_id, branch_id)
    REFERENCES public.departments(id, branch_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_queue_entries_room_same_branch_dept
    FOREIGN KEY (room_id, branch_id, department_id)
    REFERENCES public.rooms(id, branch_id, department_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_queue_entries_transfer_dept_same_branch
    FOREIGN KEY (transferred_to_department_id, branch_id)
    REFERENCES public.departments(id, branch_id)
    ON DELETE RESTRICT,
  CONSTRAINT uq_queue_entries_branch_dept_date_num
    UNIQUE (branch_id, department_id, queue_date, queue_number),
  CONSTRAINT uq_queue_entries_branch_dept_date_seq
    UNIQUE (branch_id, department_id, queue_date, queue_sequence)
);

-- Enforce at most ONE active queue entry per visit per department at a time
-- (completed/skipped/cancelled/transferred visits can return for a new entry!)
CREATE UNIQUE INDEX IF NOT EXISTS uq_queue_entries_active_visit_dept
  ON public.queue_entries (visit_id, department_id)
  WHERE queue_status IN ('waiting', 'called', 'recalled', 'arrived', 'in_service');

CREATE UNIQUE INDEX IF NOT EXISTS uq_queue_entries_idempotency
  ON public.queue_entries (branch_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_queue_entries_live_board
  ON public.queue_entries (branch_id, department_id, queue_date, queue_status, priority_weight DESC, queued_at ASC);

CREATE INDEX IF NOT EXISTS idx_queue_entries_visit
  ON public.queue_entries (visit_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_queue_entries_updated_at ON public.queue_entries;
CREATE TRIGGER trg_queue_entries_updated_at
  BEFORE UPDATE ON public.queue_entries
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.sync_queue_priority_weight()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.priority_weight := CASE NEW.priority
    WHEN 'emergency' THEN 400
    WHEN 'urgent' THEN 300
    WHEN 'priority' THEN 200
    ELSE 100
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_queue_entries_priority_weight ON public.queue_entries;
CREATE TRIGGER trg_queue_entries_priority_weight
  BEFORE INSERT OR UPDATE OF priority ON public.queue_entries
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_queue_priority_weight();

-- Immutable Queue Status, Room, Priority & Transfer History
CREATE TABLE IF NOT EXISTS public.queue_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  queue_entry_id uuid NOT NULL
    REFERENCES public.queue_entries(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL
    REFERENCES public.branches(id) ON DELETE RESTRICT,
  department_id uuid NOT NULL,
  event_type text NOT NULL
    CHECK (
      event_type IN (
        'created',
        'called',
        'recalled',
        'arrived',
        'in_service',
        'completed',
        'skipped',
        'restored',
        'cancelled',
        'transferred',
        'room_assigned',
        'priority_changed'
      )
    ),
  previous_status text,
  new_status text NOT NULL,
  previous_priority text,
  new_priority text,
  previous_room_id uuid,
  new_room_id uuid,
  reason text,
  notes text,
  changed_by_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  changed_by_user_id uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_queue_history_entry
  ON public.queue_status_history (queue_entry_id, changed_at DESC);

CREATE INDEX IF NOT EXISTS idx_queue_history_branch_dept
  ON public.queue_status_history (branch_id, department_id, changed_at DESC);

CREATE OR REPLACE FUNCTION public.prevent_queue_history_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'Queue status history records are append-only and cannot be modified.'
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_queue_history_update ON public.queue_status_history;
CREATE TRIGGER trg_prevent_queue_history_update
  BEFORE UPDATE ON public.queue_status_history
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_queue_history_update();

-- Queue Calling History & Patient Response Tracking
CREATE TABLE IF NOT EXISTS public.queue_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  queue_entry_id uuid NOT NULL
    REFERENCES public.queue_entries(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL
    REFERENCES public.branches(id) ON DELETE RESTRICT,
  department_id uuid NOT NULL,
  room_id uuid,
  call_number integer NOT NULL CHECK (call_number >= 1),
  call_type text NOT NULL CHECK (call_type IN ('initial_call', 'recall')),
  called_by_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  called_by_user_id uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  called_at timestamptz NOT NULL DEFAULT now(),
  response_status text NOT NULL DEFAULT 'pending'
    CHECK (response_status IN ('pending', 'arrived', 'no_response', 'superseded')),
  responded_at timestamptz,
  notes text
);

CREATE INDEX IF NOT EXISTS idx_queue_calls_entry
  ON public.queue_calls (queue_entry_id, call_number DESC);

-- Scoped Waiting-Room TV Kiosk Tokens (SHA-256 hash stored; never raw token)
CREATE TABLE IF NOT EXISTS public.queue_display_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL
    REFERENCES public.branches(id) ON DELETE RESTRICT,
  department_id uuid NOT NULL,
  token_hash text NOT NULL UNIQUE,
  channel_key text NOT NULL,
  label text NOT NULL DEFAULT 'Waiting Room Display',
  is_active boolean NOT NULL DEFAULT true,
  expires_at timestamptz NOT NULL,
  last_used_at timestamptz,
  created_by_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  created_by_user_id uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  revoked_at timestamptz,
  revoked_by_user_id uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_queue_display_tokens_dept
    FOREIGN KEY (department_id, branch_id)
    REFERENCES public.departments(id, branch_id)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_queue_display_tokens_lookup
  ON public.queue_display_tokens (branch_id, department_id, is_active, expires_at);

-- ----------------------------------------------------------------------------
-- 5. Step 7 Granular Permissions & Least-Privilege Role Assignments
-- ----------------------------------------------------------------------------

INSERT INTO public.permissions (code, module, name, description, is_active)
VALUES
  ('queues.view', 'queues', 'View department queues', 'View live queues inside authorized branches and departments.', true),
  ('queues.view_all_departments', 'queues', 'View all branch department queues', 'View queues across every department within authorized branches.', true),
  ('queues.create', 'queues', 'Add checked-in patients to queues', 'Create queue entries for checked-in visits within authorized branches.', true),
  ('queues.call', 'queues', 'Call patients in queue', 'Call waiting patients to service points or rooms.', true),
  ('queues.recall', 'queues', 'Recall or restore queue entries', 'Recall previously called/skipped patients or restore skipped entries to waiting.', true),
  ('queues.acknowledge_arrival', 'queues', 'Acknowledge physical patient arrival', 'Confirm that a called or waiting patient has physically arrived.', true),
  ('queues.start_service', 'queues', 'Start department service', 'Begin clinical/operational service for an arrived patient.', true),
  ('queues.complete_service', 'queues', 'Complete department service', 'Mark an in-service queue entry completed cleanly.', true),
  ('queues.skip', 'queues', 'Skip or cancel queue entries', 'Mark unresponsive/unavailable queue entries skipped or cancelled with an audited reason.', true),
  ('queues.transfer', 'queues', 'Transfer patients between department queues', 'Route active queue entries from one department queue to another in the same branch.', true),
  ('queues.assign_room', 'queues', 'Assign queue entries to department rooms', 'Assign or reassign a department room for a queued patient.', true),
  ('queues.change_priority', 'queues', 'Change standard queue priority', 'Adjust queue priority among normal, priority, and urgent with a reason.', true),
  ('queues.emergency_override', 'queues', 'Assign emergency queue priority', 'Escalate a queue entry to immediate emergency priority with mandatory audit trail.', true),
  ('queues.display.view', 'queues', 'View authenticated waiting-room display', 'Open privacy-safe waiting-room TV displays inside an authenticated clinic session.', true),
  ('queues.display.manage', 'queues', 'Manage waiting-room display tokens', 'Generate and revoke scoped waiting-room display kiosk tokens.', true)
ON CONFLICT ((lower(code))) DO UPDATE
  SET module = EXCLUDED.module,
      name = EXCLUDED.name,
      description = EXCLUDED.description;

WITH matrix(role_code, perm_code) AS (
  VALUES
    -- Central Super Administrator (All Step 7 permissions)
    ('CENTRAL_SUPER_ADMIN', 'queues.view'),
    ('CENTRAL_SUPER_ADMIN', 'queues.view_all_departments'),
    ('CENTRAL_SUPER_ADMIN', 'queues.create'),
    ('CENTRAL_SUPER_ADMIN', 'queues.call'),
    ('CENTRAL_SUPER_ADMIN', 'queues.recall'),
    ('CENTRAL_SUPER_ADMIN', 'queues.acknowledge_arrival'),
    ('CENTRAL_SUPER_ADMIN', 'queues.start_service'),
    ('CENTRAL_SUPER_ADMIN', 'queues.complete_service'),
    ('CENTRAL_SUPER_ADMIN', 'queues.skip'),
    ('CENTRAL_SUPER_ADMIN', 'queues.transfer'),
    ('CENTRAL_SUPER_ADMIN', 'queues.assign_room'),
    ('CENTRAL_SUPER_ADMIN', 'queues.change_priority'),
    ('CENTRAL_SUPER_ADMIN', 'queues.emergency_override'),
    ('CENTRAL_SUPER_ADMIN', 'queues.display.view'),
    ('CENTRAL_SUPER_ADMIN', 'queues.display.manage'),

    -- Branch Manager (All Step 7 permissions in assigned branches)
    ('BRANCH_MANAGER', 'queues.view'),
    ('BRANCH_MANAGER', 'queues.view_all_departments'),
    ('BRANCH_MANAGER', 'queues.create'),
    ('BRANCH_MANAGER', 'queues.call'),
    ('BRANCH_MANAGER', 'queues.recall'),
    ('BRANCH_MANAGER', 'queues.acknowledge_arrival'),
    ('BRANCH_MANAGER', 'queues.start_service'),
    ('BRANCH_MANAGER', 'queues.complete_service'),
    ('BRANCH_MANAGER', 'queues.skip'),
    ('BRANCH_MANAGER', 'queues.transfer'),
    ('BRANCH_MANAGER', 'queues.assign_room'),
    ('BRANCH_MANAGER', 'queues.change_priority'),
    ('BRANCH_MANAGER', 'queues.emergency_override'),
    ('BRANCH_MANAGER', 'queues.display.view'),
    ('BRANCH_MANAGER', 'queues.display.manage'),

    -- Receptionist (Routing, calling, arrival, priority up to urgent, displays — NOT clinical service execution or emergency override)
    ('RECEPTIONIST', 'queues.view'),
    ('RECEPTIONIST', 'queues.view_all_departments'),
    ('RECEPTIONIST', 'queues.create'),
    ('RECEPTIONIST', 'queues.call'),
    ('RECEPTIONIST', 'queues.recall'),
    ('RECEPTIONIST', 'queues.acknowledge_arrival'),
    ('RECEPTIONIST', 'queues.skip'),
    ('RECEPTIONIST', 'queues.transfer'),
    ('RECEPTIONIST', 'queues.assign_room'),
    ('RECEPTIONIST', 'queues.change_priority'),
    ('RECEPTIONIST', 'queues.display.view'),
    ('RECEPTIONIST', 'queues.display.manage'),

    -- Triage Staff (Triage dept scope)
    ('TRIAGE_STAFF', 'queues.view'),
    ('TRIAGE_STAFF', 'queues.create'),
    ('TRIAGE_STAFF', 'queues.call'),
    ('TRIAGE_STAFF', 'queues.recall'),
    ('TRIAGE_STAFF', 'queues.acknowledge_arrival'),
    ('TRIAGE_STAFF', 'queues.start_service'),
    ('TRIAGE_STAFF', 'queues.complete_service'),
    ('TRIAGE_STAFF', 'queues.skip'),
    ('TRIAGE_STAFF', 'queues.transfer'),
    ('TRIAGE_STAFF', 'queues.assign_room'),
    ('TRIAGE_STAFF', 'queues.change_priority'),
    ('TRIAGE_STAFF', 'queues.emergency_override'),
    ('TRIAGE_STAFF', 'queues.display.view'),

    -- Dentist (Dental dept scope)
    ('DENTIST', 'queues.view'),
    ('DENTIST', 'queues.create'),
    ('DENTIST', 'queues.call'),
    ('DENTIST', 'queues.recall'),
    ('DENTIST', 'queues.acknowledge_arrival'),
    ('DENTIST', 'queues.start_service'),
    ('DENTIST', 'queues.complete_service'),
    ('DENTIST', 'queues.skip'),
    ('DENTIST', 'queues.transfer'),
    ('DENTIST', 'queues.assign_room'),
    ('DENTIST', 'queues.change_priority'),
    ('DENTIST', 'queues.emergency_override'),
    ('DENTIST', 'queues.display.view'),

    -- Treatment Staff (Treatment dept scope)
    ('TREATMENT_STAFF', 'queues.view'),
    ('TREATMENT_STAFF', 'queues.call'),
    ('TREATMENT_STAFF', 'queues.recall'),
    ('TREATMENT_STAFF', 'queues.acknowledge_arrival'),
    ('TREATMENT_STAFF', 'queues.start_service'),
    ('TREATMENT_STAFF', 'queues.complete_service'),
    ('TREATMENT_STAFF', 'queues.skip'),
    ('TREATMENT_STAFF', 'queues.transfer'),
    ('TREATMENT_STAFF', 'queues.assign_room'),
    ('TREATMENT_STAFF', 'queues.change_priority'),
    ('TREATMENT_STAFF', 'queues.emergency_override'),
    ('TREATMENT_STAFF', 'queues.display.view'),

    -- Investigation / X-Ray Staff (Investigation dept scope)
    ('INVESTIGATION_XRAY_STAFF', 'queues.view'),
    ('INVESTIGATION_XRAY_STAFF', 'queues.call'),
    ('INVESTIGATION_XRAY_STAFF', 'queues.recall'),
    ('INVESTIGATION_XRAY_STAFF', 'queues.acknowledge_arrival'),
    ('INVESTIGATION_XRAY_STAFF', 'queues.start_service'),
    ('INVESTIGATION_XRAY_STAFF', 'queues.complete_service'),
    ('INVESTIGATION_XRAY_STAFF', 'queues.skip'),
    ('INVESTIGATION_XRAY_STAFF', 'queues.assign_room'),
    ('INVESTIGATION_XRAY_STAFF', 'queues.display.view'),

    -- Dental Assistant & Nurse (Chairside dental calling & room support)
    ('DENTAL_ASSISTANT', 'queues.view'),
    ('DENTAL_ASSISTANT', 'queues.call'),
    ('DENTAL_ASSISTANT', 'queues.recall'),
    ('DENTAL_ASSISTANT', 'queues.acknowledge_arrival'),
    ('DENTAL_ASSISTANT', 'queues.assign_room'),
    ('DENTAL_ASSISTANT', 'queues.display.view'),

    ('NURSE', 'queues.view'),
    ('NURSE', 'queues.call'),
    ('NURSE', 'queues.recall'),
    ('NURSE', 'queues.acknowledge_arrival'),
    ('NURSE', 'queues.assign_room'),
    ('NURSE', 'queues.display.view'),

    -- Pharmacist & Cashier (Department queue readiness)
    ('PHARMACIST', 'queues.view'),
    ('PHARMACIST', 'queues.call'),
    ('PHARMACIST', 'queues.recall'),
    ('PHARMACIST', 'queues.acknowledge_arrival'),
    ('PHARMACIST', 'queues.start_service'),
    ('PHARMACIST', 'queues.complete_service'),
    ('PHARMACIST', 'queues.skip'),
    ('PHARMACIST', 'queues.assign_room'),
    ('PHARMACIST', 'queues.display.view'),

    ('CASHIER', 'queues.view'),
    ('CASHIER', 'queues.call'),
    ('CASHIER', 'queues.recall'),
    ('CASHIER', 'queues.acknowledge_arrival'),
    ('CASHIER', 'queues.start_service'),
    ('CASHIER', 'queues.complete_service'),
    ('CASHIER', 'queues.skip'),
    ('CASHIER', 'queues.assign_room'),
    ('CASHIER', 'queues.display.view'),

    -- Read-Only Oversight Roles
    ('RECORDS_REPORTING_OFFICER', 'queues.view'),
    ('RECORDS_REPORTING_OFFICER', 'queues.view_all_departments'),
    ('RECORDS_REPORTING_OFFICER', 'queues.display.view'),

    ('AUDITOR', 'queues.view'),
    ('AUDITOR', 'queues.view_all_departments'),
    ('AUDITOR', 'queues.display.view')
)
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM matrix m
JOIN public.roles r ON upper(r.code) = m.role_code
JOIN public.permissions p ON lower(p.code) = m.perm_code
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 6. Branch & Hybrid Department Queue Access Functions + RLS Policies
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.has_branch_access(p_branch_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    p_branch_id IS NOT NULL
    AND public.is_active_user()
    AND (
      public.is_central_admin()
      OR EXISTS (
        SELECT 1
        FROM public.employees e
        JOIN public.employee_branch_assignments eba
          ON eba.employee_id = e.id
        JOIN public.branches b
          ON b.id = eba.branch_id
        WHERE e.user_id = auth.uid()
          AND e.is_active = true
          AND eba.branch_id = p_branch_id
          AND eba.is_active = true
          AND b.is_active = true
      )
      OR EXISTS (
        SELECT 1
        FROM public.employees e
        JOIN public.user_roles ur ON ur.employee_id = e.id
        JOIN public.roles r ON r.id = ur.role_id
        JOIN public.role_permissions rp ON rp.role_id = r.id
        JOIN public.permissions p ON p.id = rp.permission_id
        WHERE e.user_id = auth.uid()
          AND e.is_active = true
          AND ur.is_active = true
          AND ur.branch_id IS NULL
          AND r.is_active = true
          AND r.role_scope = 'global'
          AND p.is_active = true
          AND lower(p.code) IN (
            'reports.cross_branch.view',
            'audit_logs.view',
            'patients.view',
            'patient_registrations.view',
            'visits.view',
            'appointments.view',
            'reception.dashboard.view',
            'queues.view_all_departments',
            'queues.display.view'
          )
      )
    );
$$;

-- Hybrid Department Isolation:
-- 1) Central Admin & holders of queues.view_all_departments see all departments in authorized branch
-- 2) Staff with explicit employee_department_assignments in branch see ONLY their explicitly assigned departments
-- 3) Staff without explicit department assignments in branch fall back to active roles matching dept.department_type
CREATE OR REPLACE FUNCTION public.has_department_queue_access(
  p_branch_id uuid,
  p_department_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    p_branch_id IS NOT NULL
    AND p_department_id IS NOT NULL
    AND public.is_active_user()
    AND public.has_branch_access(p_branch_id)
    AND (
      public.is_central_admin()
      OR public.has_permission('queues.view_all_departments', p_branch_id)
      OR (
        public.has_permission('queues.view', p_branch_id)
        AND EXISTS (
          SELECT 1
          FROM public.employees e
          JOIN public.departments d ON d.id = p_department_id AND d.branch_id = p_branch_id
          WHERE e.user_id = auth.uid()
            AND e.is_active = true
            AND (
              (
                EXISTS (
                  SELECT 1
                  FROM public.employee_department_assignments eda_any
                  WHERE eda_any.employee_id = e.id
                    AND eda_any.branch_id = p_branch_id
                    AND eda_any.is_active = true
                )
                AND EXISTS (
                  SELECT 1
                  FROM public.employee_department_assignments eda_match
                  WHERE eda_match.employee_id = e.id
                    AND eda_match.branch_id = p_branch_id
                    AND eda_match.department_id = p_department_id
                    AND eda_match.is_active = true
                )
              )
              OR (
                NOT EXISTS (
                  SELECT 1
                  FROM public.employee_department_assignments eda_none
                  WHERE eda_none.employee_id = e.id
                    AND eda_none.branch_id = p_branch_id
                    AND eda_none.is_active = true
                )
                AND EXISTS (
                  SELECT 1
                  FROM public.user_roles ur
                  JOIN public.roles r ON r.id = ur.role_id
                  WHERE ur.employee_id = e.id
                    AND ur.is_active = true
                    AND r.is_active = true
                    AND (
                      ur.branch_id = p_branch_id
                      OR (ur.branch_id IS NULL AND r.role_scope = 'global')
                    )
                    AND r.default_department_type = d.department_type
                )
              )
            )
        )
      )
    );
$$;

REVOKE ALL ON FUNCTION public.has_department_queue_access(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_department_queue_access(uuid, uuid) TO authenticated;

ALTER TABLE public.queue_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.queue_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.queue_calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.queue_display_tokens ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.queue_entries FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.queue_status_history FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.queue_calls FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.queue_display_tokens FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.queue_entries TO authenticated;
GRANT SELECT ON public.queue_status_history TO authenticated;
GRANT SELECT ON public.queue_calls TO authenticated;

DROP POLICY IF EXISTS queue_entries_select_authorized ON public.queue_entries;
CREATE POLICY queue_entries_select_authorized
  ON public.queue_entries
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_user()
    AND public.has_permission('queues.view', branch_id)
    AND public.has_department_queue_access(branch_id, department_id)
  );

DROP POLICY IF EXISTS queue_status_history_select_authorized ON public.queue_status_history;
CREATE POLICY queue_status_history_select_authorized
  ON public.queue_status_history
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_user()
    AND public.has_permission('queues.view', branch_id)
    AND public.has_department_queue_access(branch_id, department_id)
  );

DROP POLICY IF EXISTS queue_calls_select_authorized ON public.queue_calls;
CREATE POLICY queue_calls_select_authorized
  ON public.queue_calls
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_user()
    AND public.has_permission('queues.view', branch_id)
    AND public.has_department_queue_access(branch_id, department_id)
  );

-- ----------------------------------------------------------------------------
-- 7. Internal Queue Helper Functions (Status Assertions & Department Auth)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.require_queue_entry_actor(
  p_queue_entry_id uuid,
  p_permission_code text
)
RETURNS TABLE (
  actor_user_id uuid,
  actor_employee_id uuid,
  entry_row public.queue_entries
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_entry public.queue_entries;
  v_actor_id uuid;
  v_emp_id uuid;
BEGIN
  SELECT * INTO v_entry
  FROM public.queue_entries
  WHERE id = p_queue_entry_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Queue entry not found.' USING ERRCODE = 'P0002';
  END IF;

  v_actor_id := public.require_permission_actor(p_permission_code, v_entry.branch_id);

  IF NOT public.has_department_queue_access(v_entry.branch_id, v_entry.department_id) THEN
    RAISE EXCEPTION 'Insufficient department authorization for this queue entry.'
      USING ERRCODE = '42501';
  END IF;

  SELECT id INTO v_emp_id FROM public.employees WHERE user_id = v_actor_id;

  actor_user_id := v_actor_id;
  actor_employee_id := v_emp_id;
  entry_row := v_entry;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.require_queue_entry_actor(uuid, text) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 8. Department Assignment & Authorized Department Directory RPCs
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.set_employee_department_assignments(
  p_employee_id uuid,
  p_branch_id uuid,
  p_department_ids uuid[],
  p_primary_department_id uuid DEFAULT NULL
)
RETURNS SETOF public.employee_department_assignments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_dept_ids uuid[] := COALESCE(p_department_ids, ARRAY[]::uuid[]);
  v_dept_id uuid;
  v_primary_id uuid;
  v_emp public.employees;
BEGIN
  v_actor_id := auth.uid();
  IF v_actor_id IS NULL OR NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF NOT (
    public.is_central_admin()
    OR (
      public.has_branch_access(p_branch_id)
      AND (
        public.has_permission('employees.update', p_branch_id)
        OR public.has_permission('departments.manage', p_branch_id)
      )
    )
  ) THEN
    RAISE EXCEPTION 'Insufficient permissions to assign employee departments in this branch.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_emp FROM public.employees WHERE id = p_employee_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Employee not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.employee_branch_assignments eba
    WHERE eba.employee_id = p_employee_id
      AND eba.branch_id = p_branch_id
      AND eba.is_active = true
  ) THEN
    RAISE EXCEPTION 'Employee must hold an active branch assignment for this branch first.'
      USING ERRCODE = 'P0001';
  END IF;

  -- Validate every supplied department belongs to target branch and is active
  FOR v_dept_id IN SELECT DISTINCT unnest(v_dept_ids)
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM public.departments d
      WHERE d.id = v_dept_id
        AND d.branch_id = p_branch_id
        AND d.is_active = true
    ) THEN
      RAISE EXCEPTION 'Invalid or inactive department (%) for target branch.', v_dept_id
        USING ERRCODE = '22023';
    END IF;
  END LOOP;

  v_primary_id := p_primary_department_id;
  IF v_primary_id IS NOT NULL AND NOT (v_primary_id = ANY (v_dept_ids)) THEN
    RAISE EXCEPTION 'Primary department must be one of the assigned departments.'
      USING ERRCODE = '22023';
  END IF;
  IF v_primary_id IS NULL AND array_length(v_dept_ids, 1) >= 1 THEN
    v_primary_id := v_dept_ids[1];
  END IF;

  UPDATE public.employee_department_assignments
  SET is_active = false,
      is_primary = false,
      revoked_at = now()
  WHERE employee_id = p_employee_id
    AND branch_id = p_branch_id
    AND is_active = true
    AND NOT (department_id = ANY (v_dept_ids));

  UPDATE public.employee_department_assignments
  SET is_primary = false
  WHERE employee_id = p_employee_id
    AND branch_id = p_branch_id
    AND is_primary = true;

  FOR v_dept_id IN SELECT DISTINCT unnest(v_dept_ids)
  LOOP
    INSERT INTO public.employee_department_assignments (
      employee_id,
      branch_id,
      department_id,
      is_primary,
      is_active,
      assigned_by,
      assigned_at,
      revoked_at
    )
    VALUES (
      p_employee_id,
      p_branch_id,
      v_dept_id,
      v_dept_id = v_primary_id,
      true,
      v_actor_id,
      now(),
      NULL
    )
    ON CONFLICT (employee_id, branch_id, department_id) DO UPDATE
      SET is_primary = EXCLUDED.is_primary,
          is_active = true,
          revoked_at = NULL,
          assigned_by = EXCLUDED.assigned_by,
          assigned_at = now();
  END LOOP;

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, new_value, context
  )
  VALUES (
    v_actor_id,
    'employee.department_assignments_updated',
    'employee',
    p_employee_id::text,
    p_branch_id,
    jsonb_build_object(
      'department_ids', v_dept_ids,
      'primary_department_id', v_primary_id
    ),
    jsonb_build_object('source', 'rpc.set_employee_department_assignments')
  );

  RETURN QUERY
  SELECT *
  FROM public.employee_department_assignments
  WHERE employee_id = p_employee_id
    AND branch_id = p_branch_id
    AND is_active = true
  ORDER BY is_primary DESC, assigned_at ASC;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_authorized_queue_departments(
  p_branch_id uuid
)
RETURNS TABLE (
  id uuid,
  branch_id uuid,
  code text,
  name text,
  department_type text,
  queue_prefix text,
  is_active boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.require_permission_actor('queues.view', p_branch_id);

  RETURN QUERY
  SELECT
    d.id,
    d.branch_id,
    d.code,
    d.name,
    d.department_type,
    COALESCE(
      d.queue_prefix,
      left(regexp_replace(upper(d.code), '[^A-Z0-9]', '', 'g'), 6)
    ) AS queue_prefix,
    d.is_active
  FROM public.departments d
  WHERE d.branch_id = p_branch_id
    AND d.is_active = true
    AND public.has_department_queue_access(p_branch_id, d.id)
  ORDER BY
    CASE d.department_type
      WHEN 'reception' THEN 1
      WHEN 'triage' THEN 2
      WHEN 'dental' THEN 3
      WHEN 'investigation' THEN 4
      WHEN 'treatment' THEN 5
      WHEN 'pharmacy' THEN 6
      WHEN 'cashier' THEN 7
      ELSE 8
    END,
    d.name ASC;
END;
$$;

-- ----------------------------------------------------------------------------
-- 9. Core Queue Creation & Listing RPCs
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_queue_entry(
  p_branch_id uuid,
  p_visit_id uuid,
  p_department_id uuid,
  p_priority text DEFAULT 'normal',
  p_room_id uuid DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_priority_reason text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS public.queue_entries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_emp_id uuid;
  v_branch public.branches;
  v_visit public.visits;
  v_reg public.patient_branch_registrations;
  v_dept public.departments;
  v_room public.rooms;
  v_priority text := lower(trim(COALESCE(p_priority, 'normal')));
  v_idem text := NULLIF(trim(COALESCE(p_idempotency_key, '')), '');
  v_existing public.queue_entries;
  v_tz text;
  v_queue_date date;
  v_seq bigint;
  v_queue_number text;
  v_created public.queue_entries;
BEGIN
  v_actor_id := public.require_permission_actor('queues.create', p_branch_id);
  SELECT id INTO v_emp_id FROM public.employees WHERE user_id = v_actor_id;

  IF v_priority NOT IN ('normal', 'priority', 'urgent', 'emergency') THEN
    RAISE EXCEPTION 'Invalid queue priority: %.', v_priority USING ERRCODE = '22023';
  END IF;

  IF v_priority = 'emergency' THEN
    PERFORM public.require_permission_actor('queues.emergency_override', p_branch_id);
    IF char_length(trim(COALESCE(p_priority_reason, ''))) < 3 THEN
      RAISE EXCEPTION 'An audited reason (at least 3 characters) is required for emergency queue priority.'
        USING ERRCODE = '22023';
    END IF;
  ELSIF v_priority IN ('priority', 'urgent') THEN
    PERFORM public.require_permission_actor('queues.change_priority', p_branch_id);
  END IF;

  IF v_idem IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.queue_entries
    WHERE branch_id = p_branch_id
      AND idempotency_key = v_idem;
    IF FOUND THEN
      RETURN v_existing;
    END IF;
  END IF;

  SELECT b.* INTO v_branch
  FROM public.branches b
  JOIN public.organizations o ON o.id = b.organization_id
  WHERE b.id = p_branch_id
    AND b.is_active = true
    AND o.is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target branch is inactive or does not exist.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_visit
  FROM public.visits
  WHERE id = p_visit_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Visit record does not exist.' USING ERRCODE = 'P0002';
  END IF;

  IF v_visit.branch_id <> p_branch_id THEN
    RAISE EXCEPTION 'Visit does not belong to the selected branch.' USING ERRCODE = 'P0001';
  END IF;

  IF v_visit.visit_status NOT IN ('checked_in', 'awaiting_next_step', 'in_progress') THEN
    RAISE EXCEPTION 'Only checked-in or active clinic visits can enter a department queue (current status: %).',
      v_visit.visit_status
      USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_reg
  FROM public.patient_branch_registrations
  WHERE id = v_visit.branch_registration_id
    AND patient_id = v_visit.patient_id
    AND branch_id = p_branch_id
    AND registration_status = 'active';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Visit lacks a valid active patient branch registration.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_dept
  FROM public.departments
  WHERE id = p_department_id
    AND branch_id = p_branch_id
    AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target department is inactive or does not belong to this branch.'
      USING ERRCODE = '22023';
  END IF;

  IF p_room_id IS NOT NULL THEN
    SELECT * INTO v_room
    FROM public.rooms
    WHERE id = p_room_id
      AND branch_id = p_branch_id
      AND department_id = p_department_id
      AND is_active = true;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Selected room is inactive or does not belong to the target branch and department.'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  -- Serialize active-queue checks for this visit + department
  PERFORM pg_advisory_xact_lock(hashtext('queue_visit_dept:' || p_visit_id::text || ':' || p_department_id::text));

  IF EXISTS (
    SELECT 1
    FROM public.queue_entries qe
    WHERE qe.visit_id = p_visit_id
      AND qe.department_id = p_department_id
      AND qe.queue_status IN ('waiting', 'called', 'recalled', 'arrived', 'in_service')
  ) THEN
    RAISE EXCEPTION 'This visit already has an active queue entry in %. Complete, skip, or transfer it before creating another.',
      v_dept.name
      USING ERRCODE = 'P0001';
  END IF;

  v_tz := COALESCE(NULLIF(trim(v_branch.timezone), ''), 'Africa/Addis_Ababa');
  v_queue_date := (now() AT TIME ZONE v_tz)::date;

  v_seq := public.next_queue_sequence(p_branch_id, p_department_id, v_queue_date);
  v_queue_number := public.format_queue_number(v_branch.code, v_dept.code, v_dept.queue_prefix, v_seq);

  INSERT INTO public.queue_entries (
    queue_number,
    queue_sequence,
    branch_id,
    visit_id,
    patient_id,
    department_id,
    room_id,
    queue_date,
    priority,
    priority_reason,
    priority_changed_by_employee_id,
    priority_changed_at,
    queue_status,
    room_assigned_by_employee_id,
    room_assigned_at,
    created_by_employee_id,
    created_by_user_id,
    notes,
    idempotency_key
  )
  VALUES (
    v_queue_number,
    v_seq,
    p_branch_id,
    p_visit_id,
    v_visit.patient_id,
    p_department_id,
    p_room_id,
    v_queue_date,
    v_priority,
    NULLIF(trim(COALESCE(p_priority_reason, '')), ''),
    CASE WHEN v_priority <> 'normal' THEN v_emp_id ELSE NULL END,
    CASE WHEN v_priority <> 'normal' THEN now() ELSE NULL END,
    'waiting',
    CASE WHEN p_room_id IS NOT NULL THEN v_emp_id ELSE NULL END,
    CASE WHEN p_room_id IS NOT NULL THEN now() ELSE NULL END,
    v_emp_id,
    v_actor_id,
    NULLIF(trim(COALESCE(p_notes, '')), ''),
    v_idem
  )
  RETURNING * INTO v_created;

  INSERT INTO public.queue_status_history (
    queue_entry_id, branch_id, department_id, event_type, previous_status, new_status,
    new_priority, new_room_id, reason, notes, changed_by_employee_id, changed_by_user_id
  )
  VALUES (
    v_created.id, v_created.branch_id, v_created.department_id, 'created', NULL, 'waiting',
    v_created.priority, v_created.room_id, v_created.priority_reason, v_created.notes,
    v_emp_id, v_actor_id
  );

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, new_value, context
  )
  VALUES (
    v_actor_id,
    'queue_entry.created',
    'queue_entry',
    v_created.id::text,
    v_created.branch_id,
    jsonb_build_object(
      'queue_number', v_created.queue_number,
      'visit_id', v_created.visit_id,
      'patient_id', v_created.patient_id,
      'department_id', v_created.department_id,
      'room_id', v_created.room_id,
      'priority', v_created.priority,
      'queue_date', v_created.queue_date
    ),
    jsonb_build_object('source', 'rpc.create_queue_entry', 'employee_id', v_emp_id)
  );

  RETURN v_created;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_department_queue_entries(
  p_branch_id uuid,
  p_department_id uuid DEFAULT NULL,
  p_queue_date date DEFAULT NULL,
  p_include_terminal boolean DEFAULT true
)
RETURNS TABLE (
  id uuid,
  queue_number text,
  queue_sequence bigint,
  branch_id uuid,
  visit_id uuid,
  visit_number text,
  visit_status text,
  visit_source text,
  patient_id uuid,
  patient_number text,
  patient_full_name text,
  department_id uuid,
  department_code text,
  department_name text,
  department_type text,
  room_id uuid,
  room_code text,
  room_name text,
  queue_date date,
  priority text,
  priority_weight integer,
  priority_reason text,
  queue_status text,
  call_count integer,
  queued_at timestamptz,
  called_at timestamptz,
  recalled_at timestamptz,
  arrived_at timestamptz,
  service_started_at timestamptz,
  completed_at timestamptz,
  skipped_at timestamptz,
  cancelled_at timestamptz,
  transferred_at timestamptz,
  transferred_from_queue_entry_id uuid,
  transferred_to_department_id uuid,
  assigned_employee_id uuid,
  assigned_employee_name text,
  arrival_acknowledged_by_employee_id uuid,
  arrival_acknowledged_by_name text,
  created_by_employee_id uuid,
  created_by_name text,
  status_reason text,
  notes text,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_branch public.branches;
  v_target_date date;
BEGIN
  PERFORM public.require_permission_actor('queues.view', p_branch_id);

  IF p_department_id IS NOT NULL THEN
    IF NOT public.has_department_queue_access(p_branch_id, p_department_id) THEN
      RAISE EXCEPTION 'You are not authorized to inspect this department queue.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT * INTO v_branch FROM public.branches WHERE public.branches.id = p_branch_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Branch not found.' USING ERRCODE = 'P0002';
  END IF;

  v_target_date := COALESCE(
    p_queue_date,
    (now() AT TIME ZONE COALESCE(NULLIF(trim(v_branch.timezone), ''), 'Africa/Addis_Ababa'))::date
  );

  RETURN QUERY
  SELECT
    qe.id,
    qe.queue_number,
    qe.queue_sequence,
    qe.branch_id,
    qe.visit_id,
    v.visit_number,
    v.visit_status,
    v.visit_source,
    qe.patient_id,
    p.patient_number,
    p.full_name AS patient_full_name,
    qe.department_id,
    d.code AS department_code,
    d.name AS department_name,
    d.department_type,
    qe.room_id,
    r.room_code,
    r.name AS room_name,
    qe.queue_date,
    qe.priority,
    qe.priority_weight,
    qe.priority_reason,
    qe.queue_status,
    qe.call_count,
    qe.queued_at,
    qe.called_at,
    qe.recalled_at,
    qe.arrived_at,
    qe.service_started_at,
    qe.completed_at,
    qe.skipped_at,
    qe.cancelled_at,
    qe.transferred_at,
    qe.transferred_from_queue_entry_id,
    qe.transferred_to_department_id,
    qe.assigned_employee_id,
    assign_e.full_name AS assigned_employee_name,
    qe.arrival_acknowledged_by_employee_id,
    ack_e.full_name AS arrival_acknowledged_by_name,
    qe.created_by_employee_id,
    creat_e.full_name AS created_by_name,
    qe.status_reason,
    qe.notes,
    qe.created_at,
    qe.updated_at
  FROM public.queue_entries qe
  JOIN public.visits v ON v.id = qe.visit_id
  JOIN public.patients p ON p.id = qe.patient_id
  JOIN public.departments d ON d.id = qe.department_id
  LEFT JOIN public.rooms r ON r.id = qe.room_id
  LEFT JOIN public.employees assign_e ON assign_e.id = qe.assigned_employee_id
  LEFT JOIN public.employees ack_e ON ack_e.id = qe.arrival_acknowledged_by_employee_id
  LEFT JOIN public.employees creat_e ON creat_e.id = qe.created_by_employee_id
  WHERE qe.branch_id = p_branch_id
    AND qe.queue_date = v_target_date
    AND (p_department_id IS NULL OR qe.department_id = p_department_id)
    AND public.has_department_queue_access(qe.branch_id, qe.department_id)
    AND (
      p_include_terminal
      OR qe.queue_status IN ('waiting', 'called', 'recalled', 'arrived', 'in_service', 'skipped')
    )
  ORDER BY
    CASE
      WHEN qe.queue_status IN ('in_service', 'arrived', 'called', 'recalled', 'waiting') THEN 0
      WHEN qe.queue_status = 'skipped' THEN 1
      ELSE 2
    END ASC,
    qe.priority_weight DESC,
    qe.queued_at ASC;
END;
$$;

-- ----------------------------------------------------------------------------
-- 10. Queue Action RPCs (Call, Recall, Arrival, Start/Complete, Skip, Restore,
--     Cancel, Transfer, Assign Room, Change Priority / Emergency)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.call_queue_entry(
  p_queue_entry_id uuid,
  p_room_id uuid DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS public.queue_entries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ctx record;
  v_entry public.queue_entries;
  v_room_id uuid;
  v_updated public.queue_entries;
  v_next_call_num integer;
BEGIN
  SELECT * INTO v_ctx FROM public.require_queue_entry_actor(p_queue_entry_id, 'queues.call');
  v_entry := v_ctx.entry_row;

  IF v_entry.queue_status <> 'waiting' THEN
    RAISE EXCEPTION 'Only waiting queue entries can be called directly (current status: %). Use Recall for called or skipped patients.',
      v_entry.queue_status
      USING ERRCODE = 'P0001';
  END IF;

  v_room_id := COALESCE(p_room_id, v_entry.room_id);
  IF v_room_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.rooms
    WHERE id = v_room_id
      AND branch_id = v_entry.branch_id
      AND department_id = v_entry.department_id
      AND is_active = true
  ) THEN
    RAISE EXCEPTION 'Selected room is inactive or does not belong to this department.'
      USING ERRCODE = '22023';
  END IF;

  v_next_call_num := v_entry.call_count + 1;

  UPDATE public.queue_entries
  SET
    queue_status = 'called',
    called_at = COALESCE(called_at, now()),
    call_count = v_next_call_num,
    room_id = v_room_id,
    room_assigned_by_employee_id = CASE WHEN p_room_id IS NOT NULL AND p_room_id IS DISTINCT FROM v_entry.room_id THEN v_ctx.actor_employee_id ELSE room_assigned_by_employee_id END,
    room_assigned_at = CASE WHEN p_room_id IS NOT NULL AND p_room_id IS DISTINCT FROM v_entry.room_id THEN now() ELSE room_assigned_at END,
    assigned_employee_id = v_ctx.actor_employee_id,
    notes = COALESCE(NULLIF(trim(COALESCE(p_notes, '')), ''), notes)
  WHERE id = p_queue_entry_id
  RETURNING * INTO v_updated;

  INSERT INTO public.queue_calls (
    queue_entry_id, branch_id, department_id, room_id, call_number, call_type,
    called_by_employee_id, called_by_user_id, notes
  )
  VALUES (
    v_updated.id, v_updated.branch_id, v_updated.department_id, v_room_id,
    v_next_call_num, 'initial_call', v_ctx.actor_employee_id, v_ctx.actor_user_id,
    NULLIF(trim(COALESCE(p_notes, '')), '')
  );

  INSERT INTO public.queue_status_history (
    queue_entry_id, branch_id, department_id, event_type, previous_status, new_status,
    previous_room_id, new_room_id, notes, changed_by_employee_id, changed_by_user_id
  )
  VALUES (
    v_updated.id, v_updated.branch_id, v_updated.department_id, 'called',
    v_entry.queue_status, 'called', v_entry.room_id, v_room_id,
    NULLIF(trim(COALESCE(p_notes, '')), ''), v_ctx.actor_employee_id, v_ctx.actor_user_id
  );

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, previous_value, new_value, context
  )
  VALUES (
    v_ctx.actor_user_id,
    'queue_entry.called',
    'queue_entry',
    v_updated.id::text,
    v_updated.branch_id,
    jsonb_build_object('queue_status', v_entry.queue_status, 'room_id', v_entry.room_id),
    jsonb_build_object('queue_status', 'called', 'room_id', v_room_id, 'call_count', v_next_call_num),
    jsonb_build_object('source', 'rpc.call_queue_entry', 'employee_id', v_ctx.actor_employee_id)
  );

  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.recall_queue_entry(
  p_queue_entry_id uuid,
  p_room_id uuid DEFAULT NULL,
  p_reason text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS public.queue_entries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ctx record;
  v_entry public.queue_entries;
  v_room_id uuid;
  v_updated public.queue_entries;
  v_next_call_num integer;
BEGIN
  SELECT * INTO v_ctx FROM public.require_queue_entry_actor(p_queue_entry_id, 'queues.recall');
  v_entry := v_ctx.entry_row;

  IF v_entry.queue_status NOT IN ('called', 'recalled', 'skipped') THEN
    RAISE EXCEPTION 'Only called, recalled, or skipped entries can be recalled (current status: %).',
      v_entry.queue_status
      USING ERRCODE = 'P0001';
  END IF;

  v_room_id := COALESCE(p_room_id, v_entry.room_id);
  IF v_room_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.rooms
    WHERE id = v_room_id
      AND branch_id = v_entry.branch_id
      AND department_id = v_entry.department_id
      AND is_active = true
  ) THEN
    RAISE EXCEPTION 'Selected room is inactive or does not belong to this department.'
      USING ERRCODE = '22023';
  END IF;

  v_next_call_num := v_entry.call_count + 1;

  UPDATE public.queue_calls
  SET response_status = 'superseded'
  WHERE queue_entry_id = p_queue_entry_id
    AND response_status = 'pending';

  UPDATE public.queue_entries
  SET
    queue_status = 'recalled',
    recalled_at = now(),
    called_at = COALESCE(called_at, now()),
    call_count = v_next_call_num,
    room_id = v_room_id,
    assigned_employee_id = v_ctx.actor_employee_id,
    status_reason = COALESCE(NULLIF(trim(COALESCE(p_reason, '')), ''), status_reason),
    notes = COALESCE(NULLIF(trim(COALESCE(p_notes, '')), ''), notes)
  WHERE id = p_queue_entry_id
  RETURNING * INTO v_updated;

  INSERT INTO public.queue_calls (
    queue_entry_id, branch_id, department_id, room_id, call_number, call_type,
    called_by_employee_id, called_by_user_id, notes
  )
  VALUES (
    v_updated.id, v_updated.branch_id, v_updated.department_id, v_room_id,
    v_next_call_num, 'recall', v_ctx.actor_employee_id, v_ctx.actor_user_id,
    NULLIF(trim(COALESCE(p_notes, p_reason, '')), '')
  );

  INSERT INTO public.queue_status_history (
    queue_entry_id, branch_id, department_id, event_type, previous_status, new_status,
    previous_room_id, new_room_id, reason, notes, changed_by_employee_id, changed_by_user_id
  )
  VALUES (
    v_updated.id, v_updated.branch_id, v_updated.department_id, 'recalled',
    v_entry.queue_status, 'recalled', v_entry.room_id, v_room_id,
    NULLIF(trim(COALESCE(p_reason, '')), ''), NULLIF(trim(COALESCE(p_notes, '')), ''),
    v_ctx.actor_employee_id, v_ctx.actor_user_id
  );

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, previous_value, new_value, context
  )
  VALUES (
    v_ctx.actor_user_id,
    'queue_entry.recalled',
    'queue_entry',
    v_updated.id::text,
    v_updated.branch_id,
    jsonb_build_object('queue_status', v_entry.queue_status),
    jsonb_build_object('queue_status', 'recalled', 'room_id', v_room_id, 'call_count', v_next_call_num),
    jsonb_build_object('source', 'rpc.recall_queue_entry', 'employee_id', v_ctx.actor_employee_id, 'reason', NULLIF(trim(COALESCE(p_reason, '')), ''))
  );

  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.acknowledge_queue_arrival(
  p_queue_entry_id uuid,
  p_room_id uuid DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS public.queue_entries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ctx record;
  v_entry public.queue_entries;
  v_room_id uuid;
  v_updated public.queue_entries;
BEGIN
  SELECT * INTO v_ctx FROM public.require_queue_entry_actor(p_queue_entry_id, 'queues.acknowledge_arrival');
  v_entry := v_ctx.entry_row;

  IF v_entry.queue_status NOT IN ('waiting', 'called', 'recalled', 'skipped') THEN
    RAISE EXCEPTION 'Cannot acknowledge arrival for a queue entry with status %.',
      v_entry.queue_status
      USING ERRCODE = 'P0001';
  END IF;

  v_room_id := COALESCE(p_room_id, v_entry.room_id);
  IF v_room_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.rooms
    WHERE id = v_room_id
      AND branch_id = v_entry.branch_id
      AND department_id = v_entry.department_id
      AND is_active = true
  ) THEN
    RAISE EXCEPTION 'Selected room is inactive or does not belong to this department.'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.queue_calls
  SET response_status = 'arrived',
      responded_at = now()
  WHERE queue_entry_id = p_queue_entry_id
    AND response_status = 'pending';

  UPDATE public.queue_entries
  SET
    queue_status = 'arrived',
    arrived_at = COALESCE(arrived_at, now()),
    arrival_acknowledged_by_employee_id = v_ctx.actor_employee_id,
    room_id = v_room_id,
    notes = COALESCE(NULLIF(trim(COALESCE(p_notes, '')), ''), notes)
  WHERE id = p_queue_entry_id
  RETURNING * INTO v_updated;

  INSERT INTO public.queue_status_history (
    queue_entry_id, branch_id, department_id, event_type, previous_status, new_status,
    previous_room_id, new_room_id, notes, changed_by_employee_id, changed_by_user_id
  )
  VALUES (
    v_updated.id, v_updated.branch_id, v_updated.department_id, 'arrived',
    v_entry.queue_status, 'arrived', v_entry.room_id, v_room_id,
    NULLIF(trim(COALESCE(p_notes, '')), ''), v_ctx.actor_employee_id, v_ctx.actor_user_id
  );

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, previous_value, new_value, context
  )
  VALUES (
    v_ctx.actor_user_id,
    'queue_entry.arrival_acknowledged',
    'queue_entry',
    v_updated.id::text,
    v_updated.branch_id,
    jsonb_build_object('queue_status', v_entry.queue_status),
    jsonb_build_object('queue_status', 'arrived', 'arrived_at', v_updated.arrived_at, 'room_id', v_room_id),
    jsonb_build_object('source', 'rpc.acknowledge_queue_arrival', 'employee_id', v_ctx.actor_employee_id)
  );

  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.start_queue_service(
  p_queue_entry_id uuid,
  p_room_id uuid DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS public.queue_entries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ctx record;
  v_entry public.queue_entries;
  v_room_id uuid;
  v_updated public.queue_entries;
BEGIN
  SELECT * INTO v_ctx FROM public.require_queue_entry_actor(p_queue_entry_id, 'queues.start_service');
  v_entry := v_ctx.entry_row;

  -- Strict physical-arrival gate: calling alone never satisfies arrival
  IF v_entry.queue_status <> 'arrived' THEN
    RAISE EXCEPTION 'Patient physical arrival must be acknowledged before starting service (current status: %).',
      v_entry.queue_status
      USING ERRCODE = 'P0001';
  END IF;

  v_room_id := COALESCE(p_room_id, v_entry.room_id);
  IF v_room_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.rooms
    WHERE id = v_room_id
      AND branch_id = v_entry.branch_id
      AND department_id = v_entry.department_id
      AND is_active = true
  ) THEN
    RAISE EXCEPTION 'Selected room is inactive or does not belong to this department.'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.queue_entries
  SET
    queue_status = 'in_service',
    service_started_at = COALESCE(service_started_at, now()),
    assigned_employee_id = v_ctx.actor_employee_id,
    room_id = v_room_id,
    notes = COALESCE(NULLIF(trim(COALESCE(p_notes, '')), ''), notes)
  WHERE id = p_queue_entry_id
  RETURNING * INTO v_updated;

  UPDATE public.visits
  SET visit_status = 'in_progress'
  WHERE id = v_updated.visit_id
    AND visit_status IN ('checked_in', 'awaiting_next_step');

  INSERT INTO public.queue_status_history (
    queue_entry_id, branch_id, department_id, event_type, previous_status, new_status,
    previous_room_id, new_room_id, notes, changed_by_employee_id, changed_by_user_id
  )
  VALUES (
    v_updated.id, v_updated.branch_id, v_updated.department_id, 'in_service',
    v_entry.queue_status, 'in_service', v_entry.room_id, v_room_id,
    NULLIF(trim(COALESCE(p_notes, '')), ''), v_ctx.actor_employee_id, v_ctx.actor_user_id
  );

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, previous_value, new_value, context
  )
  VALUES (
    v_ctx.actor_user_id,
    'queue_entry.service_started',
    'queue_entry',
    v_updated.id::text,
    v_updated.branch_id,
    jsonb_build_object('queue_status', v_entry.queue_status),
    jsonb_build_object('queue_status', 'in_service', 'service_started_at', v_updated.service_started_at, 'room_id', v_room_id),
    jsonb_build_object('source', 'rpc.start_queue_service', 'employee_id', v_ctx.actor_employee_id)
  );

  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_queue_service(
  p_queue_entry_id uuid,
  p_notes text DEFAULT NULL
)
RETURNS public.queue_entries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ctx record;
  v_entry public.queue_entries;
  v_updated public.queue_entries;
BEGIN
  SELECT * INTO v_ctx FROM public.require_queue_entry_actor(p_queue_entry_id, 'queues.complete_service');
  v_entry := v_ctx.entry_row;

  IF v_entry.queue_status <> 'in_service' THEN
    RAISE EXCEPTION 'Only an in-service queue entry can be marked completed (current status: %).',
      v_entry.queue_status
      USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.queue_entries
  SET
    queue_status = 'completed',
    completed_at = COALESCE(completed_at, now()),
    assigned_employee_id = COALESCE(assigned_employee_id, v_ctx.actor_employee_id),
    notes = COALESCE(NULLIF(trim(COALESCE(p_notes, '')), ''), notes)
  WHERE id = p_queue_entry_id
  RETURNING * INTO v_updated;

  -- Transition visit from in_progress to awaiting_next_step unless another queue entry is still active
  IF NOT EXISTS (
    SELECT 1
    FROM public.queue_entries other_qe
    WHERE other_qe.visit_id = v_updated.visit_id
      AND other_qe.id <> v_updated.id
      AND other_qe.queue_status = 'in_service'
  ) THEN
    UPDATE public.visits
    SET visit_status = 'awaiting_next_step'
    WHERE id = v_updated.visit_id
      AND visit_status = 'in_progress';
  END IF;

  INSERT INTO public.queue_status_history (
    queue_entry_id, branch_id, department_id, event_type, previous_status, new_status,
    notes, changed_by_employee_id, changed_by_user_id
  )
  VALUES (
    v_updated.id, v_updated.branch_id, v_updated.department_id, 'completed',
    v_entry.queue_status, 'completed',
    NULLIF(trim(COALESCE(p_notes, '')), ''), v_ctx.actor_employee_id, v_ctx.actor_user_id
  );

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, previous_value, new_value, context
  )
  VALUES (
    v_ctx.actor_user_id,
    'queue_entry.service_completed',
    'queue_entry',
    v_updated.id::text,
    v_updated.branch_id,
    jsonb_build_object('queue_status', v_entry.queue_status),
    jsonb_build_object('queue_status', 'completed', 'completed_at', v_updated.completed_at),
    jsonb_build_object('source', 'rpc.complete_queue_service', 'employee_id', v_ctx.actor_employee_id)
  );

  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.skip_queue_entry(
  p_queue_entry_id uuid,
  p_reason text,
  p_notes text DEFAULT NULL
)
RETURNS public.queue_entries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ctx record;
  v_entry public.queue_entries;
  v_updated public.queue_entries;
BEGIN
  SELECT * INTO v_ctx FROM public.require_queue_entry_actor(p_queue_entry_id, 'queues.skip');
  v_entry := v_ctx.entry_row;

  IF v_entry.queue_status NOT IN ('waiting', 'called', 'recalled', 'arrived') THEN
    RAISE EXCEPTION 'Cannot skip a queue entry with status %.',
      v_entry.queue_status
      USING ERRCODE = 'P0001';
  END IF;

  IF char_length(trim(COALESCE(p_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'A skip reason (at least 3 characters) is required.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.queue_calls
  SET response_status = 'no_response',
      responded_at = now()
  WHERE queue_entry_id = p_queue_entry_id
    AND response_status = 'pending';

  UPDATE public.queue_entries
  SET
    queue_status = 'skipped',
    skipped_at = now(),
    status_reason = trim(p_reason),
    notes = COALESCE(NULLIF(trim(COALESCE(p_notes, '')), ''), notes)
  WHERE id = p_queue_entry_id
  RETURNING * INTO v_updated;

  INSERT INTO public.queue_status_history (
    queue_entry_id, branch_id, department_id, event_type, previous_status, new_status,
    reason, notes, changed_by_employee_id, changed_by_user_id
  )
  VALUES (
    v_updated.id, v_updated.branch_id, v_updated.department_id, 'skipped',
    v_entry.queue_status, 'skipped', trim(p_reason),
    NULLIF(trim(COALESCE(p_notes, '')), ''), v_ctx.actor_employee_id, v_ctx.actor_user_id
  );

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, previous_value, new_value, context
  )
  VALUES (
    v_ctx.actor_user_id,
    'queue_entry.skipped',
    'queue_entry',
    v_updated.id::text,
    v_updated.branch_id,
    jsonb_build_object('queue_status', v_entry.queue_status),
    jsonb_build_object('queue_status', 'skipped', 'reason', trim(p_reason)),
    jsonb_build_object('source', 'rpc.skip_queue_entry', 'employee_id', v_ctx.actor_employee_id)
  );

  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.restore_queue_entry(
  p_queue_entry_id uuid,
  p_reason text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS public.queue_entries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ctx record;
  v_entry public.queue_entries;
  v_updated public.queue_entries;
  v_reason text := COALESCE(NULLIF(trim(COALESCE(p_reason, '')), ''), 'Restored to department waiting queue');
BEGIN
  SELECT * INTO v_ctx FROM public.require_queue_entry_actor(p_queue_entry_id, 'queues.recall');
  v_entry := v_ctx.entry_row;

  IF v_entry.queue_status NOT IN ('skipped', 'called', 'recalled') THEN
    RAISE EXCEPTION 'Only skipped, called, or recalled entries can be restored to waiting (current status: %).',
      v_entry.queue_status
      USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.queue_entries
  SET
    queue_status = 'waiting',
    status_reason = v_reason,
    notes = COALESCE(NULLIF(trim(COALESCE(p_notes, '')), ''), notes)
  WHERE id = p_queue_entry_id
  RETURNING * INTO v_updated;

  INSERT INTO public.queue_status_history (
    queue_entry_id, branch_id, department_id, event_type, previous_status, new_status,
    reason, notes, changed_by_employee_id, changed_by_user_id
  )
  VALUES (
    v_updated.id, v_updated.branch_id, v_updated.department_id, 'restored',
    v_entry.queue_status, 'waiting', v_reason,
    NULLIF(trim(COALESCE(p_notes, '')), ''), v_ctx.actor_employee_id, v_ctx.actor_user_id
  );

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, previous_value, new_value, context
  )
  VALUES (
    v_ctx.actor_user_id,
    'queue_entry.restored',
    'queue_entry',
    v_updated.id::text,
    v_updated.branch_id,
    jsonb_build_object('queue_status', v_entry.queue_status),
    jsonb_build_object('queue_status', 'waiting', 'reason', v_reason),
    jsonb_build_object('source', 'rpc.restore_queue_entry', 'employee_id', v_ctx.actor_employee_id)
  );

  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_queue_entry(
  p_queue_entry_id uuid,
  p_reason text,
  p_notes text DEFAULT NULL
)
RETURNS public.queue_entries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ctx record;
  v_entry public.queue_entries;
  v_updated public.queue_entries;
BEGIN
  SELECT * INTO v_ctx FROM public.require_queue_entry_actor(p_queue_entry_id, 'queues.skip');
  v_entry := v_ctx.entry_row;

  IF v_entry.queue_status NOT IN ('waiting', 'called', 'recalled', 'arrived', 'skipped') THEN
    RAISE EXCEPTION 'Queue entry with status % cannot be cancelled.',
      v_entry.queue_status
      USING ERRCODE = 'P0001';
  END IF;

  IF char_length(trim(COALESCE(p_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'A cancellation reason (at least 3 characters) is required.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.queue_calls
  SET response_status = 'superseded'
  WHERE queue_entry_id = p_queue_entry_id
    AND response_status = 'pending';

  UPDATE public.queue_entries
  SET
    queue_status = 'cancelled',
    cancelled_at = now(),
    status_reason = trim(p_reason),
    notes = COALESCE(NULLIF(trim(COALESCE(p_notes, '')), ''), notes)
  WHERE id = p_queue_entry_id
  RETURNING * INTO v_updated;

  INSERT INTO public.queue_status_history (
    queue_entry_id, branch_id, department_id, event_type, previous_status, new_status,
    reason, notes, changed_by_employee_id, changed_by_user_id
  )
  VALUES (
    v_updated.id, v_updated.branch_id, v_updated.department_id, 'cancelled',
    v_entry.queue_status, 'cancelled', trim(p_reason),
    NULLIF(trim(COALESCE(p_notes, '')), ''), v_ctx.actor_employee_id, v_ctx.actor_user_id
  );

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, previous_value, new_value, context
  )
  VALUES (
    v_ctx.actor_user_id,
    'queue_entry.cancelled',
    'queue_entry',
    v_updated.id::text,
    v_updated.branch_id,
    jsonb_build_object('queue_status', v_entry.queue_status),
    jsonb_build_object('queue_status', 'cancelled', 'reason', trim(p_reason)),
    jsonb_build_object('source', 'rpc.cancel_queue_entry', 'employee_id', v_ctx.actor_employee_id)
  );

  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.assign_queue_room(
  p_queue_entry_id uuid,
  p_room_id uuid,
  p_notes text DEFAULT NULL
)
RETURNS public.queue_entries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ctx record;
  v_entry public.queue_entries;
  v_room public.rooms;
  v_updated public.queue_entries;
BEGIN
  SELECT * INTO v_ctx FROM public.require_queue_entry_actor(p_queue_entry_id, 'queues.assign_room');
  v_entry := v_ctx.entry_row;

  IF v_entry.queue_status NOT IN ('waiting', 'called', 'recalled', 'arrived', 'in_service') THEN
    RAISE EXCEPTION 'Room assignment cannot be modified for terminal/skipped entry (status: %).',
      v_entry.queue_status
      USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_room
  FROM public.rooms
  WHERE id = p_room_id
    AND branch_id = v_entry.branch_id
    AND department_id = v_entry.department_id
    AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target room must be active and belong to the same branch and department as this queue entry.'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.queue_entries
  SET
    room_id = v_room.id,
    room_assigned_by_employee_id = v_ctx.actor_employee_id,
    room_assigned_at = now(),
    notes = COALESCE(NULLIF(trim(COALESCE(p_notes, '')), ''), notes)
  WHERE id = p_queue_entry_id
  RETURNING * INTO v_updated;

  INSERT INTO public.queue_status_history (
    queue_entry_id, branch_id, department_id, event_type, previous_status, new_status,
    previous_room_id, new_room_id, notes, changed_by_employee_id, changed_by_user_id
  )
  VALUES (
    v_updated.id, v_updated.branch_id, v_updated.department_id, 'room_assigned',
    v_entry.queue_status, v_updated.queue_status, v_entry.room_id, v_room.id,
    COALESCE(NULLIF(trim(COALESCE(p_notes, '')), ''), 'Assigned to ' || v_room.name),
    v_ctx.actor_employee_id, v_ctx.actor_user_id
  );

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, previous_value, new_value, context
  )
  VALUES (
    v_ctx.actor_user_id,
    'queue_entry.room_assigned',
    'queue_entry',
    v_updated.id::text,
    v_updated.branch_id,
    jsonb_build_object('room_id', v_entry.room_id),
    jsonb_build_object('room_id', v_room.id, 'room_code', v_room.room_code, 'room_name', v_room.name),
    jsonb_build_object('source', 'rpc.assign_queue_room', 'employee_id', v_ctx.actor_employee_id)
  );

  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.change_queue_priority(
  p_queue_entry_id uuid,
  p_new_priority text,
  p_reason text,
  p_notes text DEFAULT NULL
)
RETURNS public.queue_entries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_entry public.queue_entries;
  v_actor_id uuid;
  v_emp_id uuid;
  v_priority text := lower(trim(COALESCE(p_new_priority, '')));
  v_updated public.queue_entries;
BEGIN
  SELECT * INTO v_entry FROM public.queue_entries WHERE id = p_queue_entry_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Queue entry not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_priority NOT IN ('normal', 'priority', 'urgent', 'emergency') THEN
    RAISE EXCEPTION 'Invalid queue priority: %.', v_priority USING ERRCODE = '22023';
  END IF;

  IF NOT public.has_department_queue_access(v_entry.branch_id, v_entry.department_id) THEN
    RAISE EXCEPTION 'Insufficient department authorization for this queue entry.'
      USING ERRCODE = '42501';
  END IF;

  IF v_priority = 'emergency' OR v_entry.priority = 'emergency' THEN
    v_actor_id := public.require_permission_actor('queues.emergency_override', v_entry.branch_id);
  ELSE
    v_actor_id := public.require_permission_actor('queues.change_priority', v_entry.branch_id);
  END IF;
  SELECT id INTO v_emp_id FROM public.employees WHERE user_id = v_actor_id;

  IF v_entry.queue_status IN ('completed', 'cancelled', 'transferred') THEN
    RAISE EXCEPTION 'Priority cannot be changed on terminal queue entries (status: %).',
      v_entry.queue_status
      USING ERRCODE = 'P0001';
  END IF;

  IF char_length(trim(COALESCE(p_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'A documented reason (at least 3 characters) is required when changing queue priority.'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.queue_entries
  SET
    priority = v_priority,
    priority_reason = trim(p_reason),
    priority_changed_by_employee_id = v_emp_id,
    priority_changed_at = now(),
    notes = COALESCE(NULLIF(trim(COALESCE(p_notes, '')), ''), notes)
  WHERE id = p_queue_entry_id
  RETURNING * INTO v_updated;

  INSERT INTO public.queue_status_history (
    queue_entry_id, branch_id, department_id, event_type, previous_status, new_status,
    previous_priority, new_priority, reason, notes, changed_by_employee_id, changed_by_user_id
  )
  VALUES (
    v_updated.id, v_updated.branch_id, v_updated.department_id, 'priority_changed',
    v_entry.queue_status, v_updated.queue_status, v_entry.priority, v_updated.priority,
    trim(p_reason), NULLIF(trim(COALESCE(p_notes, '')), ''), v_emp_id, v_actor_id
  );

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, previous_value, new_value, context
  )
  VALUES (
    v_actor_id,
    'queue_entry.priority_changed',
    'queue_entry',
    v_updated.id::text,
    v_updated.branch_id,
    jsonb_build_object('priority', v_entry.priority),
    jsonb_build_object('priority', v_updated.priority, 'reason', trim(p_reason)),
    jsonb_build_object('source', 'rpc.change_queue_priority', 'employee_id', v_emp_id)
  );

  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.transfer_queue_entry(
  p_queue_entry_id uuid,
  p_target_department_id uuid,
  p_target_room_id uuid DEFAULT NULL,
  p_reason text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_priority text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ctx record;
  v_entry public.queue_entries;
  v_branch public.branches;
  v_target_dept public.departments;
  v_target_room public.rooms;
  v_target_priority text;
  v_priority_reason text;
  v_reason text := COALESCE(NULLIF(trim(COALESCE(p_reason, '')), ''), 'Transferred to next department queue');
  v_tz text;
  v_queue_date date;
  v_seq bigint;
  v_queue_num text;
  v_old_updated public.queue_entries;
  v_new_entry public.queue_entries;
BEGIN
  SELECT * INTO v_ctx FROM public.require_queue_entry_actor(p_queue_entry_id, 'queues.transfer');
  v_entry := v_ctx.entry_row;

  IF v_entry.queue_status NOT IN ('waiting', 'called', 'recalled', 'arrived') THEN
    RAISE EXCEPTION 'Only waiting, called, recalled, or arrived entries can be transferred directly (current status: %). Complete in-service work first.',
      v_entry.queue_status
      USING ERRCODE = 'P0001';
  END IF;

  IF p_target_department_id = v_entry.department_id THEN
    RAISE EXCEPTION 'Target department must differ from the current queue department.'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_branch FROM public.branches WHERE id = v_entry.branch_id;

  SELECT * INTO v_target_dept
  FROM public.departments
  WHERE id = p_target_department_id
    AND branch_id = v_entry.branch_id
    AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target department is inactive or does not belong to the same branch.'
      USING ERRCODE = '22023';
  END IF;

  IF p_target_room_id IS NOT NULL THEN
    SELECT * INTO v_target_room
    FROM public.rooms
    WHERE id = p_target_room_id
      AND branch_id = v_entry.branch_id
      AND department_id = p_target_department_id
      AND is_active = true;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Target room does not belong to the destination branch and department.'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  v_target_priority := lower(trim(COALESCE(p_priority, v_entry.priority)));
  IF v_target_priority NOT IN ('normal', 'priority', 'urgent', 'emergency') THEN
    RAISE EXCEPTION 'Invalid target priority: %.', v_target_priority USING ERRCODE = '22023';
  END IF;

  IF v_target_priority <> v_entry.priority THEN
    IF v_target_priority = 'emergency' THEN
      PERFORM public.require_permission_actor('queues.emergency_override', v_entry.branch_id);
    ELSIF v_target_priority IN ('priority', 'urgent') THEN
      PERFORM public.require_permission_actor('queues.change_priority', v_entry.branch_id);
    END IF;
    v_priority_reason := v_reason;
  ELSE
    v_priority_reason := v_entry.priority_reason;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('queue_visit_dept:' || v_entry.visit_id::text || ':' || p_target_department_id::text));

  IF EXISTS (
    SELECT 1
    FROM public.queue_entries qe
    WHERE qe.visit_id = v_entry.visit_id
      AND qe.department_id = p_target_department_id
      AND qe.queue_status IN ('waiting', 'called', 'recalled', 'arrived', 'in_service')
  ) THEN
    RAISE EXCEPTION 'This visit already has an active queue entry in destination department %.',
      v_target_dept.name
      USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.queue_calls
  SET response_status = 'superseded'
  WHERE queue_entry_id = v_entry.id
    AND response_status = 'pending';

  UPDATE public.queue_entries
  SET
    queue_status = 'transferred',
    transferred_at = now(),
    transferred_to_department_id = p_target_department_id,
    status_reason = v_reason,
    notes = COALESCE(NULLIF(trim(COALESCE(p_notes, '')), ''), notes)
  WHERE id = v_entry.id
  RETURNING * INTO v_old_updated;

  v_tz := COALESCE(NULLIF(trim(v_branch.timezone), ''), 'Africa/Addis_Ababa');
  v_queue_date := (now() AT TIME ZONE v_tz)::date;
  v_seq := public.next_queue_sequence(v_entry.branch_id, p_target_department_id, v_queue_date);
  v_queue_num := public.format_queue_number(v_branch.code, v_target_dept.code, v_target_dept.queue_prefix, v_seq);

  INSERT INTO public.queue_entries (
    queue_number,
    queue_sequence,
    branch_id,
    visit_id,
    patient_id,
    department_id,
    room_id,
    queue_date,
    priority,
    priority_reason,
    priority_changed_by_employee_id,
    priority_changed_at,
    queue_status,
    transferred_from_queue_entry_id,
    room_assigned_by_employee_id,
    room_assigned_at,
    created_by_employee_id,
    created_by_user_id,
    notes
  )
  VALUES (
    v_queue_num,
    v_seq,
    v_entry.branch_id,
    v_entry.visit_id,
    v_entry.patient_id,
    p_target_department_id,
    p_target_room_id,
    v_queue_date,
    v_target_priority,
    v_priority_reason,
    CASE WHEN v_target_priority <> 'normal' THEN v_ctx.actor_employee_id ELSE NULL END,
    CASE WHEN v_target_priority <> 'normal' THEN now() ELSE NULL END,
    'waiting',
    v_old_updated.id,
    CASE WHEN p_target_room_id IS NOT NULL THEN v_ctx.actor_employee_id ELSE NULL END,
    CASE WHEN p_target_room_id IS NOT NULL THEN now() ELSE NULL END,
    v_ctx.actor_employee_id,
    v_ctx.actor_user_id,
    NULLIF(trim(COALESCE(p_notes, '')), '')
  )
  RETURNING * INTO v_new_entry;

  INSERT INTO public.queue_status_history (
    queue_entry_id, branch_id, department_id, event_type, previous_status, new_status,
    reason, notes, changed_by_employee_id, changed_by_user_id
  )
  VALUES
    (
      v_old_updated.id, v_old_updated.branch_id, v_old_updated.department_id, 'transferred',
      v_entry.queue_status, 'transferred', v_reason,
      'Transferred to ' || v_target_dept.name || ' (' || v_new_entry.queue_number || ')',
      v_ctx.actor_employee_id, v_ctx.actor_user_id
    ),
    (
      v_new_entry.id, v_new_entry.branch_id, v_new_entry.department_id, 'created',
      NULL, 'waiting', v_reason,
      'Transferred from ' || v_entry.queue_number,
      v_ctx.actor_employee_id, v_ctx.actor_user_id
    );

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, previous_value, new_value, context
  )
  VALUES (
    v_ctx.actor_user_id,
    'queue_entry.transferred',
    'queue_entry',
    v_old_updated.id::text,
    v_old_updated.branch_id,
    jsonb_build_object('queue_status', v_entry.queue_status, 'department_id', v_entry.department_id),
    jsonb_build_object(
      'queue_status', 'transferred',
      'target_department_id', p_target_department_id,
      'new_queue_entry_id', v_new_entry.id,
      'new_queue_number', v_new_entry.queue_number
    ),
    jsonb_build_object('source', 'rpc.transfer_queue_entry', 'employee_id', v_ctx.actor_employee_id, 'reason', v_reason)
  );

  RETURN jsonb_build_object(
    'previousEntry', to_jsonb(v_old_updated),
    'newEntry', to_jsonb(v_new_entry)
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 11. Upgrade Step 6 check_in_patient() & update_visit_reception_status()
-- ----------------------------------------------------------------------------

DROP FUNCTION IF EXISTS public.check_in_patient(
  uuid, uuid, uuid, uuid, uuid, text, text, text, text, boolean, text, text
);

CREATE OR REPLACE FUNCTION public.check_in_patient(
  p_branch_id uuid,
  p_patient_id uuid,
  p_branch_registration_id uuid DEFAULT NULL,
  p_appointment_id uuid DEFAULT NULL,
  p_department_id uuid DEFAULT NULL,
  p_chief_reason text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_initial_visit_status text DEFAULT 'checked_in',
  p_visit_type text DEFAULT NULL,
  p_allow_repeat_same_day_visit boolean DEFAULT false,
  p_repeat_visit_reason text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL,
  p_create_queue_entry boolean DEFAULT true,
  p_queue_priority text DEFAULT 'normal'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_emp_id uuid;
  v_branch public.branches;
  v_patient public.patients;
  v_reg public.patient_branch_registrations;
  v_apt public.appointments;
  v_dept public.departments;
  v_tz text;
  v_branch_date date;
  v_idem text := NULLIF(trim(COALESCE(p_idempotency_key, '')), '');
  v_existing_visit public.visits;
  v_existing_queue public.queue_entries;
  v_open_same_day public.visits;
  v_visit_seq bigint;
  v_visit_num text;
  v_visit_source text;
  v_visit_type text;
  v_initial_status text := COALESCE(p_initial_visit_status, 'checked_in');
  v_priority text := lower(trim(COALESCE(p_queue_priority, 'normal')));
  v_created_visit public.visits;
  v_created_queue public.queue_entries;
  v_queue_seq bigint;
  v_queue_num text;
BEGIN
  v_actor_id := public.require_permission_actor('visits.check_in', p_branch_id);
  SELECT id INTO v_emp_id FROM public.employees WHERE user_id = v_actor_id;

  IF v_initial_status NOT IN ('checked_in', 'awaiting_next_step') THEN
    RAISE EXCEPTION 'Initial check-in status must be checked_in or awaiting_next_step.'
      USING ERRCODE = '22023';
  END IF;

  IF v_priority NOT IN ('normal', 'priority', 'urgent', 'emergency') THEN
    RAISE EXCEPTION 'Invalid queue priority: %.', v_priority USING ERRCODE = '22023';
  END IF;

  IF COALESCE(p_create_queue_entry, true) THEN
    PERFORM public.require_permission_actor('queues.create', p_branch_id);
    IF v_priority = 'emergency' THEN
      PERFORM public.require_permission_actor('queues.emergency_override', p_branch_id);
    ELSIF v_priority IN ('priority', 'urgent') THEN
      PERFORM public.require_permission_actor('queues.change_priority', p_branch_id);
    END IF;
  END IF;

  SELECT b.* INTO v_branch
  FROM public.branches b
  JOIN public.organizations o ON o.id = b.organization_id
  WHERE b.id = p_branch_id
    AND b.is_active = true
    AND o.is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target clinic branch is inactive or does not exist.' USING ERRCODE = 'P0002';
  END IF;

  -- Idempotent replay protection before acquiring new visit or queue numbers
  IF v_idem IS NOT NULL THEN
    SELECT * INTO v_existing_visit
    FROM public.visits
    WHERE branch_id = p_branch_id
      AND idempotency_key = v_idem;
    IF FOUND THEN
      SELECT * INTO v_existing_queue
      FROM public.queue_entries
      WHERE visit_id = v_existing_visit.id
      ORDER BY created_at ASC
      LIMIT 1;

      RETURN jsonb_build_object(
        'visitId', v_existing_visit.id,
        'visitNumber', v_existing_visit.visit_number,
        'patientId', v_existing_visit.patient_id,
        'branchId', v_existing_visit.branch_id,
        'branchRegistrationId', v_existing_visit.branch_registration_id,
        'appointmentId', v_existing_visit.appointment_id,
        'departmentId', v_existing_visit.department_id,
        'visitSource', v_existing_visit.visit_source,
        'visitStatus', v_existing_visit.visit_status,
        'visitDate', v_existing_visit.visit_date,
        'checkedInAt', v_existing_visit.checked_in_at,
        'queueEntryId', v_existing_queue.id,
        'queueNumber', v_existing_queue.queue_number,
        'queuePriority', v_existing_queue.priority,
        'queueStatus', v_existing_queue.queue_status,
        'idempotentReplay', true
      );
    END IF;
  END IF;

  SELECT * INTO v_patient FROM public.patients WHERE id = p_patient_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Patient record does not exist or is inactive.' USING ERRCODE = 'P0002';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('checkin:' || p_patient_id::text || ':' || p_branch_id::text));

  IF p_branch_registration_id IS NOT NULL THEN
    SELECT * INTO v_reg
    FROM public.patient_branch_registrations
    WHERE id = p_branch_registration_id
      AND patient_id = p_patient_id
      AND branch_id = p_branch_id
      AND registration_status = 'active';
  ELSE
    SELECT * INTO v_reg
    FROM public.patient_branch_registrations
    WHERE patient_id = p_patient_id
      AND branch_id = p_branch_id
      AND registration_status = 'active'
    ORDER BY registered_at DESC
    LIMIT 1;
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Patient lacks a valid active branch registration at % (%).',
      v_branch.name, v_branch.code
      USING ERRCODE = 'P0001';
  END IF;

  IF p_appointment_id IS NOT NULL THEN
    SELECT * INTO v_apt
    FROM public.appointments
    WHERE id = p_appointment_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Appointment record not found.' USING ERRCODE = 'P0002';
    END IF;

    IF v_apt.branch_id <> p_branch_id OR v_apt.patient_id <> p_patient_id THEN
      RAISE EXCEPTION 'Appointment does not belong to the specified patient and branch.'
        USING ERRCODE = 'P0001';
    END IF;

    IF v_apt.visit_id IS NOT NULL OR v_apt.appointment_status = 'checked_in' THEN
      RAISE EXCEPTION 'This appointment has already been checked in.'
        USING ERRCODE = 'P0001';
    END IF;

    IF v_apt.appointment_status NOT IN ('scheduled', 'confirmed', 'rescheduled') THEN
      RAISE EXCEPTION 'Cannot check in an appointment with status %. Correct or reschedule the appointment first.',
        v_apt.appointment_status
        USING ERRCODE = 'P0001';
    END IF;

    v_visit_source := 'appointment';
    v_visit_type := COALESCE(p_visit_type, 'scheduled');
  ELSE
    v_visit_source := 'walk_in';
    v_visit_type := COALESCE(p_visit_type, 'walk_in');
  END IF;

  IF v_visit_type NOT IN ('walk_in', 'scheduled', 'follow_up', 'emergency') THEN
    RAISE EXCEPTION 'Invalid visit type: %.', v_visit_type USING ERRCODE = '22023';
  END IF;

  IF p_department_id IS NOT NULL THEN
    SELECT * INTO v_dept
    FROM public.departments
    WHERE id = p_department_id
      AND branch_id = p_branch_id
      AND is_active = true;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Selected department is inactive or does not belong to this branch.'
        USING ERRCODE = '22023';
    END IF;
  ELSIF v_apt.id IS NOT NULL THEN
    SELECT * INTO v_dept
    FROM public.departments
    WHERE id = v_apt.department_id
      AND branch_id = p_branch_id
      AND is_active = true;
  ELSE
    SELECT * INTO v_dept
    FROM public.departments
    WHERE branch_id = p_branch_id
      AND department_type IN ('triage', 'reception')
      AND is_active = true
    ORDER BY (department_type = 'triage') DESC, created_at ASC
    LIMIT 1;
  END IF;

  v_tz := COALESCE(NULLIF(trim(v_branch.timezone), ''), 'Africa/Addis_Ababa');
  v_branch_date := (now() AT TIME ZONE v_tz)::date;

  SELECT * INTO v_open_same_day
  FROM public.visits
  WHERE patient_id = p_patient_id
    AND branch_id = p_branch_id
    AND visit_date = v_branch_date
    AND visit_status IN ('checked_in', 'awaiting_next_step', 'in_progress')
  ORDER BY checked_in_at DESC NULLS LAST, registered_at DESC
  LIMIT 1;

  IF FOUND THEN
    IF NOT COALESCE(p_allow_repeat_same_day_visit, false) THEN
      RAISE EXCEPTION 'Patient already has an open active check-in today at this branch (%). Close the open visit or explicitly confirm a repeat same-day visit with a reason.',
        v_open_same_day.visit_number
        USING ERRCODE = 'P0001';
    END IF;

    IF char_length(trim(COALESCE(p_repeat_visit_reason, ''))) < 3 THEN
      RAISE EXCEPTION 'A documented reason (at least 3 characters) is required when authorizing a repeat same-day check-in.'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  v_visit_seq := public.next_branch_daily_counter('visit', v_branch.id, v_branch_date);
  v_visit_num := to_char(v_branch_date, 'YYYYMMDD') || '-' || lpad(v_visit_seq::text, 5, '0') || '-' || v_branch.code;

  INSERT INTO public.visits (
    visit_number,
    patient_id,
    branch_id,
    branch_registration_id,
    appointment_id,
    department_id,
    visit_type,
    visit_source,
    visit_status,
    visit_date,
    registered_at,
    registered_by_employee_id,
    registered_by_user_id,
    checked_in_at,
    checked_in_by_employee_id,
    checked_in_by_user_id,
    chief_reason,
    notes,
    idempotency_key
  )
  VALUES (
    v_visit_num,
    p_patient_id,
    v_branch.id,
    v_reg.id,
    v_apt.id,
    v_dept.id,
    v_visit_type,
    v_visit_source,
    v_initial_status,
    v_branch_date,
    now(),
    v_emp_id,
    v_actor_id,
    now(),
    v_emp_id,
    v_actor_id,
    COALESCE(NULLIF(trim(COALESCE(p_chief_reason, '')), ''), v_apt.reason),
    NULLIF(trim(COALESCE(p_notes, '')), ''),
    v_idem
  )
  RETURNING * INTO v_created_visit;

  IF v_apt.id IS NOT NULL THEN
    UPDATE public.appointments
    SET
      appointment_status = 'checked_in',
      checked_in_at = v_created_visit.checked_in_at,
      visit_id = v_created_visit.id
    WHERE id = v_apt.id;

    INSERT INTO public.appointment_status_history (
      appointment_id, branch_id, previous_status, new_status, previous_start_at, new_start_at,
      reason, notes, changed_by_employee_id, changed_by_user_id
    )
    VALUES (
      v_apt.id, v_branch.id, v_apt.appointment_status, 'checked_in',
      v_apt.scheduled_start_at, v_apt.scheduled_start_at,
      'Patient checked in at reception',
      'Linked to visit ' || v_created_visit.visit_number,
      v_emp_id, v_actor_id
    );

    INSERT INTO public.audit_events (
      actor_user_id, action, entity_type, entity_id, branch_id, previous_value, new_value, context
    )
    VALUES (
      v_actor_id,
      'appointment.checked_in_to_visit',
      'appointment',
      v_apt.id::text,
      v_branch.id,
      jsonb_build_object('appointment_status', v_apt.appointment_status),
      jsonb_build_object(
        'appointment_status', 'checked_in',
        'visit_id', v_created_visit.id,
        'visit_number', v_created_visit.visit_number
      ),
      jsonb_build_object('source', 'rpc.check_in_patient', 'employee_id', v_emp_id)
    );
  END IF;

  -- Atomic Initial Queue Entry Creation (when requested and target department exists)
  IF COALESCE(p_create_queue_entry, true) AND v_dept.id IS NOT NULL THEN
    v_queue_seq := public.next_queue_sequence(v_branch.id, v_dept.id, v_branch_date);
    v_queue_num := public.format_queue_number(v_branch.code, v_dept.code, v_dept.queue_prefix, v_queue_seq);

    INSERT INTO public.queue_entries (
      queue_number,
      queue_sequence,
      branch_id,
      visit_id,
      patient_id,
      department_id,
      queue_date,
      priority,
      priority_reason,
      priority_changed_by_employee_id,
      priority_changed_at,
      queue_status,
      created_by_employee_id,
      created_by_user_id,
      notes
    )
    VALUES (
      v_queue_num,
      v_queue_seq,
      v_branch.id,
      v_created_visit.id,
      v_created_visit.patient_id,
      v_dept.id,
      v_branch_date,
      v_priority,
      CASE WHEN v_priority <> 'normal' THEN COALESCE(NULLIF(trim(COALESCE(p_repeat_visit_reason, p_notes, '')), ''), 'Assigned during check-in') ELSE NULL END,
      CASE WHEN v_priority <> 'normal' THEN v_emp_id ELSE NULL END,
      CASE WHEN v_priority <> 'normal' THEN now() ELSE NULL END,
      'waiting',
      v_emp_id,
      v_actor_id,
      NULLIF(trim(COALESCE(p_notes, '')), '')
    )
    RETURNING * INTO v_created_queue;

    INSERT INTO public.queue_status_history (
      queue_entry_id, branch_id, department_id, event_type, previous_status, new_status,
      new_priority, reason, notes, changed_by_employee_id, changed_by_user_id
    )
    VALUES (
      v_created_queue.id, v_branch.id, v_dept.id, 'created', NULL, 'waiting',
      v_created_queue.priority, v_created_queue.priority_reason,
      'Created automatically during check-in for visit ' || v_created_visit.visit_number,
      v_emp_id, v_actor_id
    );

    INSERT INTO public.audit_events (
      actor_user_id, action, entity_type, entity_id, branch_id, new_value, context
    )
    VALUES (
      v_actor_id,
      'queue_entry.created',
      'queue_entry',
      v_created_queue.id::text,
      v_branch.id,
      jsonb_build_object(
        'queue_number', v_created_queue.queue_number,
        'visit_id', v_created_visit.id,
        'department_id', v_dept.id,
        'priority', v_created_queue.priority,
        'queue_date', v_branch_date
      ),
      jsonb_build_object('source', 'rpc.check_in_patient', 'employee_id', v_emp_id)
    );
  END IF;

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, new_value, context
  )
  VALUES (
    v_actor_id,
    CASE WHEN v_apt.id IS NOT NULL THEN 'visit.checked_in' ELSE 'visit.walkin_checked_in' END,
    'visit',
    v_created_visit.id::text,
    v_branch.id,
    jsonb_build_object(
      'visit_number', v_created_visit.visit_number,
      'patient_id', v_created_visit.patient_id,
      'branch_registration_id', v_created_visit.branch_registration_id,
      'appointment_id', v_created_visit.appointment_id,
      'visit_source', v_created_visit.visit_source,
      'visit_status', v_created_visit.visit_status,
      'department_id', v_created_visit.department_id,
      'queue_entry_id', v_created_queue.id,
      'queue_number', v_created_queue.queue_number
    ),
    jsonb_build_object(
      'source', 'rpc.check_in_patient',
      'employee_id', v_emp_id,
      'repeat_same_day_override', p_allow_repeat_same_day_visit,
      'repeat_visit_reason', NULLIF(trim(COALESCE(p_repeat_visit_reason, '')), '')
    )
  );

  RETURN jsonb_build_object(
    'visitId', v_created_visit.id,
    'visitNumber', v_created_visit.visit_number,
    'patientId', v_created_visit.patient_id,
    'branchId', v_created_visit.branch_id,
    'branchRegistrationId', v_created_visit.branch_registration_id,
    'appointmentId', v_created_visit.appointment_id,
    'departmentId', v_created_visit.department_id,
    'visitSource', v_created_visit.visit_source,
    'visitStatus', v_created_visit.visit_status,
    'visitDate', v_created_visit.visit_date,
    'checkedInAt', v_created_visit.checked_in_at,
    'queueEntryId', v_created_queue.id,
    'queueNumber', v_created_queue.queue_number,
    'queuePriority', v_created_queue.priority,
    'queueStatus', v_created_queue.queue_status,
    'idempotentReplay', false
  );
END;
$$;

-- Keep closed/cancelled visits synchronized with any non-terminal queue entries
CREATE OR REPLACE FUNCTION public.update_visit_reception_status(
  p_visit_id uuid,
  p_new_status text,
  p_reason text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS public.visits
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_visit public.visits;
  v_actor_id uuid;
  v_emp_id uuid;
  v_status text := COALESCE(p_new_status, '');
  v_updated public.visits;
  v_qe record;
BEGIN
  SELECT * INTO v_visit FROM public.visits WHERE id = p_visit_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Visit record not found.' USING ERRCODE = 'P0002';
  END IF;

  v_actor_id := public.require_permission_actor('visits.check_in', v_visit.branch_id);
  SELECT id INTO v_emp_id FROM public.employees WHERE user_id = v_actor_id;

  IF v_status NOT IN ('checked_in', 'awaiting_next_step', 'closed', 'cancelled') THEN
    RAISE EXCEPTION 'Invalid reception visit status target: %.', v_status USING ERRCODE = '22023';
  END IF;

  IF v_visit.visit_status IN ('closed', 'completed', 'cancelled') THEN
    RAISE EXCEPTION 'Visits with status % cannot be transitioned by reception.', v_visit.visit_status
      USING ERRCODE = 'P0001';
  END IF;

  IF v_status = 'cancelled' AND char_length(trim(COALESCE(p_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'A cancellation reason (at least 3 characters) is required when cancelling a visit.'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.visits
  SET
    visit_status = v_status,
    checked_in_at = CASE WHEN v_status = 'checked_in' AND checked_in_at IS NULL THEN now() ELSE checked_in_at END,
    checked_in_by_employee_id = CASE WHEN v_status = 'checked_in' AND checked_in_by_employee_id IS NULL THEN v_emp_id ELSE checked_in_by_employee_id END,
    checked_in_by_user_id = CASE WHEN v_status = 'checked_in' AND checked_in_by_user_id IS NULL THEN v_actor_id ELSE checked_in_by_user_id END,
    cancellation_reason = CASE WHEN v_status = 'cancelled' THEN trim(p_reason) ELSE cancellation_reason END,
    closed_at = CASE WHEN v_status = 'closed' THEN now() ELSE closed_at END,
    notes = COALESCE(NULLIF(trim(COALESCE(p_notes, '')), ''), notes)
  WHERE id = p_visit_id
  RETURNING * INTO v_updated;

  IF v_status = 'closed' AND v_updated.appointment_id IS NOT NULL THEN
    UPDATE public.appointments
    SET appointment_status = 'completed',
        completed_at = COALESCE(completed_at, now())
    WHERE id = v_updated.appointment_id
      AND appointment_status = 'checked_in';
  END IF;

  -- Cancel open non-started queue entries if reception closes or cancels the visit
  IF v_status IN ('closed', 'cancelled') THEN
    FOR v_qe IN
      SELECT *
      FROM public.queue_entries
      WHERE visit_id = p_visit_id
        AND queue_status IN ('waiting', 'called', 'recalled', 'arrived', 'skipped')
      FOR UPDATE
    LOOP
      UPDATE public.queue_calls
      SET response_status = 'superseded'
      WHERE queue_entry_id = v_qe.id
        AND response_status = 'pending';

      UPDATE public.queue_entries
      SET queue_status = 'cancelled',
          cancelled_at = now(),
          status_reason = COALESCE(NULLIF(trim(COALESCE(p_reason, '')), ''), 'Visit ' || v_status || ' by reception')
      WHERE id = v_qe.id;

      INSERT INTO public.queue_status_history (
        queue_entry_id, branch_id, department_id, event_type, previous_status, new_status,
        reason, changed_by_employee_id, changed_by_user_id
      )
      VALUES (
        v_qe.id, v_qe.branch_id, v_qe.department_id, 'cancelled',
        v_qe.queue_status, 'cancelled',
        COALESCE(NULLIF(trim(COALESCE(p_reason, '')), ''), 'Visit ' || v_status || ' by reception'),
        v_emp_id, v_actor_id
      );
    END LOOP;
  END IF;

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, previous_value, new_value, context
  )
  VALUES (
    v_actor_id,
    'visit.status_updated',
    'visit',
    v_updated.id::text,
    v_updated.branch_id,
    jsonb_build_object('visit_status', v_visit.visit_status),
    jsonb_build_object('visit_status', v_updated.visit_status),
    jsonb_build_object(
      'source', 'rpc.update_visit_reception_status',
      'employee_id', v_emp_id,
      'reason', NULLIF(trim(COALESCE(p_reason, '')), '')
    )
  );

  RETURN v_updated;
END;
$$;

-- ----------------------------------------------------------------------------
-- 12. Privacy-Safe Waiting-Room Display Token & Zero-PII Payload RPCs
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.issue_queue_display_token(
  p_branch_id uuid,
  p_department_id uuid,
  p_label text DEFAULT NULL,
  p_expires_in_hours integer DEFAULT 24
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_emp_id uuid;
  v_branch public.branches;
  v_dept public.departments;
  v_hours integer := GREATEST(1, LEAST(COALESCE(p_expires_in_hours, 24), 720));
  v_raw_token text;
  v_token_hash text;
  v_channel_key text;
  v_created public.queue_display_tokens;
BEGIN
  v_actor_id := public.require_permission_actor('queues.display.manage', p_branch_id);
  SELECT id INTO v_emp_id FROM public.employees WHERE user_id = v_actor_id;

  SELECT * INTO v_branch FROM public.branches WHERE id = p_branch_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target branch is inactive or does not exist.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_dept
  FROM public.departments
  WHERE id = p_department_id
    AND branch_id = p_branch_id
    AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target department is inactive or does not belong to this branch.'
      USING ERRCODE = '22023';
  END IF;

  v_raw_token := encode(gen_random_bytes(24), 'hex');
  v_token_hash := encode(digest(v_raw_token, 'sha256'), 'hex');
  v_channel_key := encode(gen_random_bytes(16), 'hex');

  INSERT INTO public.queue_display_tokens (
    branch_id,
    department_id,
    token_hash,
    channel_key,
    label,
    is_active,
    expires_at,
    created_by_employee_id,
    created_by_user_id
  )
  VALUES (
    v_branch.id,
    v_dept.id,
    v_token_hash,
    v_channel_key,
    COALESCE(NULLIF(trim(COALESCE(p_label, '')), ''), v_dept.name || ' TV Screen'),
    true,
    now() + make_interval(hours => v_hours),
    v_emp_id,
    v_actor_id
  )
  RETURNING * INTO v_created;

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, new_value, context
  )
  VALUES (
    v_actor_id,
    'queue_display_token.issued',
    'queue_display_token',
    v_created.id::text,
    v_branch.id,
    jsonb_build_object(
      'department_id', v_dept.id,
      'label', v_created.label,
      'expires_at', v_created.expires_at
    ),
    jsonb_build_object('source', 'rpc.issue_queue_display_token', 'employee_id', v_emp_id)
  );

  RETURN jsonb_build_object(
    'tokenId', v_created.id,
    'branchId', v_branch.id,
    'branchCode', v_branch.code,
    'departmentId', v_dept.id,
    'departmentCode', v_dept.code,
    'label', v_created.label,
    'channelKey', v_created.channel_key,
    'expiresAt', v_created.expires_at,
    'rawToken', v_raw_token
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_queue_display_tokens(
  p_branch_id uuid,
  p_department_id uuid,
  p_token_id uuid DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_count integer;
BEGIN
  v_actor_id := public.require_permission_actor('queues.display.manage', p_branch_id);

  UPDATE public.queue_display_tokens
  SET is_active = false,
      revoked_at = now(),
      revoked_by_user_id = v_actor_id
  WHERE branch_id = p_branch_id
    AND department_id = p_department_id
    AND is_active = true
    AND (p_token_id IS NULL OR id = p_token_id);

  GET DIAGNOSTICS v_count = ROW_COUNT;

  IF v_count > 0 THEN
    INSERT INTO public.audit_events (
      actor_user_id, action, entity_type, entity_id, branch_id, new_value, context
    )
    VALUES (
      v_actor_id,
      'queue_display_token.revoked',
      'department',
      p_department_id::text,
      p_branch_id,
      jsonb_build_object('revoked_count', v_count, 'token_id', p_token_id),
      jsonb_build_object('source', 'rpc.revoke_queue_display_tokens')
    );
  END IF;

  RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_queue_display_tokens(
  p_branch_id uuid,
  p_department_id uuid DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  branch_id uuid,
  department_id uuid,
  label text,
  is_active boolean,
  expires_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.require_permission_actor('queues.display.manage', p_branch_id);

  RETURN QUERY
  SELECT
    t.id,
    t.branch_id,
    t.department_id,
    t.label,
    t.is_active,
    t.expires_at,
    t.last_used_at,
    t.created_at
  FROM public.queue_display_tokens t
  WHERE t.branch_id = p_branch_id
    AND (p_department_id IS NULL OR t.department_id = p_department_id)
    AND t.is_active = true
    AND t.expires_at > now()
  ORDER BY t.created_at DESC;
END;
$$;

-- Shared internal zero-PII display builder (never touches patient/visit personal fields!)
CREATE OR REPLACE FUNCTION public.build_anonymized_queue_display_payload(
  p_branch_id uuid,
  p_department_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_branch public.branches;
  v_dept public.departments;
  v_tz text;
  v_date date;
  v_items jsonb;
BEGIN
  SELECT * INTO v_branch FROM public.branches WHERE id = p_branch_id AND is_active = true;
  SELECT * INTO v_dept FROM public.departments WHERE id = p_department_id AND branch_id = p_branch_id AND is_active = true;
  IF v_branch.id IS NULL OR v_dept.id IS NULL THEN
    RAISE EXCEPTION 'Display target branch or department was not found.' USING ERRCODE = 'P0002';
  END IF;

  v_tz := COALESCE(NULLIF(trim(v_branch.timezone), ''), 'Africa/Addis_Ababa');
  v_date := (now() AT TIME ZONE v_tz)::date;

  -- Select ONLY non-PII queue number, status, priority bucket, and room destination
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'queueNumber', sub.queue_number,
        'queueStatus', sub.queue_status,
        'priority', sub.priority,
        'roomCode', sub.room_code,
        'roomName', sub.room_name,
        'calledAt', sub.called_at,
        'recalledAt', sub.recalled_at,
        'callCount', sub.call_count,
        'updatedAt', sub.updated_at
      )
      ORDER BY sub.sort_bucket ASC, sub.priority_weight DESC, sub.called_at DESC NULLS LAST, sub.queued_at ASC
    ),
    '[]'::jsonb
  )
  INTO v_items
  FROM (
    SELECT
      qe.queue_number,
      qe.queue_status,
      qe.priority,
      qe.priority_weight,
      qe.queued_at,
      qe.called_at,
      qe.recalled_at,
      qe.call_count,
      qe.updated_at,
      r.room_code,
      r.name AS room_name,
      CASE
        WHEN qe.queue_status IN ('called', 'recalled') THEN 0
        WHEN qe.queue_status IN ('arrived', 'in_service') THEN 1
        ELSE 2
      END AS sort_bucket
    FROM public.queue_entries qe
    LEFT JOIN public.rooms r ON r.id = qe.room_id
    WHERE qe.branch_id = v_branch.id
      AND qe.department_id = v_dept.id
      AND qe.queue_date = v_date
      AND qe.queue_status IN ('waiting', 'called', 'recalled', 'arrived', 'in_service')
    ORDER BY sort_bucket ASC, qe.priority_weight DESC, qe.queued_at ASC
    LIMIT 40
  ) sub;

  RETURN jsonb_build_object(
    'branchId', v_branch.id,
    'branchCode', v_branch.code,
    'branchName', v_branch.name,
    'branchTimezone', v_tz,
    'departmentId', v_dept.id,
    'departmentCode', v_dept.code,
    'departmentName', v_dept.name,
    'queueDate', v_date,
    'items', v_items,
    'refreshedAt', now()
  );
END;
$$;

REVOKE ALL ON FUNCTION public.build_anonymized_queue_display_payload(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_authenticated_queue_display(
  p_branch_code text,
  p_department_code text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_branch public.branches;
  v_dept public.departments;
BEGIN
  SELECT * INTO v_branch
  FROM public.branches
  WHERE upper(code) = upper(trim(COALESCE(p_branch_code, '')))
    AND is_active = true
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Clinic branch (%) not found.', p_branch_code USING ERRCODE = 'P0002';
  END IF;

  PERFORM public.require_permission_actor('queues.display.view', v_branch.id);

  SELECT * INTO v_dept
  FROM public.departments
  WHERE branch_id = v_branch.id
    AND upper(code) = upper(trim(COALESCE(p_department_code, '')))
    AND is_active = true
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Department (%) not found in branch %.', p_department_code, v_branch.code
      USING ERRCODE = 'P0002';
  END IF;

  RETURN public.build_anonymized_queue_display_payload(v_branch.id, v_dept.id);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_public_queue_display(
  p_branch_code text,
  p_department_code text,
  p_raw_token text,
  p_client_fingerprint_hash text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_branch public.branches;
  v_dept public.departments;
  v_token_hash text;
  v_token public.queue_display_tokens;
  v_payload jsonb;
BEGIN
  PERFORM public.enforce_public_rate_limit(
    'display:' || COALESCE(NULLIF(trim(COALESCE(p_client_fingerprint_hash, '')), ''), 'anon'),
    180,
    5
  );

  IF char_length(trim(COALESCE(p_raw_token, ''))) < 16 THEN
    RAISE EXCEPTION 'A valid waiting-room display token is required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_branch
  FROM public.branches
  WHERE upper(code) = upper(trim(COALESCE(p_branch_code, '')))
    AND is_active = true
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Waiting-room display target was not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_dept
  FROM public.departments
  WHERE branch_id = v_branch.id
    AND upper(code) = upper(trim(COALESCE(p_department_code, '')))
    AND is_active = true
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Waiting-room display department was not found.' USING ERRCODE = 'P0002';
  END IF;

  v_token_hash := encode(digest(trim(p_raw_token), 'sha256'), 'hex');

  SELECT * INTO v_token
  FROM public.queue_display_tokens
  WHERE branch_id = v_branch.id
    AND department_id = v_dept.id
    AND token_hash = v_token_hash
    AND is_active = true
    AND expires_at > now()
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Waiting-room display token is invalid or expired.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.queue_display_tokens
  SET last_used_at = now()
  WHERE id = v_token.id;

  v_payload := public.build_anonymized_queue_display_payload(v_branch.id, v_dept.id);
  RETURN v_payload || jsonb_build_object('realtimeTopic', 'queue-display-board-' || v_dept.id::text);
END;
$$;

-- ----------------------------------------------------------------------------
-- 13. Function Execution Grants & Supabase Realtime Publication
-- ----------------------------------------------------------------------------

REVOKE ALL ON FUNCTION public.set_employee_department_assignments(uuid, uuid, uuid[], uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_employee_department_assignments(uuid, uuid, uuid[], uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.list_authorized_queue_departments(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_authorized_queue_departments(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.create_queue_entry(uuid, uuid, uuid, text, uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_queue_entry(uuid, uuid, uuid, text, uuid, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.list_department_queue_entries(uuid, uuid, date, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_department_queue_entries(uuid, uuid, date, boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.call_queue_entry(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.call_queue_entry(uuid, uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.recall_queue_entry(uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.recall_queue_entry(uuid, uuid, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.acknowledge_queue_arrival(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.acknowledge_queue_arrival(uuid, uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.start_queue_service(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_queue_service(uuid, uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.complete_queue_service(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_queue_service(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.skip_queue_entry(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.skip_queue_entry(uuid, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.restore_queue_entry(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.restore_queue_entry(uuid, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.cancel_queue_entry(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_queue_entry(uuid, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.assign_queue_room(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_queue_room(uuid, uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.change_queue_priority(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.change_queue_priority(uuid, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.transfer_queue_entry(uuid, uuid, uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transfer_queue_entry(uuid, uuid, uuid, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.check_in_patient(uuid, uuid, uuid, uuid, uuid, text, text, text, text, boolean, text, text, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_in_patient(uuid, uuid, uuid, uuid, uuid, text, text, text, text, boolean, text, text, boolean, text) TO authenticated;

REVOKE ALL ON FUNCTION public.update_visit_reception_status(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_visit_reception_status(uuid, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.issue_queue_display_token(uuid, uuid, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.issue_queue_display_token(uuid, uuid, text, integer) TO authenticated;

REVOKE ALL ON FUNCTION public.revoke_queue_display_tokens(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_queue_display_tokens(uuid, uuid, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.list_queue_display_tokens(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_queue_display_tokens(uuid, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.get_authenticated_queue_display(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_authenticated_queue_display(text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.get_public_queue_display(text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_queue_display(text, text, text, text) TO anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.queue_entries;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.queue_calls;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;
