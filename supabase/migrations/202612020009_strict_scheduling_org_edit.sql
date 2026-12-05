-- ============================================================================
-- Phase 3 — Hardening Migration 0009:
--   1. Strict Schedule Enforcement by Default (No 07:00-20:00 Fallback)
--   2. Audited Administrative Override (scheduling.override_unconfigured_booking)
--   3. Scheduling Configuration Status Helper RPC
--   4. Organization & Branch Real Contact Editing (update_organization + update_branch)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Enable Strict Explicit Schedule Enforcement by Default
-- ----------------------------------------------------------------------------

INSERT INTO public.system_settings (key, value, description, is_public)
VALUES (
  'scheduling.require_explicit_schedule_globally',
  'true'::jsonb,
  'Require explicit recurring schedules for branches, departments, clinicians, and required rooms before ordinary booking.',
  true
)
ON CONFLICT (key) DO UPDATE
  SET value = 'true'::jsonb,
      description = EXCLUDED.description,
      is_public = true;

ALTER TABLE public.branches
  ALTER COLUMN require_explicit_schedule SET DEFAULT true;

ALTER TABLE public.departments
  ALTER COLUMN require_explicit_schedule SET DEFAULT true;

ALTER TABLE public.rooms
  ALTER COLUMN require_explicit_schedule SET DEFAULT true;

ALTER TABLE public.clinician_availability_profiles
  ALTER COLUMN require_explicit_schedule SET DEFAULT true;

UPDATE public.branches
SET require_explicit_schedule = true
WHERE require_explicit_schedule = false;

UPDATE public.departments
SET require_explicit_schedule = true
WHERE require_explicit_schedule = false;

UPDATE public.rooms
SET require_explicit_schedule = true
WHERE require_explicit_schedule = false;

UPDATE public.clinician_availability_profiles
SET require_explicit_schedule = true
WHERE require_explicit_schedule = false;

-- ----------------------------------------------------------------------------
-- 2. Granular Override Permission & Least-Privilege Role Assignments
-- ----------------------------------------------------------------------------

INSERT INTO public.permissions (code, module, name, description, is_active)
VALUES (
  'scheduling.override_unconfigured_booking',
  'scheduling',
  'Override unconfigured schedule for booking',
  'Authorize an audited administrative override to book or reschedule an appointment when branch, department, clinician, or room schedules are not yet configured. Never bypasses conflicts, exceptions, or branch isolation.',
  true
)
ON CONFLICT ((lower(code))) DO UPDATE
  SET module = EXCLUDED.module,
      name = EXCLUDED.name,
      description = EXCLUDED.description;

WITH matrix(role_code, perm_code) AS (
  VALUES
    ('CENTRAL_SUPER_ADMIN', 'scheduling.override_unconfigured_booking'),
    ('BRANCH_MANAGER', 'scheduling.override_unconfigured_booking')
)
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM matrix m
JOIN public.roles r ON upper(r.code) = m.role_code
JOIN public.permissions p ON lower(p.code) = m.perm_code
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. Update Clinician Profile Default & Schedulable Clinicians List
-- ----------------------------------------------------------------------------

DROP FUNCTION IF EXISTS public.upsert_clinician_availability_profile(
  uuid, uuid, uuid, boolean, boolean, integer, integer, integer, jsonb, text
);

CREATE OR REPLACE FUNCTION public.upsert_clinician_availability_profile(
  p_employee_id uuid,
  p_branch_id uuid,
  p_department_id uuid,
  p_accepts_appointments boolean DEFAULT true,
  p_require_explicit_schedule boolean DEFAULT true,
  p_slot_interval_minutes integer DEFAULT 30,
  p_default_duration_minutes integer DEFAULT 30,
  p_buffer_minutes integer DEFAULT 0,
  p_periods jsonb DEFAULT '[]'::jsonb,
  p_notes text DEFAULT NULL
)
RETURNS public.clinician_availability_profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_emp_id uuid;
  v_profile public.clinician_availability_profiles;
