-- ============================================================================
-- Phase 1 (Step 4): Staff Employees, Roles, Permissions, Branch Assignments & RLS
-- Portable standard PostgreSQL RBAC + Branch-Scoped Row Level Security
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Core RBAC & Staff Tables
-- ----------------------------------------------------------------------------

-- employees: staff identity linked 1:1 to user_profiles (no passwords stored)
CREATE TABLE IF NOT EXISTS public.employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE
    REFERENCES public.user_profiles(id) ON DELETE RESTRICT,
  employee_code text NOT NULL,
  full_name text NOT NULL,
  email text NOT NULL,
  phone text,
  job_title text,
  primary_branch_id uuid
    REFERENCES public.branches(id) ON DELETE RESTRICT,
  is_active boolean NOT NULL DEFAULT true,
  hired_at date,
  deactivated_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_employees_code_format
    CHECK (employee_code ~ '^[A-Z0-9_-]{3,32}$'),
  CONSTRAINT chk_employees_name_nonempty
    CHECK (char_length(trim(full_name)) >= 2)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_employees_code_upper
  ON public.employees (upper(employee_code));

CREATE INDEX IF NOT EXISTS idx_employees_primary_branch_active
  ON public.employees (primary_branch_id, is_active);

CREATE INDEX IF NOT EXISTS idx_employees_email_lower
  ON public.employees (lower(email));

DROP TRIGGER IF EXISTS trg_employees_updated_at ON public.employees;
CREATE TRIGGER trg_employees_updated_at
  BEFORE UPDATE ON public.employees
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- roles: configurable role definitions (global vs branch-scoped)
CREATE TABLE IF NOT EXISTS public.roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL,
  name text NOT NULL,
  description text,
  role_scope text NOT NULL DEFAULT 'branch'
    CHECK (role_scope IN ('global', 'branch')),
  is_system boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_roles_code_format
    CHECK (code ~ '^[A-Z0-9_]{2,48}$'),
  CONSTRAINT chk_roles_name_nonempty
    CHECK (char_length(trim(name)) >= 2)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_roles_code_upper
  ON public.roles (upper(code));

CREATE UNIQUE INDEX IF NOT EXISTS uq_roles_name_lower
  ON public.roles (lower(name));

DROP TRIGGER IF EXISTS trg_roles_updated_at ON public.roles;
CREATE TRIGGER trg_roles_updated_at
  BEFORE UPDATE ON public.roles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- permissions: granular action codes grouped by module
CREATE TABLE IF NOT EXISTS public.permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL,
  module text NOT NULL,
  name text NOT NULL,
  description text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_permissions_code_format
    CHECK (code ~ '^[a-z0-9._-]{3,64}$'),
  CONSTRAINT chk_permissions_module_nonempty
    CHECK (char_length(trim(module)) >= 2),
  CONSTRAINT chk_permissions_name_nonempty
    CHECK (char_length(trim(name)) >= 2)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_permissions_code_lower
  ON public.permissions (lower(code));

CREATE INDEX IF NOT EXISTS idx_permissions_module
  ON public.permissions (module, is_active);

DROP TRIGGER IF EXISTS trg_permissions_updated_at ON public.permissions;
CREATE TRIGGER trg_permissions_updated_at
  BEFORE UPDATE ON public.permissions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- role_permissions: many-to-many mapping of roles to permissions
CREATE TABLE IF NOT EXISTS public.role_permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role_id uuid NOT NULL
    REFERENCES public.roles(id) ON DELETE CASCADE,
  permission_id uuid NOT NULL
    REFERENCES public.permissions(id) ON DELETE CASCADE,
  granted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_role_permissions_pair
    UNIQUE (role_id, permission_id)
);

CREATE INDEX IF NOT EXISTS idx_role_permissions_permission
  ON public.role_permissions (permission_id);

