-- ============================================================================
-- Phase 3 (Step 8): Department Configuration, Branch/Department/Employee
-- Working Schedules, Clinician Availability, Room Schedules, Calendar
-- Exceptions & Cross-Branch Resource Reservation Engine
-- Portable standard PostgreSQL (Supabase + PostgreSQL 17)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ----------------------------------------------------------------------------
-- 1. Extend Branches, Departments, Rooms & Appointments (Non-Destructive)
-- ----------------------------------------------------------------------------

ALTER TABLE public.branches
  ADD COLUMN IF NOT EXISTS require_explicit_schedule boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS default_slot_interval_minutes integer NOT NULL DEFAULT 30;

ALTER TABLE public.branches
  DROP CONSTRAINT IF EXISTS chk_branches_slot_interval;

ALTER TABLE public.branches
  ADD CONSTRAINT chk_branches_slot_interval
  CHECK (default_slot_interval_minutes BETWEEN 5 AND 120);

CREATE OR REPLACE FUNCTION public.validate_branch_iana_timezone()
RETURNS trigger
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.timezone IS NULL OR trim(NEW.timezone) = '' THEN
    NEW.timezone := 'Africa/Addis_Ababa';
  ELSE
    NEW.timezone := trim(NEW.timezone);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_timezone_names
    WHERE name = NEW.timezone
  ) THEN
    RAISE EXCEPTION 'Invalid IANA timezone identifier (%). Select a valid timezone name.', NEW.timezone
      USING ERRCODE = '22023';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_branch_iana_timezone ON public.branches;
CREATE TRIGGER trg_validate_branch_iana_timezone
  BEFORE INSERT OR UPDATE OF timezone ON public.branches
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_branch_iana_timezone();

ALTER TABLE public.departments
  ADD COLUMN IF NOT EXISTS require_explicit_schedule boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS room_reservation_mode text NOT NULL DEFAULT 'optional',
  ADD COLUMN IF NOT EXISTS default_slot_interval_minutes integer NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS default_appointment_duration_minutes integer NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS buffer_minutes integer NOT NULL DEFAULT 0;

ALTER TABLE public.departments
  DROP CONSTRAINT IF EXISTS chk_departments_room_reservation_mode;
ALTER TABLE public.departments
  ADD CONSTRAINT chk_departments_room_reservation_mode
  CHECK (room_reservation_mode IN ('optional', 'auto_assign', 'required'));

ALTER TABLE public.departments
  DROP CONSTRAINT IF EXISTS chk_departments_slot_interval;
ALTER TABLE public.departments
  ADD CONSTRAINT chk_departments_slot_interval
  CHECK (default_slot_interval_minutes BETWEEN 5 AND 120);

ALTER TABLE public.departments
  DROP CONSTRAINT IF EXISTS chk_departments_default_duration;
ALTER TABLE public.departments
  ADD CONSTRAINT chk_departments_default_duration
  CHECK (default_appointment_duration_minutes BETWEEN 5 AND 480);

ALTER TABLE public.departments
  DROP CONSTRAINT IF EXISTS chk_departments_buffer_minutes;
ALTER TABLE public.departments
  ADD CONSTRAINT chk_departments_buffer_minutes
  CHECK (buffer_minutes BETWEEN 0 AND 120);

ALTER TABLE public.rooms
  ADD COLUMN IF NOT EXISTS require_explicit_schedule boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_reservable boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS availability_notes text;

ALTER TABLE public.appointments
  ADD COLUMN IF NOT EXISTS room_id uuid,
  ADD COLUMN IF NOT EXISTS effective_end_at timestamptz;

UPDATE public.appointments
SET effective_end_at = scheduled_end_at
WHERE effective_end_at IS NULL;

CREATE OR REPLACE FUNCTION public.sync_appointment_effective_end()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.effective_end_at IS NULL OR NEW.effective_end_at < NEW.scheduled_end_at THEN
    NEW.effective_end_at := NEW.scheduled_end_at;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_appointments_sync_effective_end ON public.appointments;
CREATE TRIGGER trg_appointments_sync_effective_end
  BEFORE INSERT OR UPDATE OF scheduled_end_at, effective_end_at ON public.appointments
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_appointment_effective_end();

ALTER TABLE public.appointments
  DROP CONSTRAINT IF EXISTS fk_appointments_room_same_branch_dept;
ALTER TABLE public.appointments
  ADD CONSTRAINT fk_appointments_room_same_branch_dept
  FOREIGN KEY (room_id, branch_id, department_id)
  REFERENCES public.rooms(id, branch_id, department_id)
  ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_appointments_room_window
  ON public.appointments (room_id, scheduled_start_at, scheduled_end_at)
  WHERE room_id IS NOT NULL
    AND appointment_status IN ('scheduled', 'confirmed', 'rescheduled', 'checked_in');

-- Configurable scheduling defaults (zero hardcoded clinic opening hours)
INSERT INTO public.system_settings (key, value, description, is_public)
VALUES
  (
    'scheduling.default_slot_interval_minutes',
    '30'::jsonb,
    'Default interval in minutes for generated appointment slot grids when not overridden at department/clinician level',
    true
  ),
  (
    'scheduling.default_duration_minutes',
    '30'::jsonb,
    'Default appointment duration in minutes',
    true
  ),
  (
    'scheduling.default_buffer_minutes',
    '0'::jsonb,
    'Default turnaround buffer in minutes between sequential appointments',
    true
  ),
  (
    'scheduling.default_room_reservation_mode',
    '"optional"'::jsonb,
    'Default room reservation mode for new departments (optional, auto_assign, required)',
    true
  ),
  (
    'scheduling.require_explicit_schedule_globally',
    'false'::jsonb,
    'Optional global override requiring configured working hours across branches/departments/clinicians before booking',
    false
  )
ON CONFLICT (key) DO UPDATE
  SET value = EXCLUDED.value,
      description = EXCLUDED.description,
      is_public = EXCLUDED.is_public;

-- ----------------------------------------------------------------------------
-- 2. Recurring Working Schedule Tables (Branch, Department, Employee,
--    Clinician Appointment Profiles/Hours, Room)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.branch_working_hours (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL
    REFERENCES public.branches(id) ON DELETE RESTRICT,
  day_of_week smallint NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  period_type text NOT NULL DEFAULT 'working'
    CHECK (period_type IN ('working', 'break')),
  is_closed_day boolean NOT NULL DEFAULT false,
  start_time time,
  end_time time,
  effective_from date NOT NULL DEFAULT CURRENT_DATE,
  effective_to date,
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_by_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  created_by_user_id uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_branch_wh_effective_dates
    CHECK (effective_to IS NULL OR effective_to >= effective_from),
  CONSTRAINT chk_branch_wh_times_valid
    CHECK (
      (is_closed_day = true AND period_type = 'working' AND start_time IS NULL AND end_time IS NULL)
      OR (is_closed_day = false AND start_time IS NOT NULL AND end_time IS NOT NULL AND end_time > start_time)
    )
);

CREATE INDEX IF NOT EXISTS idx_branch_wh_lookup
  ON public.branch_working_hours (branch_id, day_of_week, is_active, effective_from, effective_to);

DROP TRIGGER IF EXISTS trg_branch_working_hours_updated_at ON public.branch_working_hours;
CREATE TRIGGER trg_branch_working_hours_updated_at
  BEFORE UPDATE ON public.branch_working_hours
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.department_working_hours (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL
    REFERENCES public.branches(id) ON DELETE RESTRICT,
  department_id uuid NOT NULL,
  day_of_week smallint NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  period_type text NOT NULL DEFAULT 'working'
    CHECK (period_type IN ('working', 'break')),
  is_closed_day boolean NOT NULL DEFAULT false,
  start_time time,
  end_time time,
  effective_from date NOT NULL DEFAULT CURRENT_DATE,
  effective_to date,
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_by_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  created_by_user_id uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_dept_wh_same_branch
    FOREIGN KEY (department_id, branch_id)
    REFERENCES public.departments(id, branch_id)
    ON DELETE RESTRICT,
  CONSTRAINT chk_dept_wh_effective_dates
    CHECK (effective_to IS NULL OR effective_to >= effective_from),
  CONSTRAINT chk_dept_wh_times_valid
    CHECK (
      (is_closed_day = true AND period_type = 'working' AND start_time IS NULL AND end_time IS NULL)
      OR (is_closed_day = false AND start_time IS NOT NULL AND end_time IS NOT NULL AND end_time > start_time)
    )
);

CREATE INDEX IF NOT EXISTS idx_dept_wh_lookup
  ON public.department_working_hours (branch_id, department_id, day_of_week, is_active, effective_from, effective_to);

DROP TRIGGER IF EXISTS trg_department_working_hours_updated_at ON public.department_working_hours;
CREATE TRIGGER trg_department_working_hours_updated_at
  BEFORE UPDATE ON public.department_working_hours
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.employee_working_hours (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL
    REFERENCES public.employees(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL
    REFERENCES public.branches(id) ON DELETE RESTRICT,
  department_id uuid,
  day_of_week smallint NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  period_type text NOT NULL DEFAULT 'working'
    CHECK (period_type IN ('working', 'break')),
  is_closed_day boolean NOT NULL DEFAULT false,
  start_time time,
  end_time time,
  shift_label text,
  effective_from date NOT NULL DEFAULT CURRENT_DATE,
  effective_to date,
  schedule_status text NOT NULL DEFAULT 'active'
    CHECK (schedule_status IN ('active', 'suspended')),
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_by_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  created_by_user_id uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_emp_wh_dept_same_branch
    FOREIGN KEY (department_id, branch_id)
    REFERENCES public.departments(id, branch_id)
    ON DELETE RESTRICT,
  CONSTRAINT chk_emp_wh_effective_dates
    CHECK (effective_to IS NULL OR effective_to >= effective_from),
  CONSTRAINT chk_emp_wh_times_valid
    CHECK (
      (is_closed_day = true AND period_type = 'working' AND start_time IS NULL AND end_time IS NULL)
      OR (is_closed_day = false AND start_time IS NOT NULL AND end_time IS NOT NULL AND end_time > start_time)
    )
);

CREATE INDEX IF NOT EXISTS idx_emp_wh_lookup
  ON public.employee_working_hours (employee_id, branch_id, day_of_week, is_active, effective_from, effective_to);

DROP TRIGGER IF EXISTS trg_employee_working_hours_updated_at ON public.employee_working_hours;
CREATE TRIGGER trg_employee_working_hours_updated_at
  BEFORE UPDATE ON public.employee_working_hours
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.validate_employee_working_hours_row()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.is_active THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.employee_branch_assignments eba
      JOIN public.employees e ON e.id = eba.employee_id
      WHERE eba.employee_id = NEW.employee_id
        AND eba.branch_id = NEW.branch_id
        AND eba.is_active = true
        AND e.is_active = true
    ) THEN
      RAISE EXCEPTION 'Employee must be active and assigned to the target branch before configuring working hours.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_employee_working_hours_row ON public.employee_working_hours;