BEGIN
  v_actor_id := public.require_permission_actor('scheduling.manage_clinician', p_branch_id);
  SELECT id INTO v_emp_id FROM public.employees WHERE user_id = v_actor_id;

  IF NOT EXISTS (
    SELECT 1 FROM public.departments d
    WHERE d.id = p_department_id AND d.branch_id = p_branch_id AND d.is_active = true
  ) THEN
    RAISE EXCEPTION 'Target department is inactive or does not belong to this branch.' USING ERRCODE = '22023';
  END IF;

  IF p_slot_interval_minutes < 5 OR p_slot_interval_minutes > 120 THEN
    RAISE EXCEPTION 'Slot interval must be between 5 and 120 minutes.' USING ERRCODE = '22023';
  END IF;
  IF p_default_duration_minutes < 5 OR p_default_duration_minutes > 480 THEN
    RAISE EXCEPTION 'Default appointment duration must be between 5 and 480 minutes.' USING ERRCODE = '22023';
  END IF;
  IF p_buffer_minutes < 0 OR p_buffer_minutes > 120 THEN
    RAISE EXCEPTION 'Turnaround buffer must be between 0 and 120 minutes.' USING ERRCODE = '22023';
  END IF;

  PERFORM * FROM public.validate_schedule_periods_jsonb(p_periods) LIMIT 1;

  INSERT INTO public.clinician_availability_profiles (
    employee_id, branch_id, department_id,
    accepts_appointments, require_explicit_schedule,
    slot_interval_minutes, default_duration_minutes, buffer_minutes,
    notes, is_active, created_by_employee_id, created_by_user_id
  )
  VALUES (
    p_employee_id, p_branch_id, p_department_id,
    COALESCE(p_accepts_appointments, true),
    COALESCE(p_require_explicit_schedule, true),
    p_slot_interval_minutes,
    p_default_duration_minutes,
    p_buffer_minutes,
    NULLIF(trim(COALESCE(p_notes, '')), ''),
    true,
    v_emp_id,
    v_actor_id
  )
  ON CONFLICT (employee_id, branch_id, department_id) DO UPDATE
    SET accepts_appointments = EXCLUDED.accepts_appointments,
        require_explicit_schedule = EXCLUDED.require_explicit_schedule,
        slot_interval_minutes = EXCLUDED.slot_interval_minutes,
        default_duration_minutes = EXCLUDED.default_duration_minutes,
        buffer_minutes = EXCLUDED.buffer_minutes,
        notes = EXCLUDED.notes,
        is_active = true
  RETURNING * INTO v_profile;

  UPDATE public.clinician_availability_hours
  SET is_active = false
  WHERE clinician_profile_id = v_profile.id
    AND is_active = true;

  INSERT INTO public.clinician_availability_hours (
    clinician_profile_id, day_of_week, period_type, is_closed_day,
    start_time, end_time, effective_from, effective_to, notes, is_active
  )
  SELECT
    v_profile.id,
    v.day_of_week,
    v.period_type,
    v.is_closed_day,
    v.start_time,
    v.end_time,
    v.effective_from,
    v.effective_to,
    v.notes,
    true
  FROM public.validate_schedule_periods_jsonb(p_periods) v;

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, new_value, context
  )
  VALUES (
    v_actor_id,
    'schedule.clinician_availability_updated',
    'clinician_availability_profile',
    v_profile.id::text,
    p_branch_id,
    jsonb_build_object(
      'employee_id', p_employee_id,
      'department_id', p_department_id,
      'accepts_appointments', v_profile.accepts_appointments,
      'require_explicit_schedule', v_profile.require_explicit_schedule,
      'slot_interval_minutes', v_profile.slot_interval_minutes,
      'default_duration_minutes', v_profile.default_duration_minutes,
      'buffer_minutes', v_profile.buffer_minutes,
      'periods_count', jsonb_array_length(p_periods)
    ),
    jsonb_build_object('source', 'rpc.upsert_clinician_availability_profile', 'employee_id', v_emp_id)
  );

  RETURN v_profile;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_schedulable_clinicians(
  p_branch_id uuid,
  p_department_id uuid DEFAULT NULL
)
RETURNS TABLE (
  employee_id uuid,
  full_name text,
  job_title text,
  role_codes text[],
  assigned_department_ids uuid[],
  accepts_appointments boolean,
  require_explicit_schedule boolean,
  slot_interval_minutes integer,
  default_duration_minutes integer,
  buffer_minutes integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
BEGIN
  IF public.has_permission('appointments.view', p_branch_id) THEN
    v_actor_id := public.require_permission_actor('appointments.view', p_branch_id);
  ELSE
    v_actor_id := public.require_permission_actor('scheduling.view', p_branch_id);
  END IF;

  RETURN QUERY
  SELECT
    e.id AS employee_id,
    e.full_name,
    e.job_title,
    array_agg(DISTINCT upper(r.code) ORDER BY upper(r.code)) AS role_codes,
    COALESCE(
      (
        SELECT array_agg(DISTINCT eda.department_id)
        FROM public.employee_department_assignments eda
        WHERE eda.employee_id = e.id
          AND eda.branch_id = p_branch_id
          AND eda.is_active = true
      ),
      ARRAY[]::uuid[]
    ) AS assigned_department_ids,
    COALESCE(cap.accepts_appointments, true) AS accepts_appointments,
    COALESCE(cap.require_explicit_schedule, true) AS require_explicit_schedule,
    COALESCE(cap.slot_interval_minutes, d.default_slot_interval_minutes, 30) AS slot_interval_minutes,
    COALESCE(cap.default_duration_minutes, d.default_appointment_duration_minutes, 30) AS default_duration_minutes,
    COALESCE(cap.buffer_minutes, d.buffer_minutes, 0) AS buffer_minutes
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
  LEFT JOIN public.departments d
    ON d.id = p_department_id
   AND d.branch_id = p_branch_id
  LEFT JOIN public.clinician_availability_profiles cap
    ON cap.employee_id = e.id
   AND cap.branch_id = p_branch_id
   AND (p_department_id IS NULL OR cap.department_id = p_department_id)
   AND cap.is_active = true
  WHERE e.is_active = true
    AND (
      upper(r.code) IN ('DENTIST', 'TRIAGE_STAFF', 'TREATMENT_STAFF')
      OR r.default_department_type IN ('dental', 'triage', 'treatment', 'investigation')
    )
    AND (
      p_department_id IS NULL
      OR NOT EXISTS (
        SELECT 1
        FROM public.employee_department_assignments eda_any
        WHERE eda_any.employee_id = e.id
          AND eda_any.branch_id = p_branch_id
          AND eda_any.is_active = true
      )
      OR EXISTS (
        SELECT 1
        FROM public.employee_department_assignments eda_match
        WHERE eda_match.employee_id = e.id
          AND eda_match.branch_id = p_branch_id
          AND eda_match.department_id = p_department_id
          AND eda_match.is_active = true
      )
    )
  GROUP BY
    e.id,
    e.full_name,
    e.job_title,
    cap.accepts_appointments,
    cap.require_explicit_schedule,
    cap.slot_interval_minutes,
    cap.default_duration_minutes,
    cap.buffer_minutes,
    d.default_slot_interval_minutes,
    d.default_appointment_duration_minutes,
    d.buffer_minutes
  ORDER BY e.full_name ASC;
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. Strict Schedule Checking, Explicit Override Support, & Zero Fallback Slots
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.check_scope_working_hours(
  p_scope_type text,
  p_entity_id uuid,
  p_branch_id uuid,
  p_department_id uuid,
  p_date date,
  p_local_start time,
  p_local_end time,
  p_require_explicit boolean
)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_dow smallint := EXTRACT(DOW FROM p_date)::smallint;
  v_has_any_rows boolean := false;
  v_has_closed_day boolean := false;
  v_fits_working boolean := false;
  v_hits_break boolean := false;
  v_has_special boolean := false;
  v_fits_special boolean := false;
  v_global_strict boolean := true;
  v_effective_dept_id uuid := NULL;
BEGIN
  SELECT COALESCE((value #>> '{}')::boolean, true)
  INTO v_global_strict
  FROM public.system_settings
  WHERE key = 'scheduling.require_explicit_schedule_globally';

  -- Check approved special operating hours override on p_date
  SELECT EXISTS (
    SELECT 1
    FROM public.schedule_exceptions se
    WHERE se.is_active = true
      AND se.approval_status = 'approved'
      AND se.exception_type = 'special_hours'
      AND se.is_open_override = true
      AND se.start_date <= p_date
      AND se.end_date >= p_date
      AND (
        (p_scope_type = 'branch' AND se.scope_type = 'branch' AND se.branch_id = p_entity_id)
        OR (p_scope_type = 'department' AND se.scope_type = 'department' AND se.department_id = p_entity_id)
        OR (p_scope_type = 'room' AND se.scope_type = 'room' AND se.room_id = p_entity_id)
        OR (p_scope_type = 'clinician' AND se.scope_type = 'clinician' AND se.employee_id = p_entity_id AND se.branch_id = p_branch_id AND (se.department_id IS NULL OR se.department_id = p_department_id))
      )
  ) INTO v_has_special;

  IF v_has_special THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.schedule_exceptions se
      WHERE se.is_active = true
        AND se.approval_status = 'approved'
        AND se.exception_type = 'special_hours'
        AND se.is_open_override = true
        AND se.start_date <= p_date
        AND se.end_date >= p_date
        AND se.special_open_time <= p_local_start
        AND se.special_close_time >= p_local_end
        AND (
          (p_scope_type = 'branch' AND se.scope_type = 'branch' AND se.branch_id = p_entity_id)
          OR (p_scope_type = 'department' AND se.scope_type = 'department' AND se.department_id = p_entity_id)
          OR (p_scope_type = 'room' AND se.scope_type = 'room' AND se.room_id = p_entity_id)
          OR (p_scope_type = 'clinician' AND se.scope_type = 'clinician' AND se.employee_id = p_entity_id AND se.branch_id = p_branch_id AND (se.department_id IS NULL OR se.department_id = p_department_id))
        )
    ) INTO v_fits_special;

    IF NOT v_fits_special THEN
      RETURN CASE p_scope_type
        WHEN 'branch' THEN 'Selected time is outside the branch special operating hours for this date.'
        WHEN 'department' THEN 'Selected time is outside the department special operating hours for this date.'
        WHEN 'room' THEN 'Selected time is outside the room special operating hours for this date.'
        ELSE 'Selected time is outside the clinician special availability hours for this date.'
      END;
    END IF;
    RETURN NULL;
  END IF;

  IF p_scope_type = 'branch' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.branch_working_hours wh
      WHERE wh.branch_id = p_entity_id AND wh.is_active = true
        AND wh.effective_from <= p_date AND (wh.effective_to IS NULL OR wh.effective_to >= p_date)
    ) INTO v_has_any_rows;

    IF NOT v_has_any_rows THEN
      IF COALESCE(p_require_explicit, true) OR v_global_strict THEN
        RETURN '__UNCONFIGURED__:branch';
      END IF;
      RETURN NULL;
    END IF;

    SELECT
      bool_or(wh.is_closed_day),
      bool_or(NOT wh.is_closed_day AND wh.period_type = 'working' AND wh.start_time <= p_local_start AND wh.end_time >= p_local_end),
      bool_or(NOT wh.is_closed_day AND wh.period_type = 'break' AND wh.start_time < p_local_end AND p_local_start < wh.end_time)
    INTO v_has_closed_day, v_fits_working, v_hits_break
    FROM public.branch_working_hours wh
    WHERE wh.branch_id = p_entity_id
      AND wh.day_of_week = v_dow
      AND wh.is_active = true
      AND wh.effective_from <= p_date
      AND (wh.effective_to IS NULL OR wh.effective_to >= p_date);

    IF COALESCE(v_has_closed_day, false) OR NOT COALESCE(v_fits_working, false) THEN
      RETURN 'Selected date and time are outside configured branch operating hours.';
    END IF;
    IF COALESCE(v_hits_break, false) THEN
      RETURN 'Selected time overlaps a configured branch break period.';
    END IF;

  ELSIF p_scope_type = 'department' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.department_working_hours wh
      WHERE wh.department_id = p_entity_id AND wh.branch_id = p_branch_id AND wh.is_active = true
        AND wh.effective_from <= p_date AND (wh.effective_to IS NULL OR wh.effective_to >= p_date)
    ) INTO v_has_any_rows;

    IF NOT v_has_any_rows THEN
      IF COALESCE(p_require_explicit, true) OR v_global_strict THEN
        RETURN '__UNCONFIGURED__:department';
      END IF;
      RETURN NULL;
    END IF;

    SELECT
      bool_or(wh.is_closed_day),
      bool_or(NOT wh.is_closed_day AND wh.period_type = 'working' AND wh.start_time <= p_local_start AND wh.end_time >= p_local_end),
      bool_or(NOT wh.is_closed_day AND wh.period_type = 'break' AND wh.start_time < p_local_end AND p_local_start < wh.end_time)
    INTO v_has_closed_day, v_fits_working, v_hits_break
    FROM public.department_working_hours wh
    WHERE wh.department_id = p_entity_id
      AND wh.branch_id = p_branch_id
      AND wh.day_of_week = v_dow
      AND wh.is_active = true
      AND wh.effective_from <= p_date
      AND (wh.effective_to IS NULL OR wh.effective_to >= p_date);

    IF COALESCE(v_has_closed_day, false) OR NOT COALESCE(v_fits_working, false) THEN
      RETURN 'Selected date and time are outside configured department operating hours.';
    END IF;
    IF COALESCE(v_hits_break, false) THEN
      RETURN 'Selected time overlaps a configured department break period.';
    END IF;

  ELSIF p_scope_type = 'employee' THEN
    IF EXISTS (
      SELECT 1 FROM public.employee_working_hours wh
      WHERE wh.employee_id = p_entity_id AND wh.branch_id = p_branch_id
        AND wh.department_id = p_department_id
        AND wh.is_active = true AND wh.schedule_status = 'active'
        AND wh.effective_from <= p_date AND (wh.effective_to IS NULL OR wh.effective_to >= p_date)
    ) THEN
      v_effective_dept_id := p_department_id;
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM public.employee_working_hours wh
      WHERE wh.employee_id = p_entity_id AND wh.branch_id = p_branch_id
        AND ((v_effective_dept_id IS NOT NULL AND wh.department_id = v_effective_dept_id) OR (v_effective_dept_id IS NULL AND wh.department_id IS NULL))
        AND wh.is_active = true AND wh.schedule_status = 'active'
        AND wh.effective_from <= p_date AND (wh.effective_to IS NULL OR wh.effective_to >= p_date)
    ) INTO v_has_any_rows;

    IF NOT v_has_any_rows THEN
      RETURN NULL;
    END IF;

    SELECT
      bool_or(wh.is_closed_day),
      bool_or(NOT wh.is_closed_day AND wh.period_type = 'working' AND wh.start_time <= p_local_start AND wh.end_time >= p_local_end),
      bool_or(NOT wh.is_closed_day AND wh.period_type = 'break' AND wh.start_time < p_local_end AND p_local_start < wh.end_time)
    INTO v_has_closed_day, v_fits_working, v_hits_break
    FROM public.employee_working_hours wh
    WHERE wh.employee_id = p_entity_id
      AND wh.branch_id = p_branch_id
      AND ((v_effective_dept_id IS NOT NULL AND wh.department_id = v_effective_dept_id) OR (v_effective_dept_id IS NULL AND wh.department_id IS NULL))
      AND wh.day_of_week = v_dow
      AND wh.is_active = true
      AND wh.schedule_status = 'active'
      AND wh.effective_from <= p_date
      AND (wh.effective_to IS NULL OR wh.effective_to >= p_date);

    IF COALESCE(v_has_closed_day, false) OR NOT COALESCE(v_fits_working, false) THEN
      RETURN 'Selected clinician is not scheduled to work during that time slot.';
    END IF;
    IF COALESCE(v_hits_break, false) THEN
      RETURN 'Selected time overlaps the clinician working break period.';
    END IF;

  ELSIF p_scope_type = 'clinician' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.clinician_availability_hours wh
      WHERE wh.clinician_profile_id = p_entity_id AND wh.is_active = true
        AND wh.effective_from <= p_date AND (wh.effective_to IS NULL OR wh.effective_to >= p_date)
    ) INTO v_has_any_rows;

    IF NOT v_has_any_rows THEN
      IF COALESCE(p_require_explicit, true) OR v_global_strict THEN
        RETURN '__UNCONFIGURED__:clinician';
      END IF;
      RETURN NULL;
    END IF;

    SELECT
      bool_or(wh.is_closed_day),
      bool_or(NOT wh.is_closed_day AND wh.period_type = 'working' AND wh.start_time <= p_local_start AND wh.end_time >= p_local_end),
      bool_or(NOT wh.is_closed_day AND wh.period_type = 'break' AND wh.start_time < p_local_end AND p_local_start < wh.end_time)
    INTO v_has_closed_day, v_fits_working, v_hits_break
    FROM public.clinician_availability_hours wh
    WHERE wh.clinician_profile_id = p_entity_id
      AND wh.day_of_week = v_dow
      AND wh.is_active = true
      AND wh.effective_from <= p_date
      AND (wh.effective_to IS NULL OR wh.effective_to >= p_date);

    IF COALESCE(v_has_closed_day, false) OR NOT COALESCE(v_fits_working, false) THEN
      RETURN 'Selected time is outside the clinician appointment availability schedule.';
    END IF;
    IF COALESCE(v_hits_break, false) THEN
      RETURN 'Selected time overlaps a clinician appointment break window.';
    END IF;

  ELSIF p_scope_type = 'room' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.room_working_hours wh
      WHERE wh.room_id = p_entity_id AND wh.is_active = true
        AND wh.effective_from <= p_date AND (wh.effective_to IS NULL OR wh.effective_to >= p_date)
    ) INTO v_has_any_rows;

    IF NOT v_has_any_rows THEN
      IF COALESCE(p_require_explicit, true) OR v_global_strict THEN
        RETURN '__UNCONFIGURED__:room';
      END IF;
      RETURN NULL;
    END IF;

    SELECT
      bool_or(wh.is_closed_day),
      bool_or(NOT wh.is_closed_day AND wh.period_type = 'working' AND wh.start_time <= p_local_start AND wh.end_time >= p_local_end),
      bool_or(NOT wh.is_closed_day AND wh.period_type = 'break' AND wh.start_time < p_local_end AND p_local_start < wh.end_time)
    INTO v_has_closed_day, v_fits_working, v_hits_break
    FROM public.room_working_hours wh
    WHERE wh.room_id = p_entity_id
      AND wh.day_of_week = v_dow
      AND wh.is_active = true
      AND wh.effective_from <= p_date
      AND (wh.effective_to IS NULL OR wh.effective_to >= p_date);

    IF COALESCE(v_has_closed_day, false) OR NOT COALESCE(v_fits_working, false) THEN
      RETURN 'Selected time is outside the configured room operating schedule.';
    END IF;
    IF COALESCE(v_hits_break, false) THEN
      RETURN 'Selected time overlaps a configured room break period.';
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

