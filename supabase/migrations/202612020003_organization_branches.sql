-- ============================================================================
-- Phase 1 (Step 3): Organization, Branches, Departments, Rooms & Audit FK
-- Portable standard PostgreSQL schema + strict deny-by-default RLS
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. organizations
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL,
  name text NOT NULL,
  legal_name text,
  phone text,
  email text,
  address_line text,
  timezone text NOT NULL DEFAULT 'Africa/Addis_Ababa',
  is_active boolean NOT NULL DEFAULT true,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_organizations_code_format
    CHECK (code ~ '^[A-Z0-9_-]{2,20}$'),
  CONSTRAINT chk_organizations_name_nonempty
    CHECK (char_length(trim(name)) >= 2)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_organizations_code_upper
  ON public.organizations (upper(code));

DROP TRIGGER IF EXISTS trg_organizations_updated_at ON public.organizations;
CREATE TRIGGER trg_organizations_updated_at
  BEFORE UPDATE ON public.organizations
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. branches
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL
    REFERENCES public.organizations(id) ON DELETE RESTRICT,
  code text NOT NULL,
  name text NOT NULL,
  city text,
  region text,
  address_line text,
  phone text,
  email text,
  timezone text NOT NULL DEFAULT 'Africa/Addis_Ababa',
  is_active boolean NOT NULL DEFAULT true,
  is_placeholder_contact boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_branches_code_format
    CHECK (code ~ '^[A-Z0-9]{2,10}$'),
  CONSTRAINT chk_branches_name_nonempty
    CHECK (char_length(trim(name)) >= 2),
  CONSTRAINT uq_branches_org_code
    UNIQUE (organization_id, code)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_branches_org_name_lower
  ON public.branches (organization_id, lower(name));

CREATE INDEX IF NOT EXISTS idx_branches_org_active
  ON public.branches (organization_id, is_active);

DROP TRIGGER IF EXISTS trg_branches_updated_at ON public.branches;
CREATE TRIGGER trg_branches_updated_at
  BEFORE UPDATE ON public.branches
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. departments
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL
    REFERENCES public.branches(id) ON DELETE RESTRICT,
  code text NOT NULL,
  name text NOT NULL,
  department_type text NOT NULL
    CHECK (
      department_type IN (
        'reception',
        'triage',
        'dental',
        'investigation',
        'treatment',
        'pharmacy',
        'cashier',
        'other'
      )
    ),
  description text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_departments_code_format
    CHECK (code ~ '^[A-Z0-9_-]{2,32}$'),
  CONSTRAINT chk_departments_name_nonempty
    CHECK (char_length(trim(name)) >= 2),
  CONSTRAINT uq_departments_branch_code
    UNIQUE (branch_id, code),
  -- Composite unique constraint enforces same-branch integrity for child rooms
  CONSTRAINT uq_departments_id_branch
    UNIQUE (id, branch_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_departments_branch_name_lower
  ON public.departments (branch_id, lower(name));

CREATE INDEX IF NOT EXISTS idx_departments_branch_active
  ON public.departments (branch_id, is_active);

DROP TRIGGER IF EXISTS trg_departments_updated_at ON public.departments;
CREATE TRIGGER trg_departments_updated_at
  BEFORE UPDATE ON public.departments
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. rooms
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL
    REFERENCES public.branches(id) ON DELETE RESTRICT,
  department_id uuid NOT NULL,
  room_code text NOT NULL,
  name text NOT NULL,
  room_type text NOT NULL DEFAULT 'general'
    CHECK (
      room_type IN (
        'reception_desk',
        'triage',
        'dental_operatory',
        'xray_imaging',
        'laboratory',
        'treatment',
        'pharmacy_counter',
        'cashier_desk',
        'general'
      )
    ),
  floor_label text,
  is_active boolean NOT NULL DEFAULT true,
  is_available boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_rooms_department_same_branch
    FOREIGN KEY (department_id, branch_id)
    REFERENCES public.departments(id, branch_id)
    ON DELETE RESTRICT,
  CONSTRAINT chk_rooms_code_format
    CHECK (room_code ~ '^[A-Z0-9_-]{2,32}$'),
  CONSTRAINT chk_rooms_name_nonempty
    CHECK (char_length(trim(name)) >= 1),
  CONSTRAINT uq_rooms_branch_code
    UNIQUE (branch_id, room_code)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_rooms_department_name_lower
  ON public.rooms (department_id, lower(name));

CREATE INDEX IF NOT EXISTS idx_rooms_branch_department
  ON public.rooms (branch_id, department_id, is_active);

DROP TRIGGER IF EXISTS trg_rooms_updated_at ON public.rooms;
CREATE TRIGGER trg_rooms_updated_at
  BEFORE UPDATE ON public.rooms
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 5. Attach safe branch foreign key to audit_events.branch_id
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_audit_events_branch_created
  ON public.audit_events (branch_id, created_at DESC)
  WHERE branch_id IS NOT NULL;

ALTER TABLE public.audit_events
  DROP CONSTRAINT IF EXISTS fk_audit_events_branch;

ALTER TABLE public.audit_events
  ADD CONSTRAINT fk_audit_events_branch
  FOREIGN KEY (branch_id)
  REFERENCES public.branches(id)
  ON DELETE RESTRICT
  NOT VALID;

ALTER TABLE public.audit_events
  VALIDATE CONSTRAINT fk_audit_events_branch;

-- ----------------------------------------------------------------------------
-- 6. Central Administration Authorization Helper & RLS Policies
-- Step 3 bridge: checks active bootstrap central admin.
-- Step 4 will extend is_central_admin() to evaluate Central Super Administrator
-- in user_roles + roles and introduce employee_branch_assignments + has_branch_access().
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_central_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_profiles
    WHERE id = auth.uid()
      AND account_status = 'active'
      AND is_bootstrap_admin = true
  );