CREATE TRIGGER trg_validate_employee_working_hours_row
  BEFORE INSERT OR UPDATE ON public.employee_working_hours
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_employee_working_hours_row();

CREATE TABLE IF NOT EXISTS public.clinician_availability_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL
    REFERENCES public.employees(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL
    REFERENCES public.branches(id) ON DELETE RESTRICT,
  department_id uuid NOT NULL,
  accepts_appointments boolean NOT NULL DEFAULT true,
  require_explicit_schedule boolean NOT NULL DEFAULT false,
  slot_interval_minutes integer NOT NULL DEFAULT 30
    CHECK (slot_interval_minutes BETWEEN 5 AND 120),
  default_duration_minutes integer NOT NULL DEFAULT 30
    CHECK (default_duration_minutes BETWEEN 5 AND 480),
  buffer_minutes integer NOT NULL DEFAULT 0
    CHECK (buffer_minutes BETWEEN 0 AND 120),
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_by_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  created_by_user_id uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_clinician_profile_emp_branch_dept
    UNIQUE (employee_id, branch_id, department_id),
  CONSTRAINT fk_clinician_profile_dept_same_branch
    FOREIGN KEY (department_id, branch_id)
    REFERENCES public.departments(id, branch_id)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_clinician_profiles_branch_dept
  ON public.clinician_availability_profiles (branch_id, department_id, is_active, accepts_appointments);

DROP TRIGGER IF EXISTS trg_clinician_profiles_updated_at ON public.clinician_availability_profiles;
CREATE TRIGGER trg_clinician_profiles_updated_at
  BEFORE UPDATE ON public.clinician_availability_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.validate_clinician_profile_row()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.is_active THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.employee_branch_assignments eba
      JOIN public.employees e ON e.id = eba.employee_id
      WHERE eba.employee_id = NEW.employee_id
        AND eba.branch_id = NEW.branch_id
        AND eba.is_active = true
        AND e.is_active = true
    ) THEN
      RAISE EXCEPTION 'Clinician must be active and assigned to the branch before configuring appointment availability.'
        USING ERRCODE = 'P0001';
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM public.user_roles ur
      JOIN public.roles r ON r.id = ur.role_id
      WHERE ur.employee_id = NEW.employee_id
        AND ur.is_active = true
        AND r.is_active = true
        AND (
          ur.branch_id = NEW.branch_id
          OR (ur.branch_id IS NULL AND r.role_scope = 'global')
        )
        AND (
          upper(r.code) IN ('DENTIST', 'TRIAGE_STAFF', 'TREATMENT_STAFF')
          OR r.default_department_type IN ('dental', 'triage', 'treatment', 'investigation')
        )
    ) THEN
      RAISE EXCEPTION 'Selected employee does not hold an active clinical role eligible for clinician appointment availability.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_clinician_profile_row ON public.clinician_availability_profiles;
CREATE TRIGGER trg_validate_clinician_profile_row
  BEFORE INSERT OR UPDATE ON public.clinician_availability_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_clinician_profile_row();

CREATE TABLE IF NOT EXISTS public.clinician_availability_hours (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinician_profile_id uuid NOT NULL
    REFERENCES public.clinician_availability_profiles(id) ON DELETE CASCADE,
  day_of_week smallint NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  period_type text NOT NULL DEFAULT 'working'
    CHECK (period_type IN ('working', 'break')),
  is_closed_day boolean NOT NULL DEFAULT false,
  start_time time,
  end_time time,
  effective_from date NOT NULL DEFAULT CURRENT_DATE,
  effective_to date,
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_clin_wh_effective_dates
    CHECK (effective_to IS NULL OR effective_to >= effective_from),
  CONSTRAINT chk_clin_wh_times_valid
    CHECK (
      (is_closed_day = true AND period_type = 'working' AND start_time IS NULL AND end_time IS NULL)
      OR (is_closed_day = false AND start_time IS NOT NULL AND end_time IS NOT NULL AND end_time > start_time)
    )
);

CREATE INDEX IF NOT EXISTS idx_clin_wh_lookup
  ON public.clinician_availability_hours (clinician_profile_id, day_of_week, is_active, effective_from, effective_to);

DROP TRIGGER IF EXISTS trg_clinician_availability_hours_updated_at ON public.clinician_availability_hours;
CREATE TRIGGER trg_clinician_availability_hours_updated_at
  BEFORE UPDATE ON public.clinician_availability_hours
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.room_working_hours (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL
    REFERENCES public.branches(id) ON DELETE RESTRICT,
  department_id uuid NOT NULL,
  room_id uuid NOT NULL,
  day_of_week smallint NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  period_type text NOT NULL DEFAULT 'working'
    CHECK (period_type IN ('working', 'break')),
  is_closed_day boolean NOT NULL DEFAULT false,
  start_time time,
  end_time time,
  effective_from date NOT NULL DEFAULT CURRENT_DATE,
  effective_to date,
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_by_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  created_by_user_id uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_room_wh_dept_same_branch
    FOREIGN KEY (department_id, branch_id)
    REFERENCES public.departments(id, branch_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_room_wh_room_same_branch_dept
    FOREIGN KEY (room_id, branch_id, department_id)
    REFERENCES public.rooms(id, branch_id, department_id)
    ON DELETE CASCADE,
  CONSTRAINT chk_room_wh_effective_dates
    CHECK (effective_to IS NULL OR effective_to >= effective_from),
  CONSTRAINT chk_room_wh_times_valid
    CHECK (
      (is_closed_day = true AND period_type = 'working' AND start_time IS NULL AND end_time IS NULL)
      OR (is_closed_day = false AND start_time IS NOT NULL AND end_time IS NOT NULL AND end_time > start_time)
    )
);

CREATE INDEX IF NOT EXISTS idx_room_wh_lookup
  ON public.room_working_hours (branch_id, department_id, room_id, day_of_week, is_active, effective_from, effective_to);

DROP TRIGGER IF EXISTS trg_room_working_hours_updated_at ON public.room_working_hours;
CREATE TRIGGER trg_room_working_hours_updated_at
  BEFORE UPDATE ON public.room_working_hours
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. Schedule Exceptions (Holidays, Closures, Employee Leave, Clinician Blocks,
--    Room Maintenance/Cleaning, Special Operating Hours)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.schedule_exceptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_type text NOT NULL
    CHECK (scope_type IN ('branch', 'department', 'employee', 'clinician', 'room')),
  exception_type text NOT NULL
    CHECK (
      exception_type IN (
        'holiday',
        'branch_closure',
        'department_closure',
        'special_hours',
        'employee_leave',
        'clinician_unavailable',
        'room_maintenance',
        'room_cleaning',
        'equipment_unavailable',
        'room_closure'
      )
    ),
  branch_id uuid NOT NULL
    REFERENCES public.branches(id) ON DELETE RESTRICT,
  department_id uuid,
  employee_id uuid
    REFERENCES public.employees(id) ON DELETE CASCADE,
  room_id uuid,
  is_full_day boolean NOT NULL DEFAULT false,
  start_date date NOT NULL,
  end_date date NOT NULL,
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  special_open_time time,
  special_close_time time,
  is_open_override boolean NOT NULL DEFAULT false,
  title text NOT NULL,
  public_label text NOT NULL DEFAULT 'Unavailable',
  private_reason text,
  approval_status text NOT NULL DEFAULT 'pending'
    CHECK (approval_status IN ('pending', 'approved', 'rejected', 'cancelled')),
  is_active boolean NOT NULL DEFAULT true,
  created_by_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  created_by_user_id uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_by_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  reviewed_by_user_id uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  review_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_exc_dept_same_branch
    FOREIGN KEY (department_id, branch_id)
    REFERENCES public.departments(id, branch_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_exc_room_same_branch_dept
    FOREIGN KEY (room_id, branch_id, department_id)
    REFERENCES public.rooms(id, branch_id, department_id)
    ON DELETE RESTRICT,
  CONSTRAINT chk_exc_dates_order
    CHECK (end_date >= start_date),
  CONSTRAINT chk_exc_timestamps_order
    CHECK (end_at > start_at),
  CONSTRAINT chk_exc_title_nonempty
    CHECK (char_length(trim(title)) >= 2),
  CONSTRAINT chk_exc_special_hours
    CHECK (
      (exception_type = 'special_hours' AND is_open_override = true AND special_open_time IS NOT NULL AND special_close_time IS NOT NULL AND special_close_time > special_open_time)
      OR (exception_type <> 'special_hours' AND is_open_override = false)
    )
);

CREATE INDEX IF NOT EXISTS idx_schedule_exceptions_branch_window
  ON public.schedule_exceptions (branch_id, approval_status, is_active, start_at, end_at);

CREATE INDEX IF NOT EXISTS idx_schedule_exceptions_employee_window
  ON public.schedule_exceptions (employee_id, approval_status, is_active, start_at, end_at)
  WHERE employee_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_schedule_exceptions_room_window
  ON public.schedule_exceptions (room_id, approval_status, is_active, start_at, end_at)
  WHERE room_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_schedule_exceptions_updated_at ON public.schedule_exceptions;
CREATE TRIGGER trg_schedule_exceptions_updated_at
  BEFORE UPDATE ON public.schedule_exceptions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.validate_schedule_exception_row()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.scope_type = 'branch' THEN
    IF NEW.department_id IS NOT NULL OR NEW.employee_id IS NOT NULL OR NEW.room_id IS NOT NULL THEN
      RAISE EXCEPTION 'Branch-scope exceptions cannot target a specific department, employee, or room.'
        USING ERRCODE = '22023';
    END IF;
  ELSIF NEW.scope_type = 'department' THEN
    IF NEW.department_id IS NULL OR NEW.employee_id IS NOT NULL OR NEW.room_id IS NOT NULL THEN
      RAISE EXCEPTION 'Department-scope exceptions must reference a department in the branch.'
        USING ERRCODE = '22023';
    END IF;
  ELSIF NEW.scope_type IN ('employee', 'clinician') THEN
    IF NEW.employee_id IS NULL OR NEW.room_id IS NOT NULL THEN
      RAISE EXCEPTION 'Employee or clinician exceptions must reference an employee and no room.'
        USING ERRCODE = '22023';
    END IF;
  ELSIF NEW.scope_type = 'room' THEN
    IF NEW.room_id IS NULL OR NEW.department_id IS NULL OR NEW.employee_id IS NOT NULL THEN
      RAISE EXCEPTION 'Room exceptions must reference both department and room cleanly.'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_schedule_exception_row ON public.schedule_exceptions;
CREATE TRIGGER trg_validate_schedule_exception_row
  BEFORE INSERT OR UPDATE ON public.schedule_exceptions
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_schedule_exception_row();

-- ----------------------------------------------------------------------------
-- 4. Concurrency-Safe Cross-Branch Resource Reservations (GIST Exclusion)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.appointment_resource_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id uuid NOT NULL
    REFERENCES public.appointments(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL
    REFERENCES public.branches(id) ON DELETE RESTRICT,
  resource_type text NOT NULL
    CHECK (resource_type IN ('patient', 'clinician', 'room')),
  resource_id uuid NOT NULL,
  reserved_start_at timestamptz NOT NULL,
  reserved_end_at timestamptz NOT NULL,
  reserved_range tstzrange GENERATED ALWAYS AS (tstzrange(reserved_start_at, reserved_end_at, '[)')) STORED,
  reservation_status text NOT NULL DEFAULT 'active'
    CHECK (reservation_status IN ('active', 'released', 'completed')),
  released_at timestamptz,
  released_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_arr_time_order
    CHECK (reserved_end_at > reserved_start_at),
  CONSTRAINT uq_arr_appointment_resource
    UNIQUE (appointment_id, resource_type, resource_id)
);

-- Mathematical cross-branch exclusion lock on active patient, clinician, and room slots
ALTER TABLE public.appointment_resource_reservations
  DROP CONSTRAINT IF EXISTS excl_active_resource_reservation;
ALTER TABLE public.appointment_resource_reservations
  ADD CONSTRAINT excl_active_resource_reservation
  EXCLUDE USING gist (
    resource_type WITH =,
    resource_id WITH =,
    reserved_range WITH &&
  )
  WHERE (reservation_status = 'active');

CREATE INDEX IF NOT EXISTS idx_arr_branch_window
  ON public.appointment_resource_reservations (branch_id, resource_type, reservation_status, reserved_start_at);

DROP TRIGGER IF EXISTS trg_arr_updated_at ON public.appointment_resource_reservations;
CREATE TRIGGER trg_arr_updated_at
  BEFORE UPDATE ON public.appointment_resource_reservations
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Idempotent backfill of existing Step 6 appointments into reservation ledger
INSERT INTO public.appointment_resource_reservations (
  appointment_id,
  branch_id,
  resource_type,
  resource_id,
  reserved_start_at,
  reserved_end_at,
  reservation_status,
  released_at,
  released_reason
)
SELECT
  a.id,
  a.branch_id,
  'patient',
  a.patient_id,
  a.scheduled_start_at,
  a.scheduled_end_at,
  CASE
    WHEN a.appointment_status IN ('scheduled', 'confirmed', 'rescheduled', 'checked_in') THEN 'active'
    WHEN a.appointment_status = 'completed' THEN 'completed'
    ELSE 'released'
  END,
  CASE WHEN a.appointment_status IN ('cancelled', 'no_show') THEN COALESCE(a.cancelled_at, a.no_show_at, now()) ELSE NULL END,
  CASE WHEN a.appointment_status IN ('cancelled', 'no_show') THEN a.appointment_status ELSE NULL END
FROM public.appointments a
WHERE NOT EXISTS (
  SELECT 1
  FROM public.appointment_resource_reservations r
  WHERE r.appointment_id = a.id
    AND r.resource_type = 'patient'
    AND r.resource_id = a.patient_id
);

INSERT INTO public.appointment_resource_reservations (
  appointment_id,
  branch_id,
  resource_type,
  resource_id,
  reserved_start_at,
  reserved_end_at,
  reservation_status,
  released_at,
  released_reason
)
SELECT
  a.id,
  a.branch_id,
  'clinician',
  a.provider_employee_id,
  a.scheduled_start_at,
  COALESCE(a.effective_end_at, a.scheduled_end_at),
  CASE
    WHEN a.appointment_status IN ('scheduled', 'confirmed', 'rescheduled', 'checked_in') THEN 'active'
    WHEN a.appointment_status = 'completed' THEN 'completed'
    ELSE 'released'
  END,
  CASE WHEN a.appointment_status IN ('cancelled', 'no_show') THEN COALESCE(a.cancelled_at, a.no_show_at, now()) ELSE NULL END,
  CASE WHEN a.appointment_status IN ('cancelled', 'no_show') THEN a.appointment_status ELSE NULL END
FROM public.appointments a
WHERE a.provider_employee_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM public.appointment_resource_reservations r
    WHERE r.appointment_id = a.id
      AND r.resource_type = 'clinician'
      AND r.resource_id = a.provider_employee_id
  );

