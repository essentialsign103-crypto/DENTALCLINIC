-- ============================================================================
-- Phase 3 (Step 9): Digital Patient Journey, Configurable Non-Linear Workflows,
-- Digital Department Orders, Return Referrals, Triage Intake & Realtime Sync
-- Portable standard PostgreSQL (Supabase + PostgreSQL 17)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Granular Step 9 Permissions (11 New Permissions; 71 Total)
-- ----------------------------------------------------------------------------

INSERT INTO public.permissions (code, module, name, description, is_active)
VALUES
  ('workflows.view', 'workflows', 'View workflow definitions', 'View configurable clinic workflow definitions and allowed department transitions', true),
  ('workflows.manage', 'workflows', 'Manage workflow transitions', 'Create, update, and toggle configurable clinic workflow transitions', true),
  ('journeys.view', 'journeys', 'View patient journeys', 'View active and historical patient journeys and step timelines within authorized scope', true),
  ('journeys.manage', 'journeys', 'Manage patient journeys', 'Manage patient journey progression, completion, and authorized cancellations', true),
  ('orders.view', 'orders', 'View department orders', 'View digital department orders and referral status within authorized branch/department scope', true),
  ('orders.create', 'orders', 'Create department orders', 'Create and send digital department orders and return referrals', true),
  ('orders.acknowledge', 'orders', 'Acknowledge department orders', 'Receive, acknowledge, and confirm physical patient arrival for department orders', true),
  ('orders.execute', 'orders', 'Execute department orders', 'Start and complete service on acknowledged digital department orders', true),
  ('orders.cancel', 'orders', 'Cancel or hold department orders', 'Place on hold, reject, or cancel digital department orders with documented reason', true),
  ('triage.view', 'triage', 'View triage assessments', 'View confidential triage assessment records within authorized clinical scope', true),
  ('triage.record', 'triage', 'Record triage assessments', 'Record triage vitals and clinical intake assessments for active visits', true)
ON CONFLICT ((lower(code))) DO UPDATE
  SET module = EXCLUDED.module,
      name = EXCLUDED.name,
      description = EXCLUDED.description;

-- Least-privilege role-to-permission mappings
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON p.code IN (
  'workflows.view', 'workflows.manage',
  'journeys.view', 'journeys.manage',
  'orders.view', 'orders.create', 'orders.acknowledge', 'orders.execute', 'orders.cancel',
  'triage.view', 'triage.record'
)
WHERE r.code IN ('CENTRAL_SUPER_ADMIN', 'BRANCH_MANAGER')
ON CONFLICT (role_id, permission_id) DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON p.code IN (
  'workflows.view',
  'journeys.view', 'journeys.manage',
  'orders.view', 'orders.create', 'orders.acknowledge', 'orders.cancel'
)
WHERE r.code = 'RECEPTIONIST'
ON CONFLICT (role_id, permission_id) DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON p.code IN (
  'workflows.view',
  'journeys.view', 'journeys.manage',
  'orders.view', 'orders.create', 'orders.acknowledge', 'orders.execute', 'orders.cancel',
  'triage.view', 'triage.record'
)
WHERE r.code = 'DENTIST'
ON CONFLICT (role_id, permission_id) DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON p.code IN (
  'workflows.view',
  'journeys.view', 'journeys.manage',
  'orders.view', 'orders.create', 'orders.acknowledge', 'orders.execute',
  'triage.view', 'triage.record'
)
WHERE r.code = 'TRIAGE_STAFF'
ON CONFLICT (role_id, permission_id) DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON p.code IN (
  'workflows.view',
  'journeys.view',
  'orders.view', 'orders.acknowledge',
  'triage.view', 'triage.record'
)
WHERE r.code = 'NURSE'
ON CONFLICT (role_id, permission_id) DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON p.code IN (
  'workflows.view',
  'journeys.view',
  'orders.view', 'orders.acknowledge',
  'triage.view'
)
WHERE r.code = 'DENTAL_ASSISTANT'
ON CONFLICT (role_id, permission_id) DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON p.code IN (
  'workflows.view',
  'journeys.view',
  'orders.view', 'orders.create', 'orders.acknowledge', 'orders.execute', 'orders.cancel'
)
WHERE r.code = 'INVESTIGATION_XRAY_STAFF'
ON CONFLICT (role_id, permission_id) DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON p.code IN (
  'workflows.view',
  'journeys.view',
  'orders.view', 'orders.create', 'orders.acknowledge', 'orders.execute', 'orders.cancel',
  'triage.view'
)
WHERE r.code = 'TREATMENT_STAFF'
ON CONFLICT (role_id, permission_id) DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON p.code IN (
  'workflows.view',
  'journeys.view',
  'orders.view', 'orders.create', 'orders.acknowledge', 'orders.execute'
)
WHERE r.code IN ('PHARMACIST', 'CASHIER')
ON CONFLICT (role_id, permission_id) DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON p.code IN (
  'workflows.view',
  'journeys.view',
  'orders.view'
)
WHERE r.code = 'RECORDS_REPORTING_OFFICER'
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- Auditor remains strictly read-only
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON p.code IN (
  'workflows.view',
  'journeys.view',
  'orders.view',
  'triage.view'
)
WHERE r.code = 'AUDITOR'
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. Configurable Non-Linear Workflow Definitions & Transitions
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.workflow_definitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL
    REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid
    REFERENCES public.branches(id) ON DELETE RESTRICT,
  code text NOT NULL,
  name text NOT NULL,
  description text,
  is_default boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_workflow_code_format
    CHECK (code ~ '^[A-Z0-9_]{3,50}$')
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_workflow_def_org_code
  ON public.workflow_definitions (organization_id, code)
  WHERE branch_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_workflow_def_branch_code
  ON public.workflow_definitions (branch_id, code)
  WHERE branch_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_workflow_one_default_org
  ON public.workflow_definitions (organization_id)
  WHERE branch_id IS NULL AND is_default = true AND is_active = true;

CREATE UNIQUE INDEX IF NOT EXISTS uq_workflow_one_default_branch
  ON public.workflow_definitions (branch_id)
  WHERE branch_id IS NOT NULL AND is_default = true AND is_active = true;

DROP TRIGGER IF EXISTS trg_workflow_definitions_updated_at
  ON public.workflow_definitions;
CREATE TRIGGER trg_workflow_definitions_updated_at
  BEFORE UPDATE ON public.workflow_definitions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.workflow_transitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_definition_id uuid NOT NULL
    REFERENCES public.workflow_definitions(id) ON DELETE CASCADE,
  from_department_type text NOT NULL
    CHECK (from_department_type IN (
      'reception', 'triage', 'dental', 'investigation', 'treatment', 'pharmacy', 'cashier', 'other'
    )),
  to_department_type text NOT NULL
    CHECK (to_department_type IN (
      'reception', 'triage', 'dental', 'investigation', 'treatment', 'pharmacy', 'cashier', 'other'
    )),
  transition_label text NOT NULL,
  default_order_type text NOT NULL DEFAULT 'consultation'
    CHECK (default_order_type IN (
      'triage', 'consultation', 'investigation', 'treatment', 'pharmacy', 'cashier', 'return_referral', 'other'
    )),
  requires_clinical_reason boolean NOT NULL DEFAULT true,
  is_return_transition boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_workflow_transition_edge
    UNIQUE (workflow_definition_id, from_department_type, to_department_type, default_order_type)
);

CREATE INDEX IF NOT EXISTS idx_workflow_transitions_lookup
  ON public.workflow_transitions (workflow_definition_id, from_department_type, to_department_type, is_active);

DROP TRIGGER IF EXISTS trg_workflow_transitions_updated_at
  ON public.workflow_transitions;
CREATE TRIGGER trg_workflow_transitions_updated_at
  BEFORE UPDATE ON public.workflow_transitions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Seed default organization-level non-linear dental clinic workflow
INSERT INTO public.workflow_definitions (
  organization_id,
  branch_id,
  code,
  name,
  description,
  is_default,
  is_active
)
SELECT
  o.id,
  NULL,
  'STANDARD_DENTAL_CLINIC',
  'Standard Multi-Department Dental Clinic Workflow',
  'Configurable non-linear clinical routing across reception, triage, dental consultations, investigations, treatment, pharmacy, and cashier, including return referrals.',
  true,
  true
FROM public.organizations o
WHERE o.is_active = true
  AND NOT EXISTS (
    SELECT 1 FROM public.workflow_definitions wd
    WHERE wd.organization_id = o.id AND wd.branch_id IS NULL AND wd.code = 'STANDARD_DENTAL_CLINIC'
  )
LIMIT 1;

INSERT INTO public.workflow_transitions (
  workflow_definition_id,
  from_department_type,
  to_department_type,
  transition_label,
  default_order_type,
  requires_clinical_reason,
  is_return_transition,
  sort_order
)
SELECT
  wd.id,
  v.from_type,
  v.to_type,
  v.label,
  v.order_type,
  v.req_reason,
  v.is_return,
  v.sort_ord
FROM public.workflow_definitions wd
CROSS JOIN (
  VALUES
    ('reception', 'triage', 'Send to Triage Assessment', 'triage', false, false, 10),
    ('reception', 'dental', 'Direct to Dental Consultation', 'consultation', false, false, 20),
    ('reception', 'treatment', 'Send to Treatment Room', 'treatment', true, false, 30),
    ('reception', 'investigation', 'Send to Investigation / X-Ray', 'investigation', true, false, 35),
    ('reception', 'cashier', 'Direct to Cashier', 'cashier', false, false, 40),
    ('triage', 'dental', 'Refer to Dentist Consultation', 'consultation', true, false, 50),
    ('triage', 'treatment', 'Urgent Referral to Treatment Room', 'treatment', true, false, 60),
    ('triage', 'investigation', 'Pre-Consultation Investigation / X-Ray', 'investigation', true, false, 70),
    ('triage', 'cashier', 'Send to Cashier', 'cashier', false, false, 80),
    ('dental', 'investigation', 'Order Investigation / X-Ray', 'investigation', true, false, 90),
    ('dental', 'treatment', 'Refer to Treatment Room', 'treatment', true, false, 100),
    ('dental', 'pharmacy', 'Route to Pharmacy', 'pharmacy', true, false, 110),
    ('dental', 'cashier', 'Route to Cashier Checkout', 'cashier', false, false, 120),
    ('dental', 'dental', 'Internal Specialist Dental Handoff', 'consultation', true, false, 130),
    ('dental', 'triage', 'Return to Triage for Reassessment', 'triage', true, true, 135),
    ('investigation', 'dental', 'Return to Requesting Dentist', 'return_referral', true, true, 140),
    ('investigation', 'treatment', 'Forward to Treatment Room', 'treatment', true, false, 150),
    ('investigation', 'cashier', 'Route to Cashier', 'cashier', false, false, 160),
    ('treatment', 'dental', 'Return to Dentist for Post-Treatment Review', 'return_referral', true, true, 170),
    ('treatment', 'investigation', 'Post-Procedure Investigation / X-Ray', 'investigation', true, false, 180),
    ('treatment', 'pharmacy', 'Route to Pharmacy', 'pharmacy', true, false, 190),
    ('treatment', 'cashier', 'Route to Cashier Checkout', 'cashier', false, false, 200),
    ('pharmacy', 'cashier', 'Route to Cashier Settlement', 'cashier', false, false, 210),
    ('pharmacy', 'dental', 'Return to Prescribing Dentist for Clarification', 'return_referral', true, true, 220),
    ('cashier', 'pharmacy', 'Cleared to Pharmacy Dispensing', 'pharmacy', false, false, 230),
    ('cashier', 'treatment', 'Cleared to Treatment Room', 'treatment', false, false, 240),
    ('cashier', 'investigation', 'Cleared to Investigation / X-Ray', 'investigation', false, false, 250),
    ('cashier', 'reception', 'Return to Reception Desk', 'other', false, true, 260)
) AS v(from_type, to_type, label, order_type, req_reason, is_return, sort_ord)
WHERE wd.code = 'STANDARD_DENTAL_CLINIC'
ON CONFLICT (workflow_definition_id, from_department_type, to_department_type, default_order_type) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. Order Sequence, Patient Journeys, Department Orders & Immutable Timelines
-- ----------------------------------------------------------------------------

