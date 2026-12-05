-- ============================================================================
-- Phase 3 (Step 6): Reception, Appointment Management & Transactional Check-In
-- Portable Standard PostgreSQL + Strict Multi-Branch RLS & Atomic Concurrency
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Extend Daily Branch Counters for Appointments & Add Sync Triggers
-- ----------------------------------------------------------------------------

ALTER TABLE public.daily_branch_counters
  DROP CONSTRAINT IF EXISTS daily_branch_counters_counter_type_check;

ALTER TABLE public.daily_branch_counters
  ADD CONSTRAINT daily_branch_counters_counter_type_check
  CHECK (counter_type IN ('registration_request', 'visit', 'appointment'));

-- ----------------------------------------------------------------------------
-- 2. Extend public.visits (Backward-Compatible with Step 5 Walk-In Visits)
-- ----------------------------------------------------------------------------

ALTER TABLE public.visits
  DROP CONSTRAINT IF EXISTS visits_visit_status_check;

ALTER TABLE public.visits
  ADD CONSTRAINT visits_visit_status_check
  CHECK (
    visit_status IN (
      'registered',
      'checked_in',
      'awaiting_next_step',
      'in_progress',
      'completed',
      'closed',
      'cancelled'
    )
  );

ALTER TABLE public.visits
  ADD COLUMN IF NOT EXISTS appointment_id uuid,
  ADD COLUMN IF NOT EXISTS department_id uuid,
  ADD COLUMN IF NOT EXISTS visit_source text NOT NULL DEFAULT 'walk_in',
  ADD COLUMN IF NOT EXISTS visit_date date,
  ADD COLUMN IF NOT EXISTS checked_in_at timestamptz,
  ADD COLUMN IF NOT EXISTS checked_in_by_employee_id uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS checked_in_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS chief_reason text,
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS cancellation_reason text,
  ADD COLUMN IF NOT EXISTS closed_at timestamptz;

ALTER TABLE public.visits
  DROP CONSTRAINT IF EXISTS chk_visits_source;

ALTER TABLE public.visits
  ADD CONSTRAINT chk_visits_source
  CHECK (visit_source IN ('appointment', 'walk_in'));

ALTER TABLE public.visits
  DROP CONSTRAINT IF EXISTS fk_visits_department_same_branch;

