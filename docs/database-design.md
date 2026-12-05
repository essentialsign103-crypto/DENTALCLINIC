# Database Design (Incremental Baseline)

**Project:** Dr. Sadam Speciality Dental Clinic — Multi-Branch Digital Clinic Management System  
**Last Updated:** Phase 3 — Step 8 (`Department configuration, staff schedules & resource availability`)

All migrations live in `supabase/migrations/` and target portable standard PostgreSQL (PostgreSQL 17 via local Supabase CLI).

---

## Applied Migrations

### 1. `202612020001_foundation_governance.sql` (Step 2)
- **`public.set_updated_at()`**: Shared `BEFORE UPDATE` trigger maintaining `updated_at`.
- **`public.system_settings`**: Key-value JSONB settings; RLS allows `authenticated` `SELECT` only where `is_public = true`.
- **`public.audit_events`**: Immutable append-only audit log (`id`, `actor_user_id`, `action`, `entity_type`, `entity_id`, `branch_id`, `previous_value`, `new_value`, `context`, `created_at`). Protected by `prevent_audit_event_mutation()` `BEFORE UPDATE OR DELETE` trigger and `REVOKE UPDATE, DELETE` from `PUBLIC`, `anon`, `authenticated`.

### 2. `202612020002_auth_user_profiles.sql` (Step 2)
- **`public.user_profiles`**: Application profile linked to `auth.users(id)` (`account_status`, `is_bootstrap_admin`, `last_login_at`). No passwords stored. `guard_user_profile_privileged_columns()` prevents `anon`/`authenticated` mutation of protected columns.
- **Trusted Functions & Triggers**: `public.is_active_user()`, `public.handle_new_auth_user()`, and `public.record_auth_event(p_action, p_context)`.

### 3. `202612020003_organization_branches.sql` (Step 3)
- **`public.organizations`**:
  - Columns: `id` (`uuid` PK), `code` (`^[A-Z0-9_-]{2,20}$`), `name`, `legal_name`, `phone`, `email`, `address_line`, `timezone` (default `Africa/Addis_Ababa`), `is_active`, `metadata` (`jsonb`), `created_at`, `updated_at`.
  - Unique Index: `uq_organizations_code_upper` on `(upper(code))`.
- **`public.branches`**:
  - Columns: `id` (`uuid` PK), `organization_id` (FK -> `organizations(id)` `ON DELETE RESTRICT`), `code` (`^[A-Z0-9]{2,10}$`), `name`, `city`, `region`, `address_line`, `phone`, `email`, `timezone`, `is_active`, `is_placeholder_contact`, `created_at`, `updated_at`.
  - Uniqueness: `uq_branches_org_code` (`(organization_id, code)`) and `uq_branches_org_name_lower` (`(organization_id, lower(name))`).
- **`public.departments`**:
  - Columns: `id` (`uuid` PK), `branch_id` (FK -> `branches(id)` `ON DELETE RESTRICT`), `code` (`^[A-Z0-9_-]{2,32}$`), `name`, `department_type` (`'reception' | 'triage' | 'dental' | 'investigation' | 'treatment' | 'pharmacy' | 'cashier' | 'other'`), `description`, `is_active`, `created_at`, `updated_at`.
  - Uniqueness: `uq_departments_branch_code` (`(branch_id, code)`), `uq_departments_branch_name_lower` (`(branch_id, lower(name))`), and composite `uq_departments_id_branch` (`(id, branch_id)`).
- **`public.rooms`**:
  - Columns: `id` (`uuid` PK), `branch_id` (FK -> `branches(id)` `ON DELETE RESTRICT`), `department_id`, `room_code` (`^[A-Z0-9_-]{2,32}$`), `name`, `room_type`, `floor_label`, `is_active`, `is_available`, `created_at`, `updated_at`.
  - Composite Foreign Key: `fk_rooms_department_same_branch` (`(department_id, branch_id) -> departments(id, branch_id) ON DELETE RESTRICT`), guaranteeing a room can never link to a department in another branch.
  - Uniqueness: `uq_rooms_branch_code` (`(branch_id, room_code)`) and `uq_rooms_department_name_lower` (`(department_id, lower(name))`).