CREATE SEQUENCE IF NOT EXISTS public.order_number_seq START 1;

CREATE OR REPLACE FUNCTION public.format_order_number(p_seq bigint)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT 'ORD-' || lpad(p_seq::text, 6, '0');
$$;

CREATE TABLE IF NOT EXISTS public.patient_journeys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL
    REFERENCES public.branches(id) ON DELETE RESTRICT,
  patient_id uuid NOT NULL
    REFERENCES public.patients(id) ON DELETE RESTRICT,
  visit_id uuid NOT NULL UNIQUE,
  workflow_definition_id uuid
    REFERENCES public.workflow_definitions(id) ON DELETE RESTRICT,
  journey_status text NOT NULL DEFAULT 'active'
    CHECK (journey_status IN (
      'active', 'awaiting_department', 'in_department', 'returning', 'completed', 'cancelled'
    )),
  priority text NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('normal', 'priority', 'urgent', 'emergency')),
  priority_reason text,
  priority_changed_by_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  priority_changed_at timestamptz,
  current_department_id uuid,
  current_room_id uuid,
  current_queue_entry_id uuid
    REFERENCES public.queue_entries(id) ON DELETE SET NULL,
  current_order_id uuid,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  completed_by_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  completion_notes text,
  cancelled_at timestamptz,
  cancellation_reason text,
  created_by_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_journeys_visit_patient_branch
    FOREIGN KEY (visit_id, patient_id, branch_id)
    REFERENCES public.visits(id, patient_id, branch_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_journeys_dept_same_branch
    FOREIGN KEY (current_department_id, branch_id)
    REFERENCES public.departments(id, branch_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_journeys_room_same_branch_dept
    FOREIGN KEY (current_room_id, branch_id, current_department_id)
    REFERENCES public.rooms(id, branch_id, department_id)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_patient_journeys_branch_status
  ON public.patient_journeys (branch_id, journey_status, priority, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_patient_journeys_patient
  ON public.patient_journeys (patient_id, started_at DESC);

DROP TRIGGER IF EXISTS trg_patient_journeys_updated_at
  ON public.patient_journeys;
CREATE TRIGGER trg_patient_journeys_updated_at
  BEFORE UPDATE ON public.patient_journeys
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.department_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number text NOT NULL UNIQUE
    CHECK (order_number ~ '^ORD-[0-9]{6,}$'),
  branch_id uuid NOT NULL
    REFERENCES public.branches(id) ON DELETE RESTRICT,
  patient_id uuid NOT NULL
    REFERENCES public.patients(id) ON DELETE RESTRICT,
  visit_id uuid NOT NULL,
  journey_id uuid NOT NULL
    REFERENCES public.patient_journeys(id) ON DELETE RESTRICT,
  origin_department_id uuid NOT NULL,
  origin_room_id uuid,
  destination_department_id uuid NOT NULL,
  destination_room_id uuid,
  ordering_employee_id uuid NOT NULL
    REFERENCES public.employees(id) ON DELETE RESTRICT,
  ordering_user_id uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  assigned_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  queue_entry_id uuid
    REFERENCES public.queue_entries(id) ON DELETE SET NULL,
  parent_order_id uuid
    REFERENCES public.department_orders(id) ON DELETE SET NULL,
  is_return_referral boolean NOT NULL DEFAULT false,
  return_to_department_id uuid,
  return_to_room_id uuid,
  return_to_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  order_type text NOT NULL
    CHECK (order_type IN (
      'triage', 'consultation', 'investigation', 'treatment', 'pharmacy', 'cashier', 'return_referral', 'other'
    )),
  requested_service text NOT NULL,
  clinical_reason text NOT NULL,
  instructions text,
  priority text NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('normal', 'priority', 'urgent', 'emergency')),
  priority_reason text,
  order_status text NOT NULL DEFAULT 'created'
    CHECK (order_status IN (
      'created',
      'sent',
      'received',
      'acknowledged',
      'patient_waiting',
      'patient_arrived',
      'in_service',
      'completed',
      'returned_to_requesting_department',
      'rejected',
      'cancelled',
      'on_hold'
    )),
  sent_at timestamptz,
  received_at timestamptz,
  acknowledged_at timestamptz,
  acknowledged_by_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  patient_arrived_at timestamptz,
  arrival_acknowledged_by_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  service_started_at timestamptz,
  service_started_by_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  completed_at timestamptz,
  completed_by_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  completion_notes text,
  clinical_response_summary text,
  rejected_at timestamptz,
  rejected_by_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  rejection_reason text,
  cancelled_at timestamptz,
  cancelled_by_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  cancellation_reason text,
  idempotency_key text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_orders_visit_patient_branch
    FOREIGN KEY (visit_id, patient_id, branch_id)
    REFERENCES public.visits(id, patient_id, branch_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_orders_origin_dept_same_branch
    FOREIGN KEY (origin_department_id, branch_id)
    REFERENCES public.departments(id, branch_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_orders_origin_room_same_branch_dept
    FOREIGN KEY (origin_room_id, branch_id, origin_department_id)
    REFERENCES public.rooms(id, branch_id, department_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_orders_dest_dept_same_branch
    FOREIGN KEY (destination_department_id, branch_id)
    REFERENCES public.departments(id, branch_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_orders_dest_room_same_branch_dept
    FOREIGN KEY (destination_room_id, branch_id, destination_department_id)
    REFERENCES public.rooms(id, branch_id, department_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_orders_return_dept_same_branch
    FOREIGN KEY (return_to_department_id, branch_id)
    REFERENCES public.departments(id, branch_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_orders_return_room_same_branch_dept
    FOREIGN KEY (return_to_room_id, branch_id, return_to_department_id)
    REFERENCES public.rooms(id, branch_id, department_id)
    ON DELETE RESTRICT
);

ALTER TABLE public.patient_journeys
  DROP CONSTRAINT IF EXISTS fk_patient_journeys_current_order;
ALTER TABLE public.patient_journeys
  ADD CONSTRAINT fk_patient_journeys_current_order
  FOREIGN KEY (current_order_id)
  REFERENCES public.department_orders(id)
  ON DELETE SET NULL;

-- Prevent duplicate active identical orders within the same visit & destination
CREATE UNIQUE INDEX IF NOT EXISTS uq_active_identical_department_order
  ON public.department_orders (
    visit_id,
    origin_department_id,
    destination_department_id,
    lower(trim(requested_service))
  )
  WHERE order_status IN (
    'created', 'sent', 'received', 'acknowledged',
    'patient_waiting', 'patient_arrived', 'in_service', 'on_hold'
  );

CREATE INDEX IF NOT EXISTS idx_department_orders_branch_dest_status
  ON public.department_orders (branch_id, destination_department_id, order_status, priority, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_department_orders_visit
  ON public.department_orders (visit_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_department_orders_queue_entry
  ON public.department_orders (queue_entry_id)
  WHERE queue_entry_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_department_orders_updated_at
  ON public.department_orders;
CREATE TRIGGER trg_department_orders_updated_at
  BEFORE UPDATE ON public.department_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Immutable Order Events
CREATE TABLE IF NOT EXISTS public.order_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL
    REFERENCES public.department_orders(id) ON DELETE RESTRICT,
  branch_id uuid NOT NULL
    REFERENCES public.branches(id) ON DELETE RESTRICT,
  previous_status text,
  new_status text NOT NULL,
  event_type text NOT NULL,
  reason text,
  notes text,
  actor_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  actor_user_id uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_events_order
  ON public.order_events (order_id, occurred_at ASC);

CREATE OR REPLACE FUNCTION public.prevent_immutable_journey_order_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'Historical journey and order event records are immutable.'
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_order_events_immutable
  ON public.order_events;
CREATE TRIGGER trg_order_events_immutable
  BEFORE UPDATE OR DELETE ON public.order_events
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_immutable_journey_order_mutation();

-- Immutable Journey Events
CREATE TABLE IF NOT EXISTS public.journey_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  journey_id uuid NOT NULL
    REFERENCES public.patient_journeys(id) ON DELETE RESTRICT,
  branch_id uuid NOT NULL
    REFERENCES public.branches(id) ON DELETE RESTRICT,
  visit_id uuid NOT NULL,
  department_id uuid,
  room_id uuid,
  order_id uuid
    REFERENCES public.department_orders(id) ON DELETE SET NULL,
  queue_entry_id uuid
    REFERENCES public.queue_entries(id) ON DELETE SET NULL,
  event_type text NOT NULL,
  summary text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  actor_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  actor_user_id uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_journey_events_journey
  ON public.journey_events (journey_id, occurred_at ASC);

DROP TRIGGER IF EXISTS trg_journey_events_immutable
  ON public.journey_events;
CREATE TRIGGER trg_journey_events_immutable
  BEFORE UPDATE OR DELETE ON public.journey_events
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_immutable_journey_order_mutation();

-- Triage Clinical Intake Assessments (protected from non-clinical staff)
CREATE TABLE IF NOT EXISTS public.triage_assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL
    REFERENCES public.branches(id) ON DELETE RESTRICT,
  patient_id uuid NOT NULL
    REFERENCES public.patients(id) ON DELETE RESTRICT,
  visit_id uuid NOT NULL,
  journey_id uuid NOT NULL
    REFERENCES public.patient_journeys(id) ON DELETE RESTRICT,
  order_id uuid
    REFERENCES public.department_orders(id) ON DELETE SET NULL,
  triage_department_id uuid NOT NULL,
  chief_complaint text NOT NULL,
  pain_score integer CHECK (pain_score IS NULL OR (pain_score >= 0 AND pain_score <= 10)),
  temperature_c numeric(4, 1) CHECK (temperature_c IS NULL OR (temperature_c >= 30.0 AND temperature_c <= 45.0)),
  systolic_bp integer CHECK (systolic_bp IS NULL OR (systolic_bp >= 40 AND systolic_bp <= 300)),
  diastolic_bp integer CHECK (diastolic_bp IS NULL OR (diastolic_bp >= 20 AND diastolic_bp <= 200)),
  pulse_bpm integer CHECK (pulse_bpm IS NULL OR (pulse_bpm >= 20 AND pulse_bpm <= 260)),
  allergy_alert boolean NOT NULL DEFAULT false,
  allergy_summary text,
  triage_urgency text NOT NULL DEFAULT 'normal'
    CHECK (triage_urgency IN ('normal', 'priority', 'urgent', 'emergency')),
  assessment_notes text,
  recorded_by_employee_id uuid NOT NULL
    REFERENCES public.employees(id) ON DELETE RESTRICT,
  recorded_by_user_id uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_triage_visit_patient_branch
    FOREIGN KEY (visit_id, patient_id, branch_id)
    REFERENCES public.visits(id, patient_id, branch_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_triage_dept_same_branch
    FOREIGN KEY (triage_department_id, branch_id)
    REFERENCES public.departments(id, branch_id)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_triage_assessments_visit
  ON public.triage_assessments (visit_id, recorded_at DESC);

DROP TRIGGER IF EXISTS trg_triage_assessments_immutable
  ON public.triage_assessments;
CREATE TRIGGER trg_triage_assessments_immutable
  BEFORE UPDATE OR DELETE ON public.triage_assessments
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_immutable_journey_order_mutation();

-- ----------------------------------------------------------------------------
-- 4. Row Level Security (RLS) & Strict Clinical/Branch/Department Policies
-- ----------------------------------------------------------------------------

ALTER TABLE public.workflow_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workflow_transitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_journeys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journey_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.department_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.triage_assessments ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.workflow_definitions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.workflow_transitions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.patient_journeys FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.journey_events FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.department_orders FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.order_events FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.triage_assessments FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.workflow_definitions TO authenticated;
GRANT SELECT ON public.workflow_transitions TO authenticated;
GRANT SELECT ON public.patient_journeys TO authenticated;
GRANT SELECT ON public.journey_events TO authenticated;
GRANT SELECT ON public.department_orders TO authenticated;
GRANT SELECT ON public.order_events TO authenticated;
GRANT SELECT ON public.triage_assessments TO authenticated;

CREATE POLICY workflow_definitions_select_authorized
  ON public.workflow_definitions
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_user()
    AND (
      (branch_id IS NULL AND public.has_permission('workflows.view'))
      OR (branch_id IS NOT NULL AND public.has_branch_access(branch_id) AND public.has_permission('workflows.view', branch_id))
    )
  );

CREATE POLICY workflow_transitions_select_authorized
  ON public.workflow_transitions
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.workflow_definitions wd
      WHERE wd.id = workflow_transitions.workflow_definition_id
        AND (
          (wd.branch_id IS NULL AND public.has_permission('workflows.view'))
          OR (wd.branch_id IS NOT NULL AND public.has_branch_access(wd.branch_id) AND public.has_permission('workflows.view', wd.branch_id))
        )
    )
  );

CREATE POLICY patient_journeys_select_authorized
  ON public.patient_journeys
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_user()
    AND public.has_branch_access(branch_id)
    AND public.has_permission('journeys.view', branch_id)
  );

CREATE POLICY journey_events_select_authorized
  ON public.journey_events
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_user()
    AND public.has_branch_access(branch_id)
    AND public.has_permission('journeys.view', branch_id)
  );

CREATE POLICY department_orders_select_authorized
  ON public.department_orders
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_user()
    AND public.has_branch_access(branch_id)
    AND public.has_permission('orders.view', branch_id)
    AND (
      public.has_permission('queues.view_all_departments', branch_id)
      OR public.has_department_queue_access(branch_id, origin_department_id)
      OR public.has_department_queue_access(branch_id, destination_department_id)
      OR (return_to_department_id IS NOT NULL AND public.has_department_queue_access(branch_id, return_to_department_id))
    )
  );

CREATE POLICY order_events_select_authorized
  ON public.order_events
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.department_orders o
      WHERE o.id = order_events.order_id
        AND public.is_active_user()
        AND public.has_branch_access(o.branch_id)
        AND public.has_permission('orders.view', o.branch_id)
        AND (
          public.has_permission('queues.view_all_departments', o.branch_id)
          OR public.has_department_queue_access(o.branch_id, o.origin_department_id)
          OR public.has_department_queue_access(o.branch_id, o.destination_department_id)
          OR (o.return_to_department_id IS NOT NULL AND public.has_department_queue_access(o.branch_id, o.return_to_department_id))
        )
    )
  );

-- Clinical triage assessments strictly isolated from non-clinical staff (Reception/Cashier/Inventory)
CREATE POLICY triage_assessments_select_clinical
  ON public.triage_assessments
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_user()
    AND public.has_branch_access(branch_id)
    AND public.has_permission('triage.view', branch_id)
  );

-- ----------------------------------------------------------------------------
-- 5. Journey & Queue Synchronization Triggers
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.resolve_branch_workflow_definition(p_branch_id uuid)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_wf_id uuid;
  v_org_id uuid;
BEGIN
  SELECT id INTO v_wf_id
  FROM public.workflow_definitions
  WHERE branch_id = p_branch_id
    AND is_default = true
    AND is_active = true
  LIMIT 1;

  IF v_wf_id IS NOT NULL THEN
    RETURN v_wf_id;
  END IF;

  SELECT organization_id INTO v_org_id
  FROM public.branches
  WHERE id = p_branch_id;

  SELECT id INTO v_wf_id
  FROM public.workflow_definitions
  WHERE organization_id = v_org_id
    AND branch_id IS NULL
    AND is_default = true
    AND is_active = true
  LIMIT 1;

  RETURN v_wf_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_visit_to_patient_journey()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_journey public.patient_journeys;
  v_wf_id uuid;
  v_emp_id uuid;
  v_queue public.queue_entries;
BEGIN
  IF NEW.visit_status IN ('checked_in', 'awaiting_next_step', 'in_progress') THEN
    SELECT * INTO v_journey
    FROM public.patient_journeys
    WHERE visit_id = NEW.id;

    IF v_journey.id IS NULL THEN
      v_wf_id := public.resolve_branch_workflow_definition(NEW.branch_id);
      v_emp_id := NEW.checked_in_by_employee_id;

      SELECT * INTO v_queue
      FROM public.queue_entries
      WHERE visit_id = NEW.id
      ORDER BY queued_at DESC
      LIMIT 1;

      INSERT INTO public.patient_journeys (
        branch_id,
        patient_id,
        visit_id,
        workflow_definition_id,
        journey_status,
        priority,
        current_department_id,
        current_queue_entry_id,
        created_by_employee_id
      )
      VALUES (
        NEW.branch_id,
        NEW.patient_id,
        NEW.id,
        v_wf_id,
        CASE WHEN v_queue.id IS NOT NULL THEN 'awaiting_department' ELSE 'active' END,
        COALESCE(v_queue.priority, 'normal'),
        COALESCE(v_queue.department_id, NEW.department_id),
        v_queue.id,
        v_emp_id
      )
      ON CONFLICT (visit_id) DO NOTHING
      RETURNING * INTO v_journey;

      IF v_journey.id IS NOT NULL THEN
        INSERT INTO public.journey_events (
          journey_id, branch_id, visit_id, department_id, queue_entry_id,
          event_type, summary, actor_employee_id, actor_user_id
        )
        VALUES (
          v_journey.id, NEW.branch_id, NEW.id, v_journey.current_department_id, v_journey.current_queue_entry_id,
          'journey_started',
          'Patient journey initialized upon visit check-in.',
          v_emp_id, NEW.checked_in_by_user_id
        );
      END IF;
    END IF;
  ELSIF NEW.visit_status = 'cancelled' THEN
    UPDATE public.patient_journeys
    SET journey_status = 'cancelled',
        cancelled_at = COALESCE(cancelled_at, now()),
        cancellation_reason = COALESCE(cancellation_reason, NEW.cancellation_reason, 'Visit cancelled')
    WHERE visit_id = NEW.id
      AND journey_status NOT IN ('completed', 'cancelled');
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_visit_to_patient_journey ON public.visits;
CREATE TRIGGER trg_sync_visit_to_patient_journey
  AFTER INSERT OR UPDATE OF visit_status, department_id ON public.visits
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_visit_to_patient_journey();

-- Keep journey & linked order synced when Step 7 queue actions happen directly
CREATE OR REPLACE FUNCTION public.sync_queue_entry_to_journey_and_order()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_journey public.patient_journeys;
  v_order public.department_orders;
BEGIN
  SELECT * INTO v_journey
  FROM public.patient_journeys
  WHERE visit_id = NEW.visit_id;

  IF TG_OP = 'INSERT' AND v_journey.id IS NOT NULL THEN
    UPDATE public.patient_journeys
    SET current_department_id = NEW.department_id,
        current_room_id = NEW.room_id,
        current_queue_entry_id = NEW.id,
        journey_status = CASE
          WHEN journey_status IN ('completed', 'cancelled') THEN journey_status
          ELSE 'awaiting_department'
        END
    WHERE id = v_journey.id;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND (
    NEW.queue_status IS DISTINCT FROM OLD.queue_status
    OR NEW.room_id IS DISTINCT FROM OLD.room_id
  ) THEN
    IF v_journey.id IS NOT NULL AND v_journey.journey_status NOT IN ('completed', 'cancelled') THEN
      UPDATE public.patient_journeys
      SET current_department_id = NEW.department_id,
          current_room_id = NEW.room_id,
          current_queue_entry_id = NEW.id,
          journey_status = CASE NEW.queue_status
            WHEN 'in_service' THEN 'in_department'
            WHEN 'arrived' THEN 'in_department'
            WHEN 'completed' THEN 'active'
            WHEN 'transferred' THEN 'awaiting_department'
            ELSE 'awaiting_department'
          END
      WHERE id = v_journey.id;
    END IF;

    SELECT * INTO v_order
    FROM public.department_orders
    WHERE queue_entry_id = NEW.id
      AND order_status NOT IN ('completed', 'returned_to_requesting_department', 'rejected', 'cancelled');

    IF v_order.id IS NOT NULL THEN
      IF NEW.queue_status = 'arrived' AND v_order.order_status IN ('sent', 'received', 'acknowledged', 'patient_waiting') THEN
        UPDATE public.department_orders
        SET order_status = 'patient_arrived',
            patient_arrived_at = COALESCE(patient_arrived_at, NEW.arrived_at, now()),
            arrival_acknowledged_by_employee_id = COALESCE(arrival_acknowledged_by_employee_id, NEW.arrival_acknowledged_by_employee_id),
            destination_room_id = COALESCE(NEW.room_id, destination_room_id)
        WHERE id = v_order.id;

        INSERT INTO public.order_events (
          order_id, branch_id, previous_status, new_status, event_type,
          actor_employee_id, notes
        )
        VALUES (
          v_order.id, v_order.branch_id, v_order.order_status, 'patient_arrived',
          'arrival_confirmed_via_queue',
          NEW.arrival_acknowledged_by_employee_id,
          'Physical arrival acknowledged on department queue.'
        );
      ELSIF NEW.queue_status = 'in_service' AND v_order.order_status = 'patient_arrived' THEN
        UPDATE public.department_orders
        SET order_status = 'in_service',
            service_started_at = COALESCE(service_started_at, NEW.service_started_at, now()),
            destination_room_id = COALESCE(NEW.room_id, destination_room_id)
        WHERE id = v_order.id;

        INSERT INTO public.order_events (
          order_id, branch_id, previous_status, new_status, event_type, notes
        )
        VALUES (
          v_order.id, v_order.branch_id, v_order.order_status, 'in_service',
          'service_started_via_queue',
          'Service started on department queue.'
        );
      ELSIF NEW.queue_status = 'completed' AND v_order.order_status IN ('patient_arrived', 'in_service') THEN
        UPDATE public.department_orders
        SET order_status = 'completed',
            completed_at = COALESCE(completed_at, NEW.completed_at, now())
        WHERE id = v_order.id;

        INSERT INTO public.order_events (
          order_id, branch_id, previous_status, new_status, event_type, notes
        )
        VALUES (
          v_order.id, v_order.branch_id, v_order.order_status, 'completed',
          'completed_via_queue',
          'Service completed on department queue.'
        );
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_queue_entry_to_journey_and_order ON public.queue_entries;
CREATE TRIGGER trg_sync_queue_entry_to_journey_and_order
  AFTER INSERT OR UPDATE OF queue_status, room_id ON public.queue_entries
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_queue_entry_to_journey_and_order();

-- Backfill any existing active checked-in visits safely
INSERT INTO public.patient_journeys (
  branch_id, patient_id, visit_id, workflow_definition_id, journey_status,
  priority, current_department_id, created_by_employee_id
)
SELECT
  v.branch_id,
  v.patient_id,
  v.id,
  public.resolve_branch_workflow_definition(v.branch_id),
  'active',
  'normal',
  v.department_id,
  v.checked_in_by_employee_id
FROM public.visits v
WHERE v.visit_status IN ('checked_in', 'awaiting_next_step', 'in_progress')
  AND NOT EXISTS (SELECT 1 FROM public.patient_journeys pj WHERE pj.visit_id = v.id);

-- ----------------------------------------------------------------------------
-- 6. Step 9 Transactional RPCs
-- ----------------------------------------------------------------------------

-- 6.1 List configured transitions for a branch's active workflow
CREATE OR REPLACE FUNCTION public.list_branch_workflow_transitions(p_branch_id uuid)
RETURNS TABLE (
  transition_id uuid,
  workflow_definition_id uuid,
  workflow_name text,
  from_department_type text,
  to_department_type text,
  transition_label text,
  default_order_type text,
  requires_clinical_reason boolean,
  is_return_transition boolean,
  is_active boolean,
  sort_order integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_wf_id uuid;
BEGIN
  PERFORM public.require_permission_actor('workflows.view', p_branch_id);
  v_wf_id := public.resolve_branch_workflow_definition(p_branch_id);

  RETURN QUERY
  SELECT
    wt.id,
    wd.id,
    wd.name,
    wt.from_department_type,
    wt.to_department_type,
    wt.transition_label,
    wt.default_order_type,
    wt.requires_clinical_reason,
    wt.is_return_transition,
    wt.is_active,
    wt.sort_order
  FROM public.workflow_transitions wt
  JOIN public.workflow_definitions wd ON wd.id = wt.workflow_definition_id
  WHERE wt.workflow_definition_id = v_wf_id
  ORDER BY wt.sort_order ASC, wt.from_department_type ASC, wt.to_department_type ASC;
END;
$$;

-- 6.2 Manage workflow transition (toggle active / add branch-custom transition)
CREATE OR REPLACE FUNCTION public.upsert_workflow_transition(
  p_branch_id uuid,
  p_from_department_type text,
  p_to_department_type text,
  p_transition_label text,
  p_default_order_type text DEFAULT 'consultation',
  p_requires_clinical_reason boolean DEFAULT true,
  p_is_return_transition boolean DEFAULT false,
  p_is_active boolean DEFAULT true,
  p_sort_order integer DEFAULT 100
)
RETURNS public.workflow_transitions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_wf_id uuid;
  v_org_id uuid;
  v_branch_code text;
  v_result public.workflow_transitions;
BEGIN
  v_actor_id := public.require_permission_actor('workflows.manage', p_branch_id);

  SELECT organization_id, code INTO v_org_id, v_branch_code
  FROM public.branches
  WHERE id = p_branch_id;

  IF v_org_id IS NULL THEN
    RAISE EXCEPTION 'Branch not found.' USING ERRCODE = 'P0002';
  END IF;

  -- Ensure branch has its own customizable copy if it only used org default
  SELECT id INTO v_wf_id
  FROM public.workflow_definitions
  WHERE branch_id = p_branch_id AND is_default = true AND is_active = true
  LIMIT 1;

  IF v_wf_id IS NULL THEN
    INSERT INTO public.workflow_definitions (
      organization_id, branch_id, code, name, description, is_default, is_active, created_by_user_id
    )
    VALUES (
      v_org_id,
      p_branch_id,
      'BRANCH_' || regexp_replace(upper(v_branch_code), '[^A-Z0-9]', '', 'g') || '_WORKFLOW',
      v_branch_code || ' Branch Workflow',
      'Branch-customized clinical routing workflow.',
      true,
      true,
      v_actor_id
    )
    RETURNING id INTO v_wf_id;

    -- Clone org default transitions into the new branch workflow
    INSERT INTO public.workflow_transitions (
      workflow_definition_id, from_department_type, to_department_type,
      transition_label, default_order_type, requires_clinical_reason,
      is_return_transition, is_active, sort_order
    )
    SELECT
      v_wf_id, wt.from_department_type, wt.to_department_type,
      wt.transition_label, wt.default_order_type, wt.requires_clinical_reason,
      wt.is_return_transition, wt.is_active, wt.sort_order
    FROM public.workflow_transitions wt
    JOIN public.workflow_definitions wd ON wd.id = wt.workflow_definition_id
    WHERE wd.organization_id = v_org_id AND wd.branch_id IS NULL AND wd.is_default = true AND wd.is_active = true
    ON CONFLICT DO NOTHING;
  END IF;

  INSERT INTO public.workflow_transitions (
    workflow_definition_id, from_department_type, to_department_type,
    transition_label, default_order_type, requires_clinical_reason,
    is_return_transition, is_active, sort_order
  )
  VALUES (
    v_wf_id,
    lower(trim(p_from_department_type)),
    lower(trim(p_to_department_type)),
    trim(p_transition_label),
    lower(trim(p_default_order_type)),
    COALESCE(p_requires_clinical_reason, true),
    COALESCE(p_is_return_transition, false),
    COALESCE(p_is_active, true),
    COALESCE(p_sort_order, 100)
  )
  ON CONFLICT (workflow_definition_id, from_department_type, to_department_type, default_order_type)
  DO UPDATE SET
    transition_label = EXCLUDED.transition_label,
    requires_clinical_reason = EXCLUDED.requires_clinical_reason,
    is_return_transition = EXCLUDED.is_return_transition,
    is_active = EXCLUDED.is_active,
    sort_order = EXCLUDED.sort_order,
    updated_at = now()
  RETURNING * INTO v_result;

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, new_value, context
  )
  VALUES (
    v_actor_id,
    'workflow.transition_upserted',
    'workflow_transition',
    v_result.id::text,
    p_branch_id,
    jsonb_build_object(
      'from_department_type', v_result.from_department_type,
      'to_department_type', v_result.to_department_type,
      'default_order_type', v_result.default_order_type,
      'is_active', v_result.is_active
    ),
    jsonb_build_object('source', 'upsert_workflow_transition')
  );

  RETURN v_result;
END;
$$;

-- 6.3 Atomic Create & Send Digital Department Order (with Queue Entry & Return Link)
CREATE OR REPLACE FUNCTION public.create_department_order(
  p_branch_id uuid,
  p_visit_id uuid,
  p_origin_department_id uuid,
  p_destination_department_id uuid,
  p_order_type text,
  p_requested_service text,
  p_clinical_reason text,
  p_origin_room_id uuid DEFAULT NULL,
  p_destination_room_id uuid DEFAULT NULL,
  p_assigned_employee_id uuid DEFAULT NULL,
  p_instructions text DEFAULT NULL,
  p_priority text DEFAULT 'normal',
  p_priority_reason text DEFAULT NULL,
  p_send_immediately boolean DEFAULT true,
  p_enqueue_destination boolean DEFAULT true,
  p_parent_order_id uuid DEFAULT NULL,
  p_is_return_referral boolean DEFAULT false,
  p_return_to_department_id uuid DEFAULT NULL,
  p_return_to_room_id uuid DEFAULT NULL,
  p_return_to_employee_id uuid DEFAULT NULL,
  p_allow_duplicate boolean DEFAULT false,
  p_idempotency_key text DEFAULT NULL
)
RETURNS public.department_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_emp_id uuid;
  v_branch public.branches;
  v_visit public.visits;
  v_journey public.patient_journeys;
  v_origin_dept public.departments;
  v_dest_dept public.departments;
  v_parent_order public.department_orders;
  v_wf_id uuid;
  v_transition public.workflow_transitions;
  v_idem text := NULLIF(trim(COALESCE(p_idempotency_key, '')), '');
  v_existing public.department_orders;
  v_priority text := lower(trim(COALESCE(p_priority, 'normal')));
  v_order_type text := lower(trim(COALESCE(p_order_type, 'consultation')));
  v_order_num text;
  v_queue_entry public.queue_entries;
  v_queue_seq bigint;
  v_queue_num text;
  v_branch_date date;
  v_created public.department_orders;
  v_initial_status text;
BEGIN
  v_actor_id := public.require_permission_actor('orders.create', p_branch_id);
  SELECT id INTO v_emp_id FROM public.employees WHERE user_id = v_actor_id;

  IF v_emp_id IS NULL THEN
    RAISE EXCEPTION 'Acting employee profile not found.' USING ERRCODE = 'P0001';
  END IF;

  IF v_idem IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.department_orders
    WHERE idempotency_key = v_idem;
    IF v_existing.id IS NOT NULL THEN
      IF v_existing.branch_id <> p_branch_id THEN
        RAISE EXCEPTION 'Branch access denied for idempotency replay.' USING ERRCODE = '42501';
      END IF;
      RETURN v_existing;
    END IF;
  END IF;

  IF v_priority NOT IN ('normal', 'priority', 'urgent', 'emergency') THEN
    RAISE EXCEPTION 'Invalid priority value: %.', v_priority USING ERRCODE = '22023';
  END IF;

  IF v_priority = 'emergency' THEN
    PERFORM public.require_permission_actor('queues.emergency_override', p_branch_id);
    IF length(trim(COALESCE(p_priority_reason, ''))) < 5 THEN
      RAISE EXCEPTION 'Emergency priority requires a documented reason (at least 5 characters).'
        USING ERRCODE = '22023';
    END IF;
  ELSIF v_priority IN ('priority', 'urgent') THEN
    PERFORM public.require_permission_actor('queues.change_priority', p_branch_id);
  END IF;

  SELECT * INTO v_branch FROM public.branches WHERE id = p_branch_id AND is_active = true;
  IF v_branch.id IS NULL THEN
    RAISE EXCEPTION 'Active branch not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_visit
  FROM public.visits
  WHERE id = p_visit_id AND branch_id = p_branch_id;
  IF v_visit.id IS NULL THEN
    RAISE EXCEPTION 'Visit not found in the selected branch.' USING ERRCODE = 'P0002';
  END IF;

  IF v_visit.visit_status IN ('completed', 'closed', 'cancelled') THEN
    RAISE EXCEPTION 'Cannot create department orders on a % visit.', v_visit.visit_status
      USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_origin_dept
  FROM public.departments
  WHERE id = p_origin_department_id AND branch_id = p_branch_id AND is_active = true;
  IF v_origin_dept.id IS NULL THEN
    RAISE EXCEPTION 'Origin department is invalid or inactive for this branch.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_dest_dept
  FROM public.departments
  WHERE id = p_destination_department_id AND branch_id = p_branch_id AND is_active = true;
  IF v_dest_dept.id IS NULL THEN
    RAISE EXCEPTION 'Destination department is invalid or inactive for this branch.' USING ERRCODE = 'P0002';
  END IF;

  IF length(trim(COALESCE(p_requested_service, ''))) < 2 THEN
    RAISE EXCEPTION 'Requested service is required.' USING ERRCODE = '22023';
  END IF;

  -- Ensure journey exists
  SELECT * INTO v_journey FROM public.patient_journeys WHERE visit_id = v_visit.id;
  IF v_journey.id IS NULL THEN
    v_wf_id := public.resolve_branch_workflow_definition(p_branch_id);
    INSERT INTO public.patient_journeys (
      branch_id, patient_id, visit_id, workflow_definition_id, journey_status,
      priority, current_department_id, created_by_employee_id
    )
    VALUES (
      p_branch_id, v_visit.patient_id, v_visit.id, v_wf_id, 'active',
      v_priority, p_origin_department_id, v_emp_id
    )
    RETURNING * INTO v_journey;
  ELSE
    v_wf_id := COALESCE(v_journey.workflow_definition_id, public.resolve_branch_workflow_definition(p_branch_id));
  END IF;

  -- Validate against configurable workflow transitions when active workflow exists
  IF v_wf_id IS NOT NULL THEN
    SELECT * INTO v_transition
    FROM public.workflow_transitions wt
    WHERE wt.workflow_definition_id = v_wf_id
      AND wt.from_department_type = v_origin_dept.department_type
      AND wt.to_department_type = v_dest_dept.department_type
      AND wt.is_active = true
    ORDER BY (wt.default_order_type = v_order_type) DESC, wt.sort_order ASC
    LIMIT 1;

    IF v_transition.id IS NULL THEN
      RAISE EXCEPTION 'Workflow transition from % to % is not enabled in this branch workflow.',
        v_origin_dept.name, v_dest_dept.name
        USING ERRCODE = 'P0001';
    END IF;

    IF v_transition.requires_clinical_reason AND length(trim(COALESCE(p_clinical_reason, ''))) < 3 THEN
      RAISE EXCEPTION 'Clinical reason is required for this department referral.'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  IF p_parent_order_id IS NOT NULL THEN
    SELECT * INTO v_parent_order
    FROM public.department_orders
    WHERE id = p_parent_order_id AND visit_id = p_visit_id AND branch_id = p_branch_id;
    IF v_parent_order.id IS NULL THEN
      RAISE EXCEPTION 'Referenced parent order does not belong to this visit/branch.' USING ERRCODE = 'P0002';
    END IF;
  END IF;

  -- Duplicate active identical order check
  IF NOT COALESCE(p_allow_duplicate, false) THEN
    IF EXISTS (
      SELECT 1 FROM public.department_orders o
      WHERE o.visit_id = p_visit_id
        AND o.origin_department_id = p_origin_department_id
        AND o.destination_department_id = p_destination_department_id
        AND lower(trim(o.requested_service)) = lower(trim(p_requested_service))
        AND o.order_status IN (
          'created', 'sent', 'received', 'acknowledged',
          'patient_waiting', 'patient_arrived', 'in_service', 'on_hold'
        )
    ) THEN
      RAISE EXCEPTION 'An active order for "%" from % to % already exists on this visit.',
        trim(p_requested_service), v_origin_dept.name, v_dest_dept.name
        USING ERRCODE = '23505';
    END IF;
  END IF;

  v_order_num := public.format_order_number(nextval('public.order_number_seq'));
  v_initial_status := CASE WHEN COALESCE(p_send_immediately, true) THEN 'sent' ELSE 'created' END;

  -- Enqueue in destination department only when sent immediately AND requested
  -- IMPORTANT: Enqueueing sets queue_status = 'waiting', NEVER 'arrived'!
  IF COALESCE(p_send_immediately, true) AND COALESCE(p_enqueue_destination, true) THEN
    v_branch_date := (now() AT TIME ZONE COALESCE(v_branch.timezone, 'Africa/Addis_Ababa'))::date;

    -- Close out any prior completed/skipped/waiting check-in queue entry? No: only check if already actively queued in destination
    SELECT * INTO v_queue_entry
    FROM public.queue_entries qe
    WHERE qe.visit_id = p_visit_id
      AND qe.department_id = p_destination_department_id
      AND qe.queue_status IN ('waiting', 'called', 'recalled', 'arrived', 'in_service', 'skipped')
    ORDER BY qe.queued_at DESC
    LIMIT 1;

    IF v_queue_entry.id IS NULL THEN
      v_queue_seq := public.next_queue_sequence(p_branch_id, p_destination_department_id, v_branch_date);
      v_queue_num := public.format_queue_number(
        v_branch.code,
        v_dest_dept.code,
        COALESCE(
          v_dest_dept.queue_prefix,
          CASE upper(v_dest_dept.code)
            WHEN 'INVESTIGATION' THEN 'XRAY'
            ELSE left(regexp_replace(upper(v_dest_dept.code), '[^A-Z0-9]', '', 'g'), 6)
          END
        ),
        v_queue_seq
      );

      INSERT INTO public.queue_entries (
        queue_number, queue_sequence, branch_id, visit_id, patient_id,
        department_id, room_id, queue_date, priority, priority_weight,
        priority_reason, queue_status, assigned_employee_id,
        created_by_employee_id, created_by_user_id, notes
      )
      VALUES (
        v_queue_num,
        v_queue_seq,
        p_branch_id,
        p_visit_id,
        v_visit.patient_id,
        p_destination_department_id,
        p_destination_room_id,
        v_branch_date,
        v_priority,
        CASE v_priority
          WHEN 'emergency' THEN 400
          WHEN 'urgent' THEN 300
          WHEN 'priority' THEN 200
          ELSE 100
        END,
        NULLIF(trim(COALESCE(p_priority_reason, '')), ''),
        'waiting',
        p_assigned_employee_id,
        v_emp_id,
        v_actor_id,
        'Enqueued via digital order ' || v_order_num
      )
      RETURNING * INTO v_queue_entry;

      INSERT INTO public.queue_status_history (
        queue_entry_id, branch_id, department_id, event_type, previous_status, new_status,
        changed_by_employee_id, changed_by_user_id, notes
      )
      VALUES (
        v_queue_entry.id, p_branch_id, p_destination_department_id, 'created', NULL, 'waiting',
        v_emp_id, v_actor_id, 'Created by digital order ' || v_order_num
      );
    END IF;
  END IF;

  INSERT INTO public.department_orders (
    order_number, branch_id, patient_id, visit_id, journey_id,
    origin_department_id, origin_room_id,
    destination_department_id, destination_room_id,
    ordering_employee_id, ordering_user_id, assigned_employee_id,
    queue_entry_id, parent_order_id, is_return_referral,
    return_to_department_id, return_to_room_id, return_to_employee_id,
    order_type, requested_service, clinical_reason, instructions,
    priority, priority_reason, order_status,
    sent_at, idempotency_key
  )
  VALUES (
    v_order_num, p_branch_id, v_visit.patient_id, p_visit_id, v_journey.id,
    p_origin_department_id, p_origin_room_id,
    p_destination_department_id, p_destination_room_id,
    v_emp_id, v_actor_id, p_assigned_employee_id,
    v_queue_entry.id, p_parent_order_id, COALESCE(p_is_return_referral, false),
    COALESCE(p_return_to_department_id, p_origin_department_id),
    COALESCE(p_return_to_room_id, p_origin_room_id),
    COALESCE(p_return_to_employee_id, v_emp_id),
    v_order_type,
    trim(p_requested_service),
    COALESCE(NULLIF(trim(COALESCE(p_clinical_reason, '')), ''), trim(p_requested_service)),
    NULLIF(trim(COALESCE(p_instructions, '')), ''),
    v_priority,
    NULLIF(trim(COALESCE(p_priority_reason, '')), ''),
    v_initial_status,
    CASE WHEN v_initial_status = 'sent' THEN now() ELSE NULL END,
    v_idem
  )
  RETURNING * INTO v_created;

  -- Update journey snapshot
  UPDATE public.patient_journeys
  SET current_department_id = CASE WHEN v_initial_status = 'sent' THEN p_destination_department_id ELSE current_department_id END,
      current_room_id = CASE WHEN v_initial_status = 'sent' THEN p_destination_room_id ELSE current_room_id END,
      current_queue_entry_id = COALESCE(v_queue_entry.id, current_queue_entry_id),
      current_order_id = v_created.id,
      journey_status = CASE
        WHEN COALESCE(p_is_return_referral, false) THEN 'returning'
        WHEN v_initial_status = 'sent' THEN 'awaiting_department'
        ELSE journey_status
      END
  WHERE id = v_journey.id;

  -- Immutable order event & journey event & audit event
  INSERT INTO public.order_events (
    order_id, branch_id, previous_status, new_status, event_type,
    actor_employee_id, actor_user_id, notes
  )
  VALUES (
    v_created.id, p_branch_id, NULL, v_initial_status,
    CASE WHEN v_initial_status = 'sent' THEN 'order_created_and_sent' ELSE 'order_created' END,
    v_emp_id, v_actor_id,
    'Order ' || v_order_num || ' from ' || v_origin_dept.name || ' to ' || v_dest_dept.name
  );

  INSERT INTO public.journey_events (
    journey_id, branch_id, visit_id, department_id, room_id, order_id, queue_entry_id,
    event_type, summary, actor_employee_id, actor_user_id
  )
  VALUES (
    v_journey.id, p_branch_id, p_visit_id, p_destination_department_id, p_destination_room_id,
    v_created.id, v_queue_entry.id,
    CASE WHEN COALESCE(p_is_return_referral, false) THEN 'return_referral_sent' ELSE 'order_sent' END,
    CASE WHEN COALESCE(p_is_return_referral, false)
      THEN 'Return referral ' || v_order_num || ' sent back to ' || v_dest_dept.name || '.'
      ELSE 'Digital order ' || v_order_num || ' sent from ' || v_origin_dept.name || ' to ' || v_dest_dept.name || '.'
    END,
    v_emp_id, v_actor_id
  );

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, new_value, context
  )
  VALUES (
    v_actor_id,
    'order.created',
    'department_order',
    v_created.id::text,
    p_branch_id,
    jsonb_build_object(
      'order_number', v_created.order_number,
      'visit_id', v_created.visit_id,
      'origin_department_id', v_created.origin_department_id,
      'destination_department_id', v_created.destination_department_id,
      'order_status', v_created.order_status,
      'priority', v_created.priority,
      'is_return_referral', v_created.is_return_referral
    ),
    jsonb_build_object('source', 'create_department_order')
  );

  RETURN v_created;