-- ----------------------------------------------------------------------------
-- 5. Step 8 Granular Permissions, Role Assignments & Strict RLS Policies
-- ----------------------------------------------------------------------------

INSERT INTO public.permissions (code, module, name, description, is_active)
VALUES
  ('scheduling.view', 'scheduling', 'View schedules and availability', 'View branch, department, employee, clinician, room schedules, sanitized exceptions, and available appointment slots.', true),
  ('scheduling.manage_branch', 'scheduling', 'Manage branch working hours', 'Configure branch recurring working hours, breaks, slot defaults, and strict schedule settings.', true),
  ('scheduling.manage_department', 'scheduling', 'Manage department schedules', 'Configure department operating sessions, breaks, room reservation mode, slot interval, and buffers.', true),
  ('scheduling.manage_employee', 'scheduling', 'Manage employee schedules', 'Configure branch employee working shifts and breaks.', true),
  ('scheduling.manage_clinician', 'scheduling', 'Manage clinician availability', 'Configure clinician appointment profiles, consultation sessions, slot duration, and buffers.', true),
  ('scheduling.manage_room', 'scheduling', 'Manage room schedules', 'Configure room operating hours, reservability, and operational availability status.', true),
  ('scheduling.manage_exceptions', 'scheduling', 'Manage schedule exceptions', 'Create holidays, closures, employee leave entries, clinician blocks, special hours, and room maintenance blocks.', true),
  ('scheduling.approve_exceptions', 'scheduling', 'Approve schedule exceptions', 'Approve or reject pending calendar exceptions and leave periods within authorized branches.', true)
ON CONFLICT ((lower(code))) DO UPDATE
  SET module = EXCLUDED.module,
      name = EXCLUDED.name,
      description = EXCLUDED.description;

WITH matrix(role_code, perm_code) AS (
  VALUES
    -- Central Super Administrator (All Step 8 permissions)
    ('CENTRAL_SUPER_ADMIN', 'scheduling.view'),
    ('CENTRAL_SUPER_ADMIN', 'scheduling.manage_branch'),
    ('CENTRAL_SUPER_ADMIN', 'scheduling.manage_department'),
    ('CENTRAL_SUPER_ADMIN', 'scheduling.manage_employee'),
    ('CENTRAL_SUPER_ADMIN', 'scheduling.manage_clinician'),
    ('CENTRAL_SUPER_ADMIN', 'scheduling.manage_room'),
    ('CENTRAL_SUPER_ADMIN', 'scheduling.manage_exceptions'),
    ('CENTRAL_SUPER_ADMIN', 'scheduling.approve_exceptions'),

    -- Branch Manager (All Step 8 permissions scoped to assigned active branches)
    ('BRANCH_MANAGER', 'scheduling.view'),
    ('BRANCH_MANAGER', 'scheduling.manage_branch'),
    ('BRANCH_MANAGER', 'scheduling.manage_department'),
    ('BRANCH_MANAGER', 'scheduling.manage_employee'),
    ('BRANCH_MANAGER', 'scheduling.manage_clinician'),
    ('BRANCH_MANAGER', 'scheduling.manage_room'),
    ('BRANCH_MANAGER', 'scheduling.manage_exceptions'),
    ('BRANCH_MANAGER', 'scheduling.approve_exceptions'),

    -- Receptionist & Operational/Clinical Staff (View schedules/availability + masked exceptions only)
    ('RECEPTIONIST', 'scheduling.view'),
    ('DENTIST', 'scheduling.view'),
    ('DENTAL_ASSISTANT', 'scheduling.view'),
    ('NURSE', 'scheduling.view'),
    ('TRIAGE_STAFF', 'scheduling.view'),
    ('INVESTIGATION_XRAY_STAFF', 'scheduling.view'),
    ('TREATMENT_STAFF', 'scheduling.view'),
    ('PHARMACIST', 'scheduling.view'),
    ('CASHIER', 'scheduling.view'),
    ('RECORDS_REPORTING_OFFICER', 'scheduling.view'),

    -- Auditor (Strict read-only cross-branch oversight)
    ('AUDITOR', 'scheduling.view')
)
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM matrix m
JOIN public.roles r ON upper(r.code) = m.role_code
JOIN public.permissions p ON lower(p.code) = m.perm_code
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- Extend global read-only branch access helper cleanly for Auditor + cross-branch scheduling view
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
            'queues.display.view',
            'scheduling.view'
          )
      )
    );
$$;

-- Enable RLS & deny direct mutations on all 7 Step 8 tables
ALTER TABLE public.branch_working_hours ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.department_working_hours ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_working_hours ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinician_availability_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinician_availability_hours ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_working_hours ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schedule_exceptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointment_resource_reservations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.branch_working_hours FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.department_working_hours FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.employee_working_hours FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.clinician_availability_profiles FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.clinician_availability_hours FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.room_working_hours FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.schedule_exceptions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.appointment_resource_reservations FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.branch_working_hours TO authenticated;
GRANT SELECT ON public.department_working_hours TO authenticated;
GRANT SELECT ON public.employee_working_hours TO authenticated;
GRANT SELECT ON public.clinician_availability_profiles TO authenticated;
GRANT SELECT ON public.clinician_availability_hours TO authenticated;
GRANT SELECT ON public.room_working_hours TO authenticated;
-- Explicit column grant omits private_reason & review_notes from direct table SELECT!
GRANT SELECT (
  id,
  scope_type,
  exception_type,
  branch_id,
  department_id,
  employee_id,
  room_id,
  is_full_day,
  start_date,
  end_date,
  start_at,
  end_at,
  special_open_time,
  special_close_time,
  is_open_override,
  title,
  public_label,
  approval_status,
  is_active,
  created_by_employee_id,
  reviewed_by_employee_id,
  reviewed_at,
  created_at,
  updated_at
) ON public.schedule_exceptions TO authenticated;
GRANT SELECT ON public.appointment_resource_reservations TO authenticated;

