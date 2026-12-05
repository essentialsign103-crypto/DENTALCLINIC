-- ============================================================================
-- Idempotent Baseline Organization, Branches, Departments, Rooms & Settings Seed
-- Uses clearly marked placeholder contact fields where real details are not set.
-- Note: Dev bootstrap admin user is provisioned via scripts/seed-dev-admin.mjs.
-- ============================================================================

INSERT INTO public.system_settings (key, value, description, is_public)
VALUES
  (
    'clinic.organization_name',
    '"Dr. Sadam Speciality Dental Clinic"'::jsonb,
    'Display name for the clinic organization',
    true
  ),
  (
    'auth.public_staff_signup_enabled',
    'false'::jsonb,
    'Staff accounts must be provisioned by Central Super Administrator',
    true
  )
ON CONFLICT (key) DO UPDATE
  SET value = EXCLUDED.value,
      description = EXCLUDED.description,
      is_public = EXCLUDED.is_public;

-- 1. Central Organization (idempotent upsert on upper(code))
INSERT INTO public.organizations (
  code,
  name,
  legal_name,
  address_line,
  timezone,
  is_active,
  metadata
)
VALUES (
  'DSD',
  'Dr. Sadam Speciality Dental Clinic',
  'Dr. Sadam Speciality Dental Clinic',
  NULL,
  'Africa/Addis_Ababa',
  true,
  '{"unconfigured_contact": true}'::jsonb
)
ON CONFLICT ((upper(code))) DO UPDATE
  SET name = EXCLUDED.name,
      legal_name = EXCLUDED.legal_name,
      timezone = EXCLUDED.timezone,
      is_active = EXCLUDED.is_active;

-- 2. Initial Branches: AA, DD, HR (idempotent upsert on (organization_id, code))
WITH org AS (
  SELECT id FROM public.organizations WHERE upper(code) = 'DSD' LIMIT 1
)
INSERT INTO public.branches (
  organization_id,
  code,
  name,
  city,
  region,
  address_line,
  phone,
  email,
  timezone,
  is_active,
  is_placeholder_contact
)
SELECT
  org.id,
  v.code,
  v.name,
  v.city,
  v.region,
  v.address_line,
  NULL,
  NULL,
  'Africa/Addis_Ababa',
  true,
  true
FROM org
CROSS JOIN (
  VALUES
    (
      'AA',
      'Addis Ababa',
      'Addis Ababa',
      'Addis Ababa',
      NULL
    ),
    (
      'DD',
      'Dire Dawa',
      'Dire Dawa',
      'Dire Dawa',
      NULL
    ),
    (
      'HR',
      'Haramaya',
      'Haramaya',
      'Oromia',
      NULL
    )
) AS v(code, name, city, region, address_line)
ON CONFLICT (organization_id, code) DO UPDATE
  SET name = EXCLUDED.name,
      city = EXCLUDED.city,
      region = EXCLUDED.region,
      timezone = EXCLUDED.timezone;

-- 3. Baseline Configurable Departments per Seeded Branch (idempotent)
INSERT INTO public.departments (
  branch_id,
  code,
  name,
  department_type,
  queue_prefix,
  description,
  is_active
)
SELECT
  b.id,
  d.code,
  d.name,
  d.department_type,
  d.queue_prefix,
  d.description,
  true
FROM public.branches AS b
CROSS JOIN (
  VALUES
    ('RECEPTION', 'Reception', 'reception', 'REC', 'Registration verification, appointments, and check-in'),
    ('TRIAGE', 'Triage', 'triage', 'TRI', 'Initial clinical assessment and vitals'),
    ('DENTAL', 'Dental Clinic', 'dental', 'DEN', 'Dental consultations, charting, and treatment planning'),
    ('INVESTIGATION', 'Investigation & X-Ray', 'investigation', 'XRAY', 'Dental imaging and diagnostic investigations'),
    ('TREATMENT', 'Treatment', 'treatment', 'TRT', 'Dental procedures and operative care'),
    ('PHARMACY', 'Pharmacy', 'pharmacy', 'PHM', 'Prescription review and dispensing'),
    ('CASHIER', 'Cashier', 'cashier', 'CSH', 'Invoices, payments, and receipts')
) AS d(code, name, department_type, queue_prefix, description)
WHERE b.code IN ('AA', 'DD', 'HR')
ON CONFLICT (branch_id, code) DO UPDATE
  SET name = EXCLUDED.name,
      department_type = EXCLUDED.department_type,
      queue_prefix = EXCLUDED.queue_prefix,
      description = EXCLUDED.description;

-- 4. Baseline Configurable Starter Rooms per Seeded Department (idempotent)
INSERT INTO public.rooms (
  branch_id,
  department_id,
  room_code,
  name,
  room_type,
  floor_label,
  is_active,
  is_available
)
SELECT
  dept.branch_id,
  dept.id,
  r.room_code,
  r.name,
  r.room_type,
  r.floor_label,
  true,
  true
FROM public.departments AS dept
JOIN public.branches AS b ON b.id = dept.branch_id
JOIN (
  VALUES
    ('RECEPTION', 'REC-01', 'Reception Desk 1', 'reception_desk', 'Ground Floor'),
    ('TRIAGE', 'TRI-01', 'Triage Bay 1', 'triage', 'Ground Floor'),
    ('DENTAL', 'DEN-01', 'Dental Consultation Room 1', 'dental_operatory', 'Floor 1'),
    ('INVESTIGATION', 'XRAY-01', 'X-Ray Room 1', 'xray_imaging', 'Ground Floor'),
    ('TREATMENT', 'TRT-01', 'Treatment Room 1', 'treatment', 'Floor 1'),
    ('PHARMACY', 'PHM-01', 'Pharmacy Counter 1', 'pharmacy_counter', 'Ground Floor'),
    ('CASHIER', 'CSH-01', 'Cashier Desk 1', 'cashier_desk', 'Ground Floor')
) AS r(dept_code, room_code, name, room_type, floor_label)
  ON r.dept_code = dept.code
WHERE b.code IN ('AA', 'DD', 'HR')
ON CONFLICT (branch_id, room_code) DO UPDATE
  SET name = EXCLUDED.name,
      room_type = EXCLUDED.room_type,
      floor_label = EXCLUDED.floor_label;