DROP FUNCTION IF EXISTS public.is_room_slot_available(
  uuid, uuid, uuid, date, time, time, timestamptz, timestamptz, timestamptz, uuid
);

CREATE OR REPLACE FUNCTION public.is_room_slot_available(
  p_room_id uuid,
  p_branch_id uuid,
  p_department_id uuid,
  p_date date,
  p_local_start time,
  p_local_end time,
  p_start_at timestamptz,
  p_end_at timestamptz,
  p_reserved_end_at timestamptz,
  p_exclude_appointment_id uuid DEFAULT NULL,
  p_allow_unconfigured_override boolean DEFAULT false
)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_room public.rooms;
  v_err text;
  v_exc_label text;
BEGIN
  SELECT * INTO v_room
  FROM public.rooms
  WHERE id = p_room_id
    AND branch_id = p_branch_id
    AND department_id = p_department_id;

  IF NOT FOUND THEN
    RETURN 'Selected room does not belong to the chosen branch and department.';
  END IF;
  IF NOT v_room.is_active THEN
    RETURN 'Selected room is inactive.';
  END IF;
  IF NOT v_room.is_available THEN
    RETURN 'Selected room is currently marked unavailable.';
  END IF;
  IF NOT v_room.is_reservable THEN
    RETURN 'Selected room is not enabled for appointment reservations.';
  END IF;

  SELECT se.public_label INTO v_exc_label
  FROM public.schedule_exceptions se
  WHERE se.is_active = true
    AND se.approval_status = 'approved'
    AND se.is_open_override = false
    AND se.scope_type = 'room'
    AND se.room_id = p_room_id
    AND tstzrange(se.start_at, se.end_at, '[)') && tstzrange(p_start_at, p_end_at, '[)')
  LIMIT 1;
  IF v_exc_label IS NOT NULL THEN
    RETURN 'Room is unavailable (' || v_exc_label || ').';
  END IF;

  v_err := public.check_scope_working_hours(
    'room',
    p_room_id,
    p_branch_id,
    p_department_id,
    p_date,
    p_local_start,
    p_local_end,
    v_room.require_explicit_schedule
  );
  IF v_err = '__UNCONFIGURED__:room' THEN
    IF NOT COALESCE(p_allow_unconfigured_override, false) THEN
      RETURN '__UNCONFIGURED__:room';
    END IF;
  ELSIF v_err IS NOT NULL THEN
    RETURN v_err;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.appointment_resource_reservations r
    WHERE r.resource_type = 'room'
      AND r.resource_id = p_room_id
      AND r.reservation_status = 'active'
      AND (p_exclude_appointment_id IS NULL OR r.appointment_id <> p_exclude_appointment_id)
      AND r.reserved_range && tstzrange(p_start_at, p_reserved_end_at, '[)')
  ) THEN
    RETURN 'Selected room is already reserved during this time slot.';
  END IF;

  RETURN NULL;
END;
$$;

DROP FUNCTION IF EXISTS public.evaluate_booking_constraints(
  uuid, uuid, date, time, integer, uuid, uuid, uuid, uuid
);