-- employee_branch_assignments: explicit branch authorization per employee
CREATE TABLE IF NOT EXISTS public.employee_branch_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL
    REFERENCES public.employees(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL
    REFERENCES public.branches(id) ON DELETE RESTRICT,
  is_primary boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  assigned_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_employee_branch_pair
    UNIQUE (employee_id, branch_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_employee_one_primary_branch
  ON public.employee_branch_assignments (employee_id)
  WHERE is_primary = true AND is_active = true;

CREATE INDEX IF NOT EXISTS idx_employee_branch_assignments_branch
  ON public.employee_branch_assignments (branch_id, is_active);

DROP TRIGGER IF EXISTS trg_employee_branch_assignments_updated_at
  ON public.employee_branch_assignments;
CREATE TRIGGER trg_employee_branch_assignments_updated_at
  BEFORE UPDATE ON public.employee_branch_assignments
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- user_roles: employee-to-role assignments (global or branch-scoped)
CREATE TABLE IF NOT EXISTS public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL
    REFERENCES public.employees(id) ON DELETE CASCADE,
  user_id uuid NOT NULL
    REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  role_id uuid NOT NULL
    REFERENCES public.roles(id) ON DELETE RESTRICT,
  branch_id uuid
    REFERENCES public.branches(id) ON DELETE RESTRICT,
  is_active boolean NOT NULL DEFAULT true,
  assigned_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_user_roles_global
  ON public.user_roles (employee_id, role_id)
  WHERE branch_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_user_roles_branch
  ON public.user_roles (employee_id, role_id, branch_id)
  WHERE branch_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_user_roles_user_active
  ON public.user_roles (user_id, is_active);

CREATE INDEX IF NOT EXISTS idx_user_roles_branch_active
  ON public.user_roles (branch_id, is_active)
  WHERE branch_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_user_roles_updated_at ON public.user_roles;
CREATE TRIGGER trg_user_roles_updated_at
  BEFORE UPDATE ON public.user_roles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Integrity trigger: enforce user_id alignment, role_scope, and branch assignment
CREATE OR REPLACE FUNCTION public.validate_user_role_assignment()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_emp_user_id uuid;
  v_role_scope text;
  v_has_branch boolean;
BEGIN
  SELECT user_id INTO v_emp_user_id
  FROM public.employees
  WHERE id = NEW.employee_id;

  IF v_emp_user_id IS NULL THEN
    RAISE EXCEPTION 'Employee not found.' USING ERRCODE = '23503';
  END IF;

  IF NEW.user_id IS DISTINCT FROM v_emp_user_id THEN
    RAISE EXCEPTION 'user_roles.user_id must match employees.user_id.'
      USING ERRCODE = '23514';
  END IF;

  SELECT role_scope INTO v_role_scope
  FROM public.roles
  WHERE id = NEW.role_id;

  IF v_role_scope IS NULL THEN
    RAISE EXCEPTION 'Role not found.' USING ERRCODE = '23503';
  END IF;

  IF NEW.branch_id IS NULL AND v_role_scope <> 'global' THEN
    RAISE EXCEPTION 'Branch-scoped roles require an explicit branch_id.'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.branch_id IS NOT NULL AND v_role_scope = 'global' THEN
    RAISE EXCEPTION 'Global roles must not be bound to a single branch_id.'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.is_active = true AND NEW.branch_id IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.employee_branch_assignments eba
      WHERE eba.employee_id = NEW.employee_id
        AND eba.branch_id = NEW.branch_id
        AND eba.is_active = true
    ) INTO v_has_branch;

    IF NOT v_has_branch THEN
      RAISE EXCEPTION 'Employee must hold an active branch assignment before receiving a branch-scoped role.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_user_role_assignment ON public.user_roles;
CREATE TRIGGER trg_validate_user_role_assignment
  BEFORE INSERT OR UPDATE ON public.user_roles
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_user_role_assignment();

-- ----------------------------------------------------------------------------
-- 2. Seed Initial Configurable Roles, Granular Permissions, & Role Matrix
-- ----------------------------------------------------------------------------

INSERT INTO public.roles (code, name, description, role_scope, is_system, is_active)
VALUES
  ('CENTRAL_SUPER_ADMIN', 'Central Super Administrator', 'Organization-wide configuration, branch management, user/role administration, and authorized cross-branch oversight.', 'global', true, true),
  ('BRANCH_MANAGER', 'Branch Manager', 'Branch operations oversight, staff and room monitoring, department/room setup, and branch reporting within assigned branches.', 'branch', true, true),
  ('RECEPTIONIST', 'Receptionist', 'Patient registration review, verification, appointments, check-in, and routing within assigned branches.', 'branch', false, true),
  ('DENTIST', 'Dentist', 'Clinical examination, diagnosis, dental charting, treatment plans, clinical orders, and follow-up within assigned branches.', 'branch', false, true),
  ('DENTAL_ASSISTANT', 'Dental Assistant', 'Chairside dental assistance and clinical support within assigned branches.', 'branch', false, true),
  ('NURSE', 'Nurse', 'Nursing care, initial patient triage/vitals support, and clinical assistance within assigned branches.', 'branch', false, true),
  ('TRIAGE_STAFF', 'Triage Staff', 'Triage queue assessment, vitals capture, and clinical routing within assigned branches.', 'branch', false, true),
  ('INVESTIGATION_XRAY_STAFF', 'Investigation / X-ray Staff', 'Investigation queue, arrival verification, imaging/reports, and return referrals within assigned branches.', 'branch', false, true),
  ('TREATMENT_STAFF', 'Treatment Staff', 'Treatment queue, procedure execution, and treatment documentation within assigned branches.', 'branch', false, true),
  ('PHARMACIST', 'Pharmacist', 'Prescription review, dispensing, and pharmacy stock management within assigned branches.', 'branch', false, true),
  ('CASHIER', 'Cashier', 'Invoices, payment confirmation, receipts, and authorized billing operations within assigned branches.', 'branch', false, true),
  ('INVENTORY_MANAGER', 'Inventory Manager', 'Stock management, stock movements, expiry alerts, and branch inventory reports.', 'branch', false, true),
  ('RECORDS_REPORTING_OFFICER', 'Records / Reporting Officer', 'Operational records oversight and branch reporting within authorized branches.', 'branch', false, true),
  ('AUDITOR', 'Auditor', 'Authorized read-only access to activity audit logs and cross-branch financial/operational reports.', 'global', true, true)
ON CONFLICT ((upper(code))) DO UPDATE
  SET name = EXCLUDED.name,
      description = EXCLUDED.description,
      role_scope = EXCLUDED.role_scope,
      is_system = EXCLUDED.is_system;

INSERT INTO public.permissions (code, module, name, description, is_active)
VALUES
  ('organization.view', 'organization', 'View organization', 'View central organization profile and overview.', true),
  ('organization.manage', 'organization', 'Manage organization', 'Edit central organization configuration.', true),
  ('branches.view', 'branches', 'View branches', 'View clinic branches within authorized scope.', true),
  ('branches.manage', 'branches', 'Manage branches', 'Create, update, and activate/deactivate clinic branches.', true),
  ('departments.view', 'departments', 'View departments', 'View departments within authorized branches.', true),
  ('departments.manage', 'departments', 'Manage departments', 'Create and manage departments within authorized branches.', true),
  ('rooms.view', 'rooms', 'View rooms', 'View rooms within authorized branches.', true),
  ('rooms.manage', 'rooms', 'Manage rooms', 'Create, configure, and update rooms within authorized branches.', true),
  ('employees.view', 'employees', 'View employees', 'View staff directory and branch assignments within authorized scope.', true),
  ('employees.create', 'employees', 'Create employees', 'Provision new employee accounts and profiles.', true),
  ('employees.update', 'employees', 'Update employees', 'Update employee profile details and branch assignments.', true),
  ('employees.deactivate', 'employees', 'Deactivate employees', 'Activate or deactivate employee accounts.', true),
  ('roles.assign', 'roles', 'Assign roles', 'Assign roles to employees within authorized scope.', true),
  ('roles.revoke', 'roles', 'Revoke roles', 'Revoke role assignments from employees.', true),
  ('permissions.view', 'roles', 'View permissions', 'View role definitions and permission catalogs.', true),
  ('roles_permissions.manage', 'roles', 'Manage roles and permissions', 'Create roles and modify role-permission assignments.', true),
  ('audit_logs.view', 'audit', 'View audit logs', 'Read immutable system audit history within authorized scope.', true),
  ('reports.branch.view', 'reports', 'View branch reports', 'View branch-level operational and financial reports.', true),
  ('reports.cross_branch.view', 'reports', 'View cross-branch reports', 'View consolidated organization-wide cross-branch reports.', true)
ON CONFLICT ((lower(code))) DO UPDATE
  SET module = EXCLUDED.module,
      name = EXCLUDED.name,
      description = EXCLUDED.description;

-- Seed initial least-privilege permission matrix
WITH matrix(role_code, perm_code) AS (
  VALUES
    -- Central Super Administrator: full governance & cross-branch oversight
    ('CENTRAL_SUPER_ADMIN', 'organization.view'),
    ('CENTRAL_SUPER_ADMIN', 'organization.manage'),
    ('CENTRAL_SUPER_ADMIN', 'branches.view'),
    ('CENTRAL_SUPER_ADMIN', 'branches.manage'),
    ('CENTRAL_SUPER_ADMIN', 'departments.view'),
    ('CENTRAL_SUPER_ADMIN', 'departments.manage'),
    ('CENTRAL_SUPER_ADMIN', 'rooms.view'),
    ('CENTRAL_SUPER_ADMIN', 'rooms.manage'),
    ('CENTRAL_SUPER_ADMIN', 'employees.view'),
    ('CENTRAL_SUPER_ADMIN', 'employees.create'),
    ('CENTRAL_SUPER_ADMIN', 'employees.update'),
    ('CENTRAL_SUPER_ADMIN', 'employees.deactivate'),
    ('CENTRAL_SUPER_ADMIN', 'roles.assign'),
    ('CENTRAL_SUPER_ADMIN', 'roles.revoke'),
    ('CENTRAL_SUPER_ADMIN', 'permissions.view'),
    ('CENTRAL_SUPER_ADMIN', 'roles_permissions.manage'),
    ('CENTRAL_SUPER_ADMIN', 'audit_logs.view'),
    ('CENTRAL_SUPER_ADMIN', 'reports.branch.view'),
    ('CENTRAL_SUPER_ADMIN', 'reports.cross_branch.view'),

    -- Branch Manager: assigned-branch operations, staff/room monitoring, branch reports
    ('BRANCH_MANAGER', 'organization.view'),
    ('BRANCH_MANAGER', 'branches.view'),
    ('BRANCH_MANAGER', 'departments.view'),
    ('BRANCH_MANAGER', 'departments.manage'),
    ('BRANCH_MANAGER', 'rooms.view'),
    ('BRANCH_MANAGER', 'rooms.manage'),
    ('BRANCH_MANAGER', 'employees.view'),
    ('BRANCH_MANAGER', 'reports.branch.view'),

    -- Clinical & Operational Branch Roles: branch/department/room visibility within assigned branch
    ('RECEPTIONIST', 'branches.view'),
    ('RECEPTIONIST', 'departments.view'),
    ('RECEPTIONIST', 'rooms.view'),

    ('DENTIST', 'branches.view'),
    ('DENTIST', 'departments.view'),
    ('DENTIST', 'rooms.view'),

    ('DENTAL_ASSISTANT', 'branches.view'),
    ('DENTAL_ASSISTANT', 'departments.view'),
    ('DENTAL_ASSISTANT', 'rooms.view'),

    ('NURSE', 'branches.view'),
    ('NURSE', 'departments.view'),
    ('NURSE', 'rooms.view'),

    ('TRIAGE_STAFF', 'branches.view'),
    ('TRIAGE_STAFF', 'departments.view'),
    ('TRIAGE_STAFF', 'rooms.view'),

    ('INVESTIGATION_XRAY_STAFF', 'branches.view'),
    ('INVESTIGATION_XRAY_STAFF', 'departments.view'),
    ('INVESTIGATION_XRAY_STAFF', 'rooms.view'),

    ('TREATMENT_STAFF', 'branches.view'),
    ('TREATMENT_STAFF', 'departments.view'),
    ('TREATMENT_STAFF', 'rooms.view'),

    ('PHARMACIST', 'branches.view'),
    ('PHARMACIST', 'departments.view'),
    ('PHARMACIST', 'rooms.view'),

    ('CASHIER', 'branches.view'),
    ('CASHIER', 'departments.view'),
    ('CASHIER', 'rooms.view'),

    ('INVENTORY_MANAGER', 'branches.view'),
    ('INVENTORY_MANAGER', 'departments.view'),
    ('INVENTORY_MANAGER', 'rooms.view'),
    ('INVENTORY_MANAGER', 'reports.branch.view'),

    ('RECORDS_REPORTING_OFFICER', 'organization.view'),
    ('RECORDS_REPORTING_OFFICER', 'branches.view'),
    ('RECORDS_REPORTING_OFFICER', 'departments.view'),
    ('RECORDS_REPORTING_OFFICER', 'rooms.view'),
    ('RECORDS_REPORTING_OFFICER', 'reports.branch.view'),

    -- Auditor: read-only cross-branch audit and reporting oversight
    ('AUDITOR', 'organization.view'),
    ('AUDITOR', 'branches.view'),
    ('AUDITOR', 'departments.view'),
    ('AUDITOR', 'rooms.view'),
    ('AUDITOR', 'employees.view'),
    ('AUDITOR', 'permissions.view'),
    ('AUDITOR', 'audit_logs.view'),
    ('AUDITOR', 'reports.branch.view'),
    ('AUDITOR', 'reports.cross_branch.view')
)
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM matrix m
JOIN public.roles r ON upper(r.code) = m.role_code
JOIN public.permissions p ON lower(p.code) = m.perm_code
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. Migrate Any Existing Bootstrap Admins to Role-Based CENTRAL_SUPER_ADMIN
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_admin_role_id uuid;
  v_rec record;
  v_emp_id uuid;
  v_seq integer := 1;
BEGIN
  SELECT id INTO v_admin_role_id
  FROM public.roles
  WHERE upper(code) = 'CENTRAL_SUPER_ADMIN'
  LIMIT 1;

  FOR v_rec IN
    SELECT id, email, full_name
    FROM public.user_profiles
    WHERE is_bootstrap_admin = true
      AND account_status = 'active'
    ORDER BY created_at ASC
  LOOP
    SELECT id INTO v_emp_id
    FROM public.employees
    WHERE user_id = v_rec.id;

    IF v_emp_id IS NULL THEN
      INSERT INTO public.employees (
        user_id,
        employee_code,
        full_name,
        email,
        job_title,
        is_active
      )
      VALUES (
        v_rec.id,
        'EMP-BOOT-' || lpad(v_seq::text, 3, '0'),
        v_rec.full_name,
        v_rec.email,
        'Central Super Administrator',
        true
      )
      RETURNING id INTO v_emp_id;
      v_seq := v_seq + 1;
    END IF;

    INSERT INTO public.user_roles (
      employee_id,
      user_id,
      role_id,
      branch_id,
      is_active
    )
    VALUES (
      v_emp_id,
      v_rec.id,
      v_admin_role_id,
      NULL,
      true
    )
    ON CONFLICT (employee_id, role_id) WHERE branch_id IS NULL DO UPDATE
      SET is_active = true,
          revoked_at = NULL;
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 4. Security-Definer Authorization Helper Functions (No RLS Recursion)
-- ----------------------------------------------------------------------------

-- Update is_active_user(): active profile AND (if employee exists, active employee)
CREATE OR REPLACE FUNCTION public.is_active_user()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_profiles up
    LEFT JOIN public.employees e ON e.user_id = up.id
    WHERE up.id = auth.uid()
      AND up.account_status = 'active'
      AND (e.id IS NULL OR e.is_active = true)
  );