-- RLS SELECT policies
DROP POLICY IF EXISTS branch_wh_select_authorized ON public.branch_working_hours;
CREATE POLICY branch_wh_select_authorized
  ON public.branch_working_hours
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_user()
    AND public.has_branch_access(branch_id)
    AND (
      public.has_permission('scheduling.view', branch_id)
      OR public.has_permission('appointments.view', branch_id)
      OR public.has_permission('branches.view', branch_id)
    )
  );

DROP POLICY IF EXISTS dept_wh_select_authorized ON public.department_working_hours;
CREATE POLICY dept_wh_select_authorized
  ON public.department_working_hours
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_user()
    AND public.has_branch_access(branch_id)
    AND (
      public.has_permission('scheduling.view', branch_id)
      OR public.has_permission('appointments.view', branch_id)
      OR public.has_permission('departments.view', branch_id)
    )
  );

DROP POLICY IF EXISTS emp_wh_select_authorized ON public.employee_working_hours;
CREATE POLICY emp_wh_select_authorized
  ON public.employee_working_hours
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_user()
    AND (
      EXISTS (
        SELECT 1
        FROM public.employees self_e
        WHERE self_e.id = employee_working_hours.employee_id
          AND self_e.user_id = auth.uid()
          AND self_e.is_active = true
      )
      OR (
        public.has_branch_access(branch_id)
        AND (
          public.has_permission('scheduling.view', branch_id)
          OR public.has_permission('scheduling.manage_employee', branch_id)
        )
      )
    )
  );

DROP POLICY IF EXISTS clinician_profiles_select_authorized ON public.clinician_availability_profiles;
CREATE POLICY clinician_profiles_select_authorized
  ON public.clinician_availability_profiles
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_user()
    AND (
      EXISTS (
        SELECT 1
        FROM public.employees self_e
        WHERE self_e.id = clinician_availability_profiles.employee_id
          AND self_e.user_id = auth.uid()
          AND self_e.is_active = true
      )
      OR (
        public.has_branch_access(branch_id)
        AND (
          public.has_permission('scheduling.view', branch_id)
          OR public.has_permission('appointments.view', branch_id)
        )
      )
    )
  );

DROP POLICY IF EXISTS clinician_wh_select_authorized ON public.clinician_availability_hours;
CREATE POLICY clinician_wh_select_authorized
  ON public.clinician_availability_hours
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_user()
    AND EXISTS (
      SELECT 1
      FROM public.clinician_availability_profiles cap
      WHERE cap.id = clinician_availability_hours.clinician_profile_id
        AND (
          EXISTS (
            SELECT 1
            FROM public.employees self_e
            WHERE self_e.id = cap.employee_id
              AND self_e.user_id = auth.uid()
              AND self_e.is_active = true
          )
          OR (
            public.has_branch_access(cap.branch_id)
            AND (
              public.has_permission('scheduling.view', cap.branch_id)
              OR public.has_permission('appointments.view', cap.branch_id)
            )
          )
        )
    )
  );

DROP POLICY IF EXISTS room_wh_select_authorized ON public.room_working_hours;
CREATE POLICY room_wh_select_authorized
  ON public.room_working_hours
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_user()
    AND public.has_branch_access(branch_id)
    AND (
      public.has_permission('scheduling.view', branch_id)
      OR public.has_permission('appointments.view', branch_id)
      OR public.has_permission('rooms.view', branch_id)
    )
  );

DROP POLICY IF EXISTS schedule_exceptions_select_authorized ON public.schedule_exceptions;
CREATE POLICY schedule_exceptions_select_authorized
  ON public.schedule_exceptions
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_user()
    AND (
      EXISTS (
        SELECT 1
        FROM public.employees self_e
        WHERE self_e.id = schedule_exceptions.employee_id
          AND self_e.user_id = auth.uid()
          AND self_e.is_active = true
      )
      OR (
        public.has_branch_access(branch_id)
        AND (
          public.has_permission('scheduling.manage_exceptions', branch_id)
          OR public.has_permission('scheduling.approve_exceptions', branch_id)
          OR (
            public.has_permission('scheduling.view', branch_id)
            AND scope_type IN ('branch', 'department', 'room')
          )
        )
      )
    )
  );

DROP POLICY IF EXISTS arr_select_authorized ON public.appointment_resource_reservations;
CREATE POLICY arr_select_authorized
  ON public.appointment_resource_reservations
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_user()
    AND public.has_branch_access(branch_id)
    AND (
      public.has_permission('appointments.view', branch_id)
      OR public.has_permission('scheduling.view', branch_id)
    )
  );

-- ----------------------------------------------------------------------------
-- 6. Internal Period Validation Helper & Admin Schedule Configuration RPCs
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.validate_schedule_periods_jsonb(
  p_periods jsonb
)
RETURNS TABLE (
  day_of_week smallint,
  period_type text,
  is_closed_day boolean,
  start_time time,
  end_time time,
  effective_from date,
  effective_to date,
  shift_label text,
  notes text
)
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_item jsonb;
  v_rows jsonb[] := ARRAY[]::jsonb[];
  v_dow smallint;
  v_ptype text;
  v_closed boolean;
  v_start time;
  v_end time;
  v_eff_from date;
  v_eff_to date;
  v_shift_label text;
  v_notes text;
  v_i integer;
  v_j integer;
  v_a jsonb;
  v_b jsonb;
BEGIN
  IF p_periods IS NULL OR jsonb_typeof(p_periods) <> 'array' THEN
    RAISE EXCEPTION 'Working periods payload must be a JSON array.' USING ERRCODE = '22023';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_periods)
  LOOP
    IF jsonb_typeof(v_item) <> 'object' THEN
      RAISE EXCEPTION 'Each working schedule entry must be an object.' USING ERRCODE = '22023';
    END IF;

    v_dow := COALESCE((v_item ->> 'dayOfWeek')::smallint, -1);
    IF v_dow < 0 OR v_dow > 6 THEN
      RAISE EXCEPTION 'dayOfWeek must be between 0 (Sunday) and 6 (Saturday).' USING ERRCODE = '22023';
    END IF;

    v_ptype := COALESCE(NULLIF(trim(COALESCE(v_item ->> 'periodType', '')), ''), 'working');
    IF v_ptype NOT IN ('working', 'break') THEN
      RAISE EXCEPTION 'periodType must be working or break.' USING ERRCODE = '22023';
    END IF;

    v_closed := COALESCE((v_item ->> 'isClosedDay')::boolean, false);
    IF v_closed AND v_ptype <> 'working' THEN
      RAISE EXCEPTION 'Closed day markers must use periodType working.' USING ERRCODE = '22023';
    END IF;

    IF v_closed THEN
      v_start := NULL;
      v_end := NULL;
    ELSE
      IF NULLIF(trim(COALESCE(v_item ->> 'startTime', '')), '') IS NULL
         OR NULLIF(trim(COALESCE(v_item ->> 'endTime', '')), '') IS NULL THEN
        RAISE EXCEPTION 'Open schedule periods require both startTime and endTime.' USING ERRCODE = '22023';
      END IF;
      v_start := (v_item ->> 'startTime')::time;
      v_end := (v_item ->> 'endTime')::time;
      IF v_end <= v_start THEN
        RAISE EXCEPTION 'Working period endTime (%) must be strictly after startTime (%).', v_end, v_start
          USING ERRCODE = '22023';
      END IF;
    END IF;

    v_eff_from := COALESCE(NULLIF(trim(COALESCE(v_item ->> 'effectiveFrom', '')), '')::date, CURRENT_DATE);
    v_eff_to := NULLIF(trim(COALESCE(v_item ->> 'effectiveTo', '')), '')::date;
    IF v_eff_to IS NOT NULL AND v_eff_to < v_eff_from THEN
      RAISE EXCEPTION 'effectiveTo (%) cannot be earlier than effectiveFrom (%).', v_eff_to, v_eff_from
        USING ERRCODE = '22023';
    END IF;

    v_shift_label := NULLIF(trim(COALESCE(v_item ->> 'shiftLabel', '')), '');
    v_notes := NULLIF(trim(COALESCE(v_item ->> 'notes', '')), '');

    v_rows := array_append(
      v_rows,
      jsonb_build_object(
        'day_of_week', v_dow,
        'period_type', v_ptype,
        'is_closed_day', v_closed,
        'start_time', v_start::text,
        'end_time', v_end::text,
        'effective_from', v_eff_from::text,
        'effective_to', v_eff_to::text
      )
    );

    day_of_week := v_dow;
    period_type := v_ptype;
    is_closed_day := v_closed;
    start_time := v_start;
    end_time := v_end;
    effective_from := v_eff_from;
    effective_to := v_eff_to;
    shift_label := v_shift_label;
    notes := v_notes;
    RETURN NEXT;
  END LOOP;

  -- Check intra-payload contradictions / overlaps on matching day and overlapping effective dates
  FOR v_i IN 1 .. COALESCE(array_length(v_rows, 1), 0) LOOP
    v_a := v_rows[v_i];
    FOR v_j IN (v_i + 1) .. COALESCE(array_length(v_rows, 1), 0) LOOP
      v_b := v_rows[v_j];
      IF (v_a ->> 'day_of_week')::int = (v_b ->> 'day_of_week')::int THEN
        IF daterange(
             (v_a ->> 'effective_from')::date,
             COALESCE((v_a ->> 'effective_to')::date, '9999-12-31'::date),
             '[]'
           ) && daterange(
             (v_b ->> 'effective_from')::date,
             COALESCE((v_b ->> 'effective_to')::date, '9999-12-31'::date),
             '[]'
           ) THEN
          IF (v_a ->> 'is_closed_day')::boolean OR (v_b ->> 'is_closed_day')::boolean THEN
            RAISE EXCEPTION 'Closed day period conflicts with another period on day % with overlapping effective dates.', (v_a ->> 'day_of_week')
              USING ERRCODE = '22023';
          END IF;

          IF (v_a ->> 'period_type') = (v_b ->> 'period_type') THEN
            IF (v_a ->> 'start_time')::time < (v_b ->> 'end_time')::time
               AND (v_b ->> 'start_time')::time < (v_a ->> 'end_time')::time THEN
              RAISE EXCEPTION 'Overlapping % periods configured on day % with overlapping effective dates.',
                (v_a ->> 'period_type'), (v_a ->> 'day_of_week')
                USING ERRCODE = '22023';
            END IF;
          END IF;
        END IF;
      END IF;
    END LOOP;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.upsert_branch_schedule_settings(
  p_branch_id uuid,
  p_timezone text DEFAULT NULL,
  p_require_explicit_schedule boolean DEFAULT NULL,
  p_default_slot_interval_minutes integer DEFAULT NULL
)
RETURNS public.branches
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_emp_id uuid;
  v_before public.branches;
  v_after public.branches;