END;
$$;

-- 6.4 Atomic Transition Digital Department Order (with Arrival Gate & Return Referral)
CREATE OR REPLACE FUNCTION public.transition_department_order(
  p_order_id uuid,
  p_target_status text,
  p_room_id uuid DEFAULT NULL,
  p_reason text DEFAULT NULL,
  p_completion_notes text DEFAULT NULL,
  p_clinical_response_summary text DEFAULT NULL,
  p_create_return_referral boolean DEFAULT false,
  p_return_service text DEFAULT NULL,
  p_return_clinical_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_emp_id uuid;
  v_order public.department_orders;
  v_target text := lower(trim(COALESCE(p_target_status, '')));
  v_branch public.branches;
  v_dest_dept public.departments;
  v_return_dept public.departments;
  v_queue public.queue_entries;
  v_queue_seq bigint;
  v_queue_num text;
  v_branch_date date;
  v_updated public.department_orders;
  v_return_order public.department_orders;
  v_allowed boolean := false;
BEGIN
  SELECT * INTO v_order
  FROM public.department_orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF v_order.id IS NULL THEN
    RAISE EXCEPTION 'Department order not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_target NOT IN (
    'sent', 'received', 'acknowledged', 'patient_waiting', 'patient_arrived',
    'in_service', 'completed', 'returned_to_requesting_department',
    'rejected', 'cancelled', 'on_hold'
  ) THEN
    RAISE EXCEPTION 'Invalid target order status: %.', v_target USING ERRCODE = '22023';
  END IF;

  -- Permission check per action category
  IF v_target = 'sent' THEN
    v_actor_id := public.require_permission_actor('orders.create', v_order.branch_id);
  ELSIF v_target IN ('received', 'acknowledged', 'patient_waiting', 'patient_arrived') THEN
    v_actor_id := public.require_permission_actor('orders.acknowledge', v_order.branch_id);
  ELSIF v_target IN ('in_service', 'completed', 'returned_to_requesting_department') THEN
    v_actor_id := public.require_permission_actor('orders.execute', v_order.branch_id);
  ELSIF v_target IN ('rejected', 'cancelled', 'on_hold') THEN
    v_actor_id := public.require_permission_actor('orders.cancel', v_order.branch_id);
  END IF;

  SELECT id INTO v_emp_id FROM public.employees WHERE user_id = v_actor_id;

  -- Department isolation check (unless branch-wide or origin cancelling before arrival)
  IF NOT public.has_permission('queues.view_all_departments', v_order.branch_id) THEN
    IF v_target IN ('cancelled') THEN
      IF NOT (
        public.has_department_queue_access(v_order.branch_id, v_order.origin_department_id)
        OR public.has_department_queue_access(v_order.branch_id, v_order.destination_department_id)
      ) THEN
        RAISE EXCEPTION 'Department access denied for cancelling this order.' USING ERRCODE = '42501';
      END IF;
    ELSIF NOT public.has_department_queue_access(v_order.branch_id, v_order.destination_department_id) THEN
      RAISE EXCEPTION 'Department access denied: staff belong to a different department.' USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Terminal guard
  IF v_order.order_status IN ('completed', 'returned_to_requesting_department', 'rejected', 'cancelled') THEN
    RAISE EXCEPTION 'Order % is already terminal (%).', v_order.order_number, v_order.order_status
      USING ERRCODE = 'P0001';
  END IF;

  -- Strict state machine + physical arrival gate before in_service
  v_allowed := CASE v_order.order_status
    WHEN 'created' THEN v_target IN ('sent', 'cancelled')
    WHEN 'sent' THEN v_target IN ('received', 'acknowledged', 'patient_waiting', 'patient_arrived', 'on_hold', 'rejected', 'cancelled')
    WHEN 'received' THEN v_target IN ('acknowledged', 'patient_waiting', 'patient_arrived', 'on_hold', 'rejected', 'cancelled')
    WHEN 'acknowledged' THEN v_target IN ('patient_waiting', 'patient_arrived', 'on_hold', 'rejected', 'cancelled')
    WHEN 'patient_waiting' THEN v_target IN ('patient_arrived', 'on_hold', 'rejected', 'cancelled')
    WHEN 'patient_arrived' THEN v_target IN ('in_service', 'on_hold', 'rejected', 'cancelled')
    WHEN 'in_service' THEN v_target IN ('completed', 'returned_to_requesting_department', 'on_hold', 'cancelled')
    WHEN 'on_hold' THEN v_target IN ('sent', 'acknowledged', 'patient_waiting', 'patient_arrived', 'cancelled', 'rejected')
    ELSE false
  END;

  IF NOT v_allowed THEN
    IF v_target = 'in_service' AND v_order.order_status <> 'patient_arrived' THEN
      RAISE EXCEPTION 'Cannot start service before physical patient arrival is acknowledged (current status: %).',
        v_order.order_status USING ERRCODE = 'P0001';
    END IF;
    RAISE EXCEPTION 'Transition from % to % is not permitted on order %.',
      v_order.order_status, v_target, v_order.order_number USING ERRCODE = 'P0001';
  END IF;

  IF v_target IN ('rejected', 'cancelled', 'on_hold') AND length(trim(COALESCE(p_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'A documented reason (at least 3 characters) is required when setting order status to %.',
      v_target USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_branch FROM public.branches WHERE id = v_order.branch_id;
  SELECT * INTO v_dest_dept FROM public.departments WHERE id = v_order.destination_department_id;

  -- If transitioning from created -> sent, ensure destination queue entry exists in 'waiting'
  IF v_target = 'sent' AND v_order.queue_entry_id IS NULL THEN
    v_branch_date := (now() AT TIME ZONE COALESCE(v_branch.timezone, 'Africa/Addis_Ababa'))::date;
    v_queue_seq := public.next_queue_sequence(v_order.branch_id, v_order.destination_department_id, v_branch_date);
    v_queue_num := public.format_queue_number(
      v_branch.code,
      v_dest_dept.code,
      COALESCE(
        v_dest_dept.queue_prefix,
        CASE upper(v_dest_dept.code)
          WHEN 'INVESTIGATION' THEN 'XRAY'
          ELSE left(regexp_replace(upper(v_dest_dept.code), '[^A-Z0-9]', '', 'g'), 6)
        END
      ),
      v_queue_seq
    );

    INSERT INTO public.queue_entries (
      queue_number, queue_sequence, branch_id, visit_id, patient_id,
      department_id, room_id, queue_date, priority, priority_weight,
      priority_reason, queue_status, assigned_employee_id,
      created_by_employee_id, created_by_user_id, notes
    )
    VALUES (
      v_queue_num, v_queue_seq, v_order.branch_id, v_order.visit_id, v_order.patient_id,
      v_order.destination_department_id, COALESCE(p_room_id, v_order.destination_room_id),
      v_branch_date, v_order.priority,
      CASE v_order.priority WHEN 'emergency' THEN 400 WHEN 'urgent' THEN 300 WHEN 'priority' THEN 200 ELSE 100 END,
      v_order.priority_reason, 'waiting', v_order.assigned_employee_id,
      v_emp_id, v_actor_id, 'Enqueued on send of order ' || v_order.order_number
    )
    RETURNING * INTO v_queue;
  END IF;

  UPDATE public.department_orders
  SET order_status = v_target,
      destination_room_id = COALESCE(p_room_id, destination_room_id),
      queue_entry_id = COALESCE(v_queue.id, queue_entry_id),
      sent_at = CASE WHEN v_target = 'sent' THEN COALESCE(sent_at, now()) ELSE sent_at END,
      received_at = CASE WHEN v_target = 'received' THEN COALESCE(received_at, now()) ELSE received_at END,
      acknowledged_at = CASE WHEN v_target IN ('acknowledged', 'patient_waiting', 'patient_arrived') THEN COALESCE(acknowledged_at, now()) ELSE acknowledged_at END,
      acknowledged_by_employee_id = CASE WHEN v_target IN ('acknowledged', 'patient_waiting', 'patient_arrived') THEN COALESCE(acknowledged_by_employee_id, v_emp_id) ELSE acknowledged_by_employee_id END,
      patient_arrived_at = CASE WHEN v_target = 'patient_arrived' THEN COALESCE(patient_arrived_at, now()) ELSE patient_arrived_at END,
      arrival_acknowledged_by_employee_id = CASE WHEN v_target = 'patient_arrived' THEN COALESCE(arrival_acknowledged_by_employee_id, v_emp_id) ELSE arrival_acknowledged_by_employee_id END,
      service_started_at = CASE WHEN v_target = 'in_service' THEN COALESCE(service_started_at, now()) ELSE service_started_at END,
      service_started_by_employee_id = CASE WHEN v_target = 'in_service' THEN COALESCE(service_started_by_employee_id, v_emp_id) ELSE service_started_by_employee_id END,
      completed_at = CASE WHEN v_target IN ('completed', 'returned_to_requesting_department') THEN COALESCE(completed_at, now()) ELSE completed_at END,
      completed_by_employee_id = CASE WHEN v_target IN ('completed', 'returned_to_requesting_department') THEN COALESCE(completed_by_employee_id, v_emp_id) ELSE completed_by_employee_id END,
      completion_notes = COALESCE(NULLIF(trim(COALESCE(p_completion_notes, '')), ''), completion_notes),
      clinical_response_summary = COALESCE(NULLIF(trim(COALESCE(p_clinical_response_summary, '')), ''), clinical_response_summary),
      rejected_at = CASE WHEN v_target = 'rejected' THEN COALESCE(rejected_at, now()) ELSE rejected_at END,
      rejected_by_employee_id = CASE WHEN v_target = 'rejected' THEN COALESCE(rejected_by_employee_id, v_emp_id) ELSE rejected_by_employee_id END,
      rejection_reason = CASE WHEN v_target = 'rejected' THEN trim(p_reason) ELSE rejection_reason END,
      cancelled_at = CASE WHEN v_target = 'cancelled' THEN COALESCE(cancelled_at, now()) ELSE cancelled_at END,
      cancelled_by_employee_id = CASE WHEN v_target = 'cancelled' THEN COALESCE(cancelled_by_employee_id, v_emp_id) ELSE cancelled_by_employee_id END,
      cancellation_reason = CASE WHEN v_target = 'cancelled' THEN trim(p_reason) ELSE cancellation_reason END
  WHERE id = v_order.id
  RETURNING * INTO v_updated;

  -- Synchronize linked queue entry
  IF v_updated.queue_entry_id IS NOT NULL THEN
    IF v_target = 'patient_arrived' THEN
      UPDATE public.queue_entries
      SET queue_status = 'arrived',
          arrived_at = COALESCE(arrived_at, now()),
          arrival_acknowledged_by_employee_id = COALESCE(arrival_acknowledged_by_employee_id, v_emp_id),
          room_id = COALESCE(p_room_id, room_id)
      WHERE id = v_updated.queue_entry_id
        AND queue_status IN ('waiting', 'called', 'recalled', 'skipped');
    ELSIF v_target = 'in_service' THEN
      UPDATE public.queue_entries
      SET queue_status = 'in_service',
          service_started_at = COALESCE(service_started_at, now()),
          room_id = COALESCE(p_room_id, room_id)
      WHERE id = v_updated.queue_entry_id
        AND queue_status = 'arrived';
    ELSIF v_target IN ('completed', 'returned_to_requesting_department') THEN
      UPDATE public.queue_entries
      SET queue_status = 'completed',
          completed_at = COALESCE(completed_at, now())
      WHERE id = v_updated.queue_entry_id
        AND queue_status IN ('arrived', 'in_service');
    ELSIF v_target IN ('cancelled', 'rejected') THEN
      UPDATE public.queue_entries
      SET queue_status = 'cancelled',
          cancelled_at = COALESCE(cancelled_at, now()),
          status_reason = trim(p_reason)
      WHERE id = v_updated.queue_entry_id
        AND queue_status IN ('waiting', 'called', 'recalled', 'arrived', 'skipped');
    END IF;
  END IF;

  INSERT INTO public.order_events (
    order_id, branch_id, previous_status, new_status, event_type,
    reason, notes, actor_employee_id, actor_user_id
  )
  VALUES (
    v_updated.id, v_updated.branch_id, v_order.order_status, v_target,
    'order_' || v_target,
    NULLIF(trim(COALESCE(p_reason, '')), ''),
    COALESCE(NULLIF(trim(COALESCE(p_completion_notes, '')), ''), 'Order transitioned to ' || v_target),
    v_emp_id, v_actor_id
  );

  INSERT INTO public.journey_events (
    journey_id, branch_id, visit_id, department_id, room_id, order_id, queue_entry_id,
    event_type, summary, actor_employee_id, actor_user_id
  )
  VALUES (
    v_updated.journey_id, v_updated.branch_id, v_updated.visit_id,
    v_updated.destination_department_id, v_updated.destination_room_id,
    v_updated.id, v_updated.queue_entry_id,
    'order_' || v_target,
    'Order ' || v_updated.order_number || ' (' || v_dest_dept.name || ') -> ' || v_target || '.',
    v_emp_id, v_actor_id
  );

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, previous_value, new_value, context
  )
  VALUES (
    v_actor_id,
    'order.status_changed',
    'department_order',
    v_updated.id::text,
    v_updated.branch_id,
    jsonb_build_object('order_status', v_order.order_status),
    jsonb_build_object('order_status', v_target, 'reason', NULLIF(trim(COALESCE(p_reason, '')), '')),
    jsonb_build_object('order_number', v_updated.order_number)
  );

  -- Create linked return referral if requested or status is returned_to_requesting_department
  IF v_target = 'returned_to_requesting_department' OR (v_target = 'completed' AND COALESCE(p_create_return_referral, false)) THEN
    SELECT * INTO v_return_dept
    FROM public.departments
    WHERE id = COALESCE(v_updated.return_to_department_id, v_updated.origin_department_id);

    -- Create linked return order using internal logic (bypassing orders.create check only if executed by receiving dept with return capability, or require orders.create/execute)
    v_branch_date := (now() AT TIME ZONE COALESCE(v_branch.timezone, 'Africa/Addis_Ababa'))::date;
    v_queue_seq := public.next_queue_sequence(v_updated.branch_id, v_return_dept.id, v_branch_date);
    v_queue_num := public.format_queue_number(
      v_branch.code,
      v_return_dept.code,
      COALESCE(
        v_return_dept.queue_prefix,
        CASE upper(v_return_dept.code)
          WHEN 'INVESTIGATION' THEN 'XRAY'
          ELSE left(regexp_replace(upper(v_return_dept.code), '[^A-Z0-9]', '', 'g'), 6)
        END
      ),
      v_queue_seq
    );

    INSERT INTO public.queue_entries (
      queue_number, queue_sequence, branch_id, visit_id, patient_id,
      department_id, room_id, queue_date, priority, priority_weight,
      priority_reason, queue_status, assigned_employee_id,
      created_by_employee_id, created_by_user_id, notes
    )
    VALUES (
      v_queue_num, v_queue_seq, v_updated.branch_id, v_updated.visit_id, v_updated.patient_id,
      v_return_dept.id, v_updated.return_to_room_id, v_branch_date,
      v_updated.priority,
      CASE v_updated.priority WHEN 'emergency' THEN 400 WHEN 'urgent' THEN 300 WHEN 'priority' THEN 200 ELSE 100 END,
      v_updated.priority_reason, 'waiting', v_updated.return_to_employee_id,
      v_emp_id, v_actor_id, 'Return referral from order ' || v_updated.order_number
    )
    RETURNING * INTO v_queue;

    INSERT INTO public.department_orders (
      order_number, branch_id, patient_id, visit_id, journey_id,
      origin_department_id, origin_room_id,
      destination_department_id, destination_room_id,
      ordering_employee_id, ordering_user_id, assigned_employee_id,
      queue_entry_id, parent_order_id, is_return_referral,
      order_type, requested_service, clinical_reason, instructions,
      priority, priority_reason, order_status, sent_at
    )
    VALUES (
      public.format_order_number(nextval('public.order_number_seq')),
      v_updated.branch_id, v_updated.patient_id, v_updated.visit_id, v_updated.journey_id,
      v_updated.destination_department_id, v_updated.destination_room_id,
      v_return_dept.id, v_updated.return_to_room_id,
      v_emp_id, v_actor_id, v_updated.return_to_employee_id,
      v_queue.id, v_updated.id, true,
      'return_referral',
      COALESCE(NULLIF(trim(COALESCE(p_return_service, '')), ''), 'Return review: ' || v_updated.requested_service),
      COALESCE(NULLIF(trim(COALESCE(p_return_clinical_reason, '')), ''), 'Completed ' || v_updated.order_number || '; returning patient to requesting department.'),
      v_updated.clinical_response_summary,
      v_updated.priority, v_updated.priority_reason, 'sent', now()
    )
    RETURNING * INTO v_return_order;

    UPDATE public.patient_journeys
    SET current_department_id = v_return_dept.id,
        current_room_id = v_updated.return_to_room_id,
        current_queue_entry_id = v_queue.id,
        current_order_id = v_return_order.id,
        journey_status = 'returning'
    WHERE id = v_updated.journey_id;

    INSERT INTO public.order_events (
      order_id, branch_id, previous_status, new_status, event_type,
      actor_employee_id, actor_user_id, notes
    )
    VALUES (
      v_return_order.id, v_return_order.branch_id, NULL, 'sent', 'return_referral_created',
      v_emp_id, v_actor_id, 'Linked return from ' || v_updated.order_number
    );

    INSERT INTO public.journey_events (
      journey_id, branch_id, visit_id, department_id, room_id, order_id, queue_entry_id,
      event_type, summary, actor_employee_id, actor_user_id
    )
    VALUES (
      v_updated.journey_id, v_updated.branch_id, v_updated.visit_id,
      v_return_dept.id, v_updated.return_to_room_id, v_return_order.id, v_queue.id,
      'return_referral_sent',
      'Return referral ' || v_return_order.order_number || ' sent back to ' || v_return_dept.name || ' (linked to ' || v_updated.order_number || ').',
      v_emp_id, v_actor_id
    );
  END IF;

  RETURN jsonb_build_object(
    'order', to_jsonb(v_updated),
    'return_order', CASE WHEN v_return_order.id IS NOT NULL THEN to_jsonb(v_return_order) ELSE NULL END
  );
END;
$$;

-- 6.5 Audited Emergency / Priority Escalation on Journey + Active Orders + Active Queue
CREATE OR REPLACE FUNCTION public.escalate_journey_priority(
  p_journey_id uuid,
  p_priority text,
  p_reason text
)
RETURNS public.patient_journeys
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_emp_id uuid;
  v_journey public.patient_journeys;
  v_priority text := lower(trim(COALESCE(p_priority, '')));
  v_updated public.patient_journeys;
  v_weight integer;
BEGIN
  SELECT * INTO v_journey FROM public.patient_journeys WHERE id = p_journey_id FOR UPDATE;
  IF v_journey.id IS NULL THEN
    RAISE EXCEPTION 'Patient journey not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_priority NOT IN ('normal', 'priority', 'urgent', 'emergency') THEN
    RAISE EXCEPTION 'Invalid priority level: %.', v_priority USING ERRCODE = '22023';
  END IF;

  IF v_priority = 'emergency' THEN
    v_actor_id := public.require_permission_actor('queues.emergency_override', v_journey.branch_id);
  ELSE
    v_actor_id := public.require_permission_actor('queues.change_priority', v_journey.branch_id);
  END IF;

  IF length(trim(COALESCE(p_reason, ''))) < 5 THEN
    RAISE EXCEPTION 'A documented reason (at least 5 characters) is required when changing journey priority.'
      USING ERRCODE = '22023';
  END IF;

  SELECT id INTO v_emp_id FROM public.employees WHERE user_id = v_actor_id;
  v_weight := CASE v_priority WHEN 'emergency' THEN 400 WHEN 'urgent' THEN 300 WHEN 'priority' THEN 200 ELSE 100 END;

  UPDATE public.patient_journeys
  SET priority = v_priority,
      priority_reason = trim(p_reason),
      priority_changed_by_employee_id = v_emp_id,
      priority_changed_at = now()
  WHERE id = v_journey.id
  RETURNING * INTO v_updated;

  UPDATE public.department_orders
  SET priority = v_priority,
      priority_reason = trim(p_reason)
  WHERE journey_id = v_journey.id
    AND order_status NOT IN ('completed', 'returned_to_requesting_department', 'rejected', 'cancelled');

  UPDATE public.queue_entries
  SET priority = v_priority,
      priority_weight = v_weight,
      priority_reason = trim(p_reason),
      priority_changed_by_employee_id = v_emp_id,
      priority_changed_at = now()
  WHERE visit_id = v_journey.visit_id
    AND queue_status IN ('waiting', 'called', 'recalled', 'arrived', 'skipped');

  INSERT INTO public.journey_events (
    journey_id, branch_id, visit_id, event_type, summary,
    metadata, actor_employee_id, actor_user_id
  )
  VALUES (
    v_journey.id, v_journey.branch_id, v_journey.visit_id,
    'priority_escalated',
    'Journey priority updated from ' || v_journey.priority || ' to ' || v_priority || '.',
    jsonb_build_object('previous_priority', v_journey.priority, 'new_priority', v_priority, 'reason', trim(p_reason)),
    v_emp_id, v_actor_id
  );

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, previous_value, new_value, context
  )
  VALUES (
    v_actor_id,
    'journey.priority_changed',
    'patient_journey',
    v_journey.id::text,
    v_journey.branch_id,
    jsonb_build_object('priority', v_journey.priority),
    jsonb_build_object('priority', v_priority, 'reason', trim(p_reason)),
    jsonb_build_object('visit_id', v_journey.visit_id)
  );

  RETURN v_updated;
END;
$$;

-- 6.6 Record Triage Clinical Intake Assessment
CREATE OR REPLACE FUNCTION public.record_triage_assessment(
  p_branch_id uuid,
  p_visit_id uuid,
  p_triage_department_id uuid,
  p_chief_complaint text,
  p_pain_score integer DEFAULT NULL,
  p_temperature_c numeric DEFAULT NULL,
  p_systolic_bp integer DEFAULT NULL,
  p_diastolic_bp integer DEFAULT NULL,
  p_pulse_bpm integer DEFAULT NULL,
  p_allergy_alert boolean DEFAULT false,
  p_allergy_summary text DEFAULT NULL,
  p_triage_urgency text DEFAULT 'normal',
  p_assessment_notes text DEFAULT NULL,
  p_order_id uuid DEFAULT NULL
)
RETURNS public.triage_assessments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_emp_id uuid;
  v_visit public.visits;
  v_journey public.patient_journeys;
  v_created public.triage_assessments;
BEGIN
  v_actor_id := public.require_permission_actor('triage.record', p_branch_id);
  SELECT id INTO v_emp_id FROM public.employees WHERE user_id = v_actor_id;

  IF NOT public.has_department_queue_access(p_branch_id, p_triage_department_id)
     AND NOT public.has_permission('queues.view_all_departments', p_branch_id) THEN
    RAISE EXCEPTION 'Department access denied for recording triage assessment.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_visit FROM public.visits WHERE id = p_visit_id AND branch_id = p_branch_id;
  IF v_visit.id IS NULL THEN
    RAISE EXCEPTION 'Visit not found in selected branch.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_journey FROM public.patient_journeys WHERE visit_id = v_visit.id;
  IF v_journey.id IS NULL THEN
    INSERT INTO public.patient_journeys (
      branch_id, patient_id, visit_id, workflow_definition_id, journey_status,
      current_department_id, created_by_employee_id
    )
    VALUES (
      p_branch_id, v_visit.patient_id, v_visit.id,
      public.resolve_branch_workflow_definition(p_branch_id),
      'in_department', p_triage_department_id, v_emp_id
    )
    RETURNING * INTO v_journey;
  END IF;

  INSERT INTO public.triage_assessments (
    branch_id, patient_id, visit_id, journey_id, order_id,
    triage_department_id, chief_complaint, pain_score,
    temperature_c, systolic_bp, diastolic_bp, pulse_bpm,
    allergy_alert, allergy_summary, triage_urgency,
    assessment_notes, recorded_by_employee_id, recorded_by_user_id
  )
  VALUES (
    p_branch_id, v_visit.patient_id, v_visit.id, v_journey.id, p_order_id,
    p_triage_department_id, trim(p_chief_complaint), p_pain_score,
    p_temperature_c, p_systolic_bp, p_diastolic_bp, p_pulse_bpm,
    COALESCE(p_allergy_alert, false),
    NULLIF(trim(COALESCE(p_allergy_summary, '')), ''),
    lower(trim(COALESCE(p_triage_urgency, 'normal'))),
    NULLIF(trim(COALESCE(p_assessment_notes, '')), ''),
    v_emp_id, v_actor_id
  )
  RETURNING * INTO v_created;

  INSERT INTO public.journey_events (
    journey_id, branch_id, visit_id, department_id, order_id,
    event_type, summary, actor_employee_id, actor_user_id
  )
  VALUES (
    v_journey.id, p_branch_id, v_visit.id, p_triage_department_id, p_order_id,
    'triage_recorded',
    'Triage assessment recorded.',
    v_emp_id, v_actor_id
  );

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, new_value, context
  )
  VALUES (
    v_actor_id,
    'triage.assessment_recorded',
    'triage_assessment',
    v_created.id::text,
    p_branch_id,
    jsonb_build_object(
      'visit_id', v_visit.id,
      'triage_urgency', v_created.triage_urgency,
      'allergy_alert', v_created.allergy_alert
    ),
    jsonb_build_object('source', 'record_triage_assessment')
  );

  RETURN v_created;