$$;

REVOKE ALL ON FUNCTION public.is_central_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_central_admin() TO authenticated;

-- Enable RLS & deny direct mutations on all 4 organization tables
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.organizations FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.branches FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.departments FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.rooms FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.organizations TO authenticated;
GRANT SELECT ON public.branches TO authenticated;
GRANT SELECT ON public.departments TO authenticated;
GRANT SELECT ON public.rooms TO authenticated;

DROP POLICY IF EXISTS organizations_select_central_admin ON public.organizations;
CREATE POLICY organizations_select_central_admin
  ON public.organizations
  FOR SELECT
  TO authenticated
  USING (public.is_active_user() AND public.is_central_admin());

DROP POLICY IF EXISTS branches_select_central_admin ON public.branches;
CREATE POLICY branches_select_central_admin
  ON public.branches
  FOR SELECT
  TO authenticated
  USING (public.is_active_user() AND public.is_central_admin());

DROP POLICY IF EXISTS departments_select_central_admin ON public.departments;
CREATE POLICY departments_select_central_admin
  ON public.departments
  FOR SELECT
  TO authenticated
  USING (public.is_active_user() AND public.is_central_admin());

DROP POLICY IF EXISTS rooms_select_central_admin ON public.rooms;
CREATE POLICY rooms_select_central_admin
  ON public.rooms
  FOR SELECT
  TO authenticated
  USING (public.is_active_user() AND public.is_central_admin());

-- ----------------------------------------------------------------------------
-- 7. Trusted Transactional RPCs for Organization & Branch Management
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.require_central_admin_actor()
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

  IF NOT (public.is_active_user() AND public.is_central_admin()) THEN
    RAISE EXCEPTION 'Insufficient privileges: Central Administrator access required.'
      USING ERRCODE = '42501';
  END IF;

  RETURN v_actor_id;
END;
$$;

REVOKE ALL ON FUNCTION public.require_central_admin_actor() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.create_branch(
  p_organization_id uuid,
  p_code text,
  p_name text,
  p_city text DEFAULT NULL,
  p_region text DEFAULT NULL,
  p_address_line text DEFAULT NULL,
  p_phone text DEFAULT NULL,
  p_email text DEFAULT NULL,
  p_timezone text DEFAULT 'Africa/Addis_Ababa'
)
RETURNS public.branches
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_code text;
  v_name text;
  v_created public.branches;