CREATE OR REPLACE FUNCTION public.evaluate_booking_constraints(
  p_branch_id uuid,
  p_department_id uuid,
  p_date date,
  p_start_time time,
  p_duration_minutes integer DEFAULT 30,
  p_patient_id uuid DEFAULT NULL,
  p_provider_employee_id uuid DEFAULT NULL,
  p_room_id uuid DEFAULT NULL,
  p_exclude_appointment_id uuid DEFAULT NULL,
  p_allow_unconfigured_override boolean DEFAULT false
)
RETURNS TABLE (
  is_available boolean,
  blocker_code text,
  blocker_reason text,
  resolved_room_id uuid,
  buffer_minutes integer,
  start_at timestamptz,
  end_at timestamptz,
  effective_end_at timestamptz,
  branch_timezone text,
  overridden_scopes text[]
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_branch public.branches;
  v_dept public.departments;
  v_profile public.clinician_availability_profiles;
  v_tz text;
  v_duration integer;
  v_buffer integer := 0;
  v_start_at timestamptz;
  v_end_at timestamptz;
  v_eff_end_at timestamptz;
  v_end_local_date date;
  v_end_local_time time;
  v_err text;
  v_exc_label text;
  v_conflict_branch_id uuid;
  v_candidate_room_id uuid;
  v_room_err text;
  v_overridden text[] := ARRAY[]::text[];
BEGIN
  resolved_room_id := NULL;
  buffer_minutes := 0;
  overridden_scopes := ARRAY[]::text[];

  SELECT b.* INTO v_branch
  FROM public.branches b
  JOIN public.organizations o ON o.id = b.organization_id
  WHERE b.id = p_branch_id
    AND b.is_active = true
    AND o.is_active = true;
  IF NOT FOUND THEN
    is_available := false;
    blocker_code := 'BRANCH_INACTIVE';
    blocker_reason := 'Target clinic branch is inactive or does not exist.';
    RETURN NEXT;
    RETURN;
  END IF;

  v_tz := COALESCE(NULLIF(trim(v_branch.timezone), ''), 'Africa/Addis_Ababa');
  branch_timezone := v_tz;

  SELECT * INTO v_dept
  FROM public.departments
  WHERE id = p_department_id
    AND branch_id = p_branch_id
    AND is_active = true;
  IF NOT FOUND THEN
    is_available := false;
    blocker_code := 'DEPARTMENT_INVALID';
    blocker_reason := 'Selected department is inactive or does not belong to this branch.';
    RETURN NEXT;
    RETURN;
  END IF;

  v_duration := COALESCE(p_duration_minutes, v_dept.default_appointment_duration_minutes, 30);
  IF v_duration < 5 OR v_duration > 480 THEN
    is_available := false;
    blocker_code := 'INVALID_DURATION';
    blocker_reason := 'Appointment duration must be between 5 and 480 minutes.';
    RETURN NEXT;
    RETURN;
  END IF;

  IF p_provider_employee_id IS NOT NULL THEN
    SELECT * INTO v_profile
    FROM public.clinician_availability_profiles cap
    WHERE cap.employee_id = p_provider_employee_id
      AND cap.branch_id = p_branch_id
      AND cap.department_id = p_department_id
      AND cap.is_active = true;

    v_buffer := COALESCE(v_profile.buffer_minutes, v_dept.buffer_minutes, 0);
  ELSE
    v_buffer := COALESCE(v_dept.buffer_minutes, 0);
  END IF;
  buffer_minutes := v_buffer;

  v_start_at := (p_date + p_start_time) AT TIME ZONE v_tz;
  v_end_at := v_start_at + make_interval(mins => v_duration);
  v_eff_end_at := v_end_at + make_interval(mins => v_buffer);

  start_at := v_start_at;
  end_at := v_end_at;
  effective_end_at := v_eff_end_at;

  v_end_local_date := (v_end_at AT TIME ZONE v_tz)::date;
  IF v_end_local_date > p_date AND (v_end_at AT TIME ZONE v_tz)::time > '00:00:00'::time THEN
    is_available := false;
    blocker_code := 'OVERNIGHT_SLOT_UNSUPPORTED';
    blocker_reason := 'Appointment slot extends past midnight in the branch timezone.';
    RETURN NEXT;
    RETURN;
  END IF;
  v_end_local_time := CASE
    WHEN v_end_local_date > p_date THEN '23:59:59'::time
    ELSE (v_end_at AT TIME ZONE v_tz)::time
  END;

  IF p_date < (now() AT TIME ZONE v_tz)::date THEN
    is_available := false;
    blocker_code := 'PAST_DATE';
    blocker_reason := 'Appointments cannot be scheduled for past dates in the branch timezone.';
    RETURN NEXT;
    RETURN;
  END IF;

  -- 1. Branch holidays / closures
  SELECT se.public_label INTO v_exc_label
  FROM public.schedule_exceptions se
  WHERE se.is_active = true
    AND se.approval_status = 'approved'
    AND se.is_open_override = false
    AND se.scope_type = 'branch'
    AND se.branch_id = p_branch_id
    AND tstzrange(se.start_at, se.end_at, '[)') && tstzrange(v_start_at, v_end_at, '[)')
  LIMIT 1;
  IF v_exc_label IS NOT NULL THEN
    is_available := false;
    blocker_code := 'BRANCH_EXCEPTION';
    blocker_reason := 'Branch is closed during this time (' || v_exc_label || ').';
    RETURN NEXT;
    RETURN;
  END IF;

  -- 2. Branch working hours / special hours
  v_err := public.check_scope_working_hours(
    'branch',
    p_branch_id,
    p_branch_id,
    NULL,
    p_date,
    p_start_time,
    v_end_local_time,
    v_branch.require_explicit_schedule
  );
  IF v_err = '__UNCONFIGURED__:branch' THEN
    IF COALESCE(p_allow_unconfigured_override, false) THEN
      v_overridden := array_append(v_overridden, 'branch');
    ELSE
      is_available := false;
      blocker_code := 'BRANCH_UNCONFIGURED';
      blocker_reason := 'Branch operating hours are not configured yet. Configure branch working hours or use an authorized administrative override.';
      RETURN NEXT;
      RETURN;
    END IF;
  ELSIF v_err IS NOT NULL THEN
    is_available := false;
    blocker_code := 'BRANCH_CLOSED';
    blocker_reason := v_err;
    RETURN NEXT;
    RETURN;
  END IF;

  -- 3. Department closures
  SELECT se.public_label INTO v_exc_label
  FROM public.schedule_exceptions se
  WHERE se.is_active = true
    AND se.approval_status = 'approved'
    AND se.is_open_override = false
    AND se.scope_type = 'department'
    AND se.branch_id = p_branch_id
    AND se.department_id = p_department_id
    AND tstzrange(se.start_at, se.end_at, '[)') && tstzrange(v_start_at, v_end_at, '[)')
  LIMIT 1;
  IF v_exc_label IS NOT NULL THEN
    is_available := false;
    blocker_code := 'DEPARTMENT_EXCEPTION';
    blocker_reason := 'Department is closed during this time (' || v_exc_label || ').';
    RETURN NEXT;
    RETURN;
  END IF;

  -- 4. Department working hours / special hours
  v_err := public.check_scope_working_hours(
    'department',
    p_department_id,
    p_branch_id,
    p_department_id,
    p_date,
    p_start_time,
    v_end_local_time,
    v_dept.require_explicit_schedule
  );
  IF v_err = '__UNCONFIGURED__:department' THEN
    IF COALESCE(p_allow_unconfigured_override, false) THEN
      v_overridden := array_append(v_overridden, 'department');
    ELSE
      is_available := false;
      blocker_code := 'DEPARTMENT_UNCONFIGURED';
      blocker_reason := 'Department operating schedule is not configured yet. Configure department working hours or use an authorized administrative override.';
      RETURN NEXT;
      RETURN;
    END IF;
  ELSIF v_err IS NOT NULL THEN
    is_available := false;
    blocker_code := 'DEPARTMENT_CLOSED';
    blocker_reason := v_err;
    RETURN NEXT;
    RETURN;
  END IF;

  -- 5. Patient cross-branch overlapping check (NEVER overridable)
  IF p_patient_id IS NOT NULL THEN
    SELECT r.branch_id INTO v_conflict_branch_id
    FROM public.appointment_resource_reservations r
    WHERE r.resource_type = 'patient'
      AND r.resource_id = p_patient_id
      AND r.reservation_status = 'active'
      AND (p_exclude_appointment_id IS NULL OR r.appointment_id <> p_exclude_appointment_id)
      AND r.reserved_range && tstzrange(v_start_at, v_end_at, '[)')
    LIMIT 1;

    IF v_conflict_branch_id IS NOT NULL THEN
      is_available := false;
      blocker_code := CASE
        WHEN v_conflict_branch_id <> p_branch_id THEN 'PATIENT_CROSS_BRANCH_CONFLICT'
        ELSE 'PATIENT_CONFLICT'
      END;
      blocker_reason := CASE
        WHEN v_conflict_branch_id <> p_branch_id
          THEN 'Patient already has an overlapping active appointment at another clinic branch during that time.'
        ELSE 'Patient already has an overlapping active appointment at this branch during that time.'
      END;
      RETURN NEXT;
      RETURN;
    END IF;
  END IF;

  -- 6. Clinician authorization, shift hours, availability windows, leave/exceptions & cross-branch conflict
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
      is_available := false;
      blocker_code := 'CLINICIAN_UNASSIGNED';
      blocker_reason := 'Selected clinician is inactive or not assigned to this branch.';
      RETURN NEXT;
      RETURN;
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.employee_department_assignments eda
      WHERE eda.employee_id = p_provider_employee_id
        AND eda.branch_id = p_branch_id
        AND eda.is_active = true
    ) AND NOT EXISTS (
      SELECT 1
      FROM public.employee_department_assignments eda
      WHERE eda.employee_id = p_provider_employee_id
        AND eda.branch_id = p_branch_id
        AND eda.department_id = p_department_id
        AND eda.is_active = true
    ) THEN
      is_available := false;
      blocker_code := 'CLINICIAN_WRONG_DEPARTMENT';
      blocker_reason := 'Selected clinician is not assigned to the target department in this branch.';
      RETURN NEXT;
      RETURN;
    END IF;

    IF v_profile.id IS NOT NULL AND NOT v_profile.accepts_appointments THEN
      is_available := false;
      blocker_code := 'CLINICIAN_NOT_ACCEPTING';
      blocker_reason := 'Selected clinician is not accepting appointments in this department.';
      RETURN NEXT;
      RETURN;
    END IF;

    -- Sanitized leave / unavailability check (NEVER overridable)
    SELECT se.public_label INTO v_exc_label
    FROM public.schedule_exceptions se
    WHERE se.is_active = true
      AND se.approval_status = 'approved'
      AND se.is_open_override = false
      AND se.employee_id = p_provider_employee_id
      AND (
        se.exception_type = 'employee_leave'
        OR (
          se.scope_type IN ('employee', 'clinician')
          AND se.branch_id = p_branch_id
          AND (se.department_id IS NULL OR se.department_id = p_department_id)
        )
      )
      AND tstzrange(se.start_at, se.end_at, '[)') && tstzrange(v_start_at, v_end_at, '[)')
    LIMIT 1;
    IF v_exc_label IS NOT NULL THEN
      is_available := false;
      blocker_code := 'CLINICIAN_EXCEPTION';
      blocker_reason := 'Selected clinician is unavailable due to an approved schedule exception (' || v_exc_label || ').';
      RETURN NEXT;
      RETURN;
    END IF;

    -- Employee shift check
    v_err := public.check_scope_working_hours(
      'employee',
      p_provider_employee_id,
      p_branch_id,
      p_department_id,
      p_date,
      p_start_time,
      v_end_local_time,
      false
    );
    IF v_err IS NOT NULL THEN
      is_available := false;
      blocker_code := 'EMPLOYEE_OFF_SHIFT';
      blocker_reason := v_err;
      RETURN NEXT;
      RETURN;
    END IF;

    -- Clinician appointment hours / special clinician hours check
    v_err := public.check_scope_working_hours(
      'clinician',
      COALESCE(v_profile.id, p_provider_employee_id),
      p_branch_id,
      p_department_id,
      p_date,
      p_start_time,
      v_end_local_time,
      COALESCE(v_profile.require_explicit_schedule, true)
    );
    IF v_err = '__UNCONFIGURED__:clinician' THEN
      IF COALESCE(p_allow_unconfigured_override, false) THEN
        v_overridden := array_append(v_overridden, 'clinician');
      ELSE
        is_available := false;
        blocker_code := 'CLINICIAN_UNCONFIGURED';
        blocker_reason := 'Clinician appointment availability is not configured for this department yet. Configure clinician windows or use an authorized administrative override.';
        RETURN NEXT;
        RETURN;
      END IF;
    ELSIF v_err IS NOT NULL THEN
      is_available := false;
      blocker_code := 'CLINICIAN_UNAVAILABLE_WINDOW';
      blocker_reason := v_err;
      RETURN NEXT;
      RETURN;
    END IF;

    -- Cross-branch clinician reservation overlap (NEVER overridable)
    SELECT r.branch_id INTO v_conflict_branch_id
    FROM public.appointment_resource_reservations r
    WHERE r.resource_type = 'clinician'
      AND r.resource_id = p_provider_employee_id
      AND r.reservation_status = 'active'
      AND (p_exclude_appointment_id IS NULL OR r.appointment_id <> p_exclude_appointment_id)
      AND r.reserved_range && tstzrange(v_start_at, v_eff_end_at, '[)')
    LIMIT 1;

    IF v_conflict_branch_id IS NOT NULL THEN
      is_available := false;
      blocker_code := CASE
        WHEN v_conflict_branch_id <> p_branch_id THEN 'CLINICIAN_CROSS_BRANCH_CONFLICT'
        ELSE 'CLINICIAN_CONFLICT'
      END;
      blocker_reason := CASE
        WHEN v_conflict_branch_id <> p_branch_id
          THEN 'Selected clinician already has an overlapping appointment at another clinic branch during that time.'
        ELSE 'Selected provider already has an overlapping active appointment (including buffer window) during that time slot.'
      END;
      RETURN NEXT;
      RETURN;
    END IF;
  END IF;

  -- 7. Room validation & reservation policy ('optional', 'auto_assign', 'required')
  IF p_room_id IS NOT NULL THEN
    v_room_err := public.is_room_slot_available(
      p_room_id,
      p_branch_id,
      p_department_id,
      p_date,
      p_start_time,
      v_end_local_time,
      v_start_at,
      v_end_at,
      v_eff_end_at,
      p_exclude_appointment_id,
      p_allow_unconfigured_override
    );
    IF v_room_err = '__UNCONFIGURED__:room' THEN
      is_available := false;
      blocker_code := 'ROOM_UNCONFIGURED';
      blocker_reason := 'Selected room operating schedule is not configured yet. Configure room hours or use an authorized administrative override.';
      RETURN NEXT;
      RETURN;
    ELSIF v_room_err IS NOT NULL THEN
      is_available := false;
      blocker_code := 'ROOM_UNAVAILABLE';
      blocker_reason := v_room_err;
      RETURN NEXT;
      RETURN;
    END IF;
    -- Check if room schedule was unconfigured & overridden
    IF COALESCE(p_allow_unconfigured_override, false) AND NOT EXISTS (
      SELECT 1 FROM public.room_working_hours rwh
      WHERE rwh.room_id = p_room_id AND rwh.is_active = true
        AND rwh.effective_from <= p_date AND (rwh.effective_to IS NULL OR rwh.effective_to >= p_date)
    ) THEN
      v_overridden := array_append(v_overridden, 'room');
    END IF;
    resolved_room_id := p_room_id;
  ELSIF v_dept.room_reservation_mode IN ('auto_assign', 'required') THEN
    SELECT rm.id INTO v_candidate_room_id
    FROM public.rooms rm
    WHERE rm.branch_id = p_branch_id
      AND rm.department_id = p_department_id
      AND rm.is_active = true
      AND rm.is_available = true
      AND rm.is_reservable = true
      AND public.is_room_slot_available(
        rm.id,
        p_branch_id,
        p_department_id,
        p_date,
        p_start_time,
        v_end_local_time,
        v_start_at,
        v_end_at,
        v_eff_end_at,
        p_exclude_appointment_id,
        p_allow_unconfigured_override
      ) IS NULL
    ORDER BY rm.room_code ASC
    LIMIT 1;

    IF v_candidate_room_id IS NOT NULL THEN
      resolved_room_id := v_candidate_room_id;
      IF COALESCE(p_allow_unconfigured_override, false) AND NOT EXISTS (
        SELECT 1 FROM public.room_working_hours rwh
        WHERE rwh.room_id = v_candidate_room_id AND rwh.is_active = true
          AND rwh.effective_from <= p_date AND (rwh.effective_to IS NULL OR rwh.effective_to >= p_date)
      ) THEN
        v_overridden := array_append(v_overridden, 'room');
      END IF;
    ELSIF v_dept.room_reservation_mode = 'required' THEN
      is_available := false;
      blocker_code := 'NO_ROOM_AVAILABLE';
      blocker_reason := 'No operational room with a configured schedule is available in this department for the requested time slot.';
      RETURN NEXT;
      RETURN;
    END IF;
  END IF;

  is_available := true;
  blocker_code := NULL;
  blocker_reason := NULL;
  overridden_scopes := v_overridden;
  RETURN NEXT;