$$;

-- Role-based is_central_admin(): requires active user + active employee + active CENTRAL_SUPER_ADMIN role
CREATE OR REPLACE FUNCTION public.is_central_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_profiles up
    JOIN public.employees e ON e.user_id = up.id
    JOIN public.user_roles ur ON ur.employee_id = e.id
    JOIN public.roles r ON r.id = ur.role_id
    WHERE up.id = auth.uid()
      AND up.account_status = 'active'
      AND e.is_active = true
      AND ur.is_active = true
      AND ur.branch_id IS NULL
      AND r.is_active = true
      AND upper(r.code) = 'CENTRAL_SUPER_ADMIN'
  );
$$;

-- Branch access check: Central Admin OR explicit active branch assignment OR active global oversight role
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
          AND lower(p.code) IN ('reports.cross_branch.view', 'audit_logs.view')
      )
    );
$$;

-- Permission check: supports global (p_branch_id IS NULL) and branch-scoped (p_branch_id IS NOT NULL)
CREATE OR REPLACE FUNCTION public.has_permission(
  p_permission_code text,
  p_branch_id uuid DEFAULT NULL
)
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
      OR EXISTS (
        SELECT 1
        FROM public.employees e
        JOIN public.user_roles ur ON ur.employee_id = e.id
        JOIN public.roles r ON r.id = ur.role_id
        JOIN public.role_permissions rp ON rp.role_id = r.id
        JOIN public.permissions p ON p.id = rp.permission_id
        LEFT JOIN public.employee_branch_assignments eba
          ON eba.employee_id = e.id
         AND eba.branch_id = ur.branch_id
         AND eba.is_active = true
        WHERE e.user_id = auth.uid()
          AND e.is_active = true
          AND ur.is_active = true
          AND r.is_active = true
          AND p.is_active = true
          AND lower(p.code) = lower(trim(COALESCE(p_permission_code, '')))
          AND (
            -- Global role grants permission regardless of p_branch_id
            (ur.branch_id IS NULL AND r.role_scope = 'global')
            -- Branch-scoped role requires active branch assignment and matching branch (when specified)
            OR (
              ur.branch_id IS NOT NULL
              AND eba.id IS NOT NULL
              AND (p_branch_id IS NULL OR ur.branch_id = p_branch_id)
            )
          )
      )
    );
$$;

-- Helper avoiding recursive RLS when checking whether caller can view another employee
CREATE OR REPLACE FUNCTION public.can_view_employee(p_employee_id uuid)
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
      OR EXISTS (
        SELECT 1
        FROM public.employees self_e
        WHERE self_e.id = p_employee_id
          AND self_e.user_id = auth.uid()
      )
      OR (
        public.has_permission('employees.view', NULL)
        AND (
          -- Global employees.view (e.g. Auditor) can view staff directory
          EXISTS (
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
              AND lower(p.code) = 'employees.view'
          )
          -- Branch-scoped employees.view (e.g. Branch Manager) sees employees assigned to their branches
          OR EXISTS (
            SELECT 1
            FROM public.employee_branch_assignments target_eba
            WHERE target_eba.employee_id = p_employee_id
              AND target_eba.is_active = true
              AND public.has_branch_access(target_eba.branch_id)
              AND public.has_permission('employees.view', target_eba.branch_id)
          )
        )
      )
    );
$$;