BEGIN
  v_actor_id := public.require_central_admin_actor();

  v_code := upper(trim(COALESCE(p_code, '')));
  v_name := trim(COALESCE(p_name, ''));

  IF v_code !~ '^[A-Z0-9]{2,10}$' THEN
    RAISE EXCEPTION 'Branch code must be 2-10 uppercase alphanumeric characters.'
      USING ERRCODE = '22023';
  END IF;

  IF char_length(v_name) < 2 THEN
    RAISE EXCEPTION 'Branch name must be at least 2 characters.'
      USING ERRCODE = '22023';
  END IF;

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
  VALUES (
    p_organization_id,
    v_code,
    v_name,
    NULLIF(trim(COALESCE(p_city, '')), ''),
    NULLIF(trim(COALESCE(p_region, '')), ''),
    NULLIF(trim(COALESCE(p_address_line, '')), ''),
    NULLIF(trim(COALESCE(p_phone, '')), ''),
    NULLIF(trim(COALESCE(p_email, '')), ''),
    COALESCE(NULLIF(trim(COALESCE(p_timezone, '')), ''), 'Africa/Addis_Ababa'),
    true,
    (
      NULLIF(trim(COALESCE(p_address_line, '')), '') IS NULL
      AND NULLIF(trim(COALESCE(p_phone, '')), '') IS NULL
    )
  )
  RETURNING * INTO v_created;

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
    v_actor_id,
    'branch.created',
    'branch',
    v_created.id::text,
    v_created.id,
    jsonb_build_object(
      'organization_id', v_created.organization_id,
      'code', v_created.code,
      'name', v_created.name,
      'is_active', v_created.is_active
    ),
    jsonb_build_object('source', 'rpc.create_branch')
  );

  RETURN v_created;