END;
$$;

-- Remove assumed 07:00-20:00 fallback: return 0 slots when neither branch nor department hours are configured
CREATE OR REPLACE FUNCTION public.get_available_appointment_slots(
  p_branch_id uuid,
  p_department_id uuid,
  p_date date,
  p_duration_minutes integer DEFAULT NULL,
  p_provider_employee_id uuid DEFAULT NULL,
  p_room_id uuid DEFAULT NULL,
  p_patient_id uuid DEFAULT NULL,
  p_exclude_appointment_id uuid DEFAULT NULL
)
RETURNS TABLE (
  slot_start_time time,
  slot_end_time time,
  start_at timestamptz,
  end_at timestamptz,
  is_available boolean,
  blocker_code text,
  blocker_reason text,
  suggested_room_id uuid,
  suggested_room_name text,
  slot_interval_minutes integer,
  duration_minutes integer,
  buffer_minutes integer,
  branch_timezone text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_branch public.branches;
  v_dept public.departments;
  v_profile public.clinician_availability_profiles;
  v_interval integer := 30;
  v_duration integer := 30;
  v_tz text;
  v_dow smallint := EXTRACT(DOW FROM p_date)::smallint;
  v_min_open time;
  v_max_close time;
  v_cur time;
  v_eval record;
  v_room_name text;
BEGIN
  IF public.has_permission('appointments.view', p_branch_id) THEN
    v_actor_id := public.require_permission_actor('appointments.view', p_branch_id);
  ELSE
    v_actor_id := public.require_permission_actor('scheduling.view', p_branch_id);
  END IF;

  SELECT * INTO v_branch FROM public.branches WHERE id = p_branch_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target clinic branch is inactive or does not exist.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_dept FROM public.departments WHERE id = p_department_id AND branch_id = p_branch_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target department is inactive or does not belong to this branch.' USING ERRCODE = '22023';
  END IF;

  v_tz := COALESCE(NULLIF(trim(v_branch.timezone), ''), 'Africa/Addis_Ababa');

  IF p_provider_employee_id IS NOT NULL THEN
    SELECT * INTO v_profile
    FROM public.clinician_availability_profiles
    WHERE employee_id = p_provider_employee_id
      AND branch_id = p_branch_id
      AND department_id = p_department_id
      AND is_active = true;
  END IF;

  v_interval := COALESCE(
    v_profile.slot_interval_minutes,
    v_dept.default_slot_interval_minutes,
    v_branch.default_slot_interval_minutes,
    30
  );
  v_duration := COALESCE(
    p_duration_minutes,
    v_profile.default_duration_minutes,
    v_dept.default_appointment_duration_minutes,
    30
  );

  -- Only generate slots inside explicitly configured branch/department/special operating hours
  SELECT min(open_t), max(close_t)
  INTO v_min_open, v_max_close
  FROM (
    SELECT start_time AS open_t, end_time AS close_t
    FROM public.branch_working_hours
    WHERE branch_id = p_branch_id AND day_of_week = v_dow AND is_active = true AND NOT is_closed_day AND period_type = 'working'
      AND effective_from <= p_date AND (effective_to IS NULL OR effective_to >= p_date)
    UNION ALL
    SELECT start_time, end_time
    FROM public.department_working_hours
    WHERE department_id = p_department_id AND branch_id = p_branch_id AND day_of_week = v_dow AND is_active = true AND NOT is_closed_day AND period_type = 'working'
      AND effective_from <= p_date AND (effective_to IS NULL OR effective_to >= p_date)
    UNION ALL
    SELECT special_open_time, special_close_time
    FROM public.schedule_exceptions
    WHERE branch_id = p_branch_id AND approval_status = 'approved' AND is_active = true AND is_open_override = true
      AND start_date <= p_date AND end_date >= p_date
  ) bounds;

  IF v_min_open IS NULL OR v_max_close IS NULL THEN
    RETURN;
  END IF;

  v_cur := v_min_open;
  WHILE v_cur < v_max_close LOOP
    EXIT WHEN (v_cur + make_interval(mins => v_duration))::time < v_cur
      AND (v_cur + make_interval(mins => v_duration))::time > '00:00:00'::time;

    SELECT * INTO v_eval
    FROM public.evaluate_booking_constraints(
      p_branch_id,
      p_department_id,
      p_date,
      v_cur,
      v_duration,
      p_patient_id,
      p_provider_employee_id,
      p_room_id,
      p_exclude_appointment_id,
      false
    );

    v_room_name := NULL;
    IF v_eval.resolved_room_id IS NOT NULL THEN
      SELECT rm.room_code || ' — ' || rm.name INTO v_room_name
      FROM public.rooms rm
      WHERE rm.id = v_eval.resolved_room_id;
    END IF;

    slot_start_time := v_cur;
    slot_end_time := (v_eval.end_at AT TIME ZONE v_tz)::time;
    start_at := v_eval.start_at;
    end_at := v_eval.end_at;
    is_available := v_eval.is_available;
    blocker_code := v_eval.blocker_code;
    blocker_reason := v_eval.blocker_reason;
    suggested_room_id := v_eval.resolved_room_id;
    suggested_room_name := v_room_name;
    slot_interval_minutes := v_interval;
    duration_minutes := v_duration;
    buffer_minutes := v_eval.buffer_minutes;
    branch_timezone := v_eval.branch_timezone;
    RETURN NEXT;

    EXIT WHEN (v_cur + make_interval(mins => v_interval))::time <= v_cur;
    v_cur := (v_cur + make_interval(mins => v_interval))::time;
  END LOOP;
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. Configuration Status Helper RPC (For Clear Unconfigured UI Indicators)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_scheduling_configuration_status(
  p_branch_id uuid,
  p_department_id uuid DEFAULT NULL,
  p_provider_employee_id uuid DEFAULT NULL,
  p_room_id uuid DEFAULT NULL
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
  v_dept public.departments;
  v_room public.rooms;
  v_profile public.clinician_availability_profiles;
  v_global_strict boolean := true;
  v_branch_hours integer := 0;
  v_dept_hours integer := 0;
  v_clin_hours integer := 0;
  v_room_hours integer := 0;
  v_reservable_rooms_configured integer := 0;
BEGIN
  IF public.has_permission('appointments.view', p_branch_id) THEN
    v_actor_id := public.require_permission_actor('appointments.view', p_branch_id);
  ELSE
    v_actor_id := public.require_permission_actor('scheduling.view', p_branch_id);
  END IF;

  SELECT COALESCE((value #>> '{}')::boolean, true)
  INTO v_global_strict
  FROM public.system_settings
  WHERE key = 'scheduling.require_explicit_schedule_globally';

  SELECT * INTO v_branch FROM public.branches WHERE id = p_branch_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Branch not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT count(*) INTO v_branch_hours
  FROM public.branch_working_hours
  WHERE branch_id = p_branch_id AND is_active = true;

  IF p_department_id IS NOT NULL THEN
    SELECT * INTO v_dept
    FROM public.departments
    WHERE id = p_department_id AND branch_id = p_branch_id;

    SELECT count(*) INTO v_dept_hours
    FROM public.department_working_hours
    WHERE branch_id = p_branch_id AND department_id = p_department_id AND is_active = true;

    SELECT count(*) INTO v_reservable_rooms_configured
    FROM public.rooms rm
    WHERE rm.branch_id = p_branch_id
      AND rm.department_id = p_department_id
      AND rm.is_active = true
      AND rm.is_available = true
      AND rm.is_reservable = true
      AND EXISTS (
        SELECT 1 FROM public.room_working_hours rwh
        WHERE rwh.room_id = rm.id AND rwh.is_active = true
      );
  END IF;

  IF p_provider_employee_id IS NOT NULL AND p_department_id IS NOT NULL THEN
    SELECT * INTO v_profile
    FROM public.clinician_availability_profiles
    WHERE employee_id = p_provider_employee_id
      AND branch_id = p_branch_id
      AND department_id = p_department_id
      AND is_active = true;

    IF v_profile.id IS NOT NULL THEN
      SELECT count(*) INTO v_clin_hours
      FROM public.clinician_availability_hours
      WHERE clinician_profile_id = v_profile.id AND is_active = true;
    END IF;
  END IF;

  IF p_room_id IS NOT NULL THEN
    SELECT * INTO v_room
    FROM public.rooms
    WHERE id = p_room_id AND branch_id = p_branch_id;

    SELECT count(*) INTO v_room_hours
    FROM public.room_working_hours
    WHERE room_id = p_room_id AND is_active = true;
  END IF;

  RETURN jsonb_build_object(
    'globalStrictEnabled', v_global_strict,
    'branchConfigured', v_branch_hours > 0,
    'branchHoursCount', v_branch_hours,
    'departmentConfigured', CASE WHEN p_department_id IS NULL THEN NULL ELSE v_dept_hours > 0 END,
    'departmentHoursCount', v_dept_hours,
    'roomReservationMode', v_dept.room_reservation_mode,
    'reservableConfiguredRoomsCount', v_reservable_rooms_configured,
    'clinicianConfigured', CASE WHEN p_provider_employee_id IS NULL THEN NULL ELSE v_clin_hours > 0 END,
    'clinicianHoursCount', v_clin_hours,
    'roomConfigured', CASE WHEN p_room_id IS NULL THEN NULL ELSE v_room_hours > 0 END,
    'roomHoursCount', v_room_hours
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. Upgrade create_appointment & reschedule_appointment for Audited Override
-- ----------------------------------------------------------------------------

DROP FUNCTION IF EXISTS public.create_appointment(
  uuid, uuid, uuid, date, time, integer, uuid, text, text, text, uuid
);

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
  p_booking_source text DEFAULT 'reception',
  p_room_id uuid DEFAULT NULL,
  p_override_unconfigured_schedule boolean DEFAULT false,
  p_override_reason text DEFAULT NULL
)
RETURNS public.appointments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_override_actor_id uuid;
  v_emp_id uuid;
  v_branch public.branches;
  v_patient public.patients;
  v_reg public.patient_branch_registrations;
  v_dept public.departments;
  v_eval record;
  v_seq bigint;
  v_apt_number text;
  v_created public.appointments;
  v_override_used boolean := false;
BEGIN
  v_actor_id := public.require_permission_actor('appointments.create', p_branch_id);
  SELECT id INTO v_emp_id FROM public.employees WHERE user_id = v_actor_id;

  IF COALESCE(p_override_unconfigured_schedule, false) THEN
    v_override_actor_id := public.require_permission_actor('scheduling.override_unconfigured_booking', p_branch_id);
    IF char_length(trim(COALESCE(p_override_reason, ''))) < 5 THEN
      RAISE EXCEPTION 'An administrative override reason (at least 5 characters) is required when booking with unconfigured schedules.'
        USING ERRCODE = '22023';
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

  SELECT * INTO v_patient FROM public.patients WHERE id = p_patient_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Patient record does not exist or is inactive.' USING ERRCODE = 'P0002';
  END IF;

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

  IF char_length(trim(COALESCE(p_reason, ''))) < 2 THEN
    RAISE EXCEPTION 'Appointment reason must be at least 2 characters.'
      USING ERRCODE = '22023';
  END IF;

  IF COALESCE(p_booking_source, 'reception') NOT IN (
    'reception', 'phone', 'online_followup', 'walk_in_converted', 'referral'
  ) THEN
    RAISE EXCEPTION 'Invalid booking source.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('apt:patient:' || p_patient_id::text));
  IF p_provider_employee_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('apt:provider:' || p_provider_employee_id::text));
  END IF;
  IF p_room_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('apt:room:' || p_room_id::text));
  ELSIF v_dept.room_reservation_mode IN ('auto_assign', 'required') THEN
    PERFORM pg_advisory_xact_lock(hashtext('apt:dept_room:' || p_department_id::text));
  END IF;

  SELECT * INTO v_eval
  FROM public.evaluate_booking_constraints(
    p_branch_id,
    p_department_id,
    p_scheduled_date,
    p_scheduled_start_time,
    p_duration_minutes,
    p_patient_id,
    p_provider_employee_id,
    p_room_id,
    NULL,
    COALESCE(p_override_unconfigured_schedule, false)
  );

  IF NOT COALESCE(v_eval.is_available, false) THEN
    RAISE EXCEPTION '%', COALESCE(v_eval.blocker_reason, 'Selected appointment slot is unavailable.')
      USING ERRCODE = CASE
        WHEN v_eval.blocker_code IN ('INVALID_DURATION', 'PAST_DATE', 'DEPARTMENT_INVALID', 'OVERNIGHT_SLOT_UNSUPPORTED') THEN '22023'
        ELSE 'P0001'
      END;
  END IF;

  v_override_used := COALESCE(array_length(v_eval.overridden_scopes, 1), 0) > 0;

  v_seq := public.next_branch_daily_counter('appointment', v_branch.id, p_scheduled_date);
  v_apt_number := 'APT-' || to_char(p_scheduled_date, 'YYYYMMDD') || '-' || lpad(v_seq::text, 5, '0') || '-' || v_branch.code;

  INSERT INTO public.appointments (
    appointment_number, patient_id, branch_id, branch_registration_id, department_id,
    provider_employee_id, room_id, scheduled_date, scheduled_start_time, duration_minutes,
    branch_timezone, scheduled_start_at, scheduled_end_at, effective_end_at,
    appointment_status, booking_source, reason, notes, created_by_employee_id, created_by_user_id
  )
  VALUES (
    v_apt_number, p_patient_id, v_branch.id, v_reg.id, v_dept.id,
    p_provider_employee_id, v_eval.resolved_room_id, p_scheduled_date, p_scheduled_start_time, p_duration_minutes,
    v_eval.branch_timezone, v_eval.start_at, v_eval.end_at, v_eval.effective_end_at,
    'scheduled', COALESCE(p_booking_source, 'reception'), trim(p_reason),
    NULLIF(trim(COALESCE(p_notes, '')), ''), v_emp_id, v_actor_id
  )
  RETURNING * INTO v_created;

  INSERT INTO public.appointment_resource_reservations (
    appointment_id, branch_id, resource_type, resource_id, reserved_start_at, reserved_end_at, reservation_status
  )
  VALUES (
    v_created.id, v_created.branch_id, 'patient', v_created.patient_id, v_created.scheduled_start_at, v_created.scheduled_end_at, 'active'
  );

  IF v_created.provider_employee_id IS NOT NULL THEN
    INSERT INTO public.appointment_resource_reservations (
      appointment_id, branch_id, resource_type, resource_id, reserved_start_at, reserved_end_at, reservation_status
    )
    VALUES (
      v_created.id, v_created.branch_id, 'clinician', v_created.provider_employee_id, v_created.scheduled_start_at, v_created.effective_end_at, 'active'
    );
  END IF;

  IF v_created.room_id IS NOT NULL THEN
    INSERT INTO public.appointment_resource_reservations (
      appointment_id, branch_id, resource_type, resource_id, reserved_start_at, reserved_end_at, reservation_status
    )
    VALUES (
      v_created.id, v_created.branch_id, 'room', v_created.room_id, v_created.scheduled_start_at, v_created.effective_end_at, 'active'
    );
  END IF;

  INSERT INTO public.appointment_status_history (
    appointment_id, branch_id, previous_status, new_status, new_start_at, reason, notes, changed_by_employee_id, changed_by_user_id
  )
  VALUES (
    v_created.id,
    v_branch.id,
    NULL,
    'scheduled',
    v_created.scheduled_start_at,
    trim(p_reason),
    CASE
      WHEN v_override_used THEN
        COALESCE(v_created.notes || ' | ', '') ||
        'Admin Override (' || array_to_string(v_eval.overridden_scopes, ',') || '): ' || trim(p_override_reason)
      ELSE v_created.notes
    END,
    v_emp_id,
    v_actor_id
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
      'room_id', v_created.room_id,
      'scheduled_date', v_created.scheduled_date,
      'scheduled_start_at', v_created.scheduled_start_at,
      'effective_end_at', v_created.effective_end_at,
      'appointment_status', v_created.appointment_status
    ),
    jsonb_build_object(
      'source', 'rpc.create_appointment',
      'employee_id', v_emp_id,
      'override_used', v_override_used,
      'overridden_scopes', v_eval.overridden_scopes,
      'override_reason', CASE WHEN v_override_used THEN trim(p_override_reason) ELSE NULL END
    )
  );

  IF v_override_used THEN
    INSERT INTO public.audit_events (
      actor_user_id, action, entity_type, entity_id, branch_id, new_value, context
    )
    VALUES (
      v_override_actor_id,
      'appointment.unconfigured_schedule_overridden',
      'appointment',
      v_created.id::text,
      v_branch.id,
      jsonb_build_object(
        'appointment_number', v_created.appointment_number,
        'overridden_scopes', v_eval.overridden_scopes,
        'override_reason', trim(p_override_reason)
      ),
      jsonb_build_object('source', 'rpc.create_appointment', 'employee_id', v_emp_id)
    );
  END IF;

  RETURN v_created;
END;
$$;

DROP FUNCTION IF EXISTS public.reschedule_appointment(
  uuid, date, time, integer, uuid, uuid, text, text, uuid, boolean
);

CREATE OR REPLACE FUNCTION public.reschedule_appointment(
  p_appointment_id uuid,
  p_new_date date,
  p_new_start_time time,
  p_duration_minutes integer DEFAULT NULL,
  p_new_department_id uuid DEFAULT NULL,
  p_new_provider_employee_id uuid DEFAULT NULL,
  p_reason text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_new_room_id uuid DEFAULT NULL,
  p_clear_room boolean DEFAULT false,
  p_override_unconfigured_schedule boolean DEFAULT false,
  p_override_reason text DEFAULT NULL
)
RETURNS public.appointments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_apt public.appointments;
  v_actor_id uuid;
  v_override_actor_id uuid;
  v_emp_id uuid;
  v_dept_id uuid;
  v_provider_id uuid;
  v_room_id uuid;
  v_duration integer;
  v_eval record;
  v_dept public.departments;
  v_updated public.appointments;
  v_override_used boolean := false;
BEGIN
  SELECT * INTO v_apt FROM public.appointments WHERE id = p_appointment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Appointment not found.' USING ERRCODE = 'P0002';
  END IF;

  v_actor_id := public.require_permission_actor('appointments.reschedule', v_apt.branch_id);
  SELECT id INTO v_emp_id FROM public.employees WHERE user_id = v_actor_id;

  IF COALESCE(p_override_unconfigured_schedule, false) THEN
    v_override_actor_id := public.require_permission_actor('scheduling.override_unconfigured_booking', v_apt.branch_id);
    IF char_length(trim(COALESCE(p_override_reason, ''))) < 5 THEN
      RAISE EXCEPTION 'An administrative override reason (at least 5 characters) is required when rescheduling with unconfigured schedules.'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  IF v_apt.appointment_status IN ('checked_in', 'completed', 'cancelled') THEN
    RAISE EXCEPTION 'Appointments with status % cannot be rescheduled.', v_apt.appointment_status
      USING ERRCODE = 'P0001';
  END IF;

  IF char_length(trim(COALESCE(p_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'A rescheduling reason (at least 3 characters) is required.'
      USING ERRCODE = '22023';
  END IF;

  v_dept_id := COALESCE(p_new_department_id, v_apt.department_id);
  v_provider_id := COALESCE(p_new_provider_employee_id, v_apt.provider_employee_id);
  v_duration := COALESCE(p_duration_minutes, v_apt.duration_minutes);
  v_room_id := CASE
    WHEN COALESCE(p_clear_room, false) THEN NULL
    WHEN p_new_room_id IS NOT NULL THEN p_new_room_id
    WHEN p_new_department_id IS NOT NULL AND p_new_department_id <> v_apt.department_id THEN NULL
    ELSE v_apt.room_id
  END;

  SELECT * INTO v_dept FROM public.departments WHERE id = v_dept_id AND branch_id = v_apt.branch_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target department is invalid for this branch.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('apt:patient:' || v_apt.patient_id::text));
  IF v_provider_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('apt:provider:' || v_provider_id::text));
  END IF;
  IF v_room_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('apt:room:' || v_room_id::text));
  ELSIF v_dept.room_reservation_mode IN ('auto_assign', 'required') THEN
    PERFORM pg_advisory_xact_lock(hashtext('apt:dept_room:' || v_dept_id::text));
  END IF;

  SELECT * INTO v_eval
  FROM public.evaluate_booking_constraints(
    v_apt.branch_id,
    v_dept_id,
    p_new_date,
    p_new_start_time,
    v_duration,
    v_apt.patient_id,
    v_provider_id,
    v_room_id,
    v_apt.id,
    COALESCE(p_override_unconfigured_schedule, false)
  );

  IF NOT COALESCE(v_eval.is_available, false) THEN
    RAISE EXCEPTION '%', COALESCE(v_eval.blocker_reason, 'Selected reschedule slot is unavailable.')
      USING ERRCODE = CASE
        WHEN v_eval.blocker_code IN ('INVALID_DURATION', 'PAST_DATE', 'DEPARTMENT_INVALID', 'OVERNIGHT_SLOT_UNSUPPORTED') THEN '22023'
        ELSE 'P0001'
      END;
  END IF;

  v_override_used := COALESCE(array_length(v_eval.overridden_scopes, 1), 0) > 0;

  DELETE FROM public.appointment_resource_reservations
  WHERE appointment_id = v_apt.id;

  UPDATE public.appointments
  SET
    department_id = v_dept_id,
    provider_employee_id = v_provider_id,
    room_id = v_eval.resolved_room_id,
    scheduled_date = p_new_date,
    scheduled_start_time = p_new_start_time,
    duration_minutes = v_duration,
    branch_timezone = v_eval.branch_timezone,
    scheduled_start_at = v_eval.start_at,
    scheduled_end_at = v_eval.end_at,
    effective_end_at = v_eval.effective_end_at,
    appointment_status = 'rescheduled',
    reschedule_count = v_apt.reschedule_count + 1,
    notes = COALESCE(NULLIF(trim(COALESCE(p_notes, '')), ''), notes)
  WHERE id = v_apt.id
  RETURNING * INTO v_updated;

  INSERT INTO public.appointment_resource_reservations (
    appointment_id, branch_id, resource_type, resource_id, reserved_start_at, reserved_end_at, reservation_status
  )
  VALUES (
    v_updated.id, v_updated.branch_id, 'patient', v_updated.patient_id, v_updated.scheduled_start_at, v_updated.scheduled_end_at, 'active'
  );

  IF v_updated.provider_employee_id IS NOT NULL THEN
    INSERT INTO public.appointment_resource_reservations (
      appointment_id, branch_id, resource_type, resource_id, reserved_start_at, reserved_end_at, reservation_status
    )
    VALUES (
      v_updated.id, v_updated.branch_id, 'clinician', v_updated.provider_employee_id, v_updated.scheduled_start_at, v_updated.effective_end_at, 'active'
    );
  END IF;

  IF v_updated.room_id IS NOT NULL THEN
    INSERT INTO public.appointment_resource_reservations (
      appointment_id, branch_id, resource_type, resource_id, reserved_start_at, reserved_end_at, reservation_status
    )
    VALUES (
      v_updated.id, v_updated.branch_id, 'room', v_updated.room_id, v_updated.scheduled_start_at, v_updated.effective_end_at, 'active'
    );
  END IF;

  INSERT INTO public.appointment_status_history (
    appointment_id, branch_id, previous_status, new_status, previous_start_at, new_start_at,
    reason, notes, changed_by_employee_id, changed_by_user_id
  )
  VALUES (
    v_updated.id, v_updated.branch_id, v_apt.appointment_status, 'rescheduled',
    v_apt.scheduled_start_at, v_updated.scheduled_start_at,
    trim(p_reason),
    CASE
      WHEN v_override_used THEN
        COALESCE(NULLIF(trim(COALESCE(p_notes, '')), '') || ' | ', '') ||
        'Admin Override (' || array_to_string(v_eval.overridden_scopes, ',') || '): ' || trim(p_override_reason)
      ELSE NULLIF(trim(COALESCE(p_notes, '')), '')
    END,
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
      'scheduled_start_at', v_apt.scheduled_start_at,
      'room_id', v_apt.room_id
    ),
    jsonb_build_object(
      'appointment_status', 'rescheduled',
      'scheduled_start_at', v_updated.scheduled_start_at,
      'effective_end_at', v_updated.effective_end_at,
      'room_id', v_updated.room_id,
      'reschedule_count', v_updated.reschedule_count
    ),
    jsonb_build_object(
      'source', 'rpc.reschedule_appointment',
      'employee_id', v_emp_id,
      'reason', trim(p_reason),
      'override_used', v_override_used,
      'overridden_scopes', v_eval.overridden_scopes
    )
  );

  IF v_override_used THEN
    INSERT INTO public.audit_events (
      actor_user_id, action, entity_type, entity_id, branch_id, new_value, context
    )
    VALUES (
      v_override_actor_id,
      'appointment.unconfigured_schedule_overridden',
      'appointment',
      v_updated.id::text,
      v_updated.branch_id,
      jsonb_build_object(
        'appointment_number', v_updated.appointment_number,
        'overridden_scopes', v_eval.overridden_scopes,
        'override_reason', trim(p_override_reason)
      ),
      jsonb_build_object('source', 'rpc.reschedule_appointment', 'employee_id', v_emp_id)
    );
  END IF;

  RETURN v_updated;
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. Organization & Branch Real Contact Editing RPCs
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.update_organization(
  p_organization_id uuid,
  p_name text DEFAULT NULL,
  p_legal_name text DEFAULT NULL,
  p_phone text DEFAULT NULL,
  p_email text DEFAULT NULL,
  p_address_line text DEFAULT NULL,
  p_timezone text DEFAULT NULL
)
RETURNS public.organizations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_existing public.organizations;
  v_updated public.organizations;
  v_new_name text;
  v_new_legal text;
  v_new_phone text;
  v_new_email text;
  v_new_address text;
  v_new_tz text;