BEGIN
  v_actor_id := public.require_permission_actor('scheduling.manage_branch', p_branch_id);
  SELECT id INTO v_emp_id FROM public.employees WHERE user_id = v_actor_id;

  SELECT * INTO v_before FROM public.branches WHERE id = p_branch_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Branch not found.' USING ERRCODE = 'P0002';
  END IF;

  IF p_default_slot_interval_minutes IS NOT NULL
     AND (p_default_slot_interval_minutes < 5 OR p_default_slot_interval_minutes > 120) THEN
    RAISE EXCEPTION 'Slot interval must be between 5 and 120 minutes.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.branches
  SET
    timezone = COALESCE(NULLIF(trim(COALESCE(p_timezone, '')), ''), timezone),
    require_explicit_schedule = COALESCE(p_require_explicit_schedule, require_explicit_schedule),
    default_slot_interval_minutes = COALESCE(p_default_slot_interval_minutes, default_slot_interval_minutes)
  WHERE id = p_branch_id
  RETURNING * INTO v_after;

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, previous_value, new_value, context
  )
  VALUES (
    v_actor_id,
    'schedule.branch_settings_updated',
    'branch',
    v_after.id::text,
    v_after.id,
    jsonb_build_object(
      'timezone', v_before.timezone,
      'require_explicit_schedule', v_before.require_explicit_schedule,
      'default_slot_interval_minutes', v_before.default_slot_interval_minutes
    ),
    jsonb_build_object(
      'timezone', v_after.timezone,
      'require_explicit_schedule', v_after.require_explicit_schedule,
      'default_slot_interval_minutes', v_after.default_slot_interval_minutes
    ),
    jsonb_build_object('source', 'rpc.upsert_branch_schedule_settings', 'employee_id', v_emp_id)
  );

  RETURN v_after;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_branch_working_hours(
  p_branch_id uuid,
  p_periods jsonb
)
RETURNS SETOF public.branch_working_hours
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_emp_id uuid;
  v_branch public.branches;
BEGIN
  v_actor_id := public.require_permission_actor('scheduling.manage_branch', p_branch_id);
  SELECT id INTO v_emp_id FROM public.employees WHERE user_id = v_actor_id;

  SELECT * INTO v_branch FROM public.branches WHERE id = p_branch_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Branch not found.' USING ERRCODE = 'P0002';
  END IF;

  -- Validate payload upfront before replacing active periods
  PERFORM * FROM public.validate_schedule_periods_jsonb(p_periods) LIMIT 1;

  UPDATE public.branch_working_hours
  SET is_active = false
  WHERE branch_id = p_branch_id
    AND is_active = true;

  INSERT INTO public.branch_working_hours (
    branch_id, day_of_week, period_type, is_closed_day,
    start_time, end_time, effective_from, effective_to, notes,
    is_active, created_by_employee_id, created_by_user_id
  )
  SELECT
    p_branch_id,
    v.day_of_week,
    v.period_type,
    v.is_closed_day,
    v.start_time,
    v.end_time,
    v.effective_from,
    v.effective_to,
    v.notes,
    true,
    v_emp_id,
    v_actor_id
  FROM public.validate_schedule_periods_jsonb(p_periods) v;

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, new_value, context
  )
  VALUES (
    v_actor_id,
    'schedule.branch_hours_updated',
    'branch',
    p_branch_id::text,
    p_branch_id,
    jsonb_build_object('periods_count', jsonb_array_length(p_periods)),
    jsonb_build_object('source', 'rpc.set_branch_working_hours', 'employee_id', v_emp_id)
  );

  RETURN QUERY
  SELECT *
  FROM public.branch_working_hours
  WHERE branch_id = p_branch_id
    AND is_active = true
  ORDER BY day_of_week ASC, effective_from ASC, period_type DESC, start_time ASC NULLS FIRST;
END;
$$;

CREATE OR REPLACE FUNCTION public.upsert_department_schedule_settings(
  p_department_id uuid,
  p_room_reservation_mode text DEFAULT NULL,
  p_require_explicit_schedule boolean DEFAULT NULL,
  p_slot_interval_minutes integer DEFAULT NULL,
  p_default_duration_minutes integer DEFAULT NULL,
  p_buffer_minutes integer DEFAULT NULL
)
RETURNS public.departments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_dept public.departments;
  v_after public.departments;
  v_actor_id uuid;
  v_emp_id uuid;
BEGIN
  SELECT * INTO v_dept FROM public.departments WHERE id = p_department_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Department not found.' USING ERRCODE = 'P0002';
  END IF;

  v_actor_id := public.require_permission_actor('scheduling.manage_department', v_dept.branch_id);
  SELECT id INTO v_emp_id FROM public.employees WHERE user_id = v_actor_id;

  IF p_room_reservation_mode IS NOT NULL
     AND p_room_reservation_mode NOT IN ('optional', 'auto_assign', 'required') THEN
    RAISE EXCEPTION 'roomReservationMode must be optional, auto_assign, or required.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.departments
  SET
    room_reservation_mode = COALESCE(p_room_reservation_mode, room_reservation_mode),
    require_explicit_schedule = COALESCE(p_require_explicit_schedule, require_explicit_schedule),
    default_slot_interval_minutes = COALESCE(p_slot_interval_minutes, default_slot_interval_minutes),
    default_appointment_duration_minutes = COALESCE(p_default_duration_minutes, default_appointment_duration_minutes),
    buffer_minutes = COALESCE(p_buffer_minutes, buffer_minutes)
  WHERE id = p_department_id
  RETURNING * INTO v_after;

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, previous_value, new_value, context
  )
  VALUES (
    v_actor_id,
    'schedule.department_settings_updated',
    'department',
    v_after.id::text,
    v_after.branch_id,
    jsonb_build_object(
      'room_reservation_mode', v_dept.room_reservation_mode,
      'require_explicit_schedule', v_dept.require_explicit_schedule,
      'slot_interval_minutes', v_dept.default_slot_interval_minutes,
      'default_duration_minutes', v_dept.default_appointment_duration_minutes,
      'buffer_minutes', v_dept.buffer_minutes
    ),
    jsonb_build_object(
      'room_reservation_mode', v_after.room_reservation_mode,
      'require_explicit_schedule', v_after.require_explicit_schedule,
      'slot_interval_minutes', v_after.default_slot_interval_minutes,
      'default_duration_minutes', v_after.default_appointment_duration_minutes,
      'buffer_minutes', v_after.buffer_minutes
    ),
    jsonb_build_object('source', 'rpc.upsert_department_schedule_settings', 'employee_id', v_emp_id)
  );

  RETURN v_after;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_department_working_hours(
  p_branch_id uuid,
  p_department_id uuid,
  p_periods jsonb
)
RETURNS SETOF public.department_working_hours
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_emp_id uuid;
  v_dept public.departments;
BEGIN
  v_actor_id := public.require_permission_actor('scheduling.manage_department', p_branch_id);
  SELECT id INTO v_emp_id FROM public.employees WHERE user_id = v_actor_id;

  SELECT * INTO v_dept
  FROM public.departments
  WHERE id = p_department_id
    AND branch_id = p_branch_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Department does not belong to the selected branch.' USING ERRCODE = '22023';
  END IF;

  PERFORM * FROM public.validate_schedule_periods_jsonb(p_periods) LIMIT 1;

  UPDATE public.department_working_hours
  SET is_active = false
  WHERE branch_id = p_branch_id
    AND department_id = p_department_id
    AND is_active = true;

  INSERT INTO public.department_working_hours (
    branch_id, department_id, day_of_week, period_type, is_closed_day,
    start_time, end_time, effective_from, effective_to, notes,
    is_active, created_by_employee_id, created_by_user_id
  )
  SELECT
    p_branch_id,
    p_department_id,
    v.day_of_week,
    v.period_type,
    v.is_closed_day,
    v.start_time,
    v.end_time,
    v.effective_from,
    v.effective_to,
    v.notes,
    true,
    v_emp_id,
    v_actor_id
  FROM public.validate_schedule_periods_jsonb(p_periods) v;

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, new_value, context
  )
  VALUES (
    v_actor_id,
    'schedule.department_hours_updated',
    'department',
    p_department_id::text,
    p_branch_id,
    jsonb_build_object('periods_count', jsonb_array_length(p_periods)),
    jsonb_build_object('source', 'rpc.set_department_working_hours', 'employee_id', v_emp_id)
  );

  RETURN QUERY
  SELECT *
  FROM public.department_working_hours
  WHERE branch_id = p_branch_id
    AND department_id = p_department_id
    AND is_active = true
  ORDER BY day_of_week ASC, effective_from ASC, period_type DESC, start_time ASC NULLS FIRST;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_employee_working_hours(
  p_employee_id uuid,
  p_branch_id uuid,
  p_department_id uuid DEFAULT NULL,
  p_periods jsonb DEFAULT '[]'::jsonb
)
RETURNS SETOF public.employee_working_hours
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_emp_id uuid;
BEGIN
  v_actor_id := public.require_permission_actor('scheduling.manage_employee', p_branch_id);
  SELECT id INTO v_emp_id FROM public.employees WHERE user_id = v_actor_id;

  IF NOT EXISTS (
    SELECT 1
    FROM public.employee_branch_assignments eba
    JOIN public.employees e ON e.id = eba.employee_id
    WHERE eba.employee_id = p_employee_id
      AND eba.branch_id = p_branch_id
      AND eba.is_active = true
      AND e.is_active = true
  ) THEN
    RAISE EXCEPTION 'Target employee is inactive or not assigned to the selected branch.' USING ERRCODE = 'P0001';
  END IF;

  IF p_department_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.departments d
    WHERE d.id = p_department_id
      AND d.branch_id = p_branch_id
      AND d.is_active = true
  ) THEN
    RAISE EXCEPTION 'Target department is inactive or does not belong to the selected branch.' USING ERRCODE = '22023';
  END IF;

  PERFORM * FROM public.validate_schedule_periods_jsonb(p_periods) LIMIT 1;

  UPDATE public.employee_working_hours
  SET is_active = false
  WHERE employee_id = p_employee_id
    AND branch_id = p_branch_id
    AND ((p_department_id IS NULL AND department_id IS NULL) OR department_id = p_department_id)
    AND is_active = true;

  INSERT INTO public.employee_working_hours (
    employee_id, branch_id, department_id, day_of_week, period_type, is_closed_day,
    start_time, end_time, shift_label, effective_from, effective_to, notes,
    schedule_status, is_active, created_by_employee_id, created_by_user_id
  )
  SELECT
    p_employee_id,
    p_branch_id,
    p_department_id,
    v.day_of_week,
    v.period_type,
    v.is_closed_day,
    v.start_time,
    v.end_time,
    v.shift_label,
    v.effective_from,
    v.effective_to,
    v.notes,
    'active',
    true,
    v_emp_id,
    v_actor_id
  FROM public.validate_schedule_periods_jsonb(p_periods) v;

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, new_value, context
  )
  VALUES (
    v_actor_id,
    'schedule.employee_hours_updated',
    'employee',
    p_employee_id::text,
    p_branch_id,
    jsonb_build_object(
      'department_id', p_department_id,
      'periods_count', jsonb_array_length(p_periods)
    ),
    jsonb_build_object('source', 'rpc.set_employee_working_hours', 'employee_id', v_emp_id)
  );

  RETURN QUERY
  SELECT *
  FROM public.employee_working_hours
  WHERE employee_id = p_employee_id
    AND branch_id = p_branch_id
    AND is_active = true
  ORDER BY day_of_week ASC, effective_from ASC, period_type DESC, start_time ASC NULLS FIRST;