- **`audit_events.branch_id` Foreign Key**:
  - Added `fk_audit_events_branch` (`audit_events.branch_id -> branches(id) ON DELETE RESTRICT`) and validated while preserving existing `branch_id IS NULL` Step 2 authentication events.
- **RLS & Authorization Bridge (Pending Step 4 Completion)**:
  - Added `public.is_central_admin()` (`STABLE SECURITY DEFINER`), currently checking active `user_profiles.is_bootstrap_admin = true`.
  - Enabled RLS on `organizations`, `branches`, `departments`, `rooms`; revoked direct `INSERT`/`UPDATE`/`DELETE` from `PUBLIC`, `anon`, and `authenticated`.
  - `SELECT` policies permit reads **only** when `public.is_active_user() AND public.is_central_admin()`. Anonymous users and ordinary staff get `0` rows by default (no temporary unrestricted access).
  - Writes execute exclusively via audited `SECURITY DEFINER` RPCs (`create_branch`, `update_branch`, `create_department`, `update_department`, `create_room`, `update_room`), each requiring `require_central_admin_actor()` (replaced in Step 4 by granular `require_permission_actor(...)`) and recording `audit_events` rows with `branch_id`.

### 4. `202612020004_rbac_employees_rls.sql` (Step 4)
- **Staff & RBAC Tables:**
  - **`public.employees`**: Staff profile linked 1:1 to `user_profiles(id)` (`user_id` UNIQUE `ON DELETE RESTRICT`), `employee_code` (`^[A-Z0-9_-]{3,32}$`, unique on `upper(employee_code)`), `full_name`, `email`, `phone`, `job_title`, `primary_branch_id` (FK -> `branches(id)` `ON DELETE RESTRICT`), `is_active`, `hired_at`, `deactivated_at`, `created_by`, `created_at`, `updated_at`. No passwords stored.
  - **`public.roles`**: Configurable role catalog (`id`, `code` matching `^[A-Z0-9_]{2,48}$`, `name`, `description`, `role_scope` `'global' | 'branch'`, `is_system`, `is_active`, `created_at`, `updated_at`) with `uq_roles_code_upper` and `uq_roles_name_lower`. Seeded with 14 initial roles (see [permissions-matrix.md](./permissions-matrix.md)).
  - **`public.permissions`**: Granular action catalog (`id`, `code` matching `^[a-z0-9._-]{3,64}$`, `module`, `name`, `description`, `is_active`, `created_at`, `updated_at`) with `uq_permissions_code_lower`. Seeded with 19 Phase 1 permissions.
  - **`public.role_permissions`**: Role-to-permission join table (`id`, `role_id` `ON DELETE CASCADE`, `permission_id` `ON DELETE CASCADE`, `granted_by`, `created_at`) with `UNIQUE (role_id, permission_id)`.
  - **`public.employee_branch_assignments`**: Explicit multi-branch authorization per employee (`id`, `employee_id` `ON DELETE CASCADE`, `branch_id` `ON DELETE RESTRICT`, `is_primary`, `is_active`, `assigned_by`, `assigned_at`, `revoked_at`, `created_at`, `updated_at`), with `uq_employee_branch_pair` (`(employee_id, branch_id)`) and partial unique index `uq_employee_one_primary_branch` (`WHERE is_primary = true AND is_active = true`).
  - **`public.user_roles`**: Employee role assignments (`id`, `employee_id` `ON DELETE CASCADE`, `user_id` `ON DELETE CASCADE`, `role_id` `ON DELETE RESTRICT`, `branch_id` `ON DELETE RESTRICT`, `is_active`, `assigned_by`, `assigned_at`, `revoked_at`, `created_at`, `updated_at`), with partial unique indexes `uq_user_roles_global` (`WHERE branch_id IS NULL`) and `uq_user_roles_branch` (`WHERE branch_id IS NOT NULL`).
- **Constraint Trigger (`validate_user_role_assignment()`):**
  - Verifies `user_roles.user_id = employees.user_id`, enforces `branch_id IS NULL` for `global` roles and non-null `branch_id` for `branch` roles, and requires an active matching row in `employee_branch_assignments` before activating any branch-scoped role.