END;
$$;

-- 6.7 Authorized Visit Journey Completion (Enforces Open Order & Queue Guard)
CREATE OR REPLACE FUNCTION public.complete_patient_visit_journey(
  p_journey_id uuid,
  p_completion_notes text DEFAULT NULL,
  p_cancel_remaining_open boolean DEFAULT false,
  p_cancel_reason text DEFAULT NULL
)
RETURNS public.patient_journeys
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_emp_id uuid;
  v_journey public.patient_journeys;
  v_open_orders integer;
  v_open_queues integer;
  v_updated public.patient_journeys;
BEGIN
  SELECT * INTO v_journey FROM public.patient_journeys WHERE id = p_journey_id FOR UPDATE;
  IF v_journey.id IS NULL THEN
    RAISE EXCEPTION 'Patient journey not found.' USING ERRCODE = 'P0002';
  END IF;

  v_actor_id := public.require_permission_actor('journeys.manage', v_journey.branch_id);
  SELECT id INTO v_emp_id FROM public.employees WHERE user_id = v_actor_id;

  IF v_journey.journey_status IN ('completed', 'cancelled') THEN
    RAISE EXCEPTION 'Journey is already %.', v_journey.journey_status USING ERRCODE = 'P0001';
  END IF;

  SELECT count(*) INTO v_open_orders
  FROM public.department_orders
  WHERE journey_id = v_journey.id
    AND order_status IN (
      'created', 'sent', 'received', 'acknowledged',
      'patient_waiting', 'patient_arrived', 'in_service', 'on_hold'
    );

  SELECT count(*) INTO v_open_queues
  FROM public.queue_entries
  WHERE visit_id = v_journey.visit_id
    AND queue_status IN ('waiting', 'called', 'recalled', 'arrived', 'in_service', 'skipped');

  IF (v_open_orders > 0 OR v_open_queues > 0) AND NOT COALESCE(p_cancel_remaining_open, false) THEN
    RAISE EXCEPTION 'Cannot complete visit journey while % open department order(s) and % active queue entry(ies) remain.',
      v_open_orders, v_open_queues USING ERRCODE = 'P0001';
  END IF;

  IF COALESCE(p_cancel_remaining_open, false) AND (v_open_orders > 0 OR v_open_queues > 0) THEN
    PERFORM public.require_permission_actor('orders.cancel', v_journey.branch_id);
    IF length(trim(COALESCE(p_cancel_reason, ''))) < 5 THEN
      RAISE EXCEPTION 'A documented reason (at least 5 characters) is required to close remaining open orders/queues.'
        USING ERRCODE = '22023';
    END IF;

    UPDATE public.department_orders
    SET order_status = 'cancelled',
        cancelled_at = now(),
        cancelled_by_employee_id = v_emp_id,
        cancellation_reason = trim(p_cancel_reason)
    WHERE journey_id = v_journey.id
      AND order_status IN (
        'created', 'sent', 'received', 'acknowledged',
        'patient_waiting', 'patient_arrived', 'in_service', 'on_hold'
      );

    UPDATE public.queue_entries
    SET queue_status = 'cancelled',
        cancelled_at = now(),
        status_reason = trim(p_cancel_reason)
    WHERE visit_id = v_journey.visit_id
      AND queue_status IN ('waiting', 'called', 'recalled', 'arrived', 'in_service', 'skipped');
  END IF;

  UPDATE public.patient_journeys
  SET journey_status = 'completed',
      completed_at = now(),
      completed_by_employee_id = v_emp_id,
      completion_notes = NULLIF(trim(COALESCE(p_completion_notes, '')), '')
  WHERE id = v_journey.id
  RETURNING * INTO v_updated;

  UPDATE public.visits
  SET visit_status = 'completed',
      closed_at = COALESCE(closed_at, now())
  WHERE id = v_journey.visit_id
    AND visit_status NOT IN ('completed', 'closed', 'cancelled');

  INSERT INTO public.journey_events (
    journey_id, branch_id, visit_id, event_type, summary, actor_employee_id, actor_user_id
  )
  VALUES (
    v_journey.id, v_journey.branch_id, v_journey.visit_id,
    'journey_completed',
    'Patient visit journey completed.',
    v_emp_id, v_actor_id
  );

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, previous_value, new_value, context
  )
  VALUES (
    v_actor_id,
    'journey.completed',
    'patient_journey',
    v_journey.id::text,
    v_journey.branch_id,
    jsonb_build_object('journey_status', v_journey.journey_status),
    jsonb_build_object('journey_status', 'completed', 'cancel_remaining_open', COALESCE(p_cancel_remaining_open, false)),
    jsonb_build_object('visit_id', v_journey.visit_id)
  );

  RETURN v_updated;