REVOKE ALL ON FUNCTION public.has_branch_access(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_branch_access(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.has_permission(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_permission(text, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.can_view_employee(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_employee(uuid) TO authenticated;

-- DB-console/postgres-only emergency central admin recovery function
CREATE OR REPLACE FUNCTION public.recover_central_super_admin(
  p_user_id uuid,
  p_employee_code text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_profile public.user_profiles;
  v_emp_id uuid;
  v_admin_role_id uuid;
  v_code text;
BEGIN
  SELECT * INTO v_profile FROM public.user_profiles WHERE id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target user profile does not exist.';
  END IF;

  UPDATE public.user_profiles
  SET account_status = 'active'
  WHERE id = p_user_id;

  SELECT id INTO v_emp_id FROM public.employees WHERE user_id = p_user_id;
  IF v_emp_id IS NULL THEN
    v_code := COALESCE(
      NULLIF(upper(trim(COALESCE(p_employee_code, ''))), ''),
      'EMP-REC-' || upper(substr(replace(p_user_id::text, '-', ''), 1, 8))
    );
    INSERT INTO public.employees (user_id, employee_code, full_name, email, job_title, is_active)
    VALUES (p_user_id, v_code, v_profile.full_name, v_profile.email, 'Central Super Administrator', true)
    RETURNING id INTO v_emp_id;
  ELSE
    UPDATE public.employees
    SET is_active = true,
        deactivated_at = NULL
    WHERE id = v_emp_id;
  END IF;

  SELECT id INTO v_admin_role_id
  FROM public.roles
  WHERE upper(code) = 'CENTRAL_SUPER_ADMIN'
  LIMIT 1;

  INSERT INTO public.user_roles (employee_id, user_id, role_id, branch_id, is_active)
  VALUES (v_emp_id, p_user_id, v_admin_role_id, NULL, true)
  ON CONFLICT (employee_id, role_id) WHERE branch_id IS NULL DO UPDATE
    SET is_active = true,
        revoked_at = NULL;

  INSERT INTO public.audit_events (
    actor_user_id,
    action,
    entity_type,
    entity_id,
    new_value,
    context
  )
  VALUES (
    p_user_id,
    'admin.recovery_executed',
    'employee',
    v_emp_id::text,
    jsonb_build_object('user_id', p_user_id, 'role', 'CENTRAL_SUPER_ADMIN'),
    jsonb_build_object('source', 'postgres.recover_central_super_admin')
  );

  RETURN v_emp_id;
END;
$$;

REVOKE ALL ON FUNCTION public.recover_central_super_admin(uuid, text) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5. Enable RLS & Lock Down Direct Writes Across All RBAC Tables
-- ----------------------------------------------------------------------------
ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_branch_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.employees FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.roles FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.permissions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.role_permissions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.employee_branch_assignments FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.user_roles FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.employees TO authenticated;
GRANT SELECT ON public.roles TO authenticated;
GRANT SELECT ON public.permissions TO authenticated;
GRANT SELECT ON public.role_permissions TO authenticated;
GRANT SELECT ON public.employee_branch_assignments TO authenticated;
GRANT SELECT ON public.user_roles TO authenticated;

-- employees SELECT policy
DROP POLICY IF EXISTS employees_select_authorized ON public.employees;
CREATE POLICY employees_select_authorized
  ON public.employees
  FOR SELECT
  TO authenticated
  USING (public.can_view_employee(id));

-- employee_branch_assignments SELECT policy
DROP POLICY IF EXISTS employee_branch_assignments_select_authorized ON public.employee_branch_assignments;
CREATE POLICY employee_branch_assignments_select_authorized
  ON public.employee_branch_assignments
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_user()
    AND (
      public.can_view_employee(employee_id)
      OR (
        public.has_branch_access(branch_id)
        AND public.has_permission('employees.view', branch_id)
      )
    )
  );

-- user_roles SELECT policy
DROP POLICY IF EXISTS user_roles_select_authorized ON public.user_roles;
CREATE POLICY user_roles_select_authorized
  ON public.user_roles
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_user()
    AND (
      user_id = auth.uid()
      OR public.can_view_employee(employee_id)
    )
  );

-- roles, permissions, role_permissions SELECT policies
DROP POLICY IF EXISTS roles_select_authorized ON public.roles;
CREATE POLICY roles_select_authorized
  ON public.roles
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_user()
    AND (
      public.has_permission('permissions.view', NULL)
      OR public.has_permission('roles_permissions.manage', NULL)
      OR public.has_permission('employees.view', NULL)
      OR EXISTS (
        SELECT 1
        FROM public.user_roles ur
        WHERE ur.user_id = auth.uid()
          AND ur.role_id = roles.id
          AND ur.is_active = true
      )
    )
  );

DROP POLICY IF EXISTS permissions_select_authorized ON public.permissions;
CREATE POLICY permissions_select_authorized
  ON public.permissions
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_user()
    AND (
      public.has_permission('permissions.view', NULL)
      OR public.has_permission('roles_permissions.manage', NULL)
      OR EXISTS (
        SELECT 1
        FROM public.user_roles ur
        JOIN public.role_permissions rp ON rp.role_id = ur.role_id
        WHERE ur.user_id = auth.uid()
          AND ur.is_active = true
          AND rp.permission_id = permissions.id
      )
    )
  );

DROP POLICY IF EXISTS role_permissions_select_authorized ON public.role_permissions;
CREATE POLICY role_permissions_select_authorized
  ON public.role_permissions
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_user()
    AND (
      public.has_permission('permissions.view', NULL)
      OR public.has_permission('roles_permissions.manage', NULL)
      OR EXISTS (
        SELECT 1
        FROM public.user_roles ur
        WHERE ur.user_id = auth.uid()
          AND ur.role_id = role_permissions.role_id
          AND ur.is_active = true
      )
    )
  );

-- ----------------------------------------------------------------------------
-- 6. Upgrade Step 1-3 Policies & Organization RPCs to Branch + Permission RBAC
-- ----------------------------------------------------------------------------

-- audit_events: preserve own auth events + grant Auditor / Central Admin audit read scope
DROP POLICY IF EXISTS audit_events_select_own_auth ON public.audit_events;
DROP POLICY IF EXISTS audit_events_select_authorized ON public.audit_events;
CREATE POLICY audit_events_select_authorized
  ON public.audit_events
  FOR SELECT
  TO authenticated
  USING (
    (actor_user_id = auth.uid() AND entity_type = 'auth')
    OR (
      public.is_active_user()
      AND (
        public.is_central_admin()
        OR (
          branch_id IS NULL
          AND public.has_permission('audit_logs.view', NULL)
          AND EXISTS (
            SELECT 1
            FROM public.employees e
            JOIN public.user_roles ur ON ur.employee_id = e.id
            JOIN public.roles r ON r.id = ur.role_id
            WHERE e.user_id = auth.uid()
              AND ur.is_active = true
              AND ur.branch_id IS NULL
              AND r.role_scope = 'global'
          )
        )
        OR (
          branch_id IS NOT NULL
          AND public.has_branch_access(branch_id)
          AND public.has_permission('audit_logs.view', branch_id)
        )
      )
    )
  );

-- organizations, branches, departments, rooms SELECT policies
DROP POLICY IF EXISTS organizations_select_central_admin ON public.organizations;
DROP POLICY IF EXISTS organizations_select_authorized ON public.organizations;
CREATE POLICY organizations_select_authorized
  ON public.organizations
  FOR SELECT
  TO authenticated
  USING (public.has_permission('organization.view', NULL));

DROP POLICY IF EXISTS branches_select_central_admin ON public.branches;
DROP POLICY IF EXISTS branches_select_authorized ON public.branches;
CREATE POLICY branches_select_authorized
  ON public.branches
  FOR SELECT
  TO authenticated
  USING (
    public.has_branch_access(id)
    AND public.has_permission('branches.view', id)
  );

DROP POLICY IF EXISTS departments_select_central_admin ON public.departments;
DROP POLICY IF EXISTS departments_select_authorized ON public.departments;
CREATE POLICY departments_select_authorized
  ON public.departments
  FOR SELECT
  TO authenticated
  USING (
    public.has_branch_access(branch_id)
    AND public.has_permission('departments.view', branch_id)
  );

DROP POLICY IF EXISTS rooms_select_central_admin ON public.rooms;
DROP POLICY IF EXISTS rooms_select_authorized ON public.rooms;
CREATE POLICY rooms_select_authorized
  ON public.rooms
  FOR SELECT
  TO authenticated
  USING (
    public.has_branch_access(branch_id)
    AND public.has_permission('rooms.view', branch_id)
  );

-- Upgrade Step 3 Organization/Branch/Department/Room RPC authorization checks
CREATE OR REPLACE FUNCTION public.require_permission_actor(
  p_permission_code text,
  p_branch_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
BEGIN
  v_actor_id := auth.uid();
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Active account required.' USING ERRCODE = '42501';
  END IF;

  IF p_branch_id IS NOT NULL AND NOT public.has_branch_access(p_branch_id) THEN
    RAISE EXCEPTION 'Branch access denied.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_permission(p_permission_code, p_branch_id) THEN
    RAISE EXCEPTION 'Insufficient privileges: missing permission %.', p_permission_code
      USING ERRCODE = '42501';
  END IF;

  RETURN v_actor_id;
END;
$$;

REVOKE ALL ON FUNCTION public.require_permission_actor(text, uuid) FROM PUBLIC, anon, authenticated;

-- Update update_branch / create_department / update_department / create_room / update_room
-- so Branch Managers with branch-scoped permissions can manage departments/rooms in their branch only.
CREATE OR REPLACE FUNCTION public.update_branch(
  p_branch_id uuid,
  p_name text DEFAULT NULL,
  p_city text DEFAULT NULL,
  p_region text DEFAULT NULL,
  p_address_line text DEFAULT NULL,
  p_phone text DEFAULT NULL,
  p_email text DEFAULT NULL,
  p_timezone text DEFAULT NULL,
  p_is_active boolean DEFAULT NULL
)
RETURNS public.branches
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_existing public.branches;
  v_updated public.branches;
BEGIN
  v_actor_id := public.require_permission_actor('branches.manage', p_branch_id);

  SELECT * INTO v_existing FROM public.branches WHERE id = p_branch_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Branch not found.' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.branches
  SET
    name = COALESCE(NULLIF(trim(COALESCE(p_name, '')), ''), v_existing.name),
    city = CASE WHEN p_city IS NULL THEN v_existing.city ELSE NULLIF(trim(p_city), '') END,
    region = CASE WHEN p_region IS NULL THEN v_existing.region ELSE NULLIF(trim(p_region), '') END,
    address_line = CASE WHEN p_address_line IS NULL THEN v_existing.address_line ELSE NULLIF(trim(p_address_line), '') END,
    phone = CASE WHEN p_phone IS NULL THEN v_existing.phone ELSE NULLIF(trim(p_phone), '') END,
    email = CASE WHEN p_email IS NULL THEN v_existing.email ELSE NULLIF(trim(p_email), '') END,
    timezone = COALESCE(NULLIF(trim(COALESCE(p_timezone, '')), ''), v_existing.timezone),
    is_active = COALESCE(p_is_active, v_existing.is_active),
    is_placeholder_contact = CASE
      WHEN p_address_line IS NOT NULL OR p_phone IS NOT NULL THEN false
      ELSE v_existing.is_placeholder_contact
    END
  WHERE id = p_branch_id
  RETURNING * INTO v_updated;

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, previous_value, new_value, context
  )
  VALUES (
    v_actor_id, 'branch.updated', 'branch', v_updated.id::text, v_updated.id,
    jsonb_build_object('name', v_existing.name, 'is_active', v_existing.is_active, 'city', v_existing.city),
    jsonb_build_object('name', v_updated.name, 'is_active', v_updated.is_active, 'city', v_updated.city),
    jsonb_build_object('source', 'rpc.update_branch')
  );

  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_department(
  p_branch_id uuid,
  p_code text,
  p_name text,
  p_department_type text,
  p_description text DEFAULT NULL
)
RETURNS public.departments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_code text;
  v_name text;
  v_created public.departments;
BEGIN
  v_actor_id := public.require_permission_actor('departments.manage', p_branch_id);

  v_code := upper(trim(COALESCE(p_code, '')));
  v_name := trim(COALESCE(p_name, ''));

  IF v_code !~ '^[A-Z0-9_-]{2,32}$' THEN
    RAISE EXCEPTION 'Department code must be 2-32 uppercase alphanumeric/underscore/hyphen characters.'
      USING ERRCODE = '22023';
  END IF;
  IF char_length(v_name) < 2 THEN
    RAISE EXCEPTION 'Department name must be at least 2 characters.'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.departments (branch_id, code, name, department_type, description, is_active)
  VALUES (p_branch_id, v_code, v_name, p_department_type, NULLIF(trim(COALESCE(p_description, '')), ''), true)
  RETURNING * INTO v_created;

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, new_value, context
  )
  VALUES (
    v_actor_id, 'department.created', 'department', v_created.id::text, v_created.branch_id,
    jsonb_build_object('code', v_created.code, 'name', v_created.name, 'department_type', v_created.department_type, 'is_active', v_created.is_active),
    jsonb_build_object('source', 'rpc.create_department')
  );

  RETURN v_created;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_department(
  p_department_id uuid,
  p_name text DEFAULT NULL,
  p_department_type text DEFAULT NULL,
  p_description text DEFAULT NULL,
  p_is_active boolean DEFAULT NULL
)
RETURNS public.departments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_existing public.departments;
  v_updated public.departments;