END;
$$;

CREATE OR REPLACE FUNCTION public.upsert_clinician_availability_profile(
  p_employee_id uuid,
  p_branch_id uuid,
  p_department_id uuid,
  p_accepts_appointments boolean DEFAULT true,
  p_require_explicit_schedule boolean DEFAULT false,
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
    SELECT 1
    FROM public.departments d
    WHERE d.id = p_department_id
      AND d.branch_id = p_branch_id
      AND d.is_active = true
  ) THEN
    RAISE EXCEPTION 'Target department is inactive or does not belong to the selected branch.' USING ERRCODE = '22023';
  END IF;

  PERFORM * FROM public.validate_schedule_periods_jsonb(p_periods) LIMIT 1;

  INSERT INTO public.clinician_availability_profiles (
    employee_id,
    branch_id,
    department_id,
    accepts_appointments,
    require_explicit_schedule,
    slot_interval_minutes,
    default_duration_minutes,
    buffer_minutes,
    notes,
    is_active,
    created_by_employee_id,
    created_by_user_id
  )
  VALUES (
    p_employee_id,
    p_branch_id,
    p_department_id,
    COALESCE(p_accepts_appointments, true),
    COALESCE(p_require_explicit_schedule, false),
    COALESCE(p_slot_interval_minutes, 30),
    COALESCE(p_default_duration_minutes, 30),
    COALESCE(p_buffer_minutes, 0),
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

CREATE OR REPLACE FUNCTION public.upsert_room_schedule_settings(
  p_room_id uuid,
  p_is_available boolean DEFAULT NULL,
  p_is_reservable boolean DEFAULT NULL,
  p_require_explicit_schedule boolean DEFAULT NULL,
  p_availability_notes text DEFAULT NULL,
  p_periods jsonb DEFAULT NULL
)
RETURNS public.rooms
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_room public.rooms;
  v_after public.rooms;
  v_actor_id uuid;
  v_emp_id uuid;
BEGIN
  SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Room not found.' USING ERRCODE = 'P0002';
  END IF;

  v_actor_id := public.require_permission_actor('scheduling.manage_room', v_room.branch_id);
  SELECT id INTO v_emp_id FROM public.employees WHERE user_id = v_actor_id;

  UPDATE public.rooms
  SET
    is_available = COALESCE(p_is_available, is_available),
    is_reservable = COALESCE(p_is_reservable, is_reservable),
    require_explicit_schedule = COALESCE(p_require_explicit_schedule, require_explicit_schedule),
    availability_notes = CASE
      WHEN p_availability_notes IS NULL THEN availability_notes
      ELSE NULLIF(trim(p_availability_notes), '')
    END
  WHERE id = p_room_id
  RETURNING * INTO v_after;

  IF p_periods IS NOT NULL THEN
    PERFORM * FROM public.validate_schedule_periods_jsonb(p_periods) LIMIT 1;

    UPDATE public.room_working_hours
    SET is_active = false
    WHERE room_id = p_room_id
      AND is_active = true;

    INSERT INTO public.room_working_hours (
      branch_id, department_id, room_id, day_of_week, period_type, is_closed_day,
      start_time, end_time, effective_from, effective_to, notes,
      is_active, created_by_employee_id, created_by_user_id
    )
    SELECT
      v_room.branch_id,
      v_room.department_id,
      v_room.id,
      v.day_of_week,
      v.period_type,
      v.is_closed_day,
      v.start_time,
      v.end_time,
      v.effective_from,
      v.effective_to,
      v.notes,
      true,
      v_emp_id,
      v_actor_id
    FROM public.validate_schedule_periods_jsonb(p_periods) v;
  END IF;

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, previous_value, new_value, context
  )
  VALUES (
    v_actor_id,
    'schedule.room_updated',
    'room',
    v_after.id::text,
    v_after.branch_id,
    jsonb_build_object(
      'is_available', v_room.is_available,
      'is_reservable', v_room.is_reservable,
      'require_explicit_schedule', v_room.require_explicit_schedule
    ),
    jsonb_build_object(
      'is_available', v_after.is_available,
      'is_reservable', v_after.is_reservable,
      'require_explicit_schedule', v_after.require_explicit_schedule,
      'periods_updated', p_periods IS NOT NULL
    ),
    jsonb_build_object('source', 'rpc.upsert_room_schedule_settings', 'employee_id', v_emp_id)
  );

  RETURN v_after;
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. Schedule Exceptions & Masked Privacy Query RPCs
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_schedule_exception(
  p_branch_id uuid,
  p_scope_type text,
  p_exception_type text,
  p_start_date date,
  p_end_date date DEFAULT NULL,
  p_is_full_day boolean DEFAULT true,
  p_start_time time DEFAULT NULL,
  p_end_time time DEFAULT NULL,
  p_department_id uuid DEFAULT NULL,
  p_employee_id uuid DEFAULT NULL,
  p_room_id uuid DEFAULT NULL,
  p_title text DEFAULT NULL,
  p_public_label text DEFAULT NULL,
  p_private_reason text DEFAULT NULL,
  p_auto_approve boolean DEFAULT true
)
RETURNS public.schedule_exceptions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_emp_id uuid;
  v_branch public.branches;
  v_tz text;
  v_end_date date := COALESCE(p_end_date, p_start_date);
  v_start_at timestamptz;
  v_end_at timestamptz;
  v_is_open_override boolean := (p_exception_type = 'special_hours');
  v_special_open time;
  v_special_close time;
  v_approval text := 'pending';
  v_public text;
  v_created public.schedule_exceptions;
BEGIN
  v_actor_id := public.require_permission_actor('scheduling.manage_exceptions', p_branch_id);
  SELECT id INTO v_emp_id FROM public.employees WHERE user_id = v_actor_id;

  SELECT * INTO v_branch FROM public.branches WHERE id = p_branch_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target branch is inactive or does not exist.' USING ERRCODE = 'P0002';
  END IF;

  IF p_start_date IS NULL OR v_end_date < p_start_date THEN
    RAISE EXCEPTION 'Exception endDate cannot be earlier than startDate.' USING ERRCODE = '22023';
  END IF;

  IF char_length(trim(COALESCE(p_title, ''))) < 2 THEN
    RAISE EXCEPTION 'Exception title must be at least 2 characters.' USING ERRCODE = '22023';
  END IF;

  IF p_scope_type IN ('employee', 'clinician') AND p_employee_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.employee_branch_assignments eba
      JOIN public.employees e ON e.id = eba.employee_id
      WHERE eba.employee_id = p_employee_id
        AND eba.branch_id = p_branch_id
        AND eba.is_active = true
        AND e.is_active = true
    ) THEN
      RAISE EXCEPTION 'Selected employee is inactive or not assigned to this branch.' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF p_scope_type = 'room' AND p_room_id IS NOT NULL THEN
    SELECT r.department_id INTO p_department_id
    FROM public.rooms r
    WHERE r.id = p_room_id
      AND r.branch_id = p_branch_id;
    IF p_department_id IS NULL THEN
      RAISE EXCEPTION 'Target room does not belong to this branch.' USING ERRCODE = '22023';
    END IF;
  END IF;

  v_tz := COALESCE(NULLIF(trim(v_branch.timezone), ''), 'Africa/Addis_Ababa');

  IF v_is_open_override THEN
    IF p_start_time IS NULL OR p_end_time IS NULL OR p_end_time <= p_start_time THEN
      RAISE EXCEPTION 'Special operating hours require valid startTime and endTime with endTime > startTime.'
        USING ERRCODE = '22023';
    END IF;
    v_special_open := p_start_time;
    v_special_close := p_end_time;
    v_start_at := (p_start_date + p_start_time) AT TIME ZONE v_tz;
    v_end_at := (v_end_date + p_end_time) AT TIME ZONE v_tz;
  ELSIF COALESCE(p_is_full_day, true) THEN
    v_start_at := (p_start_date::timestamp) AT TIME ZONE v_tz;
    v_end_at := ((v_end_date + 1)::timestamp) AT TIME ZONE v_tz;
  ELSE
    IF p_start_time IS NULL OR p_end_time IS NULL THEN
      RAISE EXCEPTION 'Partial-day exceptions require both startTime and endTime.' USING ERRCODE = '22023';
    END IF;
    v_start_at := (p_start_date + p_start_time) AT TIME ZONE v_tz;
    v_end_at := (v_end_date + p_end_time) AT TIME ZONE v_tz;
    IF v_end_at <= v_start_at THEN
      RAISE EXCEPTION 'Exception end timestamp must be strictly after start timestamp.' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF COALESCE(p_auto_approve, true) AND public.has_permission('scheduling.approve_exceptions', p_branch_id) THEN
    v_approval := 'approved';
  ELSE
    v_approval := 'pending';
  END IF;

  v_public := COALESCE(
    NULLIF(trim(COALESCE(p_public_label, '')), ''),
    CASE p_exception_type
      WHEN 'holiday' THEN 'Public Holiday'
      WHEN 'branch_closure' THEN 'Branch Closed'
      WHEN 'department_closure' THEN 'Department Closed'
      WHEN 'special_hours' THEN 'Special Operating Hours'
      WHEN 'employee_leave' THEN 'Staff Unavailable'
      WHEN 'clinician_unavailable' THEN 'Clinician Unavailable'
      WHEN 'room_maintenance' THEN 'Room Under Maintenance'
      WHEN 'room_cleaning' THEN 'Room Cleaning Block'
      WHEN 'equipment_unavailable' THEN 'Equipment Unavailable'
      ELSE 'Unavailable'
    END
  );

  INSERT INTO public.schedule_exceptions (
    scope_type, exception_type, branch_id, department_id, employee_id, room_id,
    is_full_day, start_date, end_date, start_at, end_at,
    special_open_time, special_close_time, is_open_override,
    title, public_label, private_reason, approval_status, is_active,
    created_by_employee_id, created_by_user_id,
    reviewed_by_employee_id, reviewed_by_user_id, reviewed_at
  )
  VALUES (
    p_scope_type, p_exception_type, p_branch_id, p_department_id, p_employee_id, p_room_id,
    COALESCE(p_is_full_day, true) AND NOT v_is_open_override,
    p_start_date, v_end_date, v_start_at, v_end_at,
    v_special_open, v_special_close, v_is_open_override,
    trim(p_title), v_public, NULLIF(trim(COALESCE(p_private_reason, '')), ''),
    v_approval, true,
    v_emp_id, v_actor_id,
    CASE WHEN v_approval = 'approved' THEN v_emp_id ELSE NULL END,
    CASE WHEN v_approval = 'approved' THEN v_actor_id ELSE NULL END,
    CASE WHEN v_approval = 'approved' THEN now() ELSE NULL END
  )
  RETURNING * INTO v_created;

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, new_value, context
  )
  VALUES (
    v_actor_id,
    'schedule.exception_created',
    'schedule_exception',
    v_created.id::text,
    p_branch_id,
    jsonb_build_object(
      'scope_type', v_created.scope_type,
      'exception_type', v_created.exception_type,
      'start_date', v_created.start_date,
      'end_date', v_created.end_date,
      'approval_status', v_created.approval_status,
      'department_id', v_created.department_id,
      'employee_id', v_created.employee_id,
      'room_id', v_created.room_id
    ),
    jsonb_build_object('source', 'rpc.create_schedule_exception', 'employee_id', v_emp_id)
  );

  RETURN v_created;