END;
$$;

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
  v_actor_id := public.require_central_admin_actor();

  SELECT * INTO v_existing
  FROM public.branches
  WHERE id = p_branch_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Branch not found.' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.branches
  SET
    name = COALESCE(NULLIF(trim(COALESCE(p_name, '')), ''), v_existing.name),
    city = CASE
      WHEN p_city IS NULL THEN v_existing.city
      ELSE NULLIF(trim(p_city), '')
    END,
    region = CASE
      WHEN p_region IS NULL THEN v_existing.region
      ELSE NULLIF(trim(p_region), '')
    END,
    address_line = CASE
      WHEN p_address_line IS NULL THEN v_existing.address_line
      ELSE NULLIF(trim(p_address_line), '')
    END,
    phone = CASE
      WHEN p_phone IS NULL THEN v_existing.phone
      ELSE NULLIF(trim(p_phone), '')
    END,
    email = CASE
      WHEN p_email IS NULL THEN v_existing.email
      ELSE NULLIF(trim(p_email), '')
    END,
    timezone = COALESCE(NULLIF(trim(COALESCE(p_timezone, '')), ''), v_existing.timezone),
    is_active = COALESCE(p_is_active, v_existing.is_active),
    is_placeholder_contact = CASE
      WHEN p_address_line IS NOT NULL OR p_phone IS NOT NULL THEN false
      ELSE v_existing.is_placeholder_contact
    END
  WHERE id = p_branch_id
  RETURNING * INTO v_updated;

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
    'branch.updated',
    'branch',
    v_updated.id::text,
    v_updated.id,
    jsonb_build_object(
      'name', v_existing.name,
      'is_active', v_existing.is_active,
      'city', v_existing.city
    ),
    jsonb_build_object(
      'name', v_updated.name,
      'is_active', v_updated.is_active,
      'city', v_updated.city
    ),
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
  v_actor_id := public.require_central_admin_actor();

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

  INSERT INTO public.departments (
    branch_id,
    code,
    name,
    department_type,
    description,
    is_active
  )
  VALUES (
    p_branch_id,
    v_code,
    v_name,
    p_department_type,
    NULLIF(trim(COALESCE(p_description, '')), ''),
    true
  )
  RETURNING * INTO v_created;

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
    v_actor_id,
    'department.created',
    'department',
    v_created.id::text,
    v_created.branch_id,
    jsonb_build_object(
      'code', v_created.code,
      'name', v_created.name,
      'department_type', v_created.department_type,
      'is_active', v_created.is_active
    ),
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
  v_actor_id := public.require_central_admin_actor();

  SELECT * INTO v_existing
  FROM public.departments
  WHERE id = p_department_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Department not found.' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.departments
  SET
    name = COALESCE(NULLIF(trim(COALESCE(p_name, '')), ''), v_existing.name),
    department_type = COALESCE(
      NULLIF(trim(COALESCE(p_department_type, '')), ''),
      v_existing.department_type
    ),
    description = CASE
      WHEN p_description IS NULL THEN v_existing.description
      ELSE NULLIF(trim(p_description), '')
    END,
    is_active = COALESCE(p_is_active, v_existing.is_active)
  WHERE id = p_department_id
  RETURNING * INTO v_updated;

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
    'department.updated',
    'department',
    v_updated.id::text,
    v_updated.branch_id,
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
  v_actor_id := public.require_central_admin_actor();

  v_code := upper(trim(COALESCE(p_room_code, '')));
  v_name := trim(COALESCE(p_name, ''));

  IF v_code !~ '^[A-Z0-9_-]{2,32}$' THEN
    RAISE EXCEPTION 'Room code must be 2-32 uppercase alphanumeric/underscore/hyphen characters.'
      USING ERRCODE = '22023';
  END IF;

  IF char_length(v_name) < 1 THEN
    RAISE EXCEPTION 'Room name is required.' USING ERRCODE = '22023';
  END IF;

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
    actor_user_id,
    action,
    entity_type,
    entity_id,
    branch_id,
    new_value,
    context
  )
  VALUES (
    v_actor_id,
    'room.created',
    'room',
    v_created.id::text,
    v_created.branch_id,
    jsonb_build_object(
      'department_id', v_created.department_id,
      'room_code', v_created.room_code,
      'name', v_created.name,
      'room_type', v_created.room_type
    ),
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
  v_actor_id := public.require_central_admin_actor();

  SELECT * INTO v_existing
  FROM public.rooms
  WHERE id = p_room_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Room not found.' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.rooms
  SET
    name = COALESCE(NULLIF(trim(COALESCE(p_name, '')), ''), v_existing.name),
    room_type = COALESCE(
      NULLIF(trim(COALESCE(p_room_type, '')), ''),
      v_existing.room_type
    ),
    floor_label = CASE
      WHEN p_floor_label IS NULL THEN v_existing.floor_label
      ELSE NULLIF(trim(p_floor_label), '')
    END,
    is_active = COALESCE(p_is_active, v_existing.is_active),
    is_available = COALESCE(p_is_available, v_existing.is_available)
  WHERE id = p_room_id
  RETURNING * INTO v_updated;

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
    'room.updated',
    'room',
    v_updated.id::text,
    v_updated.branch_id,
    jsonb_build_object(
      'name', v_existing.name,
      'is_active', v_existing.is_active,
      'is_available', v_existing.is_available
    ),
    jsonb_build_object(
      'name', v_updated.name,
      'is_active', v_updated.is_active,
      'is_available', v_updated.is_available
    ),
    jsonb_build_object('source', 'rpc.update_room')
  );

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.create_branch(uuid, text, text, text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_branch(uuid, text, text, text, text, text, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.update_branch(uuid, text, text, text, text, text, text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_branch(uuid, text, text, text, text, text, text, text, boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.create_department(uuid, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_department(uuid, text, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.update_department(uuid, text, text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_department(uuid, text, text, text, boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.create_room(uuid, uuid, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_room(uuid, uuid, text, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.update_room(uuid, text, text, text, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_room(uuid, text, text, text, boolean, boolean) TO authenticated;
