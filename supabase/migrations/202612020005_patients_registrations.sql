-- ============================================================================
-- Phase 2 (Step 5): Patient Identity, Branch Registrations, Online Requests &
-- Minimal Visits (Portable Standard PostgreSQL + Strict Branch/RBAC RLS)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Normalization Helpers & Atomic Identifier Sequences / Counters
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.normalize_phone_number(p_phone text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_digits text;
BEGIN
  v_digits := regexp_replace(COALESCE(p_phone, ''), '[^0-9]', '', 'g');
  IF v_digits = '' THEN
    RETURN NULL;
  END IF;

  IF v_digits LIKE '00%' THEN
    v_digits := substr(v_digits, 3);
  END IF;

  -- Canonicalize local Ethiopian mobile prefixes (09.../07...) with +251/251
  IF v_digits ~ '^0[79][0-9]{8}$' THEN
    v_digits := '251' || substr(v_digits, 2);
  END IF;

  RETURN NULLIF(v_digits, '');
END;
$$;

CREATE OR REPLACE FUNCTION public.normalize_person_name(p_name text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT NULLIF(trim(regexp_replace(lower(COALESCE(p_name, '')), '\s+', ' ', 'g')), '');
$$;

CREATE SEQUENCE IF NOT EXISTS public.patient_number_seq
  START WITH 1
  INCREMENT BY 1
  NO MINVALUE
  NO MAXVALUE
  NO CYCLE;

CREATE TABLE IF NOT EXISTS public.daily_branch_counters (
  counter_type text NOT NULL
    CHECK (counter_type IN ('registration_request', 'visit')),
  branch_id uuid NOT NULL
    REFERENCES public.branches(id) ON DELETE RESTRICT,
  counter_date date NOT NULL,
  last_value bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (counter_type, branch_id, counter_date)
);

CREATE OR REPLACE FUNCTION public.next_branch_daily_counter(
  p_counter_type text,
  p_branch_id uuid,
  p_counter_date date
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_next bigint;
BEGIN
  INSERT INTO public.daily_branch_counters (
    counter_type,
    branch_id,
    counter_date,
    last_value,
    updated_at
  )
  VALUES (
    p_counter_type,
    p_branch_id,
    p_counter_date,
    1,
    now()
  )
  ON CONFLICT (counter_type, branch_id, counter_date) DO UPDATE
    SET last_value = public.daily_branch_counters.last_value + 1,
        updated_at = now()
  RETURNING last_value INTO v_next;

  RETURN v_next;
END;
$$;

CREATE TABLE IF NOT EXISTS public.public_submission_rate_limits (
  bucket_key text PRIMARY KEY,
  window_started_at timestamptz NOT NULL DEFAULT now(),
  request_count integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 2. Global Patients, Contacts, Branch Registrations, Requests & Minimal Visits
-- ----------------------------------------------------------------------------

-- Global permanent patient identity (1 record across all branches; never recreated per branch)
CREATE TABLE IF NOT EXISTS public.patients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_seq_number bigint NOT NULL UNIQUE,
  patient_number text NOT NULL UNIQUE,
  first_name text NOT NULL,
  middle_name text,
  last_name text NOT NULL,
  full_name text NOT NULL,
  normalized_full_name text NOT NULL,
  date_of_birth date,
  sex text NOT NULL DEFAULT 'unknown'
    CHECK (sex IN ('male', 'female', 'other', 'unknown')),
  phone text NOT NULL,
  normalized_phone text NOT NULL,
  alternative_phone text,
  normalized_alternative_phone text,
  email text,
  city text,
  subcity text,
  address_line text,
  emergency_contact_name text,
  emergency_contact_phone text,
  emergency_contact_relation text,
  identity_verification_status text NOT NULL DEFAULT 'verified'
    CHECK (identity_verification_status IN ('unverified', 'verified', 'needs_review')),
  is_active boolean NOT NULL DEFAULT true,
  primary_branch_id uuid
    REFERENCES public.branches(id) ON DELETE RESTRICT,
  created_by_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  created_by_user_id uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_patients_number_format
    CHECK (patient_number ~ '^DSD-P-[0-9]{7,}$'),
  CONSTRAINT chk_patients_first_name_nonempty
    CHECK (char_length(trim(first_name)) >= 1),
  CONSTRAINT chk_patients_last_name_nonempty
    CHECK (char_length(trim(last_name)) >= 1),
  CONSTRAINT chk_patients_phone_nonempty
    CHECK (char_length(trim(phone)) >= 6),
  CONSTRAINT chk_patients_dob_range
    CHECK (
      date_of_birth IS NULL
      OR (date_of_birth >= DATE '1900-01-01' AND date_of_birth <= CURRENT_DATE)
    )
);

CREATE INDEX IF NOT EXISTS idx_patients_normalized_phone
  ON public.patients (normalized_phone);

CREATE INDEX IF NOT EXISTS idx_patients_normalized_alt_phone
  ON public.patients (normalized_alternative_phone)
  WHERE normalized_alternative_phone IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_patients_normalized_name
  ON public.patients (normalized_full_name);

CREATE INDEX IF NOT EXISTS idx_patients_dob
  ON public.patients (date_of_birth)
  WHERE date_of_birth IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_patients_active
  ON public.patients (is_active, created_at DESC);

CREATE OR REPLACE FUNCTION public.sync_patient_derived_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.first_name := trim(NEW.first_name);
  NEW.middle_name := NULLIF(trim(COALESCE(NEW.middle_name, '')), '');
  NEW.last_name := trim(NEW.last_name);
  NEW.full_name := trim(
    concat_ws(' ', NEW.first_name, NEW.middle_name, NEW.last_name)
  );
  NEW.normalized_full_name := COALESCE(
    public.normalize_person_name(NEW.full_name),
    lower(NEW.first_name || ' ' || NEW.last_name)
  );
  NEW.phone := trim(NEW.phone);
  NEW.normalized_phone := public.normalize_phone_number(NEW.phone);
  IF NEW.normalized_phone IS NULL OR char_length(NEW.normalized_phone) < 6 THEN
    RAISE EXCEPTION 'Patient primary phone number must contain at least 6 digits.'
      USING ERRCODE = '22023';
  END IF;

  NEW.alternative_phone := NULLIF(trim(COALESCE(NEW.alternative_phone, '')), '');
  NEW.normalized_alternative_phone := public.normalize_phone_number(NEW.alternative_phone);
  NEW.email := NULLIF(lower(trim(COALESCE(NEW.email, ''))), '');

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_patients_sync_derived ON public.patients;
CREATE TRIGGER trg_patients_sync_derived
  BEFORE INSERT OR UPDATE ON public.patients
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_patient_derived_fields();

DROP TRIGGER IF EXISTS trg_patients_updated_at ON public.patients;
CREATE TRIGGER trg_patients_updated_at
  BEFORE UPDATE ON public.patients
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Secondary / emergency / guardian patient contact entries
CREATE TABLE IF NOT EXISTS public.patient_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL
    REFERENCES public.patients(id) ON DELETE CASCADE,
  contact_type text NOT NULL
    CHECK (contact_type IN ('primary', 'secondary', 'emergency', 'guardian')),
  contact_name text,
  relationship text,
  phone text NOT NULL,
  normalized_phone text NOT NULL,
  email text,
  is_primary boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_patient_contacts_phone_nonempty
    CHECK (char_length(trim(phone)) >= 6)
);

CREATE INDEX IF NOT EXISTS idx_patient_contacts_patient
  ON public.patient_contacts (patient_id, is_active);

CREATE INDEX IF NOT EXISTS idx_patient_contacts_phone
  ON public.patient_contacts (normalized_phone);

CREATE OR REPLACE FUNCTION public.sync_patient_contact_derived_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.phone := trim(NEW.phone);
  NEW.normalized_phone := public.normalize_phone_number(NEW.phone);
  IF NEW.normalized_phone IS NULL OR char_length(NEW.normalized_phone) < 6 THEN
    RAISE EXCEPTION 'Contact phone number must contain at least 6 digits.'
      USING ERRCODE = '22023';
  END IF;
  NEW.contact_name := NULLIF(trim(COALESCE(NEW.contact_name, '')), '');
  NEW.relationship := NULLIF(trim(COALESCE(NEW.relationship, '')), '');
  NEW.email := NULLIF(lower(trim(COALESCE(NEW.email, ''))), '');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_patient_contacts_sync_derived ON public.patient_contacts;
CREATE TRIGGER trg_patient_contacts_sync_derived
  BEFORE INSERT OR UPDATE ON public.patient_contacts
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_patient_contact_derived_fields();

DROP TRIGGER IF EXISTS trg_patient_contacts_updated_at ON public.patient_contacts;
CREATE TRIGGER trg_patient_contacts_updated_at
  BEFORE UPDATE ON public.patient_contacts
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Branch-specific registration per patient (mirrors patient_seq_number-BRANCH_CODE)
CREATE TABLE IF NOT EXISTS public.patient_branch_registrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL
    REFERENCES public.patients(id) ON DELETE RESTRICT,
  branch_id uuid NOT NULL
    REFERENCES public.branches(id) ON DELETE RESTRICT,
  registration_number text NOT NULL UNIQUE,
  registration_status text NOT NULL DEFAULT 'active'
    CHECK (registration_status IN ('active', 'inactive', 'suspended')),
  registration_source text NOT NULL
    CHECK (registration_source IN ('online', 'walk_in', 'transfer', 'referral')),
  registered_at timestamptz NOT NULL DEFAULT now(),
  verified_by_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  verified_by_user_id uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  verified_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_pbr_registration_number_format
    CHECK (registration_number ~ '^[0-9]{7,}-[A-Z0-9]{2,10}$'),
  CONSTRAINT uq_pbr_branch_reg_number
    UNIQUE (branch_id, registration_number),
  CONSTRAINT uq_pbr_id_patient_branch
    UNIQUE (id, patient_id, branch_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_pbr_active_patient_branch
  ON public.patient_branch_registrations (patient_id, branch_id)
  WHERE registration_status = 'active';

CREATE INDEX IF NOT EXISTS idx_pbr_branch_status
  ON public.patient_branch_registrations (branch_id, registration_status, registered_at DESC);

CREATE INDEX IF NOT EXISTS idx_pbr_patient
  ON public.patient_branch_registrations (patient_id);

DROP TRIGGER IF EXISTS trg_pbr_updated_at ON public.patient_branch_registrations;
CREATE TRIGGER trg_pbr_updated_at
  BEFORE UPDATE ON public.patient_branch_registrations
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Online registration requests (separate pre-verification entity routed to target branch)
CREATE TABLE IF NOT EXISTS public.registration_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_number text NOT NULL UNIQUE,
  status_lookup_code_hash text NOT NULL,
  idempotency_key text,
  branch_id uuid NOT NULL
    REFERENCES public.branches(id) ON DELETE RESTRICT,
  first_name text NOT NULL,
  middle_name text,
  last_name text NOT NULL,
  full_name text NOT NULL,
  normalized_full_name text NOT NULL,
  date_of_birth date,
  sex text NOT NULL DEFAULT 'unknown'
    CHECK (sex IN ('male', 'female', 'other', 'unknown')),
  phone text NOT NULL,
  normalized_phone text NOT NULL,
  alternative_phone text,
  normalized_alternative_phone text,
  email text,
  city text,
  subcity text,
  address_line text,
  emergency_contact_name text,
  emergency_contact_phone text,
  emergency_contact_relation text,
  preferred_visit_notes text,
  request_status text NOT NULL DEFAULT 'submitted'
    CHECK (
      request_status IN (
        'submitted',
        'under_review',
        'awaiting_patient_information',
        'duplicate_suspected',
        'approved',
        'rejected',
        'cancelled'
      )
    ),
  verification_status text NOT NULL DEFAULT 'pending'
    CHECK (verification_status IN ('pending', 'in_progress', 'verified', 'rejected', 'cancelled')),
  submission_channel text NOT NULL DEFAULT 'online_public'
    CHECK (submission_channel IN ('online_public', 'staff_intake')),
  submitted_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  reviewed_by_user_id uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  rejection_reason text,
  review_notes text,
  duplicate_review_decision text NOT NULL DEFAULT 'none_checked'
    CHECK (
      duplicate_review_decision IN (
        'none_checked',
        'no_match_create_new',
        'matched_existing_patient',
        'distinct_person_confirmed',
        'rejected_as_duplicate'
      )
    ),
  duplicate_review_notes text,
  linked_patient_id uuid
    REFERENCES public.patients(id) ON DELETE RESTRICT,
  linked_branch_registration_id uuid
    REFERENCES public.patient_branch_registrations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_reg_requests_ref_format
    CHECK (reference_number ~ '^REG-[0-9]{8}-[0-9]{5,}-[A-Z0-9]{2,10}$'),
  CONSTRAINT chk_reg_requests_first_name_nonempty
    CHECK (char_length(trim(first_name)) >= 1),
  CONSTRAINT chk_reg_requests_last_name_nonempty
    CHECK (char_length(trim(last_name)) >= 1),
  CONSTRAINT chk_reg_requests_phone_nonempty
    CHECK (char_length(trim(phone)) >= 6),
  CONSTRAINT chk_reg_requests_dob_range
    CHECK (
      date_of_birth IS NULL
      OR (date_of_birth >= DATE '1900-01-01' AND date_of_birth <= CURRENT_DATE)
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_registration_requests_idempotency
  ON public.registration_requests (branch_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_registration_requests_branch_status
  ON public.registration_requests (branch_id, request_status, submitted_at DESC);

CREATE INDEX IF NOT EXISTS idx_registration_requests_norm_phone
  ON public.registration_requests (normalized_phone);

CREATE INDEX IF NOT EXISTS idx_registration_requests_norm_name
  ON public.registration_requests (normalized_full_name);

CREATE OR REPLACE FUNCTION public.sync_registration_request_derived_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.first_name := trim(NEW.first_name);
  NEW.middle_name := NULLIF(trim(COALESCE(NEW.middle_name, '')), '');
  NEW.last_name := trim(NEW.last_name);
  NEW.full_name := trim(
    concat_ws(' ', NEW.first_name, NEW.middle_name, NEW.last_name)
  );
  NEW.normalized_full_name := COALESCE(
    public.normalize_person_name(NEW.full_name),
    lower(NEW.first_name || ' ' || NEW.last_name)
  );
  NEW.phone := trim(NEW.phone);
  NEW.normalized_phone := public.normalize_phone_number(NEW.phone);
  IF NEW.normalized_phone IS NULL OR char_length(NEW.normalized_phone) < 6 THEN
    RAISE EXCEPTION 'Phone number must contain at least 6 digits.'
      USING ERRCODE = '22023';
  END IF;
  NEW.alternative_phone := NULLIF(trim(COALESCE(NEW.alternative_phone, '')), '');
  NEW.normalized_alternative_phone := public.normalize_phone_number(NEW.alternative_phone);
  NEW.email := NULLIF(lower(trim(COALESCE(NEW.email, ''))), '');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_reg_requests_sync_derived ON public.registration_requests;
CREATE TRIGGER trg_reg_requests_sync_derived
  BEFORE INSERT OR UPDATE ON public.registration_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_registration_request_derived_fields();

DROP TRIGGER IF EXISTS trg_reg_requests_updated_at ON public.registration_requests;
CREATE TRIGGER trg_reg_requests_updated_at
  BEFORE UPDATE ON public.registration_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Minimal Step 5 Visits Table (daily per-branch visit counter YYYYMMDD-NNNNN-BRANCH)
-- Full check-in, appointment conversion, queues & patient journeys belong to Phase 3.
CREATE TABLE IF NOT EXISTS public.visits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_number text NOT NULL UNIQUE,
  patient_id uuid NOT NULL
    REFERENCES public.patients(id) ON DELETE RESTRICT,
  branch_id uuid NOT NULL
    REFERENCES public.branches(id) ON DELETE RESTRICT,
  branch_registration_id uuid NOT NULL,
  registration_request_id uuid
    REFERENCES public.registration_requests(id) ON DELETE RESTRICT,
  visit_type text NOT NULL DEFAULT 'walk_in'
    CHECK (visit_type IN ('walk_in', 'scheduled', 'follow_up', 'emergency')),
  visit_status text NOT NULL DEFAULT 'registered'
    CHECK (visit_status IN ('registered', 'checked_in', 'in_progress', 'completed', 'cancelled')),
  registered_at timestamptz NOT NULL DEFAULT now(),
  registered_by_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  registered_by_user_id uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_visits_number_format
    CHECK (visit_number ~ '^[0-9]{8}-[0-9]{5,}-[A-Z0-9]{2,10}$'),
  CONSTRAINT fk_visits_same_patient_branch_registration
    FOREIGN KEY (branch_registration_id, patient_id, branch_id)
    REFERENCES public.patient_branch_registrations(id, patient_id, branch_id)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_visits_branch_registered_at
  ON public.visits (branch_id, registered_at DESC);

CREATE INDEX IF NOT EXISTS idx_visits_patient
  ON public.visits (patient_id, registered_at DESC);

DROP TRIGGER IF EXISTS trg_visits_updated_at ON public.visits;
CREATE TRIGGER trg_visits_updated_at
  BEFORE UPDATE ON public.visits
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. New Granular Permissions & Least-Privilege Role Assignments
-- ----------------------------------------------------------------------------

INSERT INTO public.permissions (code, module, name, description, is_active)
VALUES
  ('patients.view', 'patients', 'View patients', 'View patient profiles and permitted demographic details.', true),
  ('patients.search', 'patients', 'Search patients', 'Search global/branch patients and inspect possible duplicate matches.', true),
  ('patients.create', 'patients', 'Create patients', 'Create new permanent global patient records.', true),
  ('patients.update', 'patients', 'Update patients', 'Update permitted patient demographic and contact details.', true),
  ('patient_registrations.view', 'patients', 'View registrations', 'View branch patient registrations and incoming registration requests.', true),
  ('patient_registrations.create', 'patients', 'Register walk-in patients', 'Register existing or new walk-in patients at authorized branches.', true),
  ('patient_registrations.verify', 'patients', 'Verify & approve registrations', 'Review duplicates, verify online requests, and approve branch registrations.', true),
  ('patient_registrations.reject', 'patients', 'Reject or hold registrations', 'Mark awaiting info, suspect duplicate, reject, or cancel registration requests.', true),
  ('visits.view', 'visits', 'View visits', 'View patient visits within authorized branches.', true),
  ('visits.create', 'visits', 'Create initial visits', 'Open minimal walk-in visit records for registered patients.', true)
ON CONFLICT ((lower(code))) DO UPDATE
  SET module = EXCLUDED.module,
      name = EXCLUDED.name,
      description = EXCLUDED.description;

WITH matrix(role_code, perm_code) AS (
  VALUES
    -- Central Super Administrator: full cross-branch patient governance
    ('CENTRAL_SUPER_ADMIN', 'patients.view'),
    ('CENTRAL_SUPER_ADMIN', 'patients.search'),
    ('CENTRAL_SUPER_ADMIN', 'patients.create'),
    ('CENTRAL_SUPER_ADMIN', 'patients.update'),
    ('CENTRAL_SUPER_ADMIN', 'patient_registrations.view'),
    ('CENTRAL_SUPER_ADMIN', 'patient_registrations.create'),
    ('CENTRAL_SUPER_ADMIN', 'patient_registrations.verify'),
    ('CENTRAL_SUPER_ADMIN', 'patient_registrations.reject'),
    ('CENTRAL_SUPER_ADMIN', 'visits.view'),
    ('CENTRAL_SUPER_ADMIN', 'visits.create'),

    -- Branch Manager: branch-scoped patient & registration supervision
    ('BRANCH_MANAGER', 'patients.view'),
    ('BRANCH_MANAGER', 'patients.search'),
    ('BRANCH_MANAGER', 'patients.create'),
    ('BRANCH_MANAGER', 'patients.update'),
    ('BRANCH_MANAGER', 'patient_registrations.view'),
    ('BRANCH_MANAGER', 'patient_registrations.create'),
    ('BRANCH_MANAGER', 'patient_registrations.verify'),
    ('BRANCH_MANAGER', 'patient_registrations.reject'),
    ('BRANCH_MANAGER', 'visits.view'),
    ('BRANCH_MANAGER', 'visits.create'),

    -- Receptionist: primary front-desk search, duplicate review, online verification & walk-in workflows
    ('RECEPTIONIST', 'patients.view'),
    ('RECEPTIONIST', 'patients.search'),
    ('RECEPTIONIST', 'patients.create'),
    ('RECEPTIONIST', 'patients.update'),
    ('RECEPTIONIST', 'patient_registrations.view'),
    ('RECEPTIONIST', 'patient_registrations.create'),
    ('RECEPTIONIST', 'patient_registrations.verify'),
    ('RECEPTIONIST', 'patient_registrations.reject'),
    ('RECEPTIONIST', 'visits.view'),
    ('RECEPTIONIST', 'visits.create'),

    -- Records / Reporting Officer: read-only records search & oversight in assigned branches
    ('RECORDS_REPORTING_OFFICER', 'patients.view'),
    ('RECORDS_REPORTING_OFFICER', 'patients.search'),
    ('RECORDS_REPORTING_OFFICER', 'patient_registrations.view'),
    ('RECORDS_REPORTING_OFFICER', 'visits.view'),

    -- Auditor: strict global read-only compliance visibility
    ('AUDITOR', 'patients.view'),
    ('AUDITOR', 'patient_registrations.view'),
    ('AUDITOR', 'visits.view')
)
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM matrix m
JOIN public.roles r ON upper(r.code) = m.role_code
JOIN public.permissions p ON lower(p.code) = m.perm_code
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- Allow global patient-oversight holders (e.g., Auditor with patients.view) in has_branch_access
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
            'visits.view'
          )
      )
    );
$$;

-- ----------------------------------------------------------------------------
-- 4. Enable RLS & Lock Down Direct Access Across Step 5 Tables
-- ----------------------------------------------------------------------------

ALTER TABLE public.daily_branch_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.public_submission_rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_branch_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.registration_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visits ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.daily_branch_counters FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.public_submission_rate_limits FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.patients FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.patient_contacts FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.patient_branch_registrations FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.registration_requests FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.visits FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.patients TO authenticated;
GRANT SELECT ON public.patient_contacts TO authenticated;
GRANT SELECT ON public.patient_branch_registrations TO authenticated;
GRANT SELECT ON public.registration_requests TO authenticated;
GRANT SELECT ON public.visits TO authenticated;

-- Non-recursive patient visibility helper
CREATE OR REPLACE FUNCTION public.can_view_patient(p_patient_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    public.is_active_user()
    AND (
      public.is_central_admin()
      OR (
        public.has_permission('patients.view', NULL)
        AND EXISTS (
          SELECT 1
          FROM public.employees caller_e
          JOIN public.user_roles ur ON ur.employee_id = caller_e.id
          JOIN public.roles r ON r.id = ur.role_id
          JOIN public.role_permissions rp ON rp.role_id = r.id
          JOIN public.permissions p ON p.id = rp.permission_id
          WHERE caller_e.user_id = auth.uid()
            AND caller_e.is_active = true
            AND ur.is_active = true
            AND ur.branch_id IS NULL
            AND r.role_scope = 'global'
            AND r.is_active = true
            AND p.is_active = true
            AND lower(p.code) = 'patients.view'
        )
      )
      OR EXISTS (
        SELECT 1
        FROM public.patient_branch_registrations pbr
        WHERE pbr.patient_id = p_patient_id
          AND public.has_branch_access(pbr.branch_id)
          AND public.has_permission('patients.view', pbr.branch_id)
      )
    );
$$;

REVOKE ALL ON FUNCTION public.can_view_patient(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_patient(uuid) TO authenticated;

DROP POLICY IF EXISTS patients_select_authorized ON public.patients;
CREATE POLICY patients_select_authorized
  ON public.patients
  FOR SELECT
  TO authenticated
  USING (public.can_view_patient(id));

DROP POLICY IF EXISTS patient_contacts_select_authorized ON public.patient_contacts;
CREATE POLICY patient_contacts_select_authorized
  ON public.patient_contacts
  FOR SELECT
  TO authenticated
  USING (public.can_view_patient(patient_id));

DROP POLICY IF EXISTS patient_branch_registrations_select_authorized ON public.patient_branch_registrations;
CREATE POLICY patient_branch_registrations_select_authorized
  ON public.patient_branch_registrations
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_user()
    AND public.has_branch_access(branch_id)
    AND public.has_permission('patient_registrations.view', branch_id)
  );

DROP POLICY IF EXISTS registration_requests_select_authorized ON public.registration_requests;
CREATE POLICY registration_requests_select_authorized
  ON public.registration_requests
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_user()
    AND public.has_branch_access(branch_id)
    AND public.has_permission('patient_registrations.view', branch_id)
  );

DROP POLICY IF EXISTS visits_select_authorized ON public.visits;
CREATE POLICY visits_select_authorized
  ON public.visits
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_user()
    AND public.has_branch_access(branch_id)
    AND public.has_permission('visits.view', branch_id)
  );

-- ----------------------------------------------------------------------------
-- 5. Public Self-Registration & Status Check RPCs (Zero PII Exposure)
-- ----------------------------------------------------------------------------

-- Minimal public branch list (id, code, name, city, region only)
CREATE OR REPLACE FUNCTION public.list_public_active_branches()
RETURNS TABLE (
  id uuid,
  code text,
  name text,
  city text,
  region text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT b.id, b.code, b.name, b.city, b.region
  FROM public.branches b
  JOIN public.organizations o ON o.id = b.organization_id
  WHERE b.is_active = true
    AND o.is_active = true
  ORDER BY b.name ASC;
$$;

-- Rate limit helper for public submissions & failed status lookups
CREATE OR REPLACE FUNCTION public.enforce_public_rate_limit(
  p_bucket_key text,
  p_max_requests integer,
  p_window_minutes integer DEFAULT 15
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_rec public.public_submission_rate_limits;
  v_window interval := make_interval(mins => p_window_minutes);
BEGIN
  IF p_bucket_key IS NULL OR trim(p_bucket_key) = '' THEN
    RETURN;
  END IF;

  INSERT INTO public.public_submission_rate_limits (bucket_key, window_started_at, request_count, updated_at)
  VALUES (p_bucket_key, now(), 1, now())
  ON CONFLICT (bucket_key) DO UPDATE
    SET request_count = CASE
          WHEN public.public_submission_rate_limits.window_started_at < (now() - v_window) THEN 1
          ELSE public.public_submission_rate_limits.request_count + 1
        END,
        window_started_at = CASE
          WHEN public.public_submission_rate_limits.window_started_at < (now() - v_window) THEN now()
          ELSE public.public_submission_rate_limits.window_started_at
        END,
        updated_at = now()
  RETURNING * INTO v_rec;

  IF v_rec.request_count > p_max_requests THEN
    RAISE EXCEPTION 'Too many requests in a short period. Please wait a few minutes and try again.'
      USING ERRCODE = 'P0001';
  END IF;
END;
$$;

-- Random unambiguous verification secret code (10 uppercase alphanumeric chars)
CREATE OR REPLACE FUNCTION public.generate_lookup_code()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea := gen_random_bytes(10);
  v_out text := '';
  v_idx integer;
  v_byte integer;
BEGIN
  FOR v_idx IN 0..9 LOOP
    v_byte := get_byte(v_bytes, v_idx);
    v_out := v_out || substr(v_alphabet, (v_byte % length(v_alphabet)) + 1, 1);
  END LOOP;
  RETURN v_out;
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_online_registration_request(
  p_branch_id uuid,
  p_first_name text,
  p_last_name text,
  p_phone text,
  p_middle_name text DEFAULT NULL,
  p_date_of_birth date DEFAULT NULL,
  p_sex text DEFAULT 'unknown',
  p_alternative_phone text DEFAULT NULL,
  p_email text DEFAULT NULL,
  p_city text DEFAULT NULL,
  p_subcity text DEFAULT NULL,
  p_address_line text DEFAULT NULL,
  p_emergency_contact_name text DEFAULT NULL,
  p_emergency_contact_phone text DEFAULT NULL,
  p_emergency_contact_relation text DEFAULT NULL,
  p_preferred_visit_notes text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL,
  p_client_fingerprint_hash text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_branch public.branches;
  v_first text := trim(COALESCE(p_first_name, ''));
  v_last text := trim(COALESCE(p_last_name, ''));
  v_phone text := trim(COALESCE(p_phone, ''));
  v_norm_phone text := public.normalize_phone_number(p_phone);
  v_idem text := NULLIF(trim(COALESCE(p_idempotency_key, '')), '');
  v_existing public.registration_requests;
  v_branch_date date;
  v_seq bigint;
  v_ref text;
  v_lookup_code text;
  v_lookup_hash text;
  v_created public.registration_requests;
BEGIN
  SELECT b.* INTO v_branch
  FROM public.branches b
  JOIN public.organizations o ON o.id = b.organization_id
  WHERE b.id = p_branch_id
    AND b.is_active = true
    AND o.is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Selected clinic branch is inactive or does not exist.' USING ERRCODE = 'P0002';
  END IF;

  IF char_length(v_first) < 1 OR char_length(v_last) < 1 THEN
    RAISE EXCEPTION 'First name and last name are required.' USING ERRCODE = '22023';
  END IF;

  IF v_norm_phone IS NULL OR char_length(v_norm_phone) < 6 THEN
    RAISE EXCEPTION 'A valid phone number (at least 6 digits) is required.' USING ERRCODE = '22023';
  END IF;

  IF p_date_of_birth IS NOT NULL AND (p_date_of_birth < DATE '1900-01-01' OR p_date_of_birth > CURRENT_DATE) THEN
    RAISE EXCEPTION 'Date of birth must be between 1900-01-01 and today.' USING ERRCODE = '22023';
  END IF;

  IF COALESCE(p_sex, 'unknown') NOT IN ('male', 'female', 'other', 'unknown') THEN
    RAISE EXCEPTION 'Invalid sex option.' USING ERRCODE = '22023';
  END IF;

  -- Idempotency check before incrementing daily reference sequence
  IF v_idem IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.registration_requests
    WHERE branch_id = p_branch_id
      AND idempotency_key = v_idem;

    IF FOUND THEN
      RETURN jsonb_build_object(
        'requestId', v_existing.id,
        'referenceNumber', v_existing.reference_number,
        'lookupCode', NULL,
        'branchId', v_branch.id,
        'branchCode', v_branch.code,
        'branchName', v_branch.name,
        'requestStatus', v_existing.request_status,
        'verificationStatus', v_existing.verification_status,
        'submittedAt', v_existing.submitted_at,
        'idempotentReplay', true
      );
    END IF;
  END IF;

  -- Rate limiting against automated public abuse
  PERFORM public.enforce_public_rate_limit('submit:phone:' || v_norm_phone, 5, 15);
  IF p_client_fingerprint_hash IS NOT NULL AND trim(p_client_fingerprint_hash) <> '' THEN
    PERFORM public.enforce_public_rate_limit('submit:client:' || trim(p_client_fingerprint_hash), 15, 15);
  END IF;

  v_branch_date := (now() AT TIME ZONE COALESCE(v_branch.timezone, 'Africa/Addis_Ababa'))::date;
  v_seq := public.next_branch_daily_counter('registration_request', v_branch.id, v_branch_date);
  v_ref := 'REG-' || to_char(v_branch_date, 'YYYYMMDD') || '-' || lpad(v_seq::text, 5, '0') || '-' || v_branch.code;
  v_lookup_code := public.generate_lookup_code();
  v_lookup_hash := encode(digest(v_lookup_code, 'sha256'), 'hex');

  INSERT INTO public.registration_requests (
    reference_number,
    status_lookup_code_hash,
    idempotency_key,
    branch_id,
    first_name,
    middle_name,
    last_name,
    full_name,
    normalized_full_name,
    date_of_birth,
    sex,
    phone,
    normalized_phone,
    alternative_phone,
    email,
    city,
    subcity,
    address_line,
    emergency_contact_name,
    emergency_contact_phone,
    emergency_contact_relation,
    preferred_visit_notes,
    request_status,
    verification_status,
    submission_channel
  )
  VALUES (
    v_ref,
    v_lookup_hash,
    v_idem,
    v_branch.id,
    v_first,
    p_middle_name,
    v_last,
    v_first || ' ' || v_last,
    lower(v_first || ' ' || v_last),
    p_date_of_birth,
    COALESCE(p_sex, 'unknown'),
    v_phone,
    v_norm_phone,
    p_alternative_phone,
    p_email,
    NULLIF(trim(COALESCE(p_city, '')), ''),
    NULLIF(trim(COALESCE(p_subcity, '')), ''),
    NULLIF(trim(COALESCE(p_address_line, '')), ''),
    NULLIF(trim(COALESCE(p_emergency_contact_name, '')), ''),
    NULLIF(trim(COALESCE(p_emergency_contact_phone, '')), ''),
    NULLIF(trim(COALESCE(p_emergency_contact_relation, '')), ''),
    NULLIF(trim(COALESCE(p_preferred_visit_notes, '')), ''),
    'submitted',
    'pending',
    'online_public'
  )
  RETURNING * INTO v_created;

  -- Record non-sensitive audit entry cleanly attributing public self-registration
  INSERT INTO public.audit_events (
    actor_user_id,
    action,
    entity_type,
    entity_id,
    branch_id,
    new_value,
    context
  )
  VALUES (
    auth.uid(),
    'registration_request.submitted',
    'registration_request',
    v_created.id::text,
    v_branch.id,
    jsonb_build_object(
      'reference_number', v_created.reference_number,
      'request_status', v_created.request_status,
      'submission_channel', v_created.submission_channel
    ),
    jsonb_build_object(
      'source', 'rpc.submit_online_registration_request',
      'actor_type', CASE WHEN auth.uid() IS NULL THEN 'public_applicant' ELSE 'authenticated_user' END,
      'branch_code', v_branch.code
    )
  );

  RETURN jsonb_build_object(
    'requestId', v_created.id,
    'referenceNumber', v_created.reference_number,
    'lookupCode', v_lookup_code,
    'branchId', v_branch.id,
    'branchCode', v_branch.code,
    'branchName', v_branch.name,
    'requestStatus', v_created.request_status,
    'verificationStatus', v_created.verification_status,
    'submittedAt', v_created.submitted_at,
    'idempotentReplay', false
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_public_registration_request_status(
  p_reference_number text,
  p_lookup_code text,
  p_client_fingerprint_hash text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_ref text := upper(trim(COALESCE(p_reference_number, '')));
  v_code text := upper(regexp_replace(trim(COALESCE(p_lookup_code, '')), '[^A-Z0-9]', '', 'g'));
  v_code_hash text;
  v_req public.registration_requests;
  v_branch public.branches;
BEGIN
  IF p_client_fingerprint_hash IS NOT NULL AND trim(p_client_fingerprint_hash) <> '' THEN
    PERFORM public.enforce_public_rate_limit('lookup:client:' || trim(p_client_fingerprint_hash), 30, 15);
  END IF;

  IF v_ref = '' OR char_length(v_code) < 6 THEN
    RAISE EXCEPTION 'Registration request not found or verification code is invalid.'
      USING ERRCODE = 'P0002';
  END IF;

  PERFORM public.enforce_public_rate_limit('lookup:ref:' || v_ref, 20, 15);

  v_code_hash := encode(digest(v_code, 'sha256'), 'hex');

  SELECT * INTO v_req
  FROM public.registration_requests
  WHERE upper(reference_number) = v_ref
    AND status_lookup_code_hash = v_code_hash;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Registration request not found or verification code is invalid.'
      USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_branch FROM public.branches WHERE id = v_req.branch_id;

  -- Strictly non-PII status payload (zero patient names, phones, emails, DOB, or internal notes)
  RETURN jsonb_build_object(
    'referenceNumber', v_req.reference_number,
    'branchCode', v_branch.code,
    'branchName', v_branch.name,
    'requestStatus', v_req.request_status,
    'verificationStatus', v_req.verification_status,
    'submittedAt', v_req.submitted_at,
    'updatedAt', v_req.updated_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.next_branch_daily_counter(text, uuid, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_public_rate_limit(text, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.generate_lookup_code() FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.list_public_active_branches() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_public_active_branches() TO anon, authenticated;

REVOKE ALL ON FUNCTION public.submit_online_registration_request(uuid, text, text, text, text, date, text, text, text, text, text, text, text, text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_online_registration_request(uuid, text, text, text, text, date, text, text, text, text, text, text, text, text, text, text, text, text) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.get_public_registration_request_status(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_registration_request_status(text, text, text) TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 6. Duplicate Candidate Search & Staff Patient Lookup
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.search_patient_candidates(
  p_branch_id uuid DEFAULT NULL,
  p_search_term text DEFAULT NULL,
  p_first_name text DEFAULT NULL,
  p_middle_name text DEFAULT NULL,
  p_last_name text DEFAULT NULL,
  p_phone text DEFAULT NULL,
  p_alternative_phone text DEFAULT NULL,
  p_date_of_birth date DEFAULT NULL,
  p_limit integer DEFAULT 25
)
RETURNS TABLE (
  id uuid,
  patient_number text,
  full_name text,
  date_of_birth date,
  sex text,
  phone text,
  alternative_phone text,
  identity_verification_status text,
  is_active boolean,
  has_selected_branch_registration boolean,
  selected_branch_registration_number text,
  registered_branch_codes text[],
  match_reasons text[],
  match_strength text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_term text := NULLIF(trim(COALESCE(p_search_term, '')), '');
  v_term_upper text := NULLIF(upper(trim(COALESCE(p_search_term, ''))), '');
  v_term_name text := public.normalize_person_name(p_search_term);
  v_term_phone text := public.normalize_phone_number(p_search_term);
  v_input_full_name text := public.normalize_person_name(
    concat_ws(
      ' ',
      NULLIF(trim(COALESCE(p_first_name, '')), ''),
      NULLIF(trim(COALESCE(p_middle_name, '')), ''),
      NULLIF(trim(COALESCE(p_last_name, '')), '')
    )
  );
  v_input_first_last text := public.normalize_person_name(
    concat_ws(
      ' ',
      NULLIF(trim(COALESCE(p_first_name, '')), ''),
      NULLIF(trim(COALESCE(p_last_name, '')), '')
    )
  );
  v_input_phone text := public.normalize_phone_number(p_phone);
  v_input_alt_phone text := public.normalize_phone_number(p_alternative_phone);
  v_effective_limit integer := LEAST(GREATEST(COALESCE(p_limit, 25), 1), 100);
BEGIN
  v_actor_id := public.require_permission_actor('patients.search', p_branch_id);

  IF v_term IS NULL
     AND v_input_full_name IS NULL
     AND v_input_phone IS NULL
     AND v_input_alt_phone IS NULL
     AND p_date_of_birth IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  WITH candidate_flags AS (
    SELECT
      p.id,
      p.patient_number,
      p.full_name,
      p.date_of_birth,
      p.sex,
      p.phone,
      p.alternative_phone,
      p.identity_verification_status,
      p.is_active,
      (
        (v_term_upper IS NOT NULL AND upper(p.patient_number) = v_term_upper)
        OR (v_term_upper IS NOT NULL AND char_length(v_term_upper) >= 4 AND upper(p.patient_number) LIKE '%' || v_term_upper || '%')
      ) AS is_patient_no_exact,
      (
        v_term_upper IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM public.patient_branch_registrations reg_m
          WHERE reg_m.patient_id = p.id
            AND upper(reg_m.registration_number) = v_term_upper
        )
      ) AS is_reg_no_exact,
      (
        (v_input_phone IS NOT NULL AND (p.normalized_phone = v_input_phone OR p.normalized_alternative_phone = v_input_phone))
        OR (v_input_alt_phone IS NOT NULL AND (p.normalized_phone = v_input_alt_phone OR p.normalized_alternative_phone = v_input_alt_phone))
        OR (v_term_phone IS NOT NULL AND char_length(v_term_phone) >= 6 AND (p.normalized_phone = v_term_phone OR p.normalized_alternative_phone = v_term_phone))
        OR EXISTS (
          SELECT 1
          FROM public.patient_contacts pc
          WHERE pc.patient_id = p.id
            AND pc.is_active = true
            AND (
              (v_input_phone IS NOT NULL AND pc.normalized_phone = v_input_phone)
              OR (v_input_alt_phone IS NOT NULL AND pc.normalized_phone = v_input_alt_phone)
              OR (v_term_phone IS NOT NULL AND char_length(v_term_phone) >= 6 AND pc.normalized_phone = v_term_phone)
            )
        )
      ) AS is_phone_exact,
      (
        v_term_phone IS NOT NULL
        AND char_length(v_term_phone) >= 4
        AND (
          p.normalized_phone LIKE '%' || v_term_phone || '%'
          OR COALESCE(p.normalized_alternative_phone, '') LIKE '%' || v_term_phone || '%'
          OR regexp_replace(p.phone, '[^0-9]', '', 'g') LIKE '%' || regexp_replace(COALESCE(v_term, ''), '[^0-9]', '', 'g') || '%'
          OR regexp_replace(COALESCE(p.alternative_phone, ''), '[^0-9]', '', 'g') LIKE '%' || regexp_replace(COALESCE(v_term, ''), '[^0-9]', '', 'g') || '%'
        )
      ) AS is_phone_partial,
      (
        (v_input_full_name IS NOT NULL AND p.normalized_full_name = v_input_full_name)
        OR (v_input_first_last IS NOT NULL AND public.normalize_person_name(p.first_name || ' ' || p.last_name) = v_input_first_last)
        OR (v_term_name IS NOT NULL AND p.normalized_full_name = v_term_name)
      ) AS is_name_exact,
      (
        (v_term_name IS NOT NULL AND char_length(v_term_name) >= 2 AND p.normalized_full_name LIKE '%' || v_term_name || '%')
        OR (
          p_first_name IS NOT NULL
          AND p_last_name IS NOT NULL
          AND public.normalize_person_name(p_first_name) IS NOT NULL
          AND public.normalize_person_name(p_last_name) IS NOT NULL
          AND public.normalize_person_name(p.first_name) = public.normalize_person_name(p_first_name)
          AND public.normalize_person_name(p.last_name) LIKE public.normalize_person_name(p_last_name) || '%'
        )
      ) AS is_name_similar,
      (p_date_of_birth IS NOT NULL AND p.date_of_birth = p_date_of_birth) AS is_dob_exact,
      EXISTS (
        SELECT 1
        FROM public.patient_branch_registrations sel_reg
        WHERE sel_reg.patient_id = p.id
          AND sel_reg.branch_id = p_branch_id
          AND sel_reg.registration_status = 'active'
      ) AS has_selected_branch_reg,
      (
        SELECT sel_reg.registration_number
        FROM public.patient_branch_registrations sel_reg
        WHERE sel_reg.patient_id = p.id
          AND sel_reg.branch_id = p_branch_id
        ORDER BY (sel_reg.registration_status = 'active') DESC, sel_reg.created_at DESC
        LIMIT 1
      ) AS selected_branch_reg_number,
      COALESCE(
        (
          SELECT array_agg(DISTINCT b.code ORDER BY b.code)
          FROM public.patient_branch_registrations any_reg
          JOIN public.branches b ON b.id = any_reg.branch_id
          WHERE any_reg.patient_id = p.id
            AND any_reg.registration_status = 'active'
        ),
        '{}'::text[]
      ) AS branch_codes
    FROM public.patients p
  ),
  matched AS (
    SELECT
      cf.*,
      array_remove(ARRAY[
        CASE WHEN cf.is_patient_no_exact THEN 'patient_number_exact' END,
        CASE WHEN cf.is_reg_no_exact THEN 'branch_registration_exact' END,
        CASE WHEN cf.is_phone_exact THEN 'phone_exact' WHEN cf.is_phone_partial THEN 'phone_partial' END,
        CASE WHEN cf.is_name_exact THEN 'name_exact' WHEN cf.is_name_similar THEN 'name_similar' END,
        CASE WHEN cf.is_dob_exact THEN 'dob_exact' END,
        CASE
          WHEN cf.is_phone_exact AND NOT (cf.is_name_exact OR cf.is_name_similar)
          THEN 'shared_phone_possible'
        END
      ], NULL) AS reasons,
      CASE
        WHEN cf.is_patient_no_exact
          OR cf.is_reg_no_exact
          OR (cf.is_phone_exact AND cf.is_name_exact)
          OR (cf.is_name_exact AND cf.is_dob_exact)
        THEN 'exact'
        WHEN (cf.is_phone_exact AND cf.is_name_similar)
          OR (cf.is_name_exact AND (cf.date_of_birth IS NULL OR p_date_of_birth IS NULL))
          OR (cf.is_phone_exact AND cf.is_dob_exact)
        THEN 'strong'
        ELSE 'possible'
      END AS strength,
      (
        (CASE WHEN cf.is_patient_no_exact THEN 100 ELSE 0 END) +
        (CASE WHEN cf.is_reg_no_exact THEN 95 ELSE 0 END) +
        (CASE WHEN cf.is_name_exact THEN 40 WHEN cf.is_name_similar THEN 20 ELSE 0 END) +
        (CASE WHEN cf.is_phone_exact THEN 35 WHEN cf.is_phone_partial THEN 15 ELSE 0 END) +
        (CASE WHEN cf.is_dob_exact THEN 25 ELSE 0 END)
      ) AS score
    FROM candidate_flags cf
    WHERE cf.is_patient_no_exact
       OR cf.is_reg_no_exact
       OR cf.is_phone_exact
       OR cf.is_phone_partial
       OR cf.is_name_exact
       OR cf.is_name_similar
       OR (cf.is_dob_exact AND (cf.is_name_exact OR cf.is_name_similar OR cf.is_phone_exact))
  )
  SELECT
    m.id,
    m.patient_number,
    m.full_name,
    m.date_of_birth,
    m.sex,
    m.phone,
    m.alternative_phone,
    m.identity_verification_status,
    m.is_active,
    m.has_selected_branch_reg,
    m.selected_branch_reg_number,
    m.branch_codes,
    m.reasons,
    m.strength
  FROM matched m
  ORDER BY m.score DESC, m.full_name ASC
  LIMIT v_effective_limit;
END;
$$;

CREATE OR REPLACE FUNCTION public.find_duplicate_candidates_for_request(
  p_request_id uuid
)
RETURNS TABLE (
  id uuid,
  patient_number text,
  full_name text,
  date_of_birth date,
  sex text,
  phone text,
  alternative_phone text,
  identity_verification_status text,
  is_active boolean,
  has_selected_branch_registration boolean,
  selected_branch_registration_number text,
  registered_branch_codes text[],
  match_reasons text[],
  match_strength text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_req public.registration_requests;
  v_actor_id uuid;
BEGIN
  SELECT rr.* INTO v_req FROM public.registration_requests rr WHERE rr.id = p_request_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Registration request not found.' USING ERRCODE = 'P0002';
  END IF;

  v_actor_id := public.require_permission_actor('patient_registrations.view', v_req.branch_id);
  PERFORM public.require_permission_actor('patients.search', v_req.branch_id);

  RETURN QUERY
  SELECT *
  FROM public.search_patient_candidates(
    v_req.branch_id,
    NULL,
    v_req.first_name,
    v_req.middle_name,
    v_req.last_name,
    v_req.phone,
    v_req.alternative_phone,
    v_req.date_of_birth,
    25
  );
END;
$$;

-- Helper: insert new patient or link existing patient + ensure active branch registration
CREATE OR REPLACE FUNCTION public._upsert_branch_registration_internal(
  p_patient public.patients,
  p_branch public.branches,
  p_source text,
  p_employee_id uuid,
  p_user_id uuid,
  p_notes text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_existing_reg public.patient_branch_registrations;
  v_reg public.patient_branch_registrations;
  v_reg_number text;
  v_created_new boolean := false;
BEGIN
  SELECT * INTO v_existing_reg
  FROM public.patient_branch_registrations
  WHERE patient_id = p_patient.id
    AND branch_id = p_branch.id
  ORDER BY (registration_status = 'active') DESC, created_at DESC
  LIMIT 1;

  IF FOUND THEN
    IF v_existing_reg.registration_status = 'active' THEN
      RETURN jsonb_build_object(
        'registration_id', v_existing_reg.id,
        'registration_number', v_existing_reg.registration_number,
        'created_new', false
      );
    END IF;

    UPDATE public.patient_branch_registrations
    SET
      registration_status = 'active',
      registration_source = p_source,
      verified_by_employee_id = p_employee_id,
      verified_by_user_id = p_user_id,
      verified_at = now(),
      notes = COALESCE(NULLIF(trim(COALESCE(p_notes, '')), ''), notes)
    WHERE id = v_existing_reg.id
    RETURNING * INTO v_reg;

    RETURN jsonb_build_object(
      'registration_id', v_reg.id,
      'registration_number', v_reg.registration_number,
      'created_new', false
    );
  END IF;

  v_reg_number := lpad(p_patient.patient_seq_number::text, 7, '0') || '-' || p_branch.code;

  INSERT INTO public.patient_branch_registrations (
    patient_id,
    branch_id,
    registration_number,
    registration_status,
    registration_source,
    registered_at,
    verified_by_employee_id,
    verified_by_user_id,
    verified_at,
    notes
  )
  VALUES (
    p_patient.id,
    p_branch.id,
    v_reg_number,
    'active',
    p_source,
    now(),
    p_employee_id,
    p_user_id,
    now(),
    NULLIF(trim(COALESCE(p_notes, '')), '')
  )
  RETURNING * INTO v_reg;

  v_created_new := true;
  RETURN jsonb_build_object(
    'registration_id', v_reg.id,
    'registration_number', v_reg.registration_number,
    'created_new', v_created_new
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. Staff Reception Verification, Walk-In Registration & Profile Management
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.update_registration_request_status(
  p_request_id uuid,
  p_new_status text,
  p_rejection_reason text DEFAULT NULL,
  p_review_notes text DEFAULT NULL,
  p_duplicate_decision text DEFAULT NULL
)
RETURNS public.registration_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_req public.registration_requests;
  v_actor_id uuid;
  v_emp_id uuid;
  v_req_status text := COALESCE(p_new_status, '');
  v_ver_status text;
  v_audit_action text;
  v_updated public.registration_requests;
BEGIN
  SELECT * INTO v_req
  FROM public.registration_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Registration request not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_req_status NOT IN (
    'under_review',
    'awaiting_patient_information',
    'duplicate_suspected',
    'rejected',
    'cancelled'
  ) THEN
    RAISE EXCEPTION 'Unsupported status transition target: %. Use approve_registration_request to approve.', v_req_status
      USING ERRCODE = '22023';
  END IF;

  IF v_req_status IN ('rejected', 'cancelled') THEN
    v_actor_id := public.require_permission_actor('patient_registrations.reject', v_req.branch_id);
  ELSE
    v_actor_id := public.require_permission_actor('patient_registrations.verify', v_req.branch_id);
  END IF;

  IF v_req.request_status IN ('approved', 'rejected', 'cancelled') THEN
    RAISE EXCEPTION 'Completed or closed registration requests (status: %) cannot be modified.', v_req.request_status
      USING ERRCODE = 'P0001';
  END IF;

  IF v_req_status = 'rejected' AND char_length(trim(COALESCE(p_rejection_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'A rejection reason (at least 3 characters) is required when rejecting a request.'
      USING ERRCODE = '22023';
  END IF;

  SELECT id INTO v_emp_id FROM public.employees WHERE user_id = v_actor_id;

  v_ver_status := CASE
    WHEN v_req_status = 'rejected' THEN 'rejected'
    WHEN v_req_status = 'cancelled' THEN 'cancelled'
    ELSE 'in_progress'
  END;

  UPDATE public.registration_requests
  SET
    request_status = v_req_status,
    verification_status = v_ver_status,
    reviewed_by_employee_id = v_emp_id,
    reviewed_by_user_id = v_actor_id,
    reviewed_at = now(),
    rejection_reason = CASE
      WHEN v_req_status = 'rejected' THEN trim(p_rejection_reason)
      ELSE COALESCE(NULLIF(trim(COALESCE(p_rejection_reason, '')), ''), rejection_reason)
    END,
    review_notes = COALESCE(NULLIF(trim(COALESCE(p_review_notes, '')), ''), review_notes),
    duplicate_review_decision = COALESCE(
      NULLIF(p_duplicate_decision, ''),
      CASE
        WHEN v_req_status = 'duplicate_suspected' THEN 'rejected_as_duplicate'
        ELSE duplicate_review_decision
      END
    )
  WHERE id = p_request_id
  RETURNING * INTO v_updated;

  v_audit_action := CASE
    WHEN v_req_status = 'rejected' THEN 'registration_request.rejected'
    WHEN v_req_status = 'cancelled' THEN 'registration_request.cancelled'
    ELSE 'registration_request.reviewed'
  END;

  INSERT INTO public.audit_events (
    actor_user_id,
    action,
    entity_type,
    entity_id,
    branch_id,
    previous_value,
    new_value,
    context
  )
  VALUES (
    v_actor_id,
    v_audit_action,
    'registration_request',
    v_updated.id::text,
    v_updated.branch_id,
    jsonb_build_object('request_status', v_req.request_status, 'verification_status', v_req.verification_status),
    jsonb_build_object('request_status', v_updated.request_status, 'verification_status', v_updated.verification_status),
    jsonb_build_object(
      'source', 'rpc.update_registration_request_status',
      'employee_id', v_emp_id,
      'reason', NULLIF(trim(COALESCE(p_rejection_reason, '')), '')
    )
  );

  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_registration_request(
  p_request_id uuid,
  p_resolution_mode text DEFAULT 'create_new_patient',
  p_existing_patient_id uuid DEFAULT NULL,
  p_confirm_distinct_despite_matches boolean DEFAULT false,
  p_duplicate_review_notes text DEFAULT NULL,
  p_review_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_req public.registration_requests;
  v_branch public.branches;
  v_actor_id uuid;
  v_emp_id uuid;
  v_patient public.patients;
  v_patient_seq bigint;
  v_patient_num text;
  v_reg_res jsonb;
  v_reg_id uuid;
  v_reg_num text;
  v_strong_match_count integer := 0;
  v_dup_decision text;
  v_updated_req public.registration_requests;
BEGIN
  SELECT * INTO v_req
  FROM public.registration_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Registration request not found.' USING ERRCODE = 'P0002';
  END IF;

  v_actor_id := public.require_permission_actor('patient_registrations.verify', v_req.branch_id);
  SELECT id INTO v_emp_id FROM public.employees WHERE user_id = v_actor_id;

  IF v_req.request_status = 'approved' THEN
    RAISE EXCEPTION 'Registration request has already been approved.' USING ERRCODE = 'P0001';
  END IF;

  IF v_req.request_status IN ('rejected', 'cancelled') THEN
    RAISE EXCEPTION 'Rejected or cancelled requests cannot be approved.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_branch FROM public.branches WHERE id = v_req.branch_id;
  IF NOT FOUND OR NOT v_branch.is_active THEN
    RAISE EXCEPTION 'Target clinic branch is inactive or missing.' USING ERRCODE = 'P0001';
  END IF;

  IF COALESCE(p_resolution_mode, '') = 'link_existing_patient' THEN
    IF p_existing_patient_id IS NULL THEN
      RAISE EXCEPTION 'Existing patient ID is required when linking to an existing patient.'
        USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_patient FROM public.patients WHERE id = p_existing_patient_id;
    IF NOT FOUND OR NOT v_patient.is_active THEN
      RAISE EXCEPTION 'Selected existing patient record does not exist or is inactive.'
        USING ERRCODE = 'P0002';
    END IF;

    v_dup_decision := 'matched_existing_patient';

    INSERT INTO public.audit_events (
      actor_user_id, action, entity_type, entity_id, branch_id, new_value, context
    )
    VALUES (
      v_actor_id,
      'patient.matched_existing',
      'patient',
      v_patient.id::text,
      v_branch.id,
      jsonb_build_object(
        'patient_number', v_patient.patient_number,
        'request_id', v_req.id,
        'reference_number', v_req.reference_number
      ),
      jsonb_build_object('source', 'rpc.approve_registration_request', 'employee_id', v_emp_id)
    );
  ELSIF COALESCE(p_resolution_mode, '') = 'create_new_patient' THEN
    PERFORM public.require_permission_actor('patients.create', v_req.branch_id);

    -- Prevent silent duplicate global patient creation when exact/strong matches exist
    SELECT count(*) INTO v_strong_match_count
    FROM public.search_patient_candidates(
      v_req.branch_id,
      NULL,
      v_req.first_name,
      v_req.middle_name,
      v_req.last_name,
      v_req.phone,
      v_req.alternative_phone,
      v_req.date_of_birth,
      10
    ) c
    WHERE c.match_strength IN ('exact', 'strong');

    IF v_strong_match_count > 0 AND NOT COALESCE(p_confirm_distinct_despite_matches, false) THEN
      RAISE EXCEPTION 'Potential duplicate patient match found. Review candidate(s) and either select an existing patient or explicitly confirm this is a distinct person.'
        USING ERRCODE = 'P0001';
    END IF;

    IF v_strong_match_count > 0 THEN
      v_dup_decision := 'distinct_person_confirmed';
    ELSE
      v_dup_decision := 'no_match_create_new';
    END IF;

    v_patient_seq := nextval('public.patient_number_seq');
    v_patient_num := 'DSD-P-' || lpad(v_patient_seq::text, 7, '0');

    INSERT INTO public.patients (
      patient_seq_number,
      patient_number,
      first_name,
      middle_name,
      last_name,
      full_name,
      normalized_full_name,
      date_of_birth,
      sex,
      phone,
      normalized_phone,
      alternative_phone,
      email,
      city,
      subcity,
      address_line,
      emergency_contact_name,
      emergency_contact_phone,
      emergency_contact_relation,
      identity_verification_status,
      is_active,
      primary_branch_id,
      created_by_employee_id,
      created_by_user_id
    )
    VALUES (
      v_patient_seq,
      v_patient_num,
      v_req.first_name,
      v_req.middle_name,
      v_req.last_name,
      v_req.full_name,
      v_req.normalized_full_name,
      v_req.date_of_birth,
      v_req.sex,
      v_req.phone,
      v_req.normalized_phone,
      v_req.alternative_phone,
      v_req.email,
      v_req.city,
      v_req.subcity,
      v_req.address_line,
      v_req.emergency_contact_name,
      v_req.emergency_contact_phone,
      v_req.emergency_contact_relation,
      'verified',
      true,
      v_branch.id,
      v_emp_id,
      v_actor_id
    )
    RETURNING * INTO v_patient;

    IF v_req.emergency_contact_phone IS NOT NULL
       AND char_length(COALESCE(public.normalize_phone_number(v_req.emergency_contact_phone), '')) >= 6 THEN
      INSERT INTO public.patient_contacts (
        patient_id,
        contact_type,
        contact_name,
        relationship,
        phone,
        normalized_phone,
        is_primary,
        is_active
      )
      VALUES (
        v_patient.id,
        'emergency',
        v_req.emergency_contact_name,
        v_req.emergency_contact_relation,
        v_req.emergency_contact_phone,
        public.normalize_phone_number(v_req.emergency_contact_phone),
        false,
        true
      );
    END IF;

    INSERT INTO public.audit_events (
      actor_user_id, action, entity_type, entity_id, branch_id, new_value, context
    )
    VALUES (
      v_actor_id,
      'patient.created',
      'patient',
      v_patient.id::text,
      v_branch.id,
      jsonb_build_object(
        'patient_number', v_patient.patient_number,
        'identity_verification_status', v_patient.identity_verification_status
      ),
      jsonb_build_object(
        'source', 'rpc.approve_registration_request',
        'employee_id', v_emp_id,
        'request_id', v_req.id
      )
    );
  ELSE
    RAISE EXCEPTION 'Invalid resolution mode: %.', p_resolution_mode USING ERRCODE = '22023';
  END IF;

  -- Upsert / ensure active branch registration for this patient at request branch
  v_reg_res := public._upsert_branch_registration_internal(
    v_patient,
    v_branch,
    'online',
    v_emp_id,
    v_actor_id,
    p_review_notes
  );
  v_reg_id := (v_reg_res ->> 'registration_id')::uuid;
  v_reg_num := v_reg_res ->> 'registration_number';

  IF COALESCE((v_reg_res ->> 'created_new')::boolean, false) THEN
    INSERT INTO public.audit_events (
      actor_user_id, action, entity_type, entity_id, branch_id, new_value, context
    )
    VALUES (
      v_actor_id,
      'patient_branch_registration.created',
      'patient_branch_registration',
      v_reg_id::text,
      v_branch.id,
      jsonb_build_object(
        'patient_id', v_patient.id,
        'patient_number', v_patient.patient_number,
        'registration_number', v_reg_num,
        'registration_source', 'online'
      ),
      jsonb_build_object('source', 'rpc.approve_registration_request', 'employee_id', v_emp_id)
    );
  END IF;

  UPDATE public.registration_requests
  SET
    request_status = 'approved',
    verification_status = 'verified',
    reviewed_by_employee_id = v_emp_id,
    reviewed_by_user_id = v_actor_id,
    reviewed_at = now(),
    review_notes = COALESCE(NULLIF(trim(COALESCE(p_review_notes, '')), ''), review_notes),
    duplicate_review_decision = v_dup_decision,
    duplicate_review_notes = COALESCE(NULLIF(trim(COALESCE(p_duplicate_review_notes, '')), ''), duplicate_review_notes),
    linked_patient_id = v_patient.id,
    linked_branch_registration_id = v_reg_id
  WHERE id = v_req.id
  RETURNING * INTO v_updated_req;

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, previous_value, new_value, context
  )
  VALUES (
    v_actor_id,
    'patient.duplicate_decision_recorded',
    'registration_request',
    v_req.id::text,
    v_branch.id,
    NULL,
    jsonb_build_object(
      'decision', v_dup_decision,
      'linked_patient_id', v_patient.id,
      'strong_match_count', v_strong_match_count
    ),
    jsonb_build_object('source', 'rpc.approve_registration_request', 'employee_id', v_emp_id)
  );

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, previous_value, new_value, context
  )
  VALUES (
    v_actor_id,
    'registration_request.approved',
    'registration_request',
    v_updated_req.id::text,
    v_branch.id,
    jsonb_build_object('request_status', v_req.request_status),
    jsonb_build_object(
      'request_status', 'approved',
      'linked_patient_id', v_patient.id,
      'patient_number', v_patient.patient_number,
      'linked_branch_registration_id', v_reg_id,
      'registration_number', v_reg_num
    ),
    jsonb_build_object('source', 'rpc.approve_registration_request', 'employee_id', v_emp_id)
  );

  RETURN jsonb_build_object(
    'requestId', v_updated_req.id,
    'referenceNumber', v_updated_req.reference_number,
    'requestStatus', v_updated_req.request_status,
    'patientId', v_patient.id,
    'patientNumber', v_patient.patient_number,
    'branchRegistrationId', v_reg_id,
    'registrationNumber', v_reg_num,
    'duplicateReviewDecision', v_dup_decision
  );
END;
$$;

-- Walk-in patient registration (create new OR link existing patient + optional minimal visit)
CREATE OR REPLACE FUNCTION public.register_walkin_patient(
  p_branch_id uuid,
  p_mode text DEFAULT 'create_new_patient',
  p_existing_patient_id uuid DEFAULT NULL,
  p_first_name text DEFAULT NULL,
  p_middle_name text DEFAULT NULL,
  p_last_name text DEFAULT NULL,
  p_date_of_birth date DEFAULT NULL,
  p_sex text DEFAULT 'unknown',
  p_phone text DEFAULT NULL,
  p_alternative_phone text DEFAULT NULL,
  p_email text DEFAULT NULL,
  p_city text DEFAULT NULL,
  p_subcity text DEFAULT NULL,
  p_address_line text DEFAULT NULL,
  p_emergency_contact_name text DEFAULT NULL,
  p_emergency_contact_phone text DEFAULT NULL,
  p_emergency_contact_relation text DEFAULT NULL,
  p_registration_notes text DEFAULT NULL,
  p_confirm_distinct_despite_matches boolean DEFAULT false,
  p_duplicate_review_notes text DEFAULT NULL,
  p_create_initial_visit boolean DEFAULT false,
  p_visit_type text DEFAULT 'walk_in',
  p_visit_notes text DEFAULT NULL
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
  v_patient_seq bigint;
  v_patient_num text;
  v_strong_match_count integer := 0;
  v_dup_decision text;
  v_reg_res jsonb;
  v_reg_id uuid;
  v_reg_num text;
  v_visit public.visits;
  v_branch_date date;
  v_visit_seq bigint;
  v_visit_num text;
BEGIN
  v_actor_id := public.require_permission_actor('patient_registrations.create', p_branch_id);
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

  IF p_create_initial_visit THEN
    PERFORM public.require_permission_actor('visits.create', p_branch_id);
    IF COALESCE(p_visit_type, 'walk_in') NOT IN ('walk_in', 'scheduled', 'follow_up', 'emergency') THEN
      RAISE EXCEPTION 'Invalid visit type.' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF COALESCE(p_mode, '') = 'link_existing_patient' THEN
    IF p_existing_patient_id IS NULL THEN
      RAISE EXCEPTION 'Existing patient ID is required.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_patient FROM public.patients WHERE id = p_existing_patient_id;
    IF NOT FOUND OR NOT v_patient.is_active THEN
      RAISE EXCEPTION 'Selected existing patient record was not found or is inactive.'
        USING ERRCODE = 'P0002';
    END IF;

    v_dup_decision := 'matched_existing_patient';

    INSERT INTO public.audit_events (
      actor_user_id, action, entity_type, entity_id, branch_id, new_value, context
    )
    VALUES (
      v_actor_id,
      'patient.matched_existing',
      'patient',
      v_patient.id::text,
      v_branch.id,
      jsonb_build_object('patient_number', v_patient.patient_number),
      jsonb_build_object('source', 'rpc.register_walkin_patient', 'employee_id', v_emp_id)
    );
  ELSIF COALESCE(p_mode, '') = 'create_new_patient' THEN
    PERFORM public.require_permission_actor('patients.create', p_branch_id);

    IF char_length(trim(COALESCE(p_first_name, ''))) < 1 OR char_length(trim(COALESCE(p_last_name, ''))) < 1 THEN
      RAISE EXCEPTION 'First name and last name are required.' USING ERRCODE = '22023';
    END IF;

    IF char_length(COALESCE(public.normalize_phone_number(p_phone), '')) < 6 THEN
      RAISE EXCEPTION 'Valid primary phone number (at least 6 digits) is required.' USING ERRCODE = '22023';
    END IF;

    IF COALESCE(p_sex, 'unknown') NOT IN ('male', 'female', 'other', 'unknown') THEN
      RAISE EXCEPTION 'Invalid sex option.' USING ERRCODE = '22023';
    END IF;

    SELECT count(*) INTO v_strong_match_count
    FROM public.search_patient_candidates(
      v_branch.id,
      NULL,
      p_first_name,
      p_middle_name,
      p_last_name,
      p_phone,
      p_alternative_phone,
      p_date_of_birth,
      10
    ) c
    WHERE c.match_strength IN ('exact', 'strong');

    IF v_strong_match_count > 0 AND NOT COALESCE(p_confirm_distinct_despite_matches, false) THEN
      RAISE EXCEPTION 'Potential duplicate patient record(s) detected. Review candidates and either link an existing patient or explicitly confirm this is a distinct person.'
        USING ERRCODE = 'P0001';
    END IF;

    v_dup_decision := CASE
      WHEN v_strong_match_count > 0 THEN 'distinct_person_confirmed'
      ELSE 'no_match_create_new'
    END;

    v_patient_seq := nextval('public.patient_number_seq');
    v_patient_num := 'DSD-P-' || lpad(v_patient_seq::text, 7, '0');

    INSERT INTO public.patients (
      patient_seq_number,
      patient_number,
      first_name,
      middle_name,
      last_name,
      full_name,
      normalized_full_name,
      date_of_birth,
      sex,
      phone,
      normalized_phone,
      alternative_phone,
      email,
      city,
      subcity,
      address_line,
      emergency_contact_name,
      emergency_contact_phone,
      emergency_contact_relation,
      identity_verification_status,
      is_active,
      primary_branch_id,
      created_by_employee_id,
      created_by_user_id
    )
    VALUES (
      v_patient_seq,
      v_patient_num,
      trim(p_first_name),
      p_middle_name,
      trim(p_last_name),
      trim(p_first_name) || ' ' || trim(p_last_name),
      lower(trim(p_first_name) || ' ' || trim(p_last_name)),
      p_date_of_birth,
      COALESCE(p_sex, 'unknown'),
      trim(p_phone),
      public.normalize_phone_number(p_phone),
      p_alternative_phone,
      p_email,
      NULLIF(trim(COALESCE(p_city, '')), ''),
      NULLIF(trim(COALESCE(p_subcity, '')), ''),
      NULLIF(trim(COALESCE(p_address_line, '')), ''),
      NULLIF(trim(COALESCE(p_emergency_contact_name, '')), ''),
      NULLIF(trim(COALESCE(p_emergency_contact_phone, '')), ''),
      NULLIF(trim(COALESCE(p_emergency_contact_relation, '')), ''),
      'verified',
      true,
      v_branch.id,
      v_emp_id,
      v_actor_id
    )
    RETURNING * INTO v_patient;

    IF p_emergency_contact_phone IS NOT NULL
       AND char_length(COALESCE(public.normalize_phone_number(p_emergency_contact_phone), '')) >= 6 THEN
      INSERT INTO public.patient_contacts (
        patient_id,
        contact_type,
        contact_name,
        relationship,
        phone,
        normalized_phone,
        is_primary,
        is_active
      )
      VALUES (
        v_patient.id,
        'emergency',
        p_emergency_contact_name,
        p_emergency_contact_relation,
        p_emergency_contact_phone,
        public.normalize_phone_number(p_emergency_contact_phone),
        false,
        true
      );
    END IF;

    INSERT INTO public.audit_events (
      actor_user_id, action, entity_type, entity_id, branch_id, new_value, context
    )
    VALUES (
      v_actor_id,
      'patient.created',
      'patient',
      v_patient.id::text,
      v_branch.id,
      jsonb_build_object(
        'patient_number', v_patient.patient_number,
        'duplicate_review_decision', v_dup_decision
      ),
      jsonb_build_object('source', 'rpc.register_walkin_patient', 'employee_id', v_emp_id)
    );
  ELSE
    RAISE EXCEPTION 'Invalid walk-in registration mode: %.', p_mode USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, new_value, context
  )
  VALUES (
    v_actor_id,
    'patient.duplicate_decision_recorded',
    'patient',
    v_patient.id::text,
    v_branch.id,
    jsonb_build_object(
      'decision', v_dup_decision,
      'strong_match_count', v_strong_match_count
    ),
    jsonb_build_object(
      'source', 'rpc.register_walkin_patient',
      'employee_id', v_emp_id,
      'notes', NULLIF(trim(COALESCE(p_duplicate_review_notes, '')), '')
    )
  );

  v_reg_res := public._upsert_branch_registration_internal(
    v_patient,
    v_branch,
    'walk_in',
    v_emp_id,
    v_actor_id,
    p_registration_notes
  );
  v_reg_id := (v_reg_res ->> 'registration_id')::uuid;
  v_reg_num := v_reg_res ->> 'registration_number';

  IF COALESCE((v_reg_res ->> 'created_new')::boolean, false) THEN
    INSERT INTO public.audit_events (
      actor_user_id, action, entity_type, entity_id, branch_id, new_value, context
    )
    VALUES (
      v_actor_id,
      'patient_branch_registration.created',
      'patient_branch_registration',
      v_reg_id::text,
      v_branch.id,
      jsonb_build_object(
        'patient_id', v_patient.id,
        'patient_number', v_patient.patient_number,
        'registration_number', v_reg_num,
        'registration_source', 'walk_in'
      ),
      jsonb_build_object('source', 'rpc.register_walkin_patient', 'employee_id', v_emp_id)
    );
  END IF;

  IF p_create_initial_visit THEN
    v_branch_date := (now() AT TIME ZONE COALESCE(v_branch.timezone, 'Africa/Addis_Ababa'))::date;
    v_visit_seq := public.next_branch_daily_counter('visit', v_branch.id, v_branch_date);
    v_visit_num := to_char(v_branch_date, 'YYYYMMDD') || '-' || lpad(v_visit_seq::text, 5, '0') || '-' || v_branch.code;

    INSERT INTO public.visits (
      visit_number,
      patient_id,
      branch_id,
      branch_registration_id,
      visit_type,
      visit_status,
      registered_at,
      registered_by_employee_id,
      registered_by_user_id,
      notes
    )
    VALUES (
      v_visit_num,
      v_patient.id,
      v_branch.id,
      v_reg_id,
      COALESCE(p_visit_type, 'walk_in'),
      'registered',
      now(),
      v_emp_id,
      v_actor_id,
      NULLIF(trim(COALESCE(p_visit_notes, '')), '')
    )
    RETURNING * INTO v_visit;

    INSERT INTO public.audit_events (
      actor_user_id, action, entity_type, entity_id, branch_id, new_value, context
    )
    VALUES (
      v_actor_id,
      'visit.created',
      'visit',
      v_visit.id::text,
      v_branch.id,
      jsonb_build_object(
        'visit_number', v_visit.visit_number,
        'patient_id', v_patient.id,
        'branch_registration_id', v_reg_id,
        'visit_type', v_visit.visit_type,
        'visit_status', v_visit.visit_status
      ),
      jsonb_build_object('source', 'rpc.register_walkin_patient', 'employee_id', v_emp_id)
    );
  END IF;

  RETURN jsonb_build_object(
    'patientId', v_patient.id,
    'patientNumber', v_patient.patient_number,
    'branchRegistrationId', v_reg_id,
    'registrationNumber', v_reg_num,
    'registrationCreatedNew', COALESCE((v_reg_res ->> 'created_new')::boolean, false),
    'visitId', v_visit.id,
    'visitNumber', v_visit.visit_number,
    'duplicateReviewDecision', v_dup_decision
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.update_patient_details(
  p_patient_id uuid,
  p_first_name text,
  p_middle_name text DEFAULT NULL,
  p_last_name text DEFAULT NULL,
  p_date_of_birth date DEFAULT NULL,
  p_sex text DEFAULT 'unknown',
  p_phone text DEFAULT NULL,
  p_alternative_phone text DEFAULT NULL,
  p_email text DEFAULT NULL,
  p_city text DEFAULT NULL,
  p_subcity text DEFAULT NULL,
  p_address_line text DEFAULT NULL,
  p_emergency_contact_name text DEFAULT NULL,
  p_emergency_contact_phone text DEFAULT NULL,
  p_emergency_contact_relation text DEFAULT NULL
)
RETURNS public.patients
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_existing public.patients;
  v_actor_id uuid;
  v_emp_id uuid;
  v_authorized_branch_id uuid;
  v_updated public.patients;
BEGIN
  SELECT * INTO v_existing FROM public.patients WHERE id = p_patient_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Patient record not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Active account required.' USING ERRCODE = '42501';
  END IF;

  IF public.is_central_admin() THEN
    v_actor_id := public.require_permission_actor('patients.update', NULL);
    v_authorized_branch_id := v_existing.primary_branch_id;
  ELSE
    SELECT pbr.branch_id INTO v_authorized_branch_id
    FROM public.patient_branch_registrations pbr
    WHERE pbr.patient_id = p_patient_id
      AND public.has_branch_access(pbr.branch_id)
      AND public.has_permission('patients.update', pbr.branch_id)
    LIMIT 1;

    IF v_authorized_branch_id IS NULL THEN
      RAISE EXCEPTION 'Insufficient privileges: patient is not registered within an authorized branch with patients.update.'
        USING ERRCODE = '42501';
    END IF;
    v_actor_id := auth.uid();
  END IF;

  SELECT id INTO v_emp_id FROM public.employees WHERE user_id = v_actor_id;

  IF char_length(trim(COALESCE(p_first_name, ''))) < 1 OR char_length(trim(COALESCE(p_last_name, ''))) < 1 THEN
    RAISE EXCEPTION 'First name and last name are required.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.patients
  SET
    first_name = trim(p_first_name),
    middle_name = p_middle_name,
    last_name = trim(p_last_name),
    date_of_birth = p_date_of_birth,
    sex = COALESCE(p_sex, 'unknown'),
    phone = COALESCE(NULLIF(trim(COALESCE(p_phone, '')), ''), phone),
    alternative_phone = p_alternative_phone,
    email = p_email,
    city = NULLIF(trim(COALESCE(p_city, '')), ''),
    subcity = NULLIF(trim(COALESCE(p_subcity, '')), ''),
    address_line = NULLIF(trim(COALESCE(p_address_line, '')), ''),
    emergency_contact_name = NULLIF(trim(COALESCE(p_emergency_contact_name, '')), ''),
    emergency_contact_phone = NULLIF(trim(COALESCE(p_emergency_contact_phone, '')), ''),
    emergency_contact_relation = NULLIF(trim(COALESCE(p_emergency_contact_relation, '')), '')
  WHERE id = p_patient_id
  RETURNING * INTO v_updated;

  -- Log structured non-sensitive update audit
  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, previous_value, new_value, context
  )
  VALUES (
    v_actor_id,
    'patient.updated',
    'patient',
    v_updated.id::text,
    v_authorized_branch_id,
    jsonb_build_object(
      'sex', v_existing.sex,
      'has_dob', (v_existing.date_of_birth IS NOT NULL),
      'city', v_existing.city
    ),
    jsonb_build_object(
      'sex', v_updated.sex,
      'has_dob', (v_updated.date_of_birth IS NOT NULL),
      'city', v_updated.city
    ),
    jsonb_build_object('source', 'rpc.update_patient_details', 'employee_id', v_emp_id)
  );

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.search_patient_candidates(uuid, text, text, text, text, text, text, date, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_patient_candidates(uuid, text, text, text, text, text, text, date, integer) TO authenticated;

REVOKE ALL ON FUNCTION public.find_duplicate_candidates_for_request(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.find_duplicate_candidates_for_request(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public._upsert_branch_registration_internal(public.patients, public.branches, text, uuid, uuid, text) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.update_registration_request_status(uuid, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_registration_request_status(uuid, text, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.approve_registration_request(uuid, text, uuid, boolean, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_registration_request(uuid, text, uuid, boolean, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.register_walkin_patient(uuid, text, uuid, text, text, text, date, text, text, text, text, text, text, text, text, text, text, text, boolean, text, boolean, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_walkin_patient(uuid, text, uuid, text, text, text, date, text, text, text, text, text, text, text, text, text, text, text, boolean, text, boolean, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.update_patient_details(uuid, text, text, text, date, text, text, text, text, text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_patient_details(uuid, text, text, text, date, text, text, text, text, text, text, text, text, text, text) TO authenticated;