BEGIN
  SELECT * INTO v_existing FROM public.departments WHERE id = p_department_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Department not found.' USING ERRCODE = 'P0002';
  END IF;

  v_actor_id := public.require_permission_actor('departments.manage', v_existing.branch_id);

  UPDATE public.departments
  SET
    name = COALESCE(NULLIF(trim(COALESCE(p_name, '')), ''), v_existing.name),
    department_type = COALESCE(NULLIF(trim(COALESCE(p_department_type, '')), ''), v_existing.department_type),
    description = CASE WHEN p_description IS NULL THEN v_existing.description ELSE NULLIF(trim(p_description), '') END,
    is_active = COALESCE(p_is_active, v_existing.is_active)
  WHERE id = p_department_id
  RETURNING * INTO v_updated;

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, previous_value, new_value, context
  )
  VALUES (
    v_actor_id, 'department.updated', 'department', v_updated.id::text, v_updated.branch_id,
    jsonb_build_object('name', v_existing.name, 'is_active', v_existing.is_active),
    jsonb_build_object('name', v_updated.name, 'is_active', v_updated.is_active),
    jsonb_build_object('source', 'rpc.update_department')
  );

  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_room(
  p_branch_id uuid,
  p_department_id uuid,
  p_room_code text,
  p_name text,
  p_room_type text DEFAULT 'general',
  p_floor_label text DEFAULT NULL
)
RETURNS public.rooms
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_code text;
  v_name text;
  v_created public.rooms;
BEGIN
  v_actor_id := public.require_permission_actor('rooms.manage', p_branch_id);

  v_code := upper(trim(COALESCE(p_room_code, '')));
  v_name := trim(COALESCE(p_name, ''));

  IF v_code !~ '^[A-Z0-9_-]{2,32}$' THEN
    RAISE EXCEPTION 'Room code must be 2-32 uppercase alphanumeric/underscore/hyphen characters.'
      USING ERRCODE = '22023';
  END IF;
  IF char_length(v_name) < 1 THEN
    RAISE EXCEPTION 'Room name is required.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.rooms (branch_id, department_id, room_code, name, room_type, floor_label, is_active, is_available)
  VALUES (
    p_branch_id,
    p_department_id,
    v_code,
    v_name,
    COALESCE(NULLIF(trim(COALESCE(p_room_type, '')), ''), 'general'),
    NULLIF(trim(COALESCE(p_floor_label, '')), ''),
    true,
    true
  )
  RETURNING * INTO v_created;

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, new_value, context
  )
  VALUES (
    v_actor_id, 'room.created', 'room', v_created.id::text, v_created.branch_id,
    jsonb_build_object('department_id', v_created.department_id, 'room_code', v_created.room_code, 'name', v_created.name, 'room_type', v_created.room_type),
    jsonb_build_object('source', 'rpc.create_room')
  );

  RETURN v_created;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_room(
  p_room_id uuid,
  p_name text DEFAULT NULL,
  p_room_type text DEFAULT NULL,
  p_floor_label text DEFAULT NULL,
  p_is_active boolean DEFAULT NULL,
  p_is_available boolean DEFAULT NULL
)
RETURNS public.rooms
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_existing public.rooms;
  v_updated public.rooms;
BEGIN
  SELECT * INTO v_existing FROM public.rooms WHERE id = p_room_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Room not found.' USING ERRCODE = 'P0002';
  END IF;

  v_actor_id := public.require_permission_actor('rooms.manage', v_existing.branch_id);

  UPDATE public.rooms
  SET
    name = COALESCE(NULLIF(trim(COALESCE(p_name, '')), ''), v_existing.name),
    room_type = COALESCE(NULLIF(trim(COALESCE(p_room_type, '')), ''), v_existing.room_type),
    floor_label = CASE WHEN p_floor_label IS NULL THEN v_existing.floor_label ELSE NULLIF(trim(p_floor_label), '') END,
    is_active = COALESCE(p_is_active, v_existing.is_active),
    is_available = COALESCE(p_is_available, v_existing.is_available)
  WHERE id = p_room_id
  RETURNING * INTO v_updated;

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, previous_value, new_value, context
  )
  VALUES (
    v_actor_id, 'room.updated', 'room', v_updated.id::text, v_updated.branch_id,
    jsonb_build_object('name', v_existing.name, 'is_active', v_existing.is_active, 'is_available', v_existing.is_available),
    jsonb_build_object('name', v_updated.name, 'is_active', v_updated.is_active, 'is_available', v_updated.is_available),
    jsonb_build_object('source', 'rpc.update_room')
  );

  RETURN v_updated;
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. Trusted Transactional RPCs for Staff, Branch Assignments, Roles & Permissions
-- ----------------------------------------------------------------------------

-- Current authenticated user's authorization context (for UI navigation/visibility only)
CREATE OR REPLACE FUNCTION public.get_my_authorization_context()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid;
  v_employee jsonb;
  v_branches jsonb;
  v_roles jsonb;
  v_permissions jsonb;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL OR NOT public.is_active_user() THEN
    RETURN jsonb_build_object(
      'is_active_user', false,
      'is_central_admin', false,
      'employee', NULL,
      'branches', '[]'::jsonb,
      'roles', '[]'::jsonb,
      'permissions', '[]'::jsonb
    );
  END IF;

  SELECT to_jsonb(e) INTO v_employee
  FROM public.employees e
  WHERE e.user_id = v_user_id;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'assignment_id', eba.id,
      'branch_id', b.id,
      'code', b.code,
      'name', b.name,
      'is_primary', eba.is_primary,
      'is_active', eba.is_active
    ) ORDER BY eba.is_primary DESC, b.code ASC
  ), '[]'::jsonb) INTO v_branches
  FROM public.employees e
  JOIN public.employee_branch_assignments eba ON eba.employee_id = e.id
  JOIN public.branches b ON b.id = eba.branch_id
  WHERE e.user_id = v_user_id
    AND e.is_active = true
    AND eba.is_active = true
    AND b.is_active = true;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'user_role_id', ur.id,
      'role_id', r.id,
      'role_code', r.code,
      'role_name', r.name,
      'role_scope', r.role_scope,
      'branch_id', ur.branch_id,
      'branch_code', b.code,
      'branch_name', b.name,
      'permissions', COALESCE((
        SELECT jsonb_agg(p.code ORDER BY p.code)
        FROM public.role_permissions rp
        JOIN public.permissions p ON p.id = rp.permission_id
        WHERE rp.role_id = r.id AND p.is_active = true
      ), '[]'::jsonb)
    ) ORDER BY r.name ASC
  ), '[]'::jsonb) INTO v_roles
  FROM public.employees e
  JOIN public.user_roles ur ON ur.employee_id = e.id
  JOIN public.roles r ON r.id = ur.role_id
  LEFT JOIN public.branches b ON b.id = ur.branch_id
  LEFT JOIN public.employee_branch_assignments eba
    ON eba.employee_id = e.id
   AND eba.branch_id = ur.branch_id
   AND eba.is_active = true
  WHERE e.user_id = v_user_id
    AND e.is_active = true
    AND ur.is_active = true
    AND r.is_active = true
    AND (
      (ur.branch_id IS NULL AND r.role_scope = 'global')
      OR (ur.branch_id IS NOT NULL AND eba.id IS NOT NULL)
    );

  SELECT COALESCE(jsonb_agg(DISTINCT p.code), '[]'::jsonb) INTO v_permissions
  FROM public.employees e
  JOIN public.user_roles ur ON ur.employee_id = e.id
  JOIN public.roles r ON r.id = ur.role_id
  JOIN public.role_permissions rp ON rp.role_id = r.id
  JOIN public.permissions p ON p.id = rp.permission_id
  LEFT JOIN public.employee_branch_assignments eba
    ON eba.employee_id = e.id
   AND eba.branch_id = ur.branch_id
   AND eba.is_active = true
  WHERE e.user_id = v_user_id
    AND e.is_active = true
    AND ur.is_active = true
    AND r.is_active = true
    AND p.is_active = true
    AND (
      (ur.branch_id IS NULL AND r.role_scope = 'global')
      OR (ur.branch_id IS NOT NULL AND eba.id IS NOT NULL)
    );

  RETURN jsonb_build_object(
    'is_active_user', true,
    'is_central_admin', public.is_central_admin(),
    'employee', v_employee,
    'branches', v_branches,
    'roles', v_roles,
    'permissions', v_permissions
  );
