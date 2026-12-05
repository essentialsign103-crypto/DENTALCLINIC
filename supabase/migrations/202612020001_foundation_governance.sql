-- ============================================================================
-- Phase 1 (Step 2): Foundation Governance Core (Portable Standard PostgreSQL)
-- Tables: system_settings, audit_events
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Shared updated_at maintenance trigger function
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- system_settings: configurable clinic/system parameters
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.system_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  description text,
  is_public boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_system_settings_updated_at ON public.system_settings;
CREATE TRIGGER trg_system_settings_updated_at
  BEFORE UPDATE ON public.system_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.system_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.system_settings TO authenticated;

DROP POLICY IF EXISTS system_settings_select_public ON public.system_settings;
CREATE POLICY system_settings_select_public
  ON public.system_settings
  FOR SELECT
  TO authenticated
  USING (is_public = true);

-- ----------------------------------------------------------------------------
-- audit_events: immutable append-only audit log
-- Note: branch_id FK to public.branches will be attached in Phase 1 Step 3.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  action text NOT NULL CHECK (char_length(trim(action)) > 0),
  entity_type text NOT NULL CHECK (char_length(trim(entity_type)) > 0),
  entity_id text,
  branch_id uuid,
  previous_value jsonb,
  new_value jsonb,
  context jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_events_actor_created
  ON public.audit_events (actor_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_events_entity
  ON public.audit_events (entity_type, entity_id);

CREATE INDEX IF NOT EXISTS idx_audit_events_action_created
  ON public.audit_events (action, created_at DESC);

CREATE OR REPLACE FUNCTION public.prevent_audit_event_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'audit_events records are immutable and cannot be modified or deleted.';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_events_immutable ON public.audit_events;
CREATE TRIGGER trg_audit_events_immutable
  BEFORE UPDATE OR DELETE ON public.audit_events
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_audit_event_mutation();

ALTER TABLE public.audit_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.audit_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.audit_events TO authenticated;

-- Ordinary users may inspect only their own authentication events until
-- Step 4 introduces Auditor & Central Super Administrator RBAC policies.
DROP POLICY IF EXISTS audit_events_select_own_auth ON public.audit_events;
CREATE POLICY audit_events_select_own_auth
  ON public.audit_events
  FOR SELECT
  TO authenticated
  USING (actor_user_id = auth.uid() AND entity_type = 'auth');