BEGIN
  v_actor_id := public.require_permission_actor('organization.manage', NULL);

  SELECT * INTO v_existing
  FROM public.organizations
  WHERE id = p_organization_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Organization not found.' USING ERRCODE = 'P0002';
  END IF;

  v_new_name := COALESCE(NULLIF(trim(COALESCE(p_name, '')), ''), v_existing.name);
  IF char_length(v_new_name) < 2 THEN
    RAISE EXCEPTION 'Organization name must be at least 2 characters.' USING ERRCODE = '22023';
  END IF;

  v_new_legal := CASE
    WHEN p_legal_name IS NULL THEN v_existing.legal_name
    ELSE NULLIF(trim(p_legal_name), '')
  END;
  v_new_phone := CASE
    WHEN p_phone IS NULL THEN v_existing.phone
    ELSE NULLIF(trim(p_phone), '')
  END;
  v_new_email := CASE
    WHEN p_email IS NULL THEN v_existing.email
    ELSE NULLIF(trim(p_email), '')
  END;
  v_new_address := CASE
    WHEN p_address_line IS NULL THEN v_existing.address_line
    ELSE NULLIF(trim(p_address_line), '')
  END;
  v_new_tz := COALESCE(NULLIF(trim(COALESCE(p_timezone, '')), ''), v_existing.timezone);

  IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = v_new_tz) THEN
    RAISE EXCEPTION 'Invalid IANA timezone identifier: %.', v_new_tz USING ERRCODE = '22023';
  END IF;

  UPDATE public.organizations
  SET
    name = v_new_name,
    legal_name = v_new_legal,
    phone = v_new_phone,
    email = v_new_email,
    address_line = v_new_address,
    timezone = v_new_tz,
    metadata = jsonb_set(
      COALESCE(v_existing.metadata, '{}'::jsonb) - 'placeholder_contact',
      '{unconfigured_contact}',
      to_jsonb(v_new_address IS NULL AND v_new_phone IS NULL AND v_new_email IS NULL)
    )
  WHERE id = p_organization_id
  RETURNING * INTO v_updated;

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, previous_value, new_value, context
  )
  VALUES (
    v_actor_id,
    'organization.updated',
    'organization',
    v_updated.id::text,
    jsonb_build_object(
      'name', v_existing.name,
      'legal_name', v_existing.legal_name,
      'phone', v_existing.phone,
      'email', v_existing.email,
      'address_line', v_existing.address_line,
      'timezone', v_existing.timezone
    ),
    jsonb_build_object(
      'name', v_updated.name,
      'legal_name', v_updated.legal_name,
      'phone', v_updated.phone,
      'email', v_updated.email,
      'address_line', v_updated.address_line,
      'timezone', v_updated.timezone
    ),
    jsonb_build_object('source', 'rpc.update_organization')
  );

  RETURN v_updated;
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
  v_new_city text;
  v_new_region text;
  v_new_address text;
  v_new_phone text;
  v_new_email text;