END;
$$;

-- Provision employee record for an existing auth/user_profile account (with optional branch & role assignments)
CREATE OR REPLACE FUNCTION public.provision_employee_profile(
  p_user_id uuid,
  p_employee_code text,
  p_full_name text,
  p_email text DEFAULT NULL,
  p_phone text DEFAULT NULL,
  p_job_title text DEFAULT NULL,
  p_primary_branch_id uuid DEFAULT NULL,
  p_branch_ids uuid[] DEFAULT '{}',
  p_role_assignments jsonb DEFAULT '[]'::jsonb,
  p_actor_override uuid DEFAULT NULL
)
RETURNS public.employees
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_profile public.user_profiles;
  v_emp_code text;
  v_full_name text;
  v_email text;
  v_all_branches uuid[];
  v_branch_id uuid;
  v_item jsonb;
  v_role_id uuid;
  v_role_scope text;
  v_assign_branch_id uuid;
  v_created public.employees;
BEGIN
  IF p_actor_override IS NOT NULL
     AND (
       COALESCE(auth.role(), '') = 'service_role'
       OR (session_user = 'postgres' AND auth.uid() IS NULL)
     ) THEN
    v_actor_id := p_actor_override;
  ELSE
    v_actor_id := public.require_permission_actor('employees.create', NULL);
  END IF;

  SELECT * INTO v_profile FROM public.user_profiles WHERE id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target user account (%) does not exist in user_profiles.', p_user_id
      USING ERRCODE = 'P0002';
  END IF;

  v_emp_code := upper(trim(COALESCE(p_employee_code, '')));
  v_full_name := trim(COALESCE(p_full_name, ''));
  v_email := COALESCE(NULLIF(lower(trim(COALESCE(p_email, ''))), ''), v_profile.email);

  IF v_emp_code !~ '^[A-Z0-9_-]{3,32}$' THEN
    RAISE EXCEPTION 'Employee code must be 3-32 uppercase alphanumeric/underscore/hyphen characters.'
      USING ERRCODE = '22023';
  END IF;

  IF char_length(v_full_name) < 2 THEN
    RAISE EXCEPTION 'Employee full name must be at least 2 characters.'
      USING ERRCODE = '22023';
  END IF;

  -- Build deduplicated branch list including primary branch if specified
  v_all_branches := COALESCE(p_branch_ids, '{}'::uuid[]);
  IF p_primary_branch_id IS NOT NULL AND NOT (p_primary_branch_id = ANY(v_all_branches)) THEN
    v_all_branches := array_append(v_all_branches, p_primary_branch_id);
  END IF;

  -- Non-central admins cannot assign employees outside branches they manage
  IF v_actor_id IS NOT NULL AND p_actor_override IS NULL AND NOT public.is_central_admin() THEN
    FOREACH v_branch_id IN ARRAY v_all_branches LOOP
      IF NOT public.has_branch_access(v_branch_id) THEN
        RAISE EXCEPTION 'Cannot assign employee to an unauthorized branch.' USING ERRCODE = '42501';
      END IF;
    END LOOP;
  END IF;

  INSERT INTO public.employees (
    user_id,
    employee_code,
    full_name,
    email,
    phone,
    job_title,
    primary_branch_id,
    is_active,
    created_by
  )
  VALUES (
    p_user_id,
    v_emp_code,
    v_full_name,
    v_email,
    NULLIF(trim(COALESCE(p_phone, '')), ''),
    NULLIF(trim(COALESCE(p_job_title, '')), ''),
    p_primary_branch_id,
    true,
    v_actor_id
  )
  RETURNING * INTO v_created;

  UPDATE public.user_profiles
  SET full_name = v_full_name
  WHERE id = p_user_id;

  FOREACH v_branch_id IN ARRAY v_all_branches LOOP
    INSERT INTO public.employee_branch_assignments (
      employee_id,
      branch_id,
      is_primary,
      is_active,
      assigned_by
    )
    VALUES (
      v_created.id,
      v_branch_id,
      (p_primary_branch_id IS NOT NULL AND v_branch_id = p_primary_branch_id),
      true,
      v_actor_id
    );

    INSERT INTO public.audit_events (
      actor_user_id, action, entity_type, entity_id, branch_id, new_value, context
    )
    VALUES (
      v_actor_id, 'employee_branch.assigned', 'employee_branch_assignment', v_created.id::text, v_branch_id,
      jsonb_build_object('employee_id', v_created.id, 'branch_id', v_branch_id, 'is_primary', (v_branch_id = p_primary_branch_id)),
      jsonb_build_object('source', 'rpc.provision_employee_profile')
    );
  END LOOP;

  -- Process initial role assignments if supplied
  IF jsonb_typeof(COALESCE(p_role_assignments, '[]'::jsonb)) = 'array' THEN
    FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_role_assignments, '[]'::jsonb)) LOOP
      v_role_id := (v_item ->> 'role_id')::uuid;
      v_assign_branch_id := NULLIF(v_item ->> 'branch_id', '')::uuid;

      SELECT role_scope INTO v_role_scope FROM public.roles WHERE id = v_role_id AND is_active = true;
      IF v_role_scope IS NULL THEN
        RAISE EXCEPTION 'Invalid or inactive role in initial assignments.' USING ERRCODE = '22023';
      END IF;

      IF v_role_scope = 'global' AND p_actor_override IS NULL AND NOT public.is_central_admin() THEN
        RAISE EXCEPTION 'Only Central Super Administrator can assign global roles.' USING ERRCODE = '42501';
      END IF;

      IF p_actor_override IS NULL AND NOT public.has_permission('roles.assign', v_assign_branch_id) THEN
        RAISE EXCEPTION 'Missing roles.assign permission.' USING ERRCODE = '42501';
      END IF;

      INSERT INTO public.user_roles (
        employee_id, user_id, role_id, branch_id, is_active, assigned_by
      )
      VALUES (
        v_created.id, p_user_id, v_role_id, v_assign_branch_id, true, v_actor_id
      );

      INSERT INTO public.audit_events (
        actor_user_id, action, entity_type, entity_id, branch_id, new_value, context
      )
      VALUES (
        v_actor_id, 'role.assigned', 'user_role', v_created.id::text, v_assign_branch_id,
        jsonb_build_object('employee_id', v_created.id, 'role_id', v_role_id, 'branch_id', v_assign_branch_id),
        jsonb_build_object('source', 'rpc.provision_employee_profile')
      );
    END LOOP;
  END IF;

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, new_value, context
  )
  VALUES (
    v_actor_id, 'employee.created', 'employee', v_created.id::text, p_primary_branch_id,
    jsonb_build_object(
      'user_id', v_created.user_id,
      'employee_code', v_created.employee_code,
      'full_name', v_created.full_name,
      'email', v_created.email
    ),
    jsonb_build_object('source', 'rpc.provision_employee_profile')
  );

  RETURN v_created;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_employee(
  p_employee_id uuid,
  p_full_name text DEFAULT NULL,
  p_phone text DEFAULT NULL,
  p_job_title text DEFAULT NULL
)
RETURNS public.employees
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_existing public.employees;
  v_updated public.employees;
BEGIN
  v_actor_id := public.require_permission_actor('employees.update', NULL);

  SELECT * INTO v_existing FROM public.employees WHERE id = p_employee_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Employee not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.can_view_employee(p_employee_id) THEN
    RAISE EXCEPTION 'Insufficient privileges to update this employee.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.employees
  SET
    full_name = COALESCE(NULLIF(trim(COALESCE(p_full_name, '')), ''), v_existing.full_name),
    phone = CASE WHEN p_phone IS NULL THEN v_existing.phone ELSE NULLIF(trim(p_phone), '') END,
    job_title = CASE WHEN p_job_title IS NULL THEN v_existing.job_title ELSE NULLIF(trim(p_job_title), '') END
  WHERE id = p_employee_id
  RETURNING * INTO v_updated;

  UPDATE public.user_profiles
  SET full_name = v_updated.full_name
  WHERE id = v_updated.user_id;

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, previous_value, new_value, context
  )
  VALUES (
    v_actor_id, 'employee.updated', 'employee', v_updated.id::text, v_updated.primary_branch_id,
    jsonb_build_object('full_name', v_existing.full_name, 'phone', v_existing.phone, 'job_title', v_existing.job_title),
    jsonb_build_object('full_name', v_updated.full_name, 'phone', v_updated.phone, 'job_title', v_updated.job_title),
    jsonb_build_object('source', 'rpc.update_employee')
  );

  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_employee_active_status(
  p_employee_id uuid,
  p_is_active boolean,
  p_reason text DEFAULT NULL
)
RETURNS public.employees
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_existing public.employees;
  v_updated public.employees;
  v_has_global_role boolean;
  v_other_central_admins integer;