END;
$$;

CREATE OR REPLACE FUNCTION public.review_schedule_exception(
  p_exception_id uuid,
  p_decision text,
  p_review_notes text DEFAULT NULL
)
RETURNS public.schedule_exceptions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_exc public.schedule_exceptions;
  v_after public.schedule_exceptions;
  v_actor_id uuid;
  v_emp_id uuid;
BEGIN
  SELECT * INTO v_exc FROM public.schedule_exceptions WHERE id = p_exception_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Schedule exception not found.' USING ERRCODE = 'P0002';
  END IF;

  IF p_decision NOT IN ('approved', 'rejected', 'cancelled') THEN
    RAISE EXCEPTION 'Decision must be approved, rejected, or cancelled.' USING ERRCODE = '22023';
  END IF;

  IF p_decision IN ('approved', 'rejected') THEN
    v_actor_id := public.require_permission_actor('scheduling.approve_exceptions', v_exc.branch_id);
  ELSE
    -- Cancellation can be done by approvers or exception managers in the branch
    IF public.has_permission('scheduling.approve_exceptions', v_exc.branch_id) THEN
      v_actor_id := public.require_permission_actor('scheduling.approve_exceptions', v_exc.branch_id);
    ELSE
      v_actor_id := public.require_permission_actor('scheduling.manage_exceptions', v_exc.branch_id);
    END IF;
  END IF;

  SELECT id INTO v_emp_id FROM public.employees WHERE user_id = v_actor_id;

  UPDATE public.schedule_exceptions
  SET
    approval_status = p_decision,
    is_active = CASE WHEN p_decision IN ('rejected', 'cancelled') THEN false ELSE true END,
    reviewed_by_employee_id = v_emp_id,
    reviewed_by_user_id = v_actor_id,
    reviewed_at = now(),
    review_notes = COALESCE(NULLIF(trim(COALESCE(p_review_notes, '')), ''), review_notes)
  WHERE id = p_exception_id
  RETURNING * INTO v_after;

  INSERT INTO public.audit_events (
    actor_user_id, action, entity_type, entity_id, branch_id, previous_value, new_value, context
  )
  VALUES (
    v_actor_id,
    CASE p_decision
      WHEN 'approved' THEN 'schedule.exception_approved'
      WHEN 'rejected' THEN 'schedule.exception_rejected'
      ELSE 'schedule.exception_cancelled'
    END,
    'schedule_exception',
    v_after.id::text,
    v_after.branch_id,
    jsonb_build_object('approval_status', v_exc.approval_status),
    jsonb_build_object('approval_status', v_after.approval_status),
    jsonb_build_object('source', 'rpc.review_schedule_exception', 'employee_id', v_emp_id)
  );

  RETURN v_after;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_schedule_exceptions(
  p_branch_id uuid,
  p_scope_type text DEFAULT NULL,
  p_department_id uuid DEFAULT NULL,
  p_employee_id uuid DEFAULT NULL,
  p_room_id uuid DEFAULT NULL,
  p_start_date date DEFAULT NULL,
  p_end_date date DEFAULT NULL,
  p_include_unapproved boolean DEFAULT true
)
RETURNS TABLE (
  id uuid,
  scope_type text,
  exception_type text,
  branch_id uuid,
  department_id uuid,
  employee_id uuid,
  employee_name text,
  room_id uuid,
  room_name text,
  is_full_day boolean,
  start_date date,
  end_date date,
  start_at timestamptz,
  end_at timestamptz,
  special_open_time time,
  special_close_time time,
  is_open_override boolean,
  title text,
  public_label text,
  private_reason text,
  approval_status text,
  is_active boolean,
  reviewed_at timestamptz,
  review_notes text,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid;
  v_can_see_private boolean := false;
BEGIN
  v_actor_id := public.require_permission_actor('scheduling.view', p_branch_id);

  v_can_see_private :=
    public.has_permission('scheduling.approve_exceptions', p_branch_id)
    OR public.has_permission('scheduling.manage_exceptions', p_branch_id);

  RETURN QUERY
  SELECT
    se.id,
    se.scope_type,
    se.exception_type,
    se.branch_id,
    se.department_id,
    se.employee_id,
    emp.full_name AS employee_name,
    se.room_id,
    rm.name AS room_name,
    se.is_full_day,
    se.start_date,
    se.end_date,
    se.start_at,
    se.end_at,
    se.special_open_time,
    se.special_close_time,
    se.is_open_override,
    CASE
      WHEN se.scope_type IN ('employee', 'clinician')
           AND NOT (v_can_see_private OR emp.user_id = v_actor_id)
        THEN se.public_label
      ELSE se.title
    END AS title,
    se.public_label,
    CASE
      WHEN v_can_see_private OR emp.user_id = v_actor_id THEN se.private_reason
      ELSE NULL
    END AS private_reason,
    se.approval_status,
    se.is_active,
    se.reviewed_at,
    CASE
      WHEN v_can_see_private OR emp.user_id = v_actor_id THEN se.review_notes
      ELSE NULL
    END AS review_notes,
    se.created_at,
    se.updated_at
  FROM public.schedule_exceptions se
  LEFT JOIN public.employees emp ON emp.id = se.employee_id
  LEFT JOIN public.rooms rm ON rm.id = se.room_id
  WHERE se.branch_id = p_branch_id
    AND (p_scope_type IS NULL OR se.scope_type = p_scope_type)
    AND (p_department_id IS NULL OR se.department_id = p_department_id)
    AND (p_employee_id IS NULL OR se.employee_id = p_employee_id)
    AND (p_room_id IS NULL OR se.room_id = p_room_id)
    AND (p_start_date IS NULL OR se.end_date >= p_start_date)
    AND (p_end_date IS NULL OR se.start_date <= p_end_date)
    AND (p_include_unapproved = true OR se.approval_status = 'approved')
    AND (
      v_can_see_private
      OR emp.user_id = v_actor_id
      OR se.approval_status = 'approved'
    )
  ORDER BY se.start_date DESC, se.start_at DESC;
END;
$$;

-- ----------------------------------------------------------------------------
-- 8. Shared Branch-Timezone Availability Engine & Cross-Branch Evaluator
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
  v_global_strict boolean := false;
  v_effective_dept_id uuid := NULL;
BEGIN
  SELECT COALESCE((value #>> '{}')::boolean, false)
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

    IF NOT v_has_any_rows AND NOT COALESCE(p_require_explicit, false) AND NOT v_global_strict THEN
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

    IF NOT v_has_any_rows AND NOT COALESCE(p_require_explicit, false) AND NOT v_global_strict THEN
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
    -- Prefer department-specific employee shifts if any active exist, otherwise general branch shifts (department_id IS NULL)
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
    -- p_entity_id here is clinician_availability_profiles.id when called from clinician branch
    SELECT EXISTS (
      SELECT 1 FROM public.clinician_availability_hours wh
      WHERE wh.clinician_profile_id = p_entity_id AND wh.is_active = true
        AND wh.effective_from <= p_date AND (wh.effective_to IS NULL OR wh.effective_to >= p_date)
    ) INTO v_has_any_rows;

    IF NOT v_has_any_rows AND NOT COALESCE(p_require_explicit, false) AND NOT v_global_strict THEN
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

    IF NOT v_has_any_rows AND NOT COALESCE(p_require_explicit, false) AND NOT v_global_strict THEN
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
  p_exclude_appointment_id uuid DEFAULT NULL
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
  IF v_err IS NOT NULL THEN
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

CREATE OR REPLACE FUNCTION public.evaluate_booking_constraints(
  p_branch_id uuid,
  p_department_id uuid,
  p_date date,
  p_start_time time,
  p_duration_minutes integer DEFAULT 30,
  p_patient_id uuid DEFAULT NULL,
  p_provider_employee_id uuid DEFAULT NULL,
  p_room_id uuid DEFAULT NULL,
  p_exclude_appointment_id uuid DEFAULT NULL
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
  branch_timezone text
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
BEGIN
  resolved_room_id := NULL;
  buffer_minutes := 0;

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
  IF v_err IS NOT NULL THEN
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
  IF v_err IS NOT NULL THEN
    is_available := false;
    blocker_code := 'DEPARTMENT_CLOSED';
    blocker_reason := v_err;
    RETURN NEXT;
    RETURN;
  END IF;

  -- 5. Patient cross-branch overlapping check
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

    -- Respect explicit department assignments if configured for this employee at this branch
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

    -- Sanitized leave / unavailability check (employee_leave blocks across all branches; clinician_unavailable checks branch/dept)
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
      -- Sanitized: never emit confidential private_reason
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
      COALESCE(v_profile.require_explicit_schedule, false)
    );
    IF v_err IS NOT NULL THEN
      is_available := false;
      blocker_code := 'CLINICIAN_UNAVAILABLE_WINDOW';
      blocker_reason := v_err;
      RETURN NEXT;
      RETURN;
    END IF;

    -- Cross-branch clinician reservation overlap (including configured turnaround buffer)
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
      p_exclude_appointment_id
    );
    IF v_room_err IS NOT NULL THEN
      is_available := false;
      blocker_code := 'ROOM_UNAVAILABLE';
      blocker_reason := v_room_err;
      RETURN NEXT;
      RETURN;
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
        p_exclude_appointment_id
      ) IS NULL
    ORDER BY rm.room_code ASC
    LIMIT 1;

    IF v_candidate_room_id IS NOT NULL THEN
      resolved_room_id := v_candidate_room_id;
    ELSIF v_dept.room_reservation_mode = 'required' THEN
      is_available := false;
      blocker_code := 'NO_ROOM_AVAILABLE';
      blocker_reason := 'No operational room is available in this department for the requested time slot.';
      RETURN NEXT;
      RETURN;
    END IF;
  END IF;

  is_available := true;
  blocker_code := NULL;
  blocker_reason := NULL;
  RETURN NEXT;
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
    COALESCE(cap.require_explicit_schedule, false) AS require_explicit_schedule,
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
  v_window_start time := '07:00'::time;
  v_window_end time := '20:00'::time;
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

  -- Tightly bracket slot scan from earliest open to latest close if schedules/special hours exist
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

  IF v_min_open IS NOT NULL AND v_max_close IS NOT NULL THEN
    v_window_start := v_min_open;
    v_window_end := v_max_close;
  END IF;

  v_cur := v_window_start;
  WHILE v_cur < v_window_end LOOP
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
      p_exclude_appointment_id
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
-- 9. Upgrade create_appointment, reschedule_appointment & update_appointment_status
--    with Integrated Schedule Validation & Atomic Cross-Branch Resource Locks
-- ----------------------------------------------------------------------------

DROP FUNCTION IF EXISTS public.create_appointment(
  uuid, uuid, uuid, date, time, integer, uuid, text, text, text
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
  p_room_id uuid DEFAULT NULL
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
  v_eval record;
  v_seq bigint;
  v_apt_number text;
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

  -- Deterministic cross-branch serialization before evaluating availability and acquiring GIST reservations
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
    NULL
  );

  IF NOT COALESCE(v_eval.is_available, false) THEN
    RAISE EXCEPTION '%', COALESCE(v_eval.blocker_reason, 'Selected appointment slot is unavailable.')
      USING ERRCODE = CASE
        WHEN v_eval.blocker_code IN ('INVALID_DURATION', 'PAST_DATE', 'DEPARTMENT_INVALID', 'OVERNIGHT_SLOT_UNSUPPORTED') THEN '22023'
        ELSE 'P0001'
      END;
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
    room_id,
    scheduled_date,
    scheduled_start_time,
    duration_minutes,
    branch_timezone,
    scheduled_start_at,
    scheduled_end_at,
    effective_end_at,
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
    v_eval.resolved_room_id,
    p_scheduled_date,
    p_scheduled_start_time,
    p_duration_minutes,
    v_eval.branch_timezone,
    v_eval.start_at,
    v_eval.end_at,
    v_eval.effective_end_at,
    'scheduled',
    COALESCE(p_booking_source, 'reception'),
    trim(p_reason),
    NULLIF(trim(COALESCE(p_notes, '')), ''),
    v_emp_id,
    v_actor_id
  )
  RETURNING * INTO v_created;

  -- Acquire GIST-protected active resource reservations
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
    v_created.id, v_branch.id, NULL, 'scheduled', v_created.scheduled_start_at, trim(p_reason), v_created.notes, v_emp_id, v_actor_id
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
    jsonb_build_object('source', 'rpc.create_appointment', 'employee_id', v_emp_id)
  );

  RETURN v_created;