END;
$$;

-- 6.8 Safe Branch Active Journeys Directory RPC (respects patient identity privacy)
CREATE OR REPLACE FUNCTION public.list_branch_patient_journeys(
  p_branch_id uuid,
  p_include_terminal boolean DEFAULT false
)
RETURNS TABLE (
  journey_id uuid,
  visit_id uuid,
  visit_number text,
  visit_status text,
  patient_id uuid,
  patient_number text,
  patient_name text,
  journey_status text,
  priority text,
  priority_reason text,
  current_department_id uuid,
  current_department_name text,
  current_department_type text,
  current_room_id uuid,
  current_room_name text,
  current_queue_number text,
  current_queue_status text,
  open_orders_count bigint,
  completed_orders_count bigint,
  started_at timestamptz,
  completed_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.require_permission_actor('journeys.view', p_branch_id);

  RETURN QUERY
  SELECT
    pj.id,
    pj.visit_id,
    v.visit_number,
    v.visit_status,
    pj.patient_id,
    p.patient_number,
    p.full_name,
    pj.journey_status,
    pj.priority,
    pj.priority_reason,
    pj.current_department_id,
    d.name,
    d.department_type,
    pj.current_room_id,
    rm.name,
    qe.queue_number,
    qe.queue_status,
    (SELECT count(*) FROM public.department_orders o
     WHERE o.journey_id = pj.id
       AND o.order_status NOT IN ('completed', 'returned_to_requesting_department', 'rejected', 'cancelled')) AS open_orders_count,
    (SELECT count(*) FROM public.department_orders o
     WHERE o.journey_id = pj.id
       AND o.order_status IN ('completed', 'returned_to_requesting_department')) AS completed_orders_count,
    pj.started_at,
    pj.completed_at
  FROM public.patient_journeys pj
  JOIN public.visits v ON v.id = pj.visit_id
  JOIN public.patients p ON p.id = pj.patient_id
  LEFT JOIN public.departments d ON d.id = pj.current_department_id
  LEFT JOIN public.rooms rm ON rm.id = pj.current_room_id
  LEFT JOIN public.queue_entries qe ON qe.id = pj.current_queue_entry_id
  WHERE pj.branch_id = p_branch_id
    AND (COALESCE(p_include_terminal, false) OR pj.journey_status NOT IN ('completed', 'cancelled'))
  ORDER BY
    CASE pj.priority WHEN 'emergency' THEN 1 WHEN 'urgent' THEN 2 WHEN 'priority' THEN 3 ELSE 4 END ASC,
    pj.started_at DESC
  LIMIT 150;
END;
$$;

-- 6.9 Safe Department Order Board RPC (branch + department scoped)
CREATE OR REPLACE FUNCTION public.list_branch_department_orders(
  p_branch_id uuid,
  p_department_id uuid DEFAULT NULL,
  p_include_terminal boolean DEFAULT false
)
RETURNS TABLE (
  order_id uuid,
  order_number text,
  visit_id uuid,
  visit_number text,
  journey_id uuid,
  patient_id uuid,
  patient_number text,
  patient_name text,
  origin_department_id uuid,
  origin_department_name text,
  origin_room_id uuid,
  origin_room_name text,
  destination_department_id uuid,
  destination_department_name text,
  destination_department_type text,
  destination_room_id uuid,
  destination_room_name text,
  ordering_employee_id uuid,
  ordering_employee_name text,
  queue_entry_id uuid,
  queue_number text,
  queue_status text,
  parent_order_id uuid,
  is_return_referral boolean,
  order_type text,
  requested_service text,
  clinical_reason text,
  instructions text,
  priority text,
  priority_reason text,
  order_status text,
  completion_notes text,
  clinical_response_summary text,
  rejection_reason text,
  cancellation_reason text,
  created_at timestamptz,
  sent_at timestamptz,
  acknowledged_at timestamptz,
  patient_arrived_at timestamptz,
  service_started_at timestamptz,
  completed_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_can_all_depts boolean;
BEGIN
  PERFORM public.require_permission_actor('orders.view', p_branch_id);
  v_can_all_depts := public.has_permission('queues.view_all_departments', p_branch_id);

  RETURN QUERY
  SELECT
    o.id,
    o.order_number,
    o.visit_id,
    v.visit_number,
    o.journey_id,
    o.patient_id,
    p.patient_number,
    p.full_name,
    o.origin_department_id,
    od.name,
    o.origin_room_id,
    orm.name,
    o.destination_department_id,
    dd.name,
    dd.department_type,
    o.destination_room_id,
    drm.name,
    o.ordering_employee_id,
    oe.full_name,
    o.queue_entry_id,
    qe.queue_number,
    qe.queue_status,
    o.parent_order_id,
    o.is_return_referral,
    o.order_type,
    o.requested_service,
    o.clinical_reason,
    o.instructions,
    o.priority,
    o.priority_reason,
    o.order_status,
    o.completion_notes,
    o.clinical_response_summary,
    o.rejection_reason,
    o.cancellation_reason,
    o.created_at,
    o.sent_at,
    o.acknowledged_at,
    o.patient_arrived_at,
    o.service_started_at,
    o.completed_at
  FROM public.department_orders o
  JOIN public.visits v ON v.id = o.visit_id
  JOIN public.patients p ON p.id = o.patient_id
  JOIN public.departments od ON od.id = o.origin_department_id
  LEFT JOIN public.rooms orm ON orm.id = o.origin_room_id
  JOIN public.departments dd ON dd.id = o.destination_department_id
  LEFT JOIN public.rooms drm ON drm.id = o.destination_room_id
  JOIN public.employees oe ON oe.id = o.ordering_employee_id
  LEFT JOIN public.queue_entries qe ON qe.id = o.queue_entry_id
  WHERE o.branch_id = p_branch_id
    AND (
      p_department_id IS NULL
      OR o.destination_department_id = p_department_id
      OR o.origin_department_id = p_department_id
    )
    AND (
      v_can_all_depts
      OR public.has_department_queue_access(o.branch_id, o.destination_department_id)
      OR public.has_department_queue_access(o.branch_id, o.origin_department_id)
    )
    AND (
      COALESCE(p_include_terminal, false)
      OR o.order_status NOT IN ('completed', 'returned_to_requesting_department', 'rejected', 'cancelled')
    )
  ORDER BY
    CASE o.priority WHEN 'emergency' THEN 1 WHEN 'urgent' THEN 2 WHEN 'priority' THEN 3 ELSE 4 END ASC,
    o.created_at DESC
  LIMIT 200;
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. Function Grants & Realtime Publication
-- ----------------------------------------------------------------------------

REVOKE ALL ON FUNCTION public.resolve_branch_workflow_definition(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.list_branch_workflow_transitions(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.upsert_workflow_transition(uuid, text, text, text, text, boolean, boolean, boolean, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_department_order(uuid, uuid, uuid, uuid, text, text, text, uuid, uuid, uuid, text, text, text, boolean, boolean, uuid, boolean, uuid, uuid, uuid, boolean, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.transition_department_order(uuid, text, uuid, text, text, text, boolean, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.escalate_journey_priority(uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_triage_assessment(uuid, uuid, uuid, text, integer, numeric, integer, integer, integer, boolean, text, text, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.complete_patient_visit_journey(uuid, text, boolean, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.list_branch_patient_journeys(uuid, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.list_branch_department_orders(uuid, uuid, boolean) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.list_branch_workflow_transitions(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_workflow_transition(uuid, text, text, text, text, boolean, boolean, boolean, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_department_order(uuid, uuid, uuid, uuid, text, text, text, uuid, uuid, uuid, text, text, text, boolean, boolean, uuid, boolean, uuid, uuid, uuid, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.transition_department_order(uuid, text, uuid, text, text, text, boolean, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.escalate_journey_priority(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_triage_assessment(uuid, uuid, uuid, text, integer, numeric, integer, integer, integer, boolean, text, text, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_patient_visit_journey(uuid, text, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_branch_patient_journeys(uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_branch_department_orders(uuid, uuid, boolean) TO authenticated;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'workflow_definitions',
    'workflow_transitions',
    'patient_journeys',
    'journey_events',
    'department_orders',
    'order_events',
    'triage_assessments'
  ]
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END;
$$;