BEGIN
  v_actor_id := public.require_permission_actor('employees.deactivate', NULL);

  SELECT * INTO v_existing FROM public.employees WHERE id = p_employee_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Employee not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.employee_id = p_employee_id
      AND ur.is_active = true
      AND r.role_scope = 'global'
  ) INTO v_has_global_role;

  IF v_has_global_role AND NOT public.is_central_admin() THEN
    RAISE EXCEPTION 'Only Central Super Administrator can change activation status of global-role staff.'
      USING ERRCODE = '42501';
  END IF;

  IF p_is_active = false THEN
    SELECT count(DISTINCT e.id) INTO v_other_central_admins
    FROM public.employees e
    JOIN public.user_profiles up ON up.id = e.user_id
    JOIN public.user_roles ur ON ur.employee_id = e.id
    JOIN public.roles r ON r.id = ur.role_id
    WHERE e.id <> p_employee_id
      AND e.is_active = true
      AND up.account_status = 'active'
      AND ur.is_active = true
      AND ur.branch_id IS NULL
      AND r.is_active = true
      AND upper(r.code) = 'CENTRAL_SUPER_ADMIN';

    IF EXISTS (
      SELECT 1
      FROM public.user_roles ur
      JOIN public.roles r ON r.id = ur.role_id
      WHERE ur.employee_id = p_employee_id
        AND ur.is_active = true
        AND ur.branch_id IS NULL
        AND upper(r.code) = 'CENTRAL_SUPER_ADMIN'
    ) AND v_other_central_admins < 1 THEN
      RAISE EXCEPTION 'Cannot deactivate the last remaining active Central Super Administrator.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  UPDATE public.employees
  SET
    is_active = p_is_active,
    deactivated_at = CASE WHEN p_is_active THEN NULL ELSE now() END
  WHERE id = p_employee_id
  RETURNING * INTO v_updated;

  UPDATE public.user_profiles
  SET account_status = CASE WHEN p_is_active THEN 'active' ELSE 'disabled' END
  WHERE id = v_updated.user_id;

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, previous_value, new_value, context
  )
  VALUES (
    v_actor_id,
    CASE WHEN p_is_active THEN 'employee.activated' ELSE 'employee.deactivated' END,
    'employee',
    v_updated.id::text,
    v_updated.primary_branch_id,
    jsonb_build_object('is_active', v_existing.is_active),
    jsonb_build_object('is_active', v_updated.is_active),
    jsonb_build_object('source', 'rpc.set_employee_active_status', 'reason', NULLIF(trim(COALESCE(p_reason, '')), ''))
  );

  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_employee_branch_assignments(
  p_employee_id uuid,
  p_branch_ids uuid[],
  p_primary_branch_id uuid DEFAULT NULL
)
RETURNS SETOF public.employee_branch_assignments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_existing public.employees;
  v_branch_ids uuid[];
  v_primary_id uuid;
  v_bid uuid;
  v_removed_rec record;
BEGIN
  v_actor_id := public.require_permission_actor('employees.update', NULL);

  IF NOT public.is_central_admin() THEN
    RAISE EXCEPTION 'Only Central Super Administrator can modify employee branch assignments.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_existing FROM public.employees WHERE id = p_employee_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Employee not found.' USING ERRCODE = 'P0002';
  END IF;

  v_branch_ids := COALESCE(p_branch_ids, '{}'::uuid[]);
  v_primary_id := p_primary_branch_id;
  IF v_primary_id IS NOT NULL AND NOT (v_primary_id = ANY(v_branch_ids)) THEN
    v_branch_ids := array_append(v_branch_ids, v_primary_id);
  END IF;
  IF v_primary_id IS NULL AND array_length(v_branch_ids, 1) > 0 THEN
    v_primary_id := v_branch_ids[1];
  END IF;

  -- Revoke branch-scoped roles for branches being removed from employee
  FOR v_removed_rec IN
    SELECT ur.id, ur.branch_id, ur.role_id
    FROM public.user_roles ur
    WHERE ur.employee_id = p_employee_id
      AND ur.is_active = true
      AND ur.branch_id IS NOT NULL
      AND NOT (ur.branch_id = ANY(v_branch_ids))
  LOOP
    UPDATE public.user_roles
    SET is_active = false,
        revoked_at = now()
    WHERE id = v_removed_rec.id;

    INSERT INTO public.audit_events (
      actor_user_id, action, entity_type, entity_id, branch_id, previous_value, new_value, context
    )
    VALUES (
      v_actor_id, 'role.revoked', 'user_role', v_removed_rec.id::text, v_removed_rec.branch_id,
      jsonb_build_object('role_id', v_removed_rec.role_id, 'is_active', true),
      jsonb_build_object('is_active', false),
      jsonb_build_object('source', 'rpc.set_employee_branch_assignments', 'reason', 'Branch assignment removed')
    );
  END LOOP;

  -- Deactivate removed branch assignments
  UPDATE public.employee_branch_assignments
  SET is_active = false,
      is_primary = false,
      revoked_at = now()
  WHERE employee_id = p_employee_id
    AND is_active = true
    AND NOT (branch_id = ANY(v_branch_ids));

  -- Clear current primary flag before upserting desired primary branch
  UPDATE public.employee_branch_assignments
  SET is_primary = false
  WHERE employee_id = p_employee_id
    AND is_primary = true;

  FOREACH v_bid IN ARRAY v_branch_ids LOOP
    INSERT INTO public.employee_branch_assignments (
      employee_id, branch_id, is_primary, is_active, assigned_by, assigned_at, revoked_at
    )
    VALUES (
      p_employee_id, v_bid, (v_bid = v_primary_id), true, v_actor_id, now(), NULL
    )
    ON CONFLICT (employee_id, branch_id) DO UPDATE
      SET is_primary = (v_bid = v_primary_id),
          is_active = true,
          revoked_at = NULL,
          assigned_by = v_actor_id;
  END LOOP;

  UPDATE public.employees
  SET primary_branch_id = v_primary_id
  WHERE id = p_employee_id;

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, new_value, context
  )
  VALUES (
    v_actor_id, 'employee_branches.updated', 'employee', p_employee_id::text, v_primary_id,
    jsonb_build_object('branch_ids', v_branch_ids, 'primary_branch_id', v_primary_id),
    jsonb_build_object('source', 'rpc.set_employee_branch_assignments')
  );

  RETURN QUERY
  SELECT *
  FROM public.employee_branch_assignments
  WHERE employee_id = p_employee_id
    AND is_active = true
  ORDER BY is_primary DESC, assigned_at ASC;
END;
$$;

CREATE OR REPLACE FUNCTION public.assign_employee_role(
  p_employee_id uuid,
  p_role_id uuid,
  p_branch_id uuid DEFAULT NULL
)
RETURNS public.user_roles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_emp public.employees;
  v_role public.roles;
  v_assigned public.user_roles;