- **Security & Authorization Functions (`STABLE SECURITY DEFINER`):**
  - **`public.is_active_user()`**: Requires active `user_profiles` (`account_status = 'active'`) **and** an active `employees` record (`is_active = true`).
  - **`public.is_central_admin()`**: Strictly role-based — returns `true` only when the user holds an active global `CENTRAL_SUPER_ADMIN` role (`user_roles.branch_id IS NULL`). `user_profiles.is_bootstrap_admin` alone confers zero runtime privileges.
  - **`public.has_branch_access(p_branch_id uuid)`**: True for `is_central_admin()`, employees with an active assignment to an active `p_branch_id`, or global oversight roles holding `reports.cross_branch.view` or `audit_logs.view`.
  - **`public.has_permission(p_permission_code text, p_branch_id uuid DEFAULT NULL)`**: Evaluates role permissions across active global roles and active branch roles backed by an active branch assignment.
  - **`public.can_view_employee(p_employee_id uuid)`**: Non-recursive RLS helper enforcing self-view, Central Admin / global `employees.view`, or branch-scoped `employees.view` limited to staff assigned to shared authorized branches.
  - **`public.recover_central_super_admin(p_user_id uuid, p_employee_code text DEFAULT NULL)`**: Revoked from `PUBLIC`, `anon`, and `authenticated` (callable only by privileged DB admin/`postgres` sessions) for emergency recovery without DB truncation; writes `admin.recovery_executed` to `audit_events`.
- **RLS & Audited RPC Governance:**
  - Direct `INSERT` / `UPDATE` / `DELETE` revoked on all 6 Step 4 tables; `SELECT` governed by strict branch- and permission-aware RLS policies.
  - Updated `organizations`, `branches`, `departments`, `rooms`, and `audit_events` RLS policies to replace Step 3 central-only reads with granular `has_permission` + `has_branch_access` policies (including `audit_logs.view` read-only access for `AUDITOR` and branch managers within branch scope).
  - Implemented audited RPCs (`get_my_authorization_context`, `provision_employee_profile`, `update_employee`, `set_employee_active_status`, `set_employee_branch_assignments`, `assign_employee_role`, `revoke_employee_role`, `create_role`, `set_role_permissions`, `list_unlinked_user_profiles`) with server-side `p_actor_override` caller verification restricted strictly to `service_role` or `postgres`, last-admin lockout protection, and essential governance permission protection on `CENTRAL_SUPER_ADMIN`.

### 5. `202612020005_patients_registrations.sql` (Step 5)
- **Sequences & Atomic Counters:**
  - `public.patient_number_seq`: Atomic sequence generating global `DSD-P-0000001` IDs without frontend involvement or reuse after cancellation.
  - `public.daily_branch_counters` + `public.next_branch_daily_counter(p_counter_type, p_branch_id, p_counter_date)`: Atomic `INSERT ... ON CONFLICT DO UPDATE` per-branch daily counters in the branch's timezone (`Africa/Addis_Ababa`) for online request references (`REG-YYYYMMDD-NNNNN-<BRANCH>`) and minimal visit IDs (`YYYYMMDD-NNNNN-<BRANCH>`).
  - `public.public_submission_rate_limits`: Internal rate-limit counter table throttling automated public submissions and status lookups.
- **Normalization Helpers (`IMMUTABLE` SQL):**
  - `public.normalize_phone_number(p_phone)` (strips punctuation, canonicalizes Ethiopian `09...`/`07...` prefixes with `+251`/`251`) and `public.normalize_person_name(p_name)` (case/whitespace normalization while preserving display spelling).