BEGIN
  v_actor_id := public.require_permission_actor('branches.manage', p_branch_id);

  SELECT * INTO v_existing
  FROM public.branches
  WHERE id = p_branch_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Branch not found.' USING ERRCODE = 'P0002';
  END IF;

  v_new_city := CASE WHEN p_city IS NULL THEN v_existing.city ELSE NULLIF(trim(p_city), '') END;
  v_new_region := CASE WHEN p_region IS NULL THEN v_existing.region ELSE NULLIF(trim(p_region), '') END;
  v_new_address := CASE WHEN p_address_line IS NULL THEN v_existing.address_line ELSE NULLIF(trim(p_address_line), '') END;
  v_new_phone := CASE WHEN p_phone IS NULL THEN v_existing.phone ELSE NULLIF(trim(p_phone), '') END;
  v_new_email := CASE WHEN p_email IS NULL THEN v_existing.email ELSE NULLIF(trim(p_email), '') END;

  UPDATE public.branches
  SET
    name = COALESCE(NULLIF(trim(COALESCE(p_name, '')), ''), v_existing.name),
    city = v_new_city,
    region = v_new_region,
    address_line = v_new_address,
    phone = v_new_phone,
    email = v_new_email,
    timezone = COALESCE(NULLIF(trim(COALESCE(p_timezone, '')), ''), v_existing.timezone),
    is_active = COALESCE(p_is_active, v_existing.is_active),
    is_placeholder_contact = (v_new_address IS NULL AND v_new_phone IS NULL AND v_new_email IS NULL)
  WHERE id = p_branch_id
  RETURNING * INTO v_updated;

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, previous_value, new_value, context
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
      'city', v_existing.city,
      'address_line', v_existing.address_line,
      'phone', v_existing.phone,
      'email', v_existing.email
    ),
    jsonb_build_object(
      'name', v_updated.name,
      'is_active', v_updated.is_active,
      'city', v_updated.city,
      'address_line', v_updated.address_line,
      'phone', v_updated.phone,
      'email', v_updated.email
    ),
    jsonb_build_object('source', 'rpc.update_branch')
  );

  RETURN v_updated;
END;
$$;

-- ----------------------------------------------------------------------------
-- 8. Function Execute Grants
-- ----------------------------------------------------------------------------

REVOKE ALL ON FUNCTION public.is_room_slot_available(uuid, uuid, uuid, date, time, time, timestamptz, timestamptz, timestamptz, uuid, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.evaluate_booking_constraints(uuid, uuid, date, time, integer, uuid, uuid, uuid, uuid, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_scheduling_configuration_status(uuid, uuid, uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_appointment(uuid, uuid, uuid, date, time, integer, uuid, text, text, text, uuid, boolean, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reschedule_appointment(uuid, date, time, integer, uuid, uuid, text, text, uuid, boolean, boolean, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_organization(uuid, text, text, text, text, text, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.evaluate_booking_constraints(uuid, uuid, date, time, integer, uuid, uuid, uuid, uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_scheduling_configuration_status(uuid, uuid, uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_appointment(uuid, uuid, uuid, date, time, integer, uuid, text, text, text, uuid, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reschedule_appointment(uuid, date, time, integer, uuid, uuid, text, text, uuid, boolean, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_organization(uuid, text, text, text, text, text, text) TO authenticated;