BEGIN
  v_actor_id := public.require_permission_actor('roles.assign', p_branch_id);

  SELECT * INTO v_emp FROM public.employees WHERE id = p_employee_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Employee not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_role FROM public.roles WHERE id = p_role_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active role not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_role.role_scope = 'global' AND NOT public.is_central_admin() THEN
    RAISE EXCEPTION 'Only Central Super Administrator can assign global roles.' USING ERRCODE = '42501';
  END IF;

  IF p_branch_id IS NULL THEN
    INSERT INTO public.user_roles (
      employee_id, user_id, role_id, branch_id, is_active, assigned_by, assigned_at, revoked_at
    )
    VALUES (
      p_employee_id, v_emp.user_id, p_role_id, NULL, true, v_actor_id, now(), NULL
    )
    ON CONFLICT (employee_id, role_id) WHERE branch_id IS NULL DO UPDATE
      SET is_active = true,
          revoked_at = NULL,
          assigned_by = v_actor_id,
          assigned_at = now()
    RETURNING * INTO v_assigned;
  ELSE
    INSERT INTO public.user_roles (
      employee_id, user_id, role_id, branch_id, is_active, assigned_by, assigned_at, revoked_at
    )
    VALUES (
      p_employee_id, v_emp.user_id, p_role_id, p_branch_id, true, v_actor_id, now(), NULL
    )
    ON CONFLICT (employee_id, role_id, branch_id) WHERE branch_id IS NOT NULL DO UPDATE
      SET is_active = true,
          revoked_at = NULL,
          assigned_by = v_actor_id,
          assigned_at = now()
    RETURNING * INTO v_assigned;
  END IF;

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, new_value, context
  )
  VALUES (
    v_actor_id, 'role.assigned', 'user_role', v_assigned.id::text, p_branch_id,
    jsonb_build_object('employee_id', p_employee_id, 'role_id', p_role_id, 'role_code', v_role.code, 'branch_id', p_branch_id),
    jsonb_build_object('source', 'rpc.assign_employee_role')
  );

  RETURN v_assigned;
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_employee_role(
  p_user_role_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS public.user_roles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_existing public.user_roles;
  v_role public.roles;
  v_other_central_admins integer;
  v_revoked public.user_roles;
BEGIN
  SELECT * INTO v_existing FROM public.user_roles WHERE id = p_user_role_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Role assignment not found.' USING ERRCODE = 'P0002';
  END IF;

  v_actor_id := public.require_permission_actor('roles.revoke', v_existing.branch_id);

  SELECT * INTO v_role FROM public.roles WHERE id = v_existing.role_id;

  IF v_role.role_scope = 'global' AND NOT public.is_central_admin() THEN
    RAISE EXCEPTION 'Only Central Super Administrator can revoke global roles.' USING ERRCODE = '42501';
  END IF;

  IF upper(v_role.code) = 'CENTRAL_SUPER_ADMIN' AND v_existing.is_active = true THEN
    SELECT count(DISTINCT e.id) INTO v_other_central_admins
    FROM public.employees e
    JOIN public.user_profiles up ON up.id = e.user_id
    JOIN public.user_roles ur ON ur.employee_id = e.id
    WHERE ur.id <> p_user_role_id
      AND ur.role_id = v_existing.role_id
      AND ur.is_active = true
      AND ur.branch_id IS NULL
      AND e.is_active = true
      AND up.account_status = 'active';

    IF v_other_central_admins < 1 THEN
      RAISE EXCEPTION 'Cannot revoke the last remaining active Central Super Administrator assignment.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  UPDATE public.user_roles
  SET is_active = false,
      revoked_at = now()
  WHERE id = p_user_role_id
  RETURNING * INTO v_revoked;

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, previous_value, new_value, context
  )
  VALUES (
    v_actor_id, 'role.revoked', 'user_role', v_revoked.id::text, v_revoked.branch_id,
    jsonb_build_object('employee_id', v_existing.employee_id, 'role_id', v_existing.role_id, 'is_active', v_existing.is_active),
    jsonb_build_object('is_active', false),
    jsonb_build_object('source', 'rpc.revoke_employee_role', 'reason', NULLIF(trim(COALESCE(p_reason, '')), ''))
  );

  RETURN v_revoked;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_role(
  p_code text,
  p_name text,
  p_role_scope text DEFAULT 'branch',
  p_description text DEFAULT NULL
)
RETURNS public.roles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_code text;
  v_name text;
  v_created public.roles;
BEGIN
  v_actor_id := public.require_permission_actor('roles_permissions.manage', NULL);

  IF NOT public.is_central_admin() THEN
    RAISE EXCEPTION 'Only Central Super Administrator can create new roles.' USING ERRCODE = '42501';
  END IF;

  v_code := upper(trim(COALESCE(p_code, '')));
  v_name := trim(COALESCE(p_name, ''));

  IF v_code !~ '^[A-Z0-9_]{2,48}$' THEN
    RAISE EXCEPTION 'Role code must be 2-48 uppercase letters, digits, or underscores.'
      USING ERRCODE = '22023';
  END IF;

  IF char_length(v_name) < 2 THEN
    RAISE EXCEPTION 'Role name must be at least 2 characters.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.roles (code, name, role_scope, description, is_system, is_active)
  VALUES (v_code, v_name, p_role_scope, NULLIF(trim(COALESCE(p_description, '')), ''), false, true)
  RETURNING * INTO v_created;

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, new_value, context
  )
  VALUES (
    v_actor_id, 'role.created', 'role', v_created.id::text,
    jsonb_build_object('code', v_created.code, 'name', v_created.name, 'role_scope', v_created.role_scope),
    jsonb_build_object('source', 'rpc.create_role')
  );

  RETURN v_created;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_role_permissions(
  p_role_id uuid,
  p_permission_ids uuid[]
)
RETURNS SETOF public.role_permissions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_role public.roles;
  v_prev_codes text[];
  v_new_codes text[];
  v_perm_ids uuid[];
  v_pid uuid;
  v_required_code text;
BEGIN
  v_actor_id := public.require_permission_actor('roles_permissions.manage', NULL);

  IF NOT public.is_central_admin() THEN
    RAISE EXCEPTION 'Only Central Super Administrator can modify role permissions.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_role FROM public.roles WHERE id = p_role_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Role not found.' USING ERRCODE = 'P0002';
  END IF;

  v_perm_ids := COALESCE(p_permission_ids, '{}'::uuid[]);

  -- Guard critical CENTRAL_SUPER_ADMIN governance permissions against accidental self-lockout
  IF upper(v_role.code) = 'CENTRAL_SUPER_ADMIN' THEN
    FOREACH v_required_code IN ARRAY ARRAY[
      'employees.view',
      'employees.create',
      'employees.update',
      'employees.deactivate',
      'roles.assign',
      'roles.revoke',
      'permissions.view',
      'roles_permissions.manage'
    ] LOOP
      IF NOT EXISTS (
        SELECT 1
        FROM public.permissions p
        WHERE p.id = ANY(v_perm_ids)
          AND lower(p.code) = v_required_code
      ) THEN
        RAISE EXCEPTION 'Cannot remove essential administrative permission (%) from Central Super Administrator.', v_required_code
          USING ERRCODE = 'P0001';
      END IF;
    END LOOP;
  END IF;

  SELECT COALESCE(array_agg(p.code ORDER BY p.code), '{}'::text[]) INTO v_prev_codes
  FROM public.role_permissions rp
  JOIN public.permissions p ON p.id = rp.permission_id
  WHERE rp.role_id = p_role_id;

  DELETE FROM public.role_permissions
  WHERE role_id = p_role_id
    AND NOT (permission_id = ANY(v_perm_ids));

  FOREACH v_pid IN ARRAY v_perm_ids LOOP
    INSERT INTO public.role_permissions (role_id, permission_id, granted_by)
    VALUES (p_role_id, v_pid, v_actor_id)
    ON CONFLICT (role_id, permission_id) DO NOTHING;
  END LOOP;

  SELECT COALESCE(array_agg(p.code ORDER BY p.code), '{}'::text[]) INTO v_new_codes
  FROM public.role_permissions rp
  JOIN public.permissions p ON p.id = rp.permission_id
  WHERE rp.role_id = p_role_id;

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, previous_value, new_value, context
  )
  VALUES (
    v_actor_id, 'role_permissions.updated', 'role', p_role_id::text,
    jsonb_build_object('role_code', v_role.code, 'permissions', v_prev_codes),
    jsonb_build_object('role_code', v_role.code, 'permissions', v_new_codes),
    jsonb_build_object('source', 'rpc.set_role_permissions')
  );

  RETURN QUERY
  SELECT * FROM public.role_permissions WHERE role_id = p_role_id;
END;
$$;

-- Helper listing user_profiles that do not yet have an employees row (for Central Admin account linking)
CREATE OR REPLACE FUNCTION public.list_unlinked_user_profiles()
RETURNS TABLE (
  id uuid,
  email text,
  full_name text,
  account_status text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT (public.is_active_user() AND public.is_central_admin()) THEN
    RAISE EXCEPTION 'Central Super Administrator access required.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT up.id, up.email, up.full_name, up.account_status
  FROM public.user_profiles up
  LEFT JOIN public.employees e ON e.user_id = up.id
  WHERE e.id IS NULL
  ORDER BY up.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_authorization_context() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_authorization_context() TO authenticated;

REVOKE ALL ON FUNCTION public.provision_employee_profile(uuid, text, text, text, text, text, uuid, uuid[], jsonb, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provision_employee_profile(uuid, text, text, text, text, text, uuid, uuid[], jsonb, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.update_employee(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_employee(uuid, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.set_employee_active_status(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_employee_active_status(uuid, boolean, text) TO authenticated;

REVOKE ALL ON FUNCTION public.set_employee_branch_assignments(uuid, uuid[], uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_employee_branch_assignments(uuid, uuid[], uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.assign_employee_role(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_employee_role(uuid, uuid, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.revoke_employee_role(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_employee_role(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.create_role(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_role(text, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.set_role_permissions(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_role_permissions(uuid, uuid[]) TO authenticated;

REVOKE ALL ON FUNCTION public.list_unlinked_user_profiles() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_unlinked_user_profiles() TO authenticated;