- **Patient Identity, Registration & Minimal Visit Tables:**
  - **`public.patients`**: Permanent global patient identity (`id`, `patient_seq_number` UNIQUE, `patient_number` UNIQUE matching `^DSD-P-[0-9]{7,}$`, `first_name`, `middle_name`, `last_name`, `full_name`, `normalized_full_name`, `date_of_birth`, `sex`, `phone`, `normalized_phone`, `alternative_phone`, `normalized_alternative_phone`, `email`, address fields, emergency contact fields, `identity_verification_status`, `is_active`, `primary_branch_id`, creator employee/user metadata). Phone is explicitly **non-unique** to support shared family phone numbers.
  - **`public.patient_contacts`**: Additional contact records (`contact_type`: `'primary' | 'secondary' | 'emergency' | 'guardian'`, `phone`, `normalized_phone`, `email`, `is_primary`, `is_active`).
  - **`public.patient_branch_registrations`**: Branch registration (`patient_id`, `branch_id`, `registration_number` matching `^[0-9]{7,}-[A-Z0-9]{2,10}$` mirroring `patient_seq_number-BRANCH_CODE`, `registration_status`, `registration_source`, `registered_at`, `verified_by_employee_id`, `verified_by_user_id`, `verified_at`, `notes`). Enforces `uq_pbr_active_patient_branch` (at most one active registration per patient per branch) and composite `uq_pbr_id_patient_branch` (`(id, patient_id, branch_id)`).
  - **`public.registration_requests`**: Branch-routed online requests (`reference_number` UNIQUE, SHA-256 `status_lookup_code_hash`, `idempotency_key`, submitted demographics & contacts, 7 statuses: `'submitted' | 'under_review' | 'awaiting_patient_information' | 'duplicate_suspected' | 'approved' | 'rejected' | 'cancelled'`, `verification_status`, `duplicate_review_decision`, `duplicate_review_notes`, `linked_patient_id`, `linked_branch_registration_id`). Enforces partial unique index `uq_registration_requests_idempotency`.
  - **`public.visits`**: Minimal Step 5 visit record (`visit_number` UNIQUE matching `^[0-9]{8}-[0-9]{5,}-[A-Z0-9]{2,10}$`, `patient_id`, `branch_id`, `branch_registration_id`, optional `registration_request_id`, `visit_type`, `visit_status` `'registered' | 'checked_in' | 'in_progress' | 'completed' | 'cancelled'`). Composite FK `fk_visits_same_patient_branch_registration` guarantees visit-branch-patient consistency. Check-in & department queue orchestration remain deferred to Phase 3.
- **Security, Duplicate Detection & Audited RPCs:**
  - Extended `public.has_branch_access(uuid)` for global patient oversight roles and added `public.can_view_patient(uuid)` non-recursive RLS helper.
  - Direct writes revoked on all Step 5 tables; `anon` receives **zero** table grants.
  - Public RPCs (`list_public_active_branches`, `submit_online_registration_request`, `get_public_registration_request_status`) called safely via [public-registration](../supabase/functions/public-registration/index.ts) Edge Function (`ANON_KEY` only, zero PII returned on status check, SHA-256 verification secret + IP/phone rate limits).
  - Staff RPCs (`search_patient_candidates`, `find_duplicate_candidates_for_request`, `update_registration_request_status`, `approve_registration_request`, `register_walkin_patient`, `update_patient_details`) enforce branch-scoped RBAC permissions, surface possible duplicates including `shared_phone_possible` without auto-merging, require explicit confirmation when overriding exact/strong matches, lock request rows against double approval, and log all actions to `audit_events`.