ALTER TABLE public.visits
  ADD CONSTRAINT fk_visits_department_same_branch
  FOREIGN KEY (department_id, branch_id)
  REFERENCES public.departments(id, branch_id)
  ON DELETE RESTRICT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_visits_appointment_id
  ON public.visits (appointment_id)
  WHERE appointment_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_visits_branch_idempotency
  ON public.visits (branch_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_visits_branch_date_status
  ON public.visits (branch_id, visit_date DESC, visit_status);

CREATE INDEX IF NOT EXISTS idx_visits_patient_branch_date_status
  ON public.visits (patient_id, branch_id, visit_date DESC, visit_status);

-- Ensure visit_date stays populated using the branch timezone (even for Step 5 inserts)
UPDATE public.visits v
SET visit_date = (v.registered_at AT TIME ZONE COALESCE(b.timezone, 'Africa/Addis_Ababa'))::date
FROM public.branches b
WHERE b.id = v.branch_id
  AND v.visit_date IS NULL;

CREATE OR REPLACE FUNCTION public.sync_visit_derived_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tz text;
BEGIN
  IF NEW.visit_date IS NULL THEN
    SELECT COALESCE(timezone, 'Africa/Addis_Ababa') INTO v_tz
    FROM public.branches
    WHERE id = NEW.branch_id;

    NEW.visit_date := (COALESCE(NEW.checked_in_at, NEW.registered_at, now()) AT TIME ZONE COALESCE(v_tz, 'Africa/Addis_Ababa'))::date;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_visits_sync_derived ON public.visits;
CREATE TRIGGER trg_visits_sync_derived
  BEFORE INSERT ON public.visits
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_visit_derived_fields();

-- ----------------------------------------------------------------------------
-- 3. Create public.appointments & public.appointment_status_history
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_number text NOT NULL UNIQUE,
  patient_id uuid NOT NULL
    REFERENCES public.patients(id) ON DELETE RESTRICT,
  branch_id uuid NOT NULL
    REFERENCES public.branches(id) ON DELETE RESTRICT,
  branch_registration_id uuid NOT NULL,
  department_id uuid NOT NULL,
  provider_employee_id uuid
    REFERENCES public.employees(id) ON DELETE RESTRICT,
  scheduled_date date NOT NULL,
  scheduled_start_time time NOT NULL,
  duration_minutes integer NOT NULL DEFAULT 30
    CHECK (duration_minutes BETWEEN 5 AND 480),
  branch_timezone text NOT NULL DEFAULT 'Africa/Addis_Ababa',
  scheduled_start_at timestamptz NOT NULL,
  scheduled_end_at timestamptz NOT NULL,
  appointment_status text NOT NULL DEFAULT 'scheduled'
    CHECK (
      appointment_status IN (
        'scheduled',
        'confirmed',
        'rescheduled',
        'cancelled',
        'no_show',
        'checked_in',
        'completed'
      )
    ),
  booking_source text NOT NULL DEFAULT 'reception'
    CHECK (booking_source IN ('reception', 'phone', 'online_followup', 'walk_in_converted', 'referral')),
  reason text NOT NULL,
  notes text,
  reschedule_count integer NOT NULL DEFAULT 0,
  confirmed_at timestamptz,
  cancelled_at timestamptz,
  cancellation_reason text,
  no_show_at timestamptz,
  checked_in_at timestamptz,
  completed_at timestamptz,
  visit_id uuid
    REFERENCES public.visits(id) ON DELETE RESTRICT,
  created_by_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  created_by_user_id uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_appointments_number_format
    CHECK (appointment_number ~ '^APT-[0-9]{8}-[0-9]{5,}-[A-Z0-9]{2,10}$'),
  CONSTRAINT chk_appointments_reason_nonempty
    CHECK (char_length(trim(reason)) >= 2),
  CONSTRAINT chk_appointments_time_order
    CHECK (scheduled_end_at > scheduled_start_at),
  CONSTRAINT uq_appointments_id_patient_branch
    UNIQUE (id, patient_id, branch_id),
  CONSTRAINT fk_appointments_same_patient_branch_reg
    FOREIGN KEY (branch_registration_id, patient_id, branch_id)
    REFERENCES public.patient_branch_registrations(id, patient_id, branch_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_appointments_department_same_branch
    FOREIGN KEY (department_id, branch_id)
    REFERENCES public.departments(id, branch_id)
    ON DELETE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_appointments_visit_id
  ON public.appointments (visit_id)
  WHERE visit_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_appointments_branch_date_status
  ON public.appointments (branch_id, scheduled_date, appointment_status, scheduled_start_at);

CREATE INDEX IF NOT EXISTS idx_appointments_patient_date
  ON public.appointments (patient_id, scheduled_start_at DESC);

CREATE INDEX IF NOT EXISTS idx_appointments_provider_window
  ON public.appointments (provider_employee_id, scheduled_start_at, scheduled_end_at)
  WHERE provider_employee_id IS NOT NULL
    AND appointment_status IN ('scheduled', 'confirmed', 'rescheduled', 'checked_in');

DROP TRIGGER IF EXISTS trg_appointments_updated_at ON public.appointments;
CREATE TRIGGER trg_appointments_updated_at
  BEFORE UPDATE ON public.appointments
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Attach composite appointment FK on visits guaranteeing appointment & visit share (patient_id, branch_id)
ALTER TABLE public.visits
  DROP CONSTRAINT IF EXISTS fk_visits_appointment_same_patient_branch;

ALTER TABLE public.visits
  ADD CONSTRAINT fk_visits_appointment_same_patient_branch
  FOREIGN KEY (appointment_id, patient_id, branch_id)
  REFERENCES public.appointments(id, patient_id, branch_id)
  ON DELETE RESTRICT;

-- Immutable appointment lifecycle & reschedule audit history table
CREATE TABLE IF NOT EXISTS public.appointment_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id uuid NOT NULL
    REFERENCES public.appointments(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL
    REFERENCES public.branches(id) ON DELETE RESTRICT,
  previous_status text,
  new_status text NOT NULL
    CHECK (
      new_status IN (
        'scheduled',
        'confirmed',
        'rescheduled',
        'cancelled',
        'no_show',
        'checked_in',
        'completed'
      )
    ),
  previous_start_at timestamptz,
  new_start_at timestamptz,
  reason text,
  notes text,
  changed_by_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  changed_by_user_id uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_apt_history_appointment
  ON public.appointment_status_history (appointment_id, changed_at DESC);

CREATE INDEX IF NOT EXISTS idx_apt_history_branch
  ON public.appointment_status_history (branch_id, changed_at DESC);

-- ----------------------------------------------------------------------------
-- 4. New Granular Step 6 Permissions & Least-Privilege Role Assignments
-- ----------------------------------------------------------------------------

INSERT INTO public.permissions (code, module, name, description, is_active)
VALUES
  ('reception.dashboard.view', 'reception', 'View reception dashboard', 'View branch reception operational overview and daily check-in activity.', true),
  ('appointments.view', 'appointments', 'View appointments', 'View appointments and schedules within authorized branches.', true),
  ('appointments.create', 'appointments', 'Create appointments', 'Book patient appointments within authorized branches.', true),
  ('appointments.update', 'appointments', 'Update appointments', 'Confirm appointments, record no-shows, and update appointment notes.', true),
  ('appointments.reschedule', 'appointments', 'Reschedule appointments', 'Reschedule eligible appointments to new date/time slots.', true),
  ('appointments.cancel', 'appointments', 'Cancel appointments', 'Cancel appointments with an audited reason.', true),
  ('visits.check_in', 'visits', 'Check in patients', 'Execute transactional patient arrival check-in for appointments or walk-ins.', true)
ON CONFLICT ((lower(code))) DO UPDATE
  SET module = EXCLUDED.module,
      name = EXCLUDED.name,
      description = EXCLUDED.description;

WITH matrix(role_code, perm_code) AS (
  VALUES
    -- Central Super Administrator
    ('CENTRAL_SUPER_ADMIN', 'reception.dashboard.view'),
    ('CENTRAL_SUPER_ADMIN', 'appointments.view'),
    ('CENTRAL_SUPER_ADMIN', 'appointments.create'),
    ('CENTRAL_SUPER_ADMIN', 'appointments.update'),
    ('CENTRAL_SUPER_ADMIN', 'appointments.reschedule'),
    ('CENTRAL_SUPER_ADMIN', 'appointments.cancel'),
    ('CENTRAL_SUPER_ADMIN', 'visits.check_in'),

    -- Branch Manager
    ('BRANCH_MANAGER', 'reception.dashboard.view'),
    ('BRANCH_MANAGER', 'appointments.view'),
    ('BRANCH_MANAGER', 'appointments.create'),
    ('BRANCH_MANAGER', 'appointments.update'),
    ('BRANCH_MANAGER', 'appointments.reschedule'),
    ('BRANCH_MANAGER', 'appointments.cancel'),
    ('BRANCH_MANAGER', 'visits.check_in'),

    -- Receptionist
    ('RECEPTIONIST', 'reception.dashboard.view'),
    ('RECEPTIONIST', 'appointments.view'),
    ('RECEPTIONIST', 'appointments.create'),
    ('RECEPTIONIST', 'appointments.update'),
    ('RECEPTIONIST', 'appointments.reschedule'),
    ('RECEPTIONIST', 'appointments.cancel'),
    ('RECEPTIONIST', 'visits.check_in'),

    -- Records / Reporting Officer (read-only appointments)
    ('RECORDS_REPORTING_OFFICER', 'appointments.view'),

    -- Auditor (strict read-only cross-branch compliance visibility)
    ('AUDITOR', 'reception.dashboard.view'),
    ('AUDITOR', 'appointments.view')
)
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM matrix m
JOIN public.roles r ON upper(r.code) = m.role_code
JOIN public.permissions p ON lower(p.code) = m.perm_code
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- Extend has_branch_access for global read-only compliance roles inspecting appointments/reception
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
            'reception.dashboard.view'
          )
      )
    );
