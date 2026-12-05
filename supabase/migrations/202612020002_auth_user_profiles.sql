-- ============================================================================
-- Phase 1 (Step 2): Authentication User Profiles & Trusted Auth Audit RPCs
-- Note: Passwords are never stored in application tables (managed by auth provider).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.user_profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  full_name text NOT NULL,
  account_status text NOT NULL DEFAULT 'active'
    CHECK (account_status IN ('active', 'disabled', 'pending_password_reset')),
  is_bootstrap_admin boolean NOT NULL DEFAULT false,
  last_login_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_profiles_email_lower
  ON public.user_profiles (lower(email));

CREATE INDEX IF NOT EXISTS idx_user_profiles_account_status
  ON public.user_profiles (account_status);

DROP TRIGGER IF EXISTS trg_user_profiles_updated_at ON public.user_profiles;
CREATE TRIGGER trg_user_profiles_updated_at
  BEFORE UPDATE ON public.user_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Prevent authenticated users from escalating privileges or altering account_status
CREATE OR REPLACE FUNCTION public.guard_user_profile_privileged_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.email IS DISTINCT FROM OLD.email
       OR NEW.account_status IS DISTINCT FROM OLD.account_status
       OR NEW.is_bootstrap_admin IS DISTINCT FROM OLD.is_bootstrap_admin THEN
      RAISE EXCEPTION 'Insufficient privileges to modify protected profile fields.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_user_profile_privileged_columns ON public.user_profiles;
CREATE TRIGGER trg_guard_user_profile_privileged_columns
  BEFORE UPDATE ON public.user_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_user_profile_privileged_columns();

ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.user_profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.user_profiles TO authenticated;
GRANT UPDATE (full_name) ON public.user_profiles TO authenticated;

DROP POLICY IF EXISTS user_profiles_select_self ON public.user_profiles;
CREATE POLICY user_profiles_select_self
  ON public.user_profiles
  FOR SELECT
  TO authenticated
  USING (id = auth.uid());

DROP POLICY IF EXISTS user_profiles_update_self ON public.user_profiles;
CREATE POLICY user_profiles_update_self
  ON public.user_profiles
  FOR UPDATE
  TO authenticated
  USING (id = auth.uid() AND account_status = 'active')
  WITH CHECK (id = auth.uid() AND account_status = 'active');

-- Reusable active-account helper for Step 3+ RLS policies
CREATE OR REPLACE FUNCTION public.is_active_user()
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
  );
$$;

REVOKE ALL ON FUNCTION public.is_active_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_active_user() TO authenticated;

-- Automatically provision an application profile when a user is created in auth.users
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_full_name text;
BEGIN
  v_full_name := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    NULLIF(split_part(COALESCE(NEW.email, ''), '@', 1), ''),
    'Clinic Staff'
  );

  INSERT INTO public.user_profiles (
    id,
    email,
    full_name,
    account_status,
    is_bootstrap_admin
  )
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    v_full_name,
    'active',
    false
  )
  ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email,
        full_name = CASE
          WHEN public.user_profiles.full_name = '' THEN EXCLUDED.full_name
          ELSE public.user_profiles.full_name
        END,
        updated_at = now();

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_auth_user();

-- Trusted RPC for recording authenticated lifecycle audit events
CREATE OR REPLACE FUNCTION public.record_auth_event(
  p_action text,
  p_context jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid;
  v_status text;
  v_event_id uuid;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF p_action NOT IN (
    'auth.login_succeeded',
    'auth.logout',
    'auth.password_updated'
  ) THEN
    RAISE EXCEPTION 'Unsupported auth audit action: %', p_action;
  END IF;

  SELECT account_status
  INTO v_status
  FROM public.user_profiles
  WHERE id = v_user_id;

  IF v_status IS NULL THEN
    RAISE EXCEPTION 'User profile does not exist.';
  END IF;

  IF p_action <> 'auth.logout' AND v_status <> 'active' THEN
    RAISE EXCEPTION 'Account is not active (status: %).', v_status;
  END IF;

  IF p_action = 'auth.login_succeeded' THEN
    UPDATE public.user_profiles
    SET last_login_at = now()
    WHERE id = v_user_id;
  END IF;

  INSERT INTO public.audit_events (
    actor_user_id,
    action,
    entity_type,
    entity_id,
    context
  )
  VALUES (
    v_user_id,
    p_action,
    'auth',
    v_user_id::text,
    COALESCE(p_context, '{}'::jsonb)
  )
  RETURNING id INTO v_event_id;

  RETURN v_event_id;
END;
$$;

REVOKE ALL ON FUNCTION public.record_auth_event(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_auth_event(text, jsonb) TO authenticated;