### Phase 3 — Step 6: Reception, Appointment Management & Check-In (`202612020006`)
- **Migration:** [202612020006_reception_appointments_checkin.sql](../supabase/migrations/202612020006_reception_appointments_checkin.sql)
- **Tables & Extensions:**
  - Extended `daily_branch_counters` (`entity_type = 'appointment'`) for atomic branch-timezone `APT-YYYYMMDD-NNNNN-<BRANCH>` numbers.
  - **`public.appointments`**: Branch-scoped appointment schedule (`appointment_number`, `patient_id`, `branch_id`, `branch_registration_id`, `department_id`, optional `provider_employee_id`, `scheduled_date`, `scheduled_start_time`, `duration_minutes`, `branch_timezone`, `scheduled_start_at`, `scheduled_end_at`, `appointment_status` `'scheduled' | 'confirmed' | 'rescheduled' | 'cancelled' | 'no_show' | 'checked_in' | 'completed'`, `booking_source` `'reception' | 'phone' | 'online_followup' | 'walk_in_converted' | 'referral'`, `visit_id` UNIQUE partial index). Composite FKs `fk_appointments_same_patient_branch_reg` and `fk_appointments_department_same_branch` guarantee patient-branch-department integrity.
  - **`public.appointment_status_history`**: Immutable status and reschedule trail (`previous_status`, `new_status`, `previous_start_at`, `new_start_at`, `reason`, `notes`, `changed_by_employee_id`, `changed_by_user_id`).
  - Extended **`public.visits`**: Added `appointment_id`, `department_id`, `visit_source` `'appointment' | 'walk_in'`, `visit_date`, `checked_in_at`, `checked_in_by_employee_id`, `checked_in_by_user_id`, `chief_reason`, `idempotency_key`, `cancellation_reason`, `closed_at`, expanded `visit_status` including `'awaiting_next_step'` and `'closed'`, `sync_visit_derived_fields()` trigger, and composite FK `fk_visits_appointment_same_patient_branch`.
- **Conflict, Duplicate & Concurrency Controls:**
  - Strict time-range overlap (`tstzrange`) prevention enforced under transaction advisory locks (`pg_advisory_xact_lock`) for active bookings (`'scheduled'`, `'confirmed'`, `'rescheduled'`, `'checked_in'`) on both patient-per-branch and selected clinician schedules, while allowing department-level bookings with `provider_employee_id IS NULL`.
  - Atomic `check_in_patient()` verifies active branch registration, rejects cancelled/no-show or already checked-in appointments, supports idempotent replay via `(branch_id, idempotency_key)`, blocks accidental duplicate open same-day check-ins (`visit_status IN ('checked_in', 'awaiting_next_step', 'in_progress')`) under advisory lock unless explicitly authorized with `p_allow_repeat_same_day_visit = true` and a documented reason (`>= 3` chars), and transitions linked appointments to `checked_in` + logs `appointment_status_history` and `audit_events` atomically.
- **Security, RPCs & Realtime:**
  - Direct table writes remain revoked on `appointments`, `appointment_status_history`, and `visits`. Added `list_branch_appointment_providers`, `create_appointment`, `update_appointment_status`, `reschedule_appointment`, `check_in_patient`, `update_visit_reception_status`, and `get_reception_branch_summary`, and added `appointments`, `visits`, and `registration_requests` to `supabase_realtime`.

### Phase 3 — Step 7: Digital Queue Management & Privacy Display (`202612020007`)
- **Migration & Edge Function:** [202612020007_queue_management.sql](../supabase/migrations/202612020007_queue_management.sql) and [queue-display](../supabase/functions/queue-display/index.ts).
- **Schema Extensions & New Tables:**
  - Extended `public.departments` (`queue_prefix` `'REC' | 'TRI' | 'DEN' | 'XRAY' | 'TRT' | 'PHM' | 'CSH'`) and `public.roles` (`default_department_type`), plus added composite unique constraints `uq_visits_id_patient_branch` on `visits` and `uq_rooms_id_branch_dept` on `rooms`.
  - **`public.employee_department_assignments`**: Branch-scoped explicit department links (`fk_emp_dept_same_branch`, trigger enforcing active branch assignment, one primary department per employee per branch).
  - **`public.queue_counters`**: Atomic `(branch_id, department_id, queue_date)` daily per-department counter reset cleanly by branch timezone date (`next_queue_sequence()` + `format_queue_number()` producing e.g. `AA-TRI-001`, `AA-DEN-001`, `DD-DEN-001`).
  - **`public.queue_entries`**: Live queue items supporting `waiting`, `called`, `recalled`, `arrived`, `in_service`, `completed`, `skipped`, `cancelled`, `transferred`; priorities `normal`, `priority`, `urgent`, `emergency` (`priority_weight` trigger `100`–`400`); call & arrival timestamps; responsible staff attribution; room attribution; transfer chain (`transferred_from_queue_entry_id`, `transferred_to_department_id`); composite FKs guaranteeing same visit/patient/branch and same branch/department/room; partial unique index `uq_queue_entries_active_visit_dept` blocking duplicate active entries in the same department while preserving multiple queue entries per visit and returning visits to the same department after completion.
  - **`public.queue_status_history`**: Append-only audit log of queue creation, priority changes, calls, recalls, physical arrival acknowledgments, service starts/completions, skips, restores, cancellations, transfers, and room assignments (`BEFORE UPDATE` immutability trigger).
  - **`public.queue_calls`**: Call and recall log (`call_number`, `call_type`, `response_status` `'pending' | 'arrived' | 'no_response' | 'superseded'`).
  - **`public.queue_display_tokens`**: SHA-256 `token_hash` kiosk display tokens scoped to `(branch_id, department_id)` with expiry, revocation, and zero raw secret retention.