$$;

-- ----------------------------------------------------------------------------
-- 5. Enable RLS & Lock Direct Mutations on Step 6 Tables
-- ----------------------------------------------------------------------------

ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointment_status_history ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.appointments FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.appointment_status_history FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.appointments TO authenticated;
GRANT SELECT ON public.appointment_status_history TO authenticated;

DROP POLICY IF EXISTS appointments_select_authorized ON public.appointments;
CREATE POLICY appointments_select_authorized
  ON public.appointments
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_user()
    AND public.has_branch_access(branch_id)
    AND public.has_permission('appointments.view', branch_id)
  );

DROP POLICY IF EXISTS appointment_status_history_select_authorized ON public.appointment_status_history;
CREATE POLICY appointment_status_history_select_authorized
  ON public.appointment_status_history
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_user()
    AND public.has_branch_access(branch_id)
    AND public.has_permission('appointments.view', branch_id)
  );

-- ----------------------------------------------------------------------------
-- 6. Scoped Provider Directory Helper (No Broad HR Exposure)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.list_branch_appointment_providers(
  p_branch_id uuid
)
RETURNS TABLE (
  employee_id uuid,
  full_name text,
  job_title text,
  role_codes text[]
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
BEGIN
  v_actor_id := public.require_permission_actor('appointments.view', p_branch_id);

  RETURN QUERY
  SELECT
    e.id,
    e.full_name,
    e.job_title,
    array_agg(DISTINCT upper(r.code) ORDER BY upper(r.code)) AS role_codes
  FROM public.employees e
  JOIN public.employee_branch_assignments eba
    ON eba.employee_id = e.id
   AND eba.branch_id = p_branch_id
   AND eba.is_active = true
  JOIN public.user_roles ur
    ON ur.employee_id = e.id
   AND ur.branch_id = p_branch_id
   AND ur.is_active = true
  JOIN public.roles r
    ON r.id = ur.role_id
   AND r.is_active = true
  WHERE e.is_active = true
    AND upper(r.code) IN ('DENTIST', 'TRIAGE_STAFF', 'TREATMENT_STAFF')
  GROUP BY e.id, e.full_name, e.job_title
  ORDER BY e.full_name ASC;
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. Appointment Management Transactional RPCs
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_appointment(
  p_branch_id uuid,
  p_patient_id uuid,
  p_department_id uuid,
  p_scheduled_date date,
  p_scheduled_start_time time,
  p_duration_minutes integer DEFAULT 30,
  p_provider_employee_id uuid DEFAULT NULL,
  p_reason text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_booking_source text DEFAULT 'reception'
)
RETURNS public.appointments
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
  v_dept public.departments;
  v_tz text;
  v_start_at timestamptz;
  v_end_at timestamptz;
  v_branch_today date;
  v_seq bigint;
  v_apt_number text;
  v_conflict_count integer := 0;
  v_created public.appointments;
BEGIN
  v_actor_id := public.require_permission_actor('appointments.create', p_branch_id);
  SELECT id INTO v_emp_id FROM public.employees WHERE user_id = v_actor_id;

  SELECT b.* INTO v_branch
  FROM public.branches b
  JOIN public.organizations o ON o.id = b.organization_id
  WHERE b.id = p_branch_id
    AND b.is_active = true
    AND o.is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target clinic branch is inactive or does not exist.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_patient FROM public.patients WHERE id = p_patient_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Patient record does not exist or is inactive.' USING ERRCODE = 'P0002';
  END IF;

  -- Require active branch registration before booking at that branch
  SELECT * INTO v_reg
  FROM public.patient_branch_registrations
  WHERE patient_id = p_patient_id
    AND branch_id = p_branch_id
    AND registration_status = 'active'
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Patient does not have an active branch registration at % (%). Register or link the patient to this branch first.',
      v_branch.name, v_branch.code
      USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_dept
  FROM public.departments
  WHERE id = p_department_id
    AND branch_id = p_branch_id
    AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Selected department is inactive or does not belong to this branch.'
      USING ERRCODE = '22023';
  END IF;

  IF p_duration_minutes IS NULL OR p_duration_minutes < 5 OR p_duration_minutes > 480 THEN
    RAISE EXCEPTION 'Appointment duration must be between 5 and 480 minutes.'
      USING ERRCODE = '22023';
  END IF;

  IF char_length(trim(COALESCE(p_reason, ''))) < 2 THEN
    RAISE EXCEPTION 'Appointment reason must be at least 2 characters.'
      USING ERRCODE = '22023';
  END IF;

  IF COALESCE(p_booking_source, 'reception') NOT IN (
    'reception', 'phone', 'online_followup', 'walk_in_converted', 'referral'
  ) THEN
    RAISE EXCEPTION 'Invalid booking source.' USING ERRCODE = '22023';
  END IF;

  IF p_provider_employee_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.employees e
      JOIN public.employee_branch_assignments eba
        ON eba.employee_id = e.id
       AND eba.branch_id = p_branch_id
       AND eba.is_active = true
      WHERE e.id = p_provider_employee_id
        AND e.is_active = true
    ) THEN
      RAISE EXCEPTION 'Selected provider is inactive or not assigned to this branch.'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  v_tz := COALESCE(NULLIF(trim(v_branch.timezone), ''), 'Africa/Addis_Ababa');
  v_start_at := (p_scheduled_date + p_scheduled_start_time) AT TIME ZONE v_tz;
  v_end_at := v_start_at + make_interval(mins => p_duration_minutes);
  v_branch_today := (now() AT TIME ZONE v_tz)::date;

  IF p_scheduled_date < v_branch_today THEN
    RAISE EXCEPTION 'Appointments cannot be scheduled for past dates.'
      USING ERRCODE = '22023';
  END IF;

  -- Serialize concurrent overlap checks deterministically using transaction-scoped advisory locks
  PERFORM pg_advisory_xact_lock(hashtext('apt:patient:' || p_patient_id::text || ':' || p_branch_id::text));
  IF p_provider_employee_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('apt:provider:' || p_provider_employee_id::text));
  END IF;

  -- Patient overlapping booking check within same branch
  SELECT count(*) INTO v_conflict_count
  FROM public.appointments a
  WHERE a.patient_id = p_patient_id
    AND a.branch_id = p_branch_id
    AND a.appointment_status IN ('scheduled', 'confirmed', 'rescheduled', 'checked_in')
    AND tstzrange(a.scheduled_start_at, a.scheduled_end_at, '[)')
        && tstzrange(v_start_at, v_end_at, '[)');
  IF v_conflict_count > 0 THEN
    RAISE EXCEPTION 'Patient already has an overlapping active appointment at this branch during that time.'
      USING ERRCODE = 'P0001';
  END IF;

  -- Provider overlapping booking check (when specific provider selected)
  IF p_provider_employee_id IS NOT NULL THEN
    SELECT count(*) INTO v_conflict_count
    FROM public.appointments a
    WHERE a.provider_employee_id = p_provider_employee_id
      AND a.branch_id = p_branch_id
      AND a.appointment_status IN ('scheduled', 'confirmed', 'rescheduled', 'checked_in')
      AND tstzrange(a.scheduled_start_at, a.scheduled_end_at, '[)')
          && tstzrange(v_start_at, v_end_at, '[)');
    IF v_conflict_count > 0 THEN
      RAISE EXCEPTION 'Selected provider already has an overlapping active appointment during that time slot.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  v_seq := public.next_branch_daily_counter('appointment', v_branch.id, p_scheduled_date);
  v_apt_number := 'APT-' || to_char(p_scheduled_date, 'YYYYMMDD') || '-' || lpad(v_seq::text, 5, '0') || '-' || v_branch.code;

  INSERT INTO public.appointments (
    appointment_number,
    patient_id,
    branch_id,
    branch_registration_id,
    department_id,
    provider_employee_id,
    scheduled_date,
    scheduled_start_time,
    duration_minutes,
    branch_timezone,
    scheduled_start_at,
    scheduled_end_at,
    appointment_status,
    booking_source,
    reason,
    notes,
    created_by_employee_id,
    created_by_user_id
  )
  VALUES (
    v_apt_number,
    p_patient_id,
    v_branch.id,
    v_reg.id,
    v_dept.id,
    p_provider_employee_id,
    p_scheduled_date,
    p_scheduled_start_time,
    p_duration_minutes,
    v_tz,
    v_start_at,
    v_end_at,
    'scheduled',
    COALESCE(p_booking_source, 'reception'),
    trim(p_reason),
    NULLIF(trim(COALESCE(p_notes, '')), ''),
    v_emp_id,
    v_actor_id
  )
  RETURNING * INTO v_created;

  INSERT INTO public.appointment_status_history (
    appointment_id, branch_id, previous_status, new_status, new_start_at, reason, notes, changed_by_employee_id, changed_by_user_id
  )
  VALUES (
    v_created.id, v_branch.id, NULL, 'scheduled', v_start_at, trim(p_reason), v_created.notes, v_emp_id, v_actor_id
  );

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, new_value, context
  )
  VALUES (
    v_actor_id,
    'appointment.created',
    'appointment',
    v_created.id::text,
    v_branch.id,
    jsonb_build_object(
      'appointment_number', v_created.appointment_number,
      'patient_id', v_created.patient_id,
      'branch_registration_id', v_created.branch_registration_id,
      'department_id', v_created.department_id,
      'provider_employee_id', v_created.provider_employee_id,
      'scheduled_date', v_created.scheduled_date,
      'scheduled_start_at', v_created.scheduled_start_at,
      'appointment_status', v_created.appointment_status
    ),
    jsonb_build_object('source', 'rpc.create_appointment', 'employee_id', v_emp_id)
  );

  RETURN v_created;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_appointment_status(
  p_appointment_id uuid,
  p_new_status text,
  p_reason text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS public.appointments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_apt public.appointments;
  v_actor_id uuid;
  v_emp_id uuid;
  v_status text := COALESCE(p_new_status, '');
  v_updated public.appointments;
  v_audit_action text;
BEGIN
  SELECT * INTO v_apt FROM public.appointments WHERE id = p_appointment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Appointment not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_status = 'cancelled' THEN
    v_actor_id := public.require_permission_actor('appointments.cancel', v_apt.branch_id);
  ELSIF v_status IN ('confirmed', 'no_show', 'completed') THEN
    v_actor_id := public.require_permission_actor('appointments.update', v_apt.branch_id);
  ELSE
    RAISE EXCEPTION 'Unsupported target status (%). Use reschedule_appointment or check_in_patient.', v_status
      USING ERRCODE = '22023';
  END IF;

  SELECT id INTO v_emp_id FROM public.employees WHERE user_id = v_actor_id;

  IF v_apt.appointment_status IN ('cancelled', 'completed') THEN
    RAISE EXCEPTION 'Appointments with status % cannot be transitioned.', v_apt.appointment_status
      USING ERRCODE = 'P0001';
  END IF;

  IF v_status = 'confirmed' THEN
    IF v_apt.appointment_status = 'no_show' THEN
      IF char_length(trim(COALESCE(p_reason, ''))) < 3 THEN
        RAISE EXCEPTION 'A documented status-correction reason (at least 3 characters) is required to reinstate a no-show appointment.'
          USING ERRCODE = '22023';
      END IF;
    ELSIF v_apt.appointment_status NOT IN ('scheduled', 'rescheduled') THEN
      RAISE EXCEPTION 'Only scheduled, rescheduled, or explicitly corrected no-show appointments can be confirmed (current: %).', v_apt.appointment_status
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF v_status = 'no_show' AND v_apt.appointment_status NOT IN ('scheduled', 'confirmed', 'rescheduled') THEN
    RAISE EXCEPTION 'Cannot mark % appointment as no-show.', v_apt.appointment_status
      USING ERRCODE = 'P0001';
  END IF;

  IF v_status = 'cancelled' AND char_length(trim(COALESCE(p_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'A cancellation reason (at least 3 characters) is required.'
      USING ERRCODE = '22023';
  END IF;

  IF v_status = 'cancelled' AND v_apt.visit_id IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot cancel an appointment that has already been checked into a visit.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_status = 'completed' AND v_apt.appointment_status <> 'checked_in' THEN
    RAISE EXCEPTION 'Only checked-in appointments can be marked completed.'
      USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.appointments
  SET
    appointment_status = v_status,
    notes = COALESCE(NULLIF(trim(COALESCE(p_notes, '')), ''), notes),
    confirmed_at = CASE WHEN v_status = 'confirmed' THEN now() ELSE confirmed_at END,
    no_show_at = CASE WHEN v_status = 'no_show' THEN now() ELSE no_show_at END,
    cancelled_at = CASE WHEN v_status = 'cancelled' THEN now() ELSE cancelled_at END,
    cancellation_reason = CASE WHEN v_status = 'cancelled' THEN trim(p_reason) ELSE cancellation_reason END,
    completed_at = CASE WHEN v_status = 'completed' THEN now() ELSE completed_at END
  WHERE id = p_appointment_id
  RETURNING * INTO v_updated;

  INSERT INTO public.appointment_status_history (
    appointment_id, branch_id, previous_status, new_status, previous_start_at, new_start_at,
    reason, notes, changed_by_employee_id, changed_by_user_id
  )
  VALUES (
    v_updated.id, v_updated.branch_id, v_apt.appointment_status, v_updated.appointment_status,
    v_apt.scheduled_start_at, v_updated.scheduled_start_at,
    NULLIF(trim(COALESCE(p_reason, '')), ''), NULLIF(trim(COALESCE(p_notes, '')), ''),
    v_emp_id, v_actor_id
  );

  v_audit_action := CASE
    WHEN v_status = 'cancelled' THEN 'appointment.cancelled'
    WHEN v_status = 'no_show' THEN 'appointment.no_show'
    WHEN v_status = 'confirmed' THEN 'appointment.confirmed'
    ELSE 'appointment.updated'
  END;

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, previous_value, new_value, context
  )
  VALUES (
    v_actor_id,
    v_audit_action,
    'appointment',
    v_updated.id::text,
    v_updated.branch_id,
    jsonb_build_object('appointment_status', v_apt.appointment_status),
    jsonb_build_object('appointment_status', v_updated.appointment_status),
    jsonb_build_object(
      'source', 'rpc.update_appointment_status',
      'employee_id', v_emp_id,
      'reason', NULLIF(trim(COALESCE(p_reason, '')), '')
    )
  );

  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.reschedule_appointment(
  p_appointment_id uuid,
  p_new_date date,
  p_new_start_time time,
  p_duration_minutes integer DEFAULT NULL,
  p_new_department_id uuid DEFAULT NULL,
  p_new_provider_employee_id uuid DEFAULT NULL,
  p_reason text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS public.appointments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_apt public.appointments;
  v_actor_id uuid;
  v_emp_id uuid;
  v_branch public.branches;
  v_tz text;
  v_dept_id uuid;
  v_provider_id uuid;
  v_duration integer;
  v_new_start_at timestamptz;
  v_new_end_at timestamptz;
  v_branch_today date;
  v_conflict_count integer := 0;
  v_updated public.appointments;
BEGIN
  SELECT * INTO v_apt FROM public.appointments WHERE id = p_appointment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Appointment not found.' USING ERRCODE = 'P0002';
  END IF;

  v_actor_id := public.require_permission_actor('appointments.reschedule', v_apt.branch_id);
  SELECT id INTO v_emp_id FROM public.employees WHERE user_id = v_actor_id;

  IF v_apt.appointment_status IN ('checked_in', 'completed', 'cancelled') THEN
    RAISE EXCEPTION 'Appointments with status % cannot be rescheduled.', v_apt.appointment_status
      USING ERRCODE = 'P0001';
  END IF;

  IF char_length(trim(COALESCE(p_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'A rescheduling reason (at least 3 characters) is required.'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_branch FROM public.branches WHERE id = v_apt.branch_id;
  v_tz := COALESCE(NULLIF(trim(v_branch.timezone), ''), v_apt.branch_timezone, 'Africa/Addis_Ababa');
  v_dept_id := COALESCE(p_new_department_id, v_apt.department_id);
  v_provider_id := COALESCE(p_new_provider_employee_id, v_apt.provider_employee_id);
  v_duration := COALESCE(p_duration_minutes, v_apt.duration_minutes);

  IF v_duration < 5 OR v_duration > 480 THEN
    RAISE EXCEPTION 'Appointment duration must be between 5 and 480 minutes.' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.departments
    WHERE id = v_dept_id AND branch_id = v_apt.branch_id AND is_active = true
  ) THEN
    RAISE EXCEPTION 'Department is inactive or does not belong to this branch.' USING ERRCODE = '22023';
  END IF;

  IF v_provider_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.employees e
      JOIN public.employee_branch_assignments eba
        ON eba.employee_id = e.id
       AND eba.branch_id = v_apt.branch_id
       AND eba.is_active = true
      WHERE e.id = v_provider_id
        AND e.is_active = true
    ) THEN
      RAISE EXCEPTION 'Selected provider is inactive or not assigned to this branch.' USING ERRCODE = '22023';
    END IF;
  END IF;

  v_new_start_at := (p_new_date + p_new_start_time) AT TIME ZONE v_tz;
  v_new_end_at := v_new_start_at + make_interval(mins => v_duration);
  v_branch_today := (now() AT TIME ZONE v_tz)::date;

  IF p_new_date < v_branch_today THEN
    RAISE EXCEPTION 'Appointments cannot be rescheduled into the past.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('apt:patient:' || v_apt.patient_id::text || ':' || v_apt.branch_id::text));
  IF v_provider_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('apt:provider:' || v_provider_id::text));
  END IF;

  SELECT count(*) INTO v_conflict_count
  FROM public.appointments a
  WHERE a.id <> v_apt.id
    AND a.patient_id = v_apt.patient_id
    AND a.branch_id = v_apt.branch_id
    AND a.appointment_status IN ('scheduled', 'confirmed', 'rescheduled', 'checked_in')
    AND tstzrange(a.scheduled_start_at, a.scheduled_end_at, '[)')
        && tstzrange(v_new_start_at, v_new_end_at, '[)');
  IF v_conflict_count > 0 THEN
    RAISE EXCEPTION 'Patient already has an overlapping appointment at this branch during that time.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_provider_id IS NOT NULL THEN
    SELECT count(*) INTO v_conflict_count
    FROM public.appointments a
    WHERE a.id <> v_apt.id
      AND a.provider_employee_id = v_provider_id
      AND a.branch_id = v_apt.branch_id
      AND a.appointment_status IN ('scheduled', 'confirmed', 'rescheduled', 'checked_in')
      AND tstzrange(a.scheduled_start_at, a.scheduled_end_at, '[)')
          && tstzrange(v_new_start_at, v_new_end_at, '[)');
    IF v_conflict_count > 0 THEN
      RAISE EXCEPTION 'Selected provider already has an overlapping appointment during that time slot.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  UPDATE public.appointments
  SET
    department_id = v_dept_id,
    provider_employee_id = v_provider_id,
    scheduled_date = p_new_date,
    scheduled_start_time = p_new_start_time,
    duration_minutes = v_duration,
    branch_timezone = v_tz,
    scheduled_start_at = v_new_start_at,
    scheduled_end_at = v_new_end_at,
    appointment_status = 'rescheduled',
    reschedule_count = v_apt.reschedule_count + 1,
    notes = COALESCE(NULLIF(trim(COALESCE(p_notes, '')), ''), notes)
  WHERE id = v_apt.id
  RETURNING * INTO v_updated;

  INSERT INTO public.appointment_status_history (
    appointment_id, branch_id, previous_status, new_status, previous_start_at, new_start_at,
    reason, notes, changed_by_employee_id, changed_by_user_id
  )
  VALUES (
    v_updated.id, v_updated.branch_id, v_apt.appointment_status, 'rescheduled',
    v_apt.scheduled_start_at, v_updated.scheduled_start_at,
    trim(p_reason), NULLIF(trim(COALESCE(p_notes, '')), ''),
    v_emp_id, v_actor_id
  );

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, previous_value, new_value, context
  )
  VALUES (
    v_actor_id,
    'appointment.rescheduled',
    'appointment',
    v_updated.id::text,
    v_updated.branch_id,
    jsonb_build_object(
      'appointment_status', v_apt.appointment_status,
      'scheduled_start_at', v_apt.scheduled_start_at
    ),
    jsonb_build_object(
      'appointment_status', 'rescheduled',
      'scheduled_start_at', v_updated.scheduled_start_at,
      'reschedule_count', v_updated.reschedule_count
    ),
    jsonb_build_object('source', 'rpc.reschedule_appointment', 'employee_id', v_emp_id, 'reason', trim(p_reason))
  );

  RETURN v_updated;
END;
$$;

-- ----------------------------------------------------------------------------
-- 8. Transactional Check-In & Reception Visit Lifecycle RPCs
-- ----------------------------------------------------------------------------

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
  p_idempotency_key text DEFAULT NULL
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
  v_open_same_day public.visits;
  v_visit_seq bigint;
  v_visit_num text;
  v_visit_source text;
  v_visit_type text;
  v_initial_status text := COALESCE(p_initial_visit_status, 'checked_in');
  v_created_visit public.visits;
BEGIN
  v_actor_id := public.require_permission_actor('visits.check_in', p_branch_id);
  SELECT id INTO v_emp_id FROM public.employees WHERE user_id = v_actor_id;

  IF v_initial_status NOT IN ('checked_in', 'awaiting_next_step') THEN
    RAISE EXCEPTION 'Initial check-in status must be checked_in or awaiting_next_step.'
      USING ERRCODE = '22023';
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

  -- Idempotent replay protection before acquiring new visit numbers
  IF v_idem IS NOT NULL THEN
    SELECT * INTO v_existing_visit
    FROM public.visits
    WHERE branch_id = p_branch_id
      AND idempotency_key = v_idem;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'visitId', v_existing_visit.id,
        'visitNumber', v_existing_visit.visit_number,
        'patientId', v_existing_visit.patient_id,
        'branchId', v_existing_visit.branch_id,
        'branchRegistrationId', v_existing_visit.branch_registration_id,
        'appointmentId', v_existing_visit.appointment_id,
        'visitSource', v_existing_visit.visit_source,
        'visitStatus', v_existing_visit.visit_status,
        'visitDate', v_existing_visit.visit_date,
        'checkedInAt', v_existing_visit.checked_in_at,
        'idempotentReplay', true
      );
    END IF;
  END IF;

  SELECT * INTO v_patient FROM public.patients WHERE id = p_patient_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Patient record does not exist or is inactive.' USING ERRCODE = 'P0002';
  END IF;

  -- Lock patient-branch pair to serialize concurrent check-ins cleanly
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

  -- Validate initial target department within the same branch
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

  -- Accidental duplicate same-day open check-in protection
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
      'department_id', v_created_visit.department_id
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
    'idempotentReplay', false
  );
END;
$$;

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

  -- If closed from checked_in and linked to an appointment, mark appointment completed
  IF v_status = 'closed' AND v_updated.appointment_id IS NOT NULL THEN
    UPDATE public.appointments
    SET appointment_status = 'completed',
        completed_at = COALESCE(completed_at, now())
    WHERE id = v_updated.appointment_id
      AND appointment_status = 'checked_in';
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

-- Helper returning branch-local date and summary counts for Reception Dashboard
CREATE OR REPLACE FUNCTION public.get_reception_branch_summary(
  p_branch_id uuid,
  p_date date DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_branch public.branches;
  v_target_date date;
  v_expected_appointments integer := 0;
  v_confirmed_appointments integer := 0;
  v_cancelled_appointments integer := 0;
  v_noshow_appointments integer := 0;
  v_checked_in_visits integer := 0;
  v_awaiting_next_step integer := 0;
  v_walkin_visits integer := 0;
  v_pending_online_requests integer := 0;
BEGIN
  v_actor_id := public.require_permission_actor('reception.dashboard.view', p_branch_id);

  SELECT * INTO v_branch FROM public.branches WHERE id = p_branch_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Branch not found.' USING ERRCODE = 'P0002';
  END IF;

  v_target_date := COALESCE(
    p_date,
    (now() AT TIME ZONE COALESCE(NULLIF(trim(v_branch.timezone), ''), 'Africa/Addis_Ababa'))::date
  );

  SELECT
    count(*) FILTER (WHERE appointment_status IN ('scheduled', 'confirmed', 'rescheduled')),
    count(*) FILTER (WHERE appointment_status = 'confirmed'),
    count(*) FILTER (WHERE appointment_status = 'cancelled'),
    count(*) FILTER (WHERE appointment_status = 'no_show')
  INTO
    v_expected_appointments,
    v_confirmed_appointments,
    v_cancelled_appointments,
    v_noshow_appointments
  FROM public.appointments
  WHERE branch_id = p_branch_id
    AND scheduled_date = v_target_date;

  SELECT
    count(*) FILTER (WHERE visit_status IN ('checked_in', 'awaiting_next_step', 'in_progress')),
    count(*) FILTER (WHERE visit_status = 'awaiting_next_step'),
    count(*) FILTER (WHERE visit_source = 'walk_in' AND visit_status <> 'cancelled')
  INTO
    v_checked_in_visits,
    v_awaiting_next_step,
    v_walkin_visits
  FROM public.visits
  WHERE branch_id = p_branch_id
    AND visit_date = v_target_date;

  SELECT count(*) INTO v_pending_online_requests
  FROM public.registration_requests
  WHERE branch_id = p_branch_id
    AND request_status IN ('submitted', 'under_review', 'awaiting_patient_information', 'duplicate_suspected');

  RETURN jsonb_build_object(
    'branchId', v_branch.id,
    'branchCode', v_branch.code,
    'branchName', v_branch.name,
    'branchTimezone', COALESCE(v_branch.timezone, 'Africa/Addis_Ababa'),
    'targetDate', v_target_date,
    'expectedAppointmentsCount', v_expected_appointments,
    'confirmedAppointmentsCount', v_confirmed_appointments,
    'cancelledAppointmentsCount', v_cancelled_appointments,
    'noShowAppointmentsCount', v_noshow_appointments,
    'checkedInVisitsCount', v_checked_in_visits,
    'awaitingNextStepCount', v_awaiting_next_step,
    'walkInVisitsCount', v_walkin_visits,
    'pendingOnlineRequestsCount', v_pending_online_requests
  );
END;
$$;

REVOKE ALL ON FUNCTION public.list_branch_appointment_providers(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_branch_appointment_providers(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.create_appointment(uuid, uuid, uuid, date, time, integer, uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_appointment(uuid, uuid, uuid, date, time, integer, uuid, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.update_appointment_status(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_appointment_status(uuid, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.reschedule_appointment(uuid, date, time, integer, uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reschedule_appointment(uuid, date, time, integer, uuid, uuid, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.check_in_patient(uuid, uuid, uuid, uuid, uuid, text, text, text, text, boolean, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_in_patient(uuid, uuid, uuid, uuid, uuid, text, text, text, text, boolean, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.update_visit_reception_status(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_visit_reception_status(uuid, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.get_reception_branch_summary(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_reception_branch_summary(uuid, date) TO authenticated;

-- ----------------------------------------------------------------------------
-- 9. Publish Tables for Supabase Realtime Reception Sync (DB remains authoritative)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.appointments;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.visits;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.registration_requests;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;