END;
$$;

DROP FUNCTION IF EXISTS public.reschedule_appointment(
  uuid, date, time, integer, uuid, uuid, text, text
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
  p_clear_room boolean DEFAULT false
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
  v_dept_id uuid;
  v_provider_id uuid;
  v_room_id uuid;
  v_duration integer;
  v_eval record;
  v_dept public.departments;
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
    v_apt.id
  );

  IF NOT COALESCE(v_eval.is_available, false) THEN
    RAISE EXCEPTION '%', COALESCE(v_eval.blocker_reason, 'Selected reschedule slot is unavailable.')
      USING ERRCODE = CASE
        WHEN v_eval.blocker_code IN ('INVALID_DURATION', 'PAST_DATE', 'DEPARTMENT_INVALID', 'OVERNIGHT_SLOT_UNSUPPORTED') THEN '22023'
        ELSE 'P0001'
      END;
  END IF;

  -- Release existing reservations first inside transaction before allocating new slot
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
    jsonb_build_object('source', 'rpc.reschedule_appointment', 'employee_id', v_emp_id, 'reason', trim(p_reason))
  );

  RETURN v_updated;
END;
$$;

-- Upgrade update_appointment_status() to synchronize resource reservations cleanly:
-- * cancelled / no_show -> releases active reservations
-- * no_show -> confirmed reinstatement re-checks constraints and re-acquires active reservations
-- * completed -> marks reservations completed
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
  v_eval record;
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

      -- Re-verify conflicts & re-activate reservations before reinstating no_show
      PERFORM pg_advisory_xact_lock(hashtext('apt:patient:' || v_apt.patient_id::text));
      IF v_apt.provider_employee_id IS NOT NULL THEN
        PERFORM pg_advisory_xact_lock(hashtext('apt:provider:' || v_apt.provider_employee_id::text));
      END IF;
      IF v_apt.room_id IS NOT NULL THEN
        PERFORM pg_advisory_xact_lock(hashtext('apt:room:' || v_apt.room_id::text));
      END IF;

      SELECT * INTO v_eval
      FROM public.evaluate_booking_constraints(
        v_apt.branch_id,
        v_apt.department_id,
        v_apt.scheduled_date,
        v_apt.scheduled_start_time,
        v_apt.duration_minutes,
        v_apt.patient_id,
        v_apt.provider_employee_id,
        v_apt.room_id,
        v_apt.id
      );

      IF NOT COALESCE(v_eval.is_available, false) THEN
        RAISE EXCEPTION '%', COALESCE(v_eval.blocker_reason, 'Original slot is no longer available for reinstatement.')
          USING ERRCODE = 'P0001';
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

  -- Synchronize resource reservations
  IF v_status IN ('cancelled', 'no_show') THEN
    UPDATE public.appointment_resource_reservations
    SET
      reservation_status = 'released',
      released_at = now(),
      released_reason = v_status
    WHERE appointment_id = v_updated.id
      AND reservation_status = 'active';
  ELSIF v_status = 'completed' THEN
    UPDATE public.appointment_resource_reservations
    SET
      reservation_status = 'completed'
    WHERE appointment_id = v_updated.id
      AND reservation_status = 'active';
  ELSIF v_status = 'confirmed' AND v_apt.appointment_status = 'no_show' THEN
    UPDATE public.appointment_resource_reservations
    SET
      reservation_status = 'active',
      released_at = NULL,
      released_reason = NULL
    WHERE appointment_id = v_updated.id;
  END IF;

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

-- ----------------------------------------------------------------------------
-- 10. Explicit Function Grants & Realtime Publication
-- ----------------------------------------------------------------------------

REVOKE ALL ON FUNCTION public.validate_schedule_periods_jsonb(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.check_scope_working_hours(text, uuid, uuid, uuid, date, time, time, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_room_slot_available(uuid, uuid, uuid, date, time, time, timestamptz, timestamptz, timestamptz, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.evaluate_booking_constraints(uuid, uuid, date, time, integer, uuid, uuid, uuid, uuid) FROM PUBLIC, anon;

REVOKE ALL ON FUNCTION public.upsert_branch_schedule_settings(uuid, text, boolean, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_branch_working_hours(uuid, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.upsert_department_schedule_settings(uuid, text, boolean, integer, integer, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_department_working_hours(uuid, uuid, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_employee_working_hours(uuid, uuid, uuid, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.upsert_clinician_availability_profile(uuid, uuid, uuid, boolean, boolean, integer, integer, integer, jsonb, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.upsert_room_schedule_settings(uuid, boolean, boolean, boolean, text, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_schedule_exception(uuid, text, text, date, date, boolean, time, time, uuid, uuid, uuid, text, text, text, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.review_schedule_exception(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_schedule_exceptions(uuid, text, uuid, uuid, uuid, date, date, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_schedulable_clinicians(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_available_appointment_slots(uuid, uuid, date, integer, uuid, uuid, uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_appointment(uuid, uuid, uuid, date, time, integer, uuid, text, text, text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reschedule_appointment(uuid, date, time, integer, uuid, uuid, text, text, uuid, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_appointment_status(uuid, text, text, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.evaluate_booking_constraints(uuid, uuid, date, time, integer, uuid, uuid, uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_branch_schedule_settings(uuid, text, boolean, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_branch_working_hours(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_department_schedule_settings(uuid, text, boolean, integer, integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_department_working_hours(uuid, uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_employee_working_hours(uuid, uuid, uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_clinician_availability_profile(uuid, uuid, uuid, boolean, boolean, integer, integer, integer, jsonb, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_room_schedule_settings(uuid, boolean, boolean, boolean, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_schedule_exception(uuid, text, text, date, date, boolean, time, time, uuid, uuid, uuid, text, text, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.review_schedule_exception(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_schedule_exceptions(uuid, text, uuid, uuid, uuid, date, date, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_schedulable_clinicians(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_available_appointment_slots(uuid, uuid, date, integer, uuid, uuid, uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_appointment(uuid, uuid, uuid, date, time, integer, uuid, text, text, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reschedule_appointment(uuid, date, time, integer, uuid, uuid, text, text, uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_appointment_status(uuid, text, text, text) TO authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.branch_working_hours;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.department_working_hours;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.clinician_availability_profiles;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.room_working_hours;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.schedule_exceptions;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.appointment_resource_reservations;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;