- **Check-In & Reception Sync Upgrades:**
  - Replaced `check_in_patient()` cleanly with optional `p_create_queue_entry` (`DEFAULT true`) and `p_queue_priority` (`DEFAULT 'normal'`), creating Visit + initial Queue Entry atomically inside one transaction while preserving idempotent replay (`queueEntryId`, `queueNumber`). Updated `update_visit_reception_status()` so closing or cancelling a visit automatically cancels non-started open queue entries cleanly.
- **Security, Hybrid Department Isolation & Privacy Display:**
  - Added `has_department_queue_access(branch_id, department_id)` and updated `has_branch_access()`. Added 15 granular queue permissions (51 total), locked direct writes, published `queue_entries` & `queue_calls` to `supabase_realtime`, added authenticated display RPC `get_authenticated_queue_display`, and strictly zero-PII tokenized public display RPC `get_public_queue_display` invoked via [queue-display](../supabase/functions/queue-display/index.ts) (`ANON_KEY` only).

### Phase 3 — Step 8: Department Configuration, Schedules & Availability (`202612020008`)
- **Migration & Extensions:** [202612020008_department_scheduling_availability.sql](../supabase/migrations/202612020008_department_scheduling_availability.sql), enabling `btree_gist` alongside configurable `system_settings` (`scheduling.default_slot_interval_minutes`, `scheduling.default_duration_minutes`, `scheduling.default_buffer_minutes`, `scheduling.default_room_reservation_mode`, `scheduling.require_explicit_schedule_globally`). No assumed clinic opening hours are seeded.
- **Organization & Appointment Schema Extensions:**
  - `public.branches`: Added `require_explicit_schedule`, `default_slot_interval_minutes`, and `trg_validate_branch_iana_timezone` validating `timezone` against `pg_timezone_names`.
  - `public.departments`: Added `require_explicit_schedule`, `room_reservation_mode` (`'optional' | 'auto_assign' | 'required'`), `default_slot_interval_minutes`, `default_appointment_duration_minutes`, `buffer_minutes`.
  - `public.rooms`: Added `require_explicit_schedule`, `is_reservable`, `availability_notes`.
  - `public.appointments`: Added optional `room_id` (`fk_appointments_room_same_branch_dept`) and `effective_end_at` (`scheduled_end_at + buffer`).
- **New Scheduling & Resource Tables:**
  - **`public.branch_working_hours`**, **`public.department_working_hours`** (`fk_dept_wh_same_branch`), **`public.employee_working_hours`** (requires active branch assignment, keeps RBAC department queue access independent), **`public.clinician_availability_profiles`** + **`public.clinician_availability_hours`** (distinct clinical consultation availability, intervals, duration, and buffers), **`public.room_working_hours`** (`fk_room_wh_room_same_branch_dept`).
  - **`public.schedule_exceptions`**: Unified branch holidays/closures, department closures, special operating hours (`is_open_override`), employee leave, clinician unavailability, and room maintenance/cleaning/equipment blocks with approval states (`'pending' | 'approved' | 'rejected' | 'cancelled'`). `private_reason` and `review_notes` are withheld from authenticated column `GRANT SELECT` and masked by `list_schedule_exceptions()`.
  - **`public.appointment_resource_reservations`**: Concurrency-safe reservation ledger linking appointments to `'patient'`, `'clinician'`, and `'room'` time ranges with stored `reserved_range` and PostgreSQL GIST exclusion constraint `excl_active_resource_reservation` (`EXCLUDE USING gist (resource_type WITH =, resource_id WITH =, reserved_range WITH &&) WHERE (reservation_status = 'active')`), mathematically preventing cross-branch double-bookings for patients and clinicians and simultaneous room overlaps.
- **Timezone-Aware Validation, RPCs & Realtime:**
  - Implemented `check_scope_working_hours()`, `is_room_slot_available()`, `evaluate_booking_constraints()`, `get_available_appointment_slots()`, `list_schedulable_clinicians()`, admin configuration RPCs (`upsert_branch_schedule_settings`, `set_branch_working_hours`, `upsert_department_schedule_settings`, `set_department_working_hours`, `set_employee_working_hours`, `upsert_clinician_availability_profile`, `upsert_room_schedule_settings`), exception RPCs (`create_schedule_exception`, `review_schedule_exception`, `list_schedule_exceptions`), and upgraded `create_appointment()`, `reschedule_appointment()`, and `update_appointment_status()` to acquire cross-branch locks, validate all scheduling layers in branch local IANA timezone (`AT TIME ZONE branch.timezone`), and manage/release reservations atomically.
  - Added 8 granular scheduling permissions (59 total), extended `has_branch_access()` for read-only global `AUDITOR` view, published Step 8 scheduling & reservation tables to `supabase_realtime`, and recorded full `audit_events`.

### Phase 3 — Hardening Migration (`202612020009`): Strict Scheduling, Audited Override & Organization/Branch Editing
- **Migration:** [202612020009_strict_scheduling_org_edit.sql](../supabase/migrations/202612020009_strict_scheduling_org_edit.sql)
- **Strict Configuration Enforcement:** Set `scheduling.require_explicit_schedule_globally = true` and `require_explicit_schedule DEFAULT true` across `branches`, `departments`, `rooms`, and `clinician_availability_profiles`; removed the `07:00–20:00` fallback window in `get_available_appointment_slots()` so unconfigured dates return 0 slots.
- **Audited Administrative Override:** Added `scheduling.override_unconfigured_booking` (60th permission, assigned to `CENTRAL_SUPER_ADMIN` and `BRANCH_MANAGER`) and `p_override_unconfigured_schedule` / `p_override_reason` (`>= 5` chars) on `create_appointment()` and `reschedule_appointment()`, recording `appointment.unconfigured_schedule_overridden` in `audit_events` while never bypassing patient/clinician/room conflict or exception checks.
- **Real Organization & Branch Contact Editing:** Added `update_organization()` and updated `update_branch()` to clear placeholder/unconfigured contact flags cleanly once real clinic details are saved, and added `get_scheduling_configuration_status()` for live UI configuration indicators.

---

## Idempotent Seed Data (`supabase/seed.sql` & Migrations)

- Central Organization: `Dr. Sadam Speciality Dental Clinic` (`code = 'DSD'`, `address_line = NULL`, `metadata.unconfigured_contact = true` until entered via UI).
- Initial Branches (with `is_placeholder_contact = true`, `address_line = NULL`, `phone = NULL`, `email = NULL` until configured via UI):
  - `Addis Ababa` (`AA`)
  - `Dire Dawa` (`DD`)
  - `Haramaya` (`HR`)
- Baseline configurable departments (with `queue_prefix`) and starter rooms per seeded branch using idempotent `ON CONFLICT` upserts (`supabase/seed.sql`).
- 14 initial configurable roles, 60 granular Phase 1–3 permissions (`202612020004` + `202612020005` + `202612020006` + `202612020007` + `202612020008` + `202612020009`), and least-privilege role-permission matrix.
- **Permanent Operational System Directive:** **Dr. Sadam Speciality Dental Clinic is being developed as a real, local-first, database-backed operational system. Demonstration behavior, simulated operational data, and prototype-only implementations are prohibited. Synthetic data is permitted only in isolated automated tests. The future hosted Supabase environment must use the same production-oriented architecture and version-controlled migrations.**
