# Development Progress Log

**Project:** Dr. Sadam Speciality Dental Clinic — Multi-Branch Digital Clinic Management System  
**Current Gate:** Phase 3 — Step 8 (`Department configuration, staff schedules & resource availability`) Completed; awaiting approval for Phase 3 Step 9 (`Digital patient journey`).

---

## Phase 1 — Step 1: Project Foundation

**Status:** Completed (Verified with `typecheck`, `lint`, `test`, and `build`)

### Implemented Scope
- Vite + React 19 + TypeScript strict shell, Tailwind CSS v4 + `shadcn/ui`, React Router v7, TanStack Query v5, React Hook Form + Zod v4, `AppProviders`, `useOnlineStatus`, and idempotency/error helpers.

---

## Phase 1 — Step 2: Authentication

**Status:** Completed (Verified with PostgreSQL RLS integration suite, Vitest, ESLint, TypeScript, and Vite build)

### Implemented Scope
- Local Supabase CLI (`supabase/config.jsonc` on ports `54421–54427`, `enable_signup: false`, strong password policy).
- Migrations `202612020001_foundation_governance.sql` and `202612020002_auth_user_profiles.sql` (`system_settings`, immutable `audit_events`, `user_profiles`, `is_active_user()`, `handle_new_auth_user()`, `record_auth_event()`).
- Auth layer (`AuthProvider`, `RequireAuth`, `GuestOnlyRoute`, `/login`, `/forgot-password`, `/reset-password`, `/account`) and localhost-only dev bootstrap script ([scripts/seed-dev-admin.mjs](file:///c:/dental%20clinic/scripts/seed-dev-admin.mjs)).

---

## Phase 1 — Step 3: Organization and Branches

**Status:** Completed (Verified against local Supabase PostgreSQL + RLS tests, Vitest, TypeScript, ESLint, and Vite build)

### Decisions Recorded
- **Deny-by-Default Branch Security Before Step 4:** Because `employees`, `roles`, and `employee_branch_assignments` belong to Step 4, ordinary authenticated staff and anonymous callers receive `0` rows on `organizations`, `branches`, `departments`, and `rooms` and cannot mutate them. Only active Central Administrators (`is_central_admin()`, backed by `is_bootstrap_admin` until Step 4 introduces `Central Super Administrator` in `user_roles`) can inspect and administer organization topology.
- **Same-Branch Room Integrity:** Added composite unique constraint `uq_departments_id_branch` on `departments(id, branch_id)` and composite FK `fk_rooms_department_same_branch` on `rooms(department_id, branch_id)` so a room can never belong to a department in another branch.
- **Placeholder Contact Hygiene:** Seeded organization and branches (`AA`, `DD`, `HR`) use clearly flagged `is_placeholder_contact = true` metadata and placeholder address text rather than invented phone numbers or fake operational details.
- **Audited Management Mutations:** All branch, department, and room mutations run inside `SECURITY DEFINER` PostgreSQL RPCs (`create_branch`, `update_branch`, `create_department`, `update_department`, `create_room`, `update_room`) that validate permissions and write `audit_events` rows linked via `fk_audit_events_branch`.

### Database Changes
- Added [supabase/migrations/202612020003_organization_branches.sql](file:///c:/dental%20clinic/supabase/migrations/202612020003_organization_branches.sql) creating `organizations`, `branches`, `departments`, `rooms`, attaching `fk_audit_events_branch`, `is_central_admin()`, RLS policies, and audited RPCs.
- Updated [supabase/seed.sql](file:///c:/dental%20clinic/supabase/seed.sql) with idempotent `ON CONFLICT` upserts for `Dr. Sadam Speciality Dental Clinic` (`DSD`), branches `AA`, `DD`, `HR`, baseline configurable departments, and starter rooms.
- Updated [docs/database-design.md](file:///c:/dental%20clinic/docs/database-design.md) and [docs/development-roadmap.md](file:///c:/dental%20clinic/docs/development-roadmap.md).

### Frontend & Verification Completed
- Added `OrganizationService` ([src/services/organization/organizationService.ts](file:///c:/dental%20clinic/src/services/organization/organizationService.ts)), typed `Database` definitions, Zod schemas, TanStack Query hooks, [OrganizationPage.tsx](file:///c:/dental%20clinic/src/features/organization/pages/OrganizationPage.tsx) (`/organization`), and [BranchDetailsPage.tsx](file:///c:/dental%20clinic/src/features/organization/pages/BranchDetailsPage.tsx) (`/organization/branches/:branchId`).
- Added unit/component tests ([organization.schemas.test.ts](file:///c:/dental%20clinic/src/features/organization/schemas/organization.schemas.test.ts), [OrganizationPage.test.tsx](file:///c:/dental%20clinic/src/features/organization/pages/OrganizationPage.test.tsx)) and PostgreSQL/RLS integration suite ([tests/database/org-branches-rls.test.mjs](file:///c:/dental%20clinic/tests/database/org-branches-rls.test.mjs)).

### Known Limitations & Remaining Scope
- **Branch-Scoped Staff Authorization (Step 4):** Resolved in Step 4 below.
- **Organization Edit RPC:** Step 3 seeds and displays organization details; an organization profile edit UI/RPC can be added later if needed.
- **Future Phases (Step 5+):** Patient identity (`DSD-P-*`), branch registrations (`0000125-AA`), visits (`20261202-00045-AA`), appointments, reception, queues, orders, clinical, billing, pharmacy, inventory, and reporting remain intentionally unimplemented until their respective phases.

---

## Phase 1 — Step 4: User Roles and Permissions

**Status:** Completed (Verified against local Supabase PostgreSQL + RLS suite, Vitest, TypeScript, ESLint, and Vite build)

### Decisions Recorded
- **Reconciled 14-Role Baseline:** Seeded all roles from [docs/system-overview.md §14](./system-overview.md#14-staff-roles-and-access-control) (`Triage Staff`, `Treatment Staff`, `Auditor`) alongside Step 4 operational roles (`Dental Assistant`, `Nurse`, `Records / Reporting Officer`, etc.) — 14 initial configurable roles (`CENTRAL_SUPER_ADMIN`, `BRANCH_MANAGER`, `RECEPTIONIST`, `DENTIST`, `DENTAL_ASSISTANT`, `NURSE`, `TRIAGE_STAFF`, `INVESTIGATION_XRAY_STAFF`, `TREATMENT_STAFF`, `PHARMACIST`, `CASHIER`, `INVENTORY_MANAGER`, `RECORDS_REPORTING_OFFICER`, `AUDITOR`) mapped to 19 granular Phase 1 permissions using least-privilege defaults (documented in [permissions-matrix.md](./permissions-matrix.md)).
- **Dual Provisioning Path:** Added both a Supabase Edge Function ([supabase/functions/admin-create-employee/index.ts](file:///c:/dental%20clinic/supabase/functions/admin-create-employee/index.ts)) for server-side `auth.admin.createUser` + PostgreSQL provisioning with rollback, and direct `provision_employee_profile` RPC support for linking pre-existing `user_profiles` without exposing `SERVICE_ROLE_KEY` to browser code.
- **Role-Based Admin Authority & Recovery:** Replaced the temporary Step 3 `is_bootstrap_admin` fallback inside `is_central_admin()` with strict `CENTRAL_SUPER_ADMIN` role checks in `user_roles`, migrated existing bootstrap admins into `employees` + global `CENTRAL_SUPER_ADMIN`, blocked last-admin deactivation/revocation and essential governance permission removal, and provided the `postgres`-only `recover_central_super_admin()` function for emergency console recovery.
- **Staging of Department-Level Staff Links:** Branch-level authorization (`employee_branch_assignments`) and branch-scoped/global role assignments (`user_roles`) are enforced in Step 4; department-level staff schedules/room allocations remain staged for Phase 3 Step 8 (`Department configuration`).

### Database & Edge Function Changes
- Added [supabase/migrations/202612020004_rbac_employees_rls.sql](file:///c:/dental%20clinic/supabase/migrations/202612020004_rbac_employees_rls.sql) creating `employees`, `roles`, `permissions`, `role_permissions`, `employee_branch_assignments`, `user_roles`, integrity trigger `validate_user_role_assignment()`, helper functions (`is_active_user()`, `is_central_admin()`, `has_branch_access()`, `has_permission()`, `can_view_employee()`, `recover_central_super_admin()`), strict RLS policies, and audited RPCs (`get_my_authorization_context`, `provision_employee_profile`, `update_employee`, `set_employee_active_status`, `set_employee_branch_assignments`, `assign_employee_role`, `revoke_employee_role`, `create_role`, `set_role_permissions`, `list_unlinked_user_profiles`).
- Updated Step 3 organization/branch/department/room RPCs (`require_permission_actor`) and `audit_events` RLS (`audit_logs.view`) cleanly without breaking existing functionality.
- Added [supabase/functions/admin-create-employee/index.ts](file:///c:/dental%20clinic/supabase/functions/admin-create-employee/index.ts) and updated [scripts/seed-dev-admin.mjs](file:///c:/dental%20clinic/scripts/seed-dev-admin.mjs) to assign `EMP-BOOT-001` and global `CENTRAL_SUPER_ADMIN`.
- Created [docs/permissions-matrix.md](file:///c:/dental%20clinic/docs/permissions-matrix.md) and updated [docs/database-design.md](file:///c:/dental%20clinic/docs/database-design.md) and [docs/development-roadmap.md](file:///c:/dental%20clinic/docs/development-roadmap.md).

### Frontend & Verification Completed
- Extended `AuthProvider`, `authService`, `AccountProfilePage`, `OrganizationPage`, `BranchDetailsPage`, `AppShellLayout`, and router navigation to consume PostgreSQL authorization context (`authorization`, `isCentralAdmin`, `hasPermission(permissionCode, branchId)`).
- Added [staffService.ts](file:///c:/dental%20clinic/src/services/staff/staffService.ts) and modular Step 4 UI routes under `src/features/staff/`: [EmployeesPage.tsx](file:///c:/dental%20clinic/src/features/staff/pages/EmployeesPage.tsx) (`/staff/employees`), [EmployeeDetailsPage.tsx](file:///c:/dental%20clinic/src/features/staff/pages/EmployeeDetailsPage.tsx) (`/staff/employees/:employeeId`), [RolesPage.tsx](file:///c:/dental%20clinic/src/features/staff/pages/RolesPage.tsx) (`/staff/roles`), and [RoleDetailsPage.tsx](file:///c:/dental%20clinic/src/features/staff/pages/RoleDetailsPage.tsx) (`/staff/roles/:roleId`).
- Added unit/component tests ([staff.schemas.test.ts](file:///c:/dental%20clinic/src/features/staff/schemas/staff.schemas.test.ts), [StaffManagement.test.tsx](file:///c:/dental%20clinic/src/features/staff/pages/StaffManagement.test.tsx)) and PostgreSQL/RLS + Edge Function integration suite ([tests/database/rbac-rls.test.mjs](file:///c:/dental%20clinic/tests/database/rbac-rls.test.mjs)).

### Known Limitations & Remaining Scope
- **Local Edge Function Runtime:** Creating brand-new employee Auth logins from the UI invokes the `admin-create-employee` Edge Function served automatically by `supabase start` (restart Supabase or run `supabase functions serve` if adding new functions while running); linking an existing `user_profiles` account directly works purely through the `provision_employee_profile` PostgreSQL RPC.
- **Phase 2+ Modules Intentionally Excluded:** Patient registration, appointments, reception, queues, clinical charts, investigations, treatments, pharmacy, billing, inventory, notifications, and analytics dashboards start in Phase 2 Step 5 upon explicit approval.

---

## Phase 2 — Step 5: Patient Identity and Registration

**Status:** Completed (Verified against local Supabase PostgreSQL + RLS suite, Edge Functions, Vitest, TypeScript, ESLint, and Vite build)

### Decisions Recorded
- **Confirmed Multi-Branch Patient Identity Model:** Permanent global `DSD-P-0000001` ID (`patient_number_seq`), mirrored branch registration numbers (`0000001-AA`, `0000001-DD`), and daily branch-timezone atomic counters (`REG-YYYYMMDD-NNNNN-<BRANCH>` and `YYYYMMDD-NNNNN-<BRANCH>`).
- **Duplicate Prevention & Shared Phones:** `normalize_phone_number` + `normalize_person_name` detect exact, strong, and possible matches (including `shared_phone_possible`) across branches without unique locks on phone numbers and without automatic patient merging. Backend RPCs block silent creation when exact/strong matches exist unless explicit confirmation is recorded.
- **Public Submission Security:** Online self-registration submits through [public-registration](file:///c:/dental%20clinic/supabase/functions/public-registration/index.ts) (`ANON_KEY` only, zero service-role key, DB IP/phone rate limits, idempotency key) returning a one-time SHA-256-hashed secret code (`status_lookup_code_hash`) for strictly non-PII status lookup. `anon` has zero direct table privileges on patient tables.
- **Minimal Visit Boundary:** `public.visits` is created for walk-in initial `registered` records (`YYYYMMDD-NNNNN-<BRANCH>`); appointments, check-in workflows, live queues, and digital journeys remain deferred to Phase 3.

### Database & Edge Function Changes
- Added [supabase/migrations/202612020005_patients_registrations.sql](file:///c:/dental%20clinic/supabase/migrations/202612020005_patients_registrations.sql) creating `patients`, `patient_contacts`, `patient_branch_registrations`, `registration_requests`, `visits`, `daily_branch_counters`, `public_submission_rate_limits`, normalization functions, atomic sequences, 10 new patient/visit permissions mapped least-privilege, strict branch/role RLS (`can_view_patient()`), audited public & reception RPCs.
- Added [supabase/functions/public-registration/index.ts](file:///c:/dental%20clinic/supabase/functions/public-registration/index.ts).
- Updated [docs/permissions-matrix.md](file:///c:/dental%20clinic/docs/permissions-matrix.md), [docs/database-design.md](file:///c:/dental%20clinic/docs/database-design.md), and [docs/development-roadmap.md](file:///c:/dental%20clinic/docs/development-roadmap.md).

### Frontend & Verification Completed
- Added [patientService.ts](file:///c:/dental%20clinic/src/services/patients/patientService.ts), [src/types/patient.ts](file:///c:/dental%20clinic/src/types/patient.ts), Zod schemas ([patient.schemas.ts](file:///c:/dental%20clinic/src/features/patients/schemas/patient.schemas.ts)), TanStack Query hooks ([usePatientQueries.ts](file:///c:/dental%20clinic/src/features/patients/hooks/usePatientQueries.ts)), and UI routes under `src/features/patients/`:
  - `/register`: [PublicRegistrationPage.tsx](file:///c:/dental%20clinic/src/features/patients/pages/PublicRegistrationPage.tsx) (mobile-friendly self-registration + review step + non-PII status lookup)
  - `/patients`: [PatientsPage.tsx](file:///c:/dental%20clinic/src/features/patients/pages/PatientsPage.tsx)
  - `/patients/register`: [WalkInRegistrationPage.tsx](file:///c:/dental%20clinic/src/features/patients/pages/WalkInRegistrationPage.tsx)
  - `/patients/requests`: [RegistrationRequestsPage.tsx](file:///c:/dental%20clinic/src/features/patients/pages/RegistrationRequestsPage.tsx)
  - `/patients/requests/:requestId`: [RegistrationRequestDetailsPage.tsx](file:///c:/dental%20clinic/src/features/patients/pages/RegistrationRequestDetailsPage.tsx)
  - `/patients/:patientId`: [PatientProfilePage.tsx](file:///c:/dental%20clinic/src/features/patients/pages/PatientProfilePage.tsx)
- Added PostgreSQL/RLS + Concurrency + Edge Function integration suite ([tests/database/patients-registrations-rls.test.mjs](file:///c:/dental%20clinic/tests/database/patients-registrations-rls.test.mjs)) and Vitest specs ([patient.schemas.test.ts](file:///c:/dental%20clinic/src/features/patients/schemas/patient.schemas.test.ts), [PatientsWorkflow.test.tsx](file:///c:/dental%20clinic/src/features/patients/pages/PatientsWorkflow.test.tsx)).

### Known Limitations & Remaining Scope
- **Browser E2E (Playwright):** Expanded multi-step browser E2E flows are planned as check-in and queue modules arrive in Phase 3; current verification runs real PostgreSQL/RLS + Edge Function tests plus Vitest jsdom UI tests.
- **Deferred Scope (Step 6+):** Appointment scheduling/check-in, live department queues, waiting-room displays, configurable clinical journeys, digital orders, clinical records, dental charting, investigations, pharmacy, billing, inventory, notifications, and analytics dashboards start in Phase 3 Step 6 upon approval.

---

## Phase 3 — Step 6: Reception, Appointment Management and Patient Check-In

**Status:** Completed (Verified against local Supabase PostgreSQL + RLS suite, Vitest, TypeScript, ESLint, and Vite production build)

### Confirmed Operational Decisions
- **Appointment Overlap Policy:** PostgreSQL enforces strict overlap prevention (`tstzrange` under transaction advisory locks) whenever an active booking (`scheduled`, `confirmed`, `rescheduled`, `checked_in`) already covers that time slot for the selected provider or patient within the branch; department-level bookings with `provider_employee_id IS NULL` allow concurrent bookings across different patients in the same department.
- **Duplicate Same-Day Check-In & Repeat Attendance Policy:** `check_in_patient()` blocks creating an accidental duplicate open same-day visit (`visit_status IN ('checked_in', 'awaiting_next_step', 'in_progress')`) in the same branch and branch-local date unless reception explicitly supplies `p_allow_repeat_same_day_visit = true` with a documented reason (`>= 3` characters). Completed, closed, cancelled, or past-date visits never block new check-ins.
- **Appointment Check-In Lifecycle Rules:** Cancelled and `no_show` appointments cannot be checked in directly; a `no_show` appointment must first be reinstated to `confirmed` with a documented reason or rescheduled. Appointment numbers use branch-timezone atomic counters (`APT-YYYYMMDD-NNNNN-<BRANCH>`).

### Database & Security Changes
- Added [supabase/migrations/202612020006_reception_appointments_checkin.sql](file:///c:/dental%20clinic/supabase/migrations/202612020006_reception_appointments_checkin.sql):
  - Created `appointments` and immutable `appointment_status_history`.
  - Extended `daily_branch_counters` (`'appointment'`) and `visits` (`appointment_id`, `department_id`, `visit_source`, `visit_date`, `checked_in_at`, `checked_in_by_employee_id`, `checked_in_by_user_id`, `chief_reason`, `idempotency_key`, `cancellation_reason`, `closed_at`, statuses including `'awaiting_next_step'` and `'closed'`, composite appointment FK).
  - Added 7 granular permissions (`reception.dashboard.view`, `appointments.view`, `appointments.create`, `appointments.update`, `appointments.reschedule`, `appointments.cancel`, `visits.check_in`), least-privilege grants, strict branch-isolated RLS, `list_branch_appointment_providers`, `create_appointment`, `update_appointment_status`, `reschedule_appointment`, `check_in_patient`, `update_visit_reception_status`, `get_reception_branch_summary`, and `supabase_realtime` publication for `appointments`, `visits`, and `registration_requests`.
- Updated [docs/permissions-matrix.md](file:///c:/dental%20clinic/docs/permissions-matrix.md), [docs/database-design.md](file:///c:/dental%20clinic/docs/database-design.md), [docs/development-roadmap.md](file:///c:/dental%20clinic/docs/development-roadmap.md), and [README.md](file:///c:/dental%20clinic/README.md).

### Frontend, Routing & Verification Completed
- Added [src/types/reception.ts](file:///c:/dental%20clinic/src/types/reception.ts), [receptionService.ts](file:///c:/dental%20clinic/src/services/reception/receptionService.ts) (with branch Realtime subscription helper), [reception.schemas.ts](file:///c:/dental%20clinic/src/features/reception/schemas/reception.schemas.ts), [useReceptionQueries.ts](file:///c:/dental%20clinic/src/features/reception/hooks/useReceptionQueries.ts), and route-level `React.lazy()` code splitting via [lazyPages.tsx](file:///c:/dental%20clinic/src/app/router/lazyPages.tsx).
- Implemented reception & appointment screens plus `Book Appointment` / `Check In Arrival` quick actions on [PatientProfilePage.tsx](file:///c:/dental%20clinic/src/features/patients/pages/PatientProfilePage.tsx):
  - `/reception`: [ReceptionDashboardPage.tsx](file:///c:/dental%20clinic/src/features/reception/pages/ReceptionDashboardPage.tsx)
  - `/appointments`: [AppointmentsPage.tsx](file:///c:/dental%20clinic/src/features/reception/pages/AppointmentsPage.tsx)
  - `/appointments/new`: [CreateAppointmentPage.tsx](file:///c:/dental%20clinic/src/features/reception/pages/CreateAppointmentPage.tsx)
  - `/appointments/:appointmentId`: [AppointmentDetailsPage.tsx](file:///c:/dental%20clinic/src/features/reception/pages/AppointmentDetailsPage.tsx)
  - `/reception/check-in`: [WalkInCheckInPage.tsx](file:///c:/dental%20clinic/src/features/reception/pages/WalkInCheckInPage.tsx)
- Verified with live PostgreSQL/RLS integration tests ([tests/database/reception-checkin-rls.test.mjs](file:///c:/dental%20clinic/tests/database/reception-checkin-rls.test.mjs)) plus all Steps 2–5 DB suites (`npm run test:db`), Vitest schema & UI tests ([reception.schemas.test.ts](file:///c:/dental%20clinic/src/features/reception/schemas/reception.schemas.test.ts), [ReceptionWorkflow.test.tsx](file:///c:/dental%20clinic/src/features/reception/pages/ReceptionWorkflow.test.tsx)), `npm run typecheck`, `npm run lint`, and `npm run build`.

### Known Limitations & Next Step
- **Playwright Browser E2E:** Playwright is not yet installed in `devDependencies`; browser E2E flows remain deferred, with all UI workflows verified via Vitest/Testing Library and backend authorization/concurrency verified against live local PostgreSQL & Supabase Auth.
- **Next Target:** **Phase 3 — Step 7 (`Queue management`)** — live department queues, priority ordering, waiting-room privacy-safe display, and queue calls upon explicit owner approval.

---

## Phase 3 — Step 7: Digital Queue Management

**Status:** Completed (Verified against local Supabase PostgreSQL + RLS suite, `queue-display` Edge Function, Vitest, TypeScript, ESLint, and Vite production build)

### Confirmed Operational Decisions
- **Hybrid Department Authorization Model:** Created `employee_department_assignments` per employee and branch alongside configurable `roles.default_department_type`. Staff with explicit department assignments in a branch see only those departments; clinical staff without explicit rows fall back cleanly to matching `department_type` departments; `RECEPTIONIST`, `BRANCH_MANAGER`, `CENTRAL_SUPER_ADMIN`, `AUDITOR`, and `RECORDS_REPORTING_OFFICER` hold `queues.view_all_departments`.
- **Privacy-Safe Waiting-Room Display Authentication:** `/queue-display/:branchCode/:departmentCode` operates in dual mode — authenticated staff session with `queues.display.view` OR scoped, rotatable SHA-256-hashed kiosk token (`?token=...`) verified through [queue-display](file:///c:/dental%20clinic/supabase/functions/queue-display/index.ts) (`ANON_KEY` only, zero service-role key). Zero patient names, phone numbers, patient IDs, visit numbers, or clinical notes ever enter the display payload.
- **Physical Arrival Gate & Non-Linear Return Visits:** Calling a patient (`called` / `recalled`) never marks physical arrival (`arrived`). `start_queue_service()` enforces `queue_status = 'arrived'` strictly. Partial unique index `uq_queue_entries_active_visit_dept` prevents accidental double active queueing while allowing returning patients (`Dentist -> X-ray -> Dentist`) to receive fresh queue entries on the same visit cleanly.

### Database, Edge Function & Check-In Changes
- Added [supabase/migrations/202612020007_queue_management.sql](file:///c:/dental%20clinic/supabase/migrations/202612020007_queue_management.sql) and [supabase/functions/queue-display/index.ts](file:///c:/dental%20clinic/supabase/functions/queue-display/index.ts):
  - Added `departments.queue_prefix`, `roles.default_department_type`, `employee_department_assignments`, `queue_counters`, `queue_entries`, `queue_status_history` (with immutability trigger), `queue_calls`, and `queue_display_tokens`.
  - Upgraded `check_in_patient()` to create initial queue entries atomically by default (`p_create_queue_entry`, `p_queue_priority`) and synchronized `update_visit_reception_status()` on close/cancel.
  - Added 15 granular queue permissions (51 total), strict branch & department RLS, `supabase_realtime` publication for `queue_entries` and `queue_calls`, and full audited queue lifecycle RPCs.
- Updated [supabase/seed.sql](file:///c:/dental%20clinic/supabase/seed.sql), [docs/permissions-matrix.md](file:///c:/dental%20clinic/docs/permissions-matrix.md), [docs/database-design.md](file:///c:/dental%20clinic/docs/database-design.md), [docs/development-roadmap.md](file:///c:/dental%20clinic/docs/development-roadmap.md), and [README.md](file:///c:/dental%20clinic/README.md).

### Frontend, Routing & Verification Completed
- Added [src/types/queue.ts](file:///c:/dental%20clinic/src/types/queue.ts), [queueService.ts](file:///c:/dental%20clinic/src/services/queue/queueService.ts), [queue.schemas.ts](file:///c:/dental%20clinic/src/features/queues/schemas/queue.schemas.ts), [useQueueQueries.ts](file:///c:/dental%20clinic/src/features/queues/hooks/useQueueQueries.ts), [QueueBadges.tsx](file:///c:/dental%20clinic/src/features/queues/components/QueueBadges.tsx), [QueueActionModalPanels.tsx](file:///c:/dental%20clinic/src/features/queues/components/QueueActionModalPanels.tsx), and updated `staffService` / [EmployeeDetailsPage.tsx](file:///c:/dental%20clinic/src/features/staff/pages/EmployeeDetailsPage.tsx), [WalkInCheckInPage.tsx](file:///c:/dental%20clinic/src/features/reception/pages/WalkInCheckInPage.tsx), [AppointmentDetailsPage.tsx](file:///c:/dental%20clinic/src/features/reception/pages/AppointmentDetailsPage.tsx), and [ReceptionDashboardPage.tsx](file:///c:/dental%20clinic/src/features/reception/pages/ReceptionDashboardPage.tsx).
- Lazy-loaded Step 7 routes via [lazyPages.tsx](file:///c:/dental%20clinic/src/app/router/lazyPages.tsx) and [routes.tsx](file:///c:/dental%20clinic/src/app/router/routes.tsx):
  - `/reception/queue`: [ReceptionQueuePage.tsx](file:///c:/dental%20clinic/src/features/queues/pages/ReceptionQueuePage.tsx)
  - `/department-queues` and `/department-queues/:departmentId`: [DepartmentQueuesPage.tsx](file:///c:/dental%20clinic/src/features/queues/pages/DepartmentQueuesPage.tsx)
  - `/queue-display/:branchCode/:departmentCode`: [WaitingRoomDisplayPage.tsx](file:///c:/dental%20clinic/src/features/queues/pages/WaitingRoomDisplayPage.tsx)
- Verified with live PostgreSQL/RLS/Concurrency + Edge Function integration suite ([tests/database/queue-management-rls.test.mjs](file:///c:/dental%20clinic/tests/database/queue-management-rls.test.mjs)), full regression `npm run test:db` (Steps 2–7), Vitest ([queue.schemas.test.ts](file:///c:/dental%20clinic/src/features/queues/schemas/queue.schemas.test.ts), [QueueWorkflow.test.tsx](file:///c:/dental%20clinic/src/features/queues/pages/QueueWorkflow.test.tsx)), `npm run typecheck`, `npm run lint`, and `npm run build`.

### Known Limitations & Follow-Up Items Preserved
- **Cross-Branch Same-Patient Overlapping Bookings:** Follow-up item from Step 6 remains tracked for review before Step 8 schedule expansion.
- **Playwright Browser E2E:** Playwright is not yet installed; end-to-end tests are deferred while Vitest component tests and live PostgreSQL/Edge Function suites pass.
- **Main Bundle Size:** Route-level `React.lazy()` isolates all new Step 7 pages cleanly; vendor chunk splitting remains an optimization candidate.
- **Next Target:** **Phase 3 — Step 8 (`Department configuration`)** — admin UI/rules for configurable working schedules, dentist/clinician availability, and room availability upon explicit owner approval.

---

## Phase 3 — Step 8: Department Configuration, Staff Schedules and Resource Availability

**Status:** Completed (Verified against local Supabase PostgreSQL + RLS + Concurrency suite, Vitest, TypeScript, ESLint, and Vite production build)

### Confirmed Operational Decisions
- **Unconfigured-Schedule & Strict Mode Policy:** Recurring working hours are enforced strictly once configured for an entity or when `require_explicit_schedule = true` is enabled; unconfigured branches, departments, clinicians, and rooms do not invent fake clinic opening hours (`seed.sql` seeds zero hours) while still enforcing exceptions and cross-branch conflicts.
- **Configurable Room Reservation Policy:** Added `departments.room_reservation_mode` (`optional`, `auto_assign`, `required`) plus optional manual `room_id` on appointments.
- **Exception Approval & Leave Privacy:** Both `BRANCH_MANAGER` (within assigned branch) and `CENTRAL_SUPER_ADMIN` hold `scheduling.approve_exceptions`; confidential `private_reason` and `review_notes` columns on `schedule_exceptions` are stripped from direct `authenticated` column `GRANT SELECT` and sanitized in `list_schedule_exceptions()` and availability errors for booking/reception staff.
- **Configurable Intervals & Turnaround Buffers:** Added per-department and per-clinician `slot_interval_minutes`, `default_duration_minutes`, and `buffer_minutes` (`0` default) backed by `system_settings` defaults.

### Database, Reservation & Booking Engine Changes
- Added [supabase/migrations/202612020008_department_scheduling_availability.sql](file:///c:/dental%20clinic/supabase/migrations/202612020008_department_scheduling_availability.sql) enabling `btree_gist` and creating `branch_working_hours`, `department_working_hours`, `employee_working_hours`, `clinician_availability_profiles`, `clinician_availability_hours`, `room_working_hours`, `schedule_exceptions`, and `appointment_resource_reservations` (with PostgreSQL GIST exclusion `excl_active_resource_reservation` across all branches).
- Extended `branches` (`require_explicit_schedule`, `default_slot_interval_minutes`, IANA timezone validation trigger), `departments` (slot/duration/buffer + room reservation mode), `rooms` (`is_reservable`, `require_explicit_schedule`, `availability_notes`), and `appointments` (`room_id`, `effective_end_at`).
- Upgraded `create_appointment()`, `reschedule_appointment()`, and `update_appointment_status()` cleanly to validate all 12 scheduling rules in branch IANA timezone (`AT TIME ZONE branch.timezone`), enforce cross-branch patient/clinician conflict prevention, synchronize active/released/completed resource reservations atomically, and log all configuration/exception/reservation events to `audit_events`.
- Added 8 granular scheduling permissions (59 total), published scheduling & reservation tables to `supabase_realtime`, and updated [permissions-matrix.md](file:///c:/dental%20clinic/docs/permissions-matrix.md), [database-design.md](file:///c:/dental%20clinic/docs/database-design.md), [development-roadmap.md](file:///c:/dental%20clinic/docs/development-roadmap.md), and [README.md](file:///c:/dental%20clinic/README.md).

### Frontend, Routing & Verification Completed
- Added [src/types/scheduling.ts](file:///c:/dental%20clinic/src/types/scheduling.ts), [schedulingService.ts](file:///c:/dental%20clinic/src/services/scheduling/schedulingService.ts), [scheduling.schemas.ts](file:///c:/dental%20clinic/src/features/scheduling/schemas/scheduling.schemas.ts), [schedulingConstants.ts](file:///c:/dental%20clinic/src/features/scheduling/utils/schedulingConstants.ts), [useSchedulingQueries.ts](file:///c:/dental%20clinic/src/features/scheduling/hooks/useSchedulingQueries.ts), [ScheduleBadges.tsx](file:///c:/dental%20clinic/src/features/scheduling/components/ScheduleBadges.tsx), [WorkingPeriodsEditorCard.tsx](file:///c:/dental%20clinic/src/features/scheduling/components/WorkingPeriodsEditorCard.tsx), and updated `organizationService`, `receptionService`, `CreateAppointmentPage`, `AppointmentDetailsPage`, `BranchDetailsPage`, `EmployeeDetailsPage`, `AppShellLayout`, and foundation readiness components.
- Lazy-loaded Step 8 scheduling routes via [lazyPages.tsx](file:///c:/dental%20clinic/src/app/router/lazyPages.tsx) and [routes.tsx](file:///c:/dental%20clinic/src/app/router/routes.tsx):
  - `/scheduling`: [SchedulingOverviewPage.tsx](file:///c:/dental%20clinic/src/features/scheduling/pages/SchedulingOverviewPage.tsx)
  - `/scheduling/branches/:branchId`: [BranchSchedulePage.tsx](file:///c:/dental%20clinic/src/features/scheduling/pages/BranchSchedulePage.tsx)
  - `/scheduling/departments/:departmentId`: [DepartmentSchedulePage.tsx](file:///c:/dental%20clinic/src/features/scheduling/pages/DepartmentSchedulePage.tsx)
  - `/scheduling/employees/:employeeId`: [EmployeeSchedulePage.tsx](file:///c:/dental%20clinic/src/features/scheduling/pages/EmployeeSchedulePage.tsx)
  - `/scheduling/rooms/:roomId`: [RoomSchedulePage.tsx](file:///c:/dental%20clinic/src/features/scheduling/pages/RoomSchedulePage.tsx)
  - `/scheduling/exceptions`: [ScheduleExceptionsPage.tsx](file:///c:/dental%20clinic/src/features/scheduling/pages/ScheduleExceptionsPage.tsx)
- Verified with live PostgreSQL/RLS/Concurrency/Timezone integration suite ([scheduling-availability-rls.test.mjs](file:///c:/dental%20clinic/tests/database/scheduling-availability-rls.test.mjs)), full regression `npm run test:db` (Steps 2–8), Vitest ([scheduling.schemas.test.ts](file:///c:/dental%20clinic/src/features/scheduling/schemas/scheduling.schemas.test.ts), [SchedulingWorkflow.test.tsx](file:///c:/dental%20clinic/src/features/scheduling/pages/SchedulingWorkflow.test.tsx), updated [ReceptionWorkflow.test.tsx](file:///c:/dental%20clinic/src/features/reception/pages/ReceptionWorkflow.test.tsx) & [FoundationHomePage.test.tsx](file:///c:/dental%20clinic/src/features/foundation/pages/FoundationHomePage.test.tsx)), `npm run typecheck`, `npm run lint`, and `npm run build`.

### Known Limitations & Deferred Follow-Up Items
- **Cross-Branch Conflict Prevention:** Completed in Step 8 for both patients and clinicians across all branches via GIST resource reservations and serialized advisory locks.
- **Playwright Browser E2E:** Installed `@playwright/test` and Chromium; real-browser E2E suite ([clinic-operational.spec.ts](file:///c:/dental%20clinic/tests/e2e/clinic-operational.spec.ts)) runs against isolated `dental_clinic_test` via `npm run test:e2e`.
- **Main Bundle Splitting & Waiting-Room Kiosk Review:** Route-level `React.lazy()` isolates all Step 8 pages cleanly; vendor chunk splitting and Step 7 kiosk token URL/rotation hardening review remain tracked in the roadmap.
- **Next Target:** **Phase 3 — Step 9 (`Digital patient journey`)** — data-driven `workflow_definitions`, `workflow_transitions`, and non-linear `patient_journeys` engine upon explicit owner approval.

---

## Local-First Operational Hardening & Test Isolation Audit

**Status:** Completed (Verified against isolated `dental_clinic_test`, live operational `dental_clinic`, Vitest, Playwright E2E, TypeScript, ESLint, and Vite build)

> **Permanent Operational System Directive:** **Dr. Sadam Speciality Dental Clinic is being developed as a real, local-first, database-backed operational system. Demonstration behavior, simulated operational data, and prototype-only implementations are prohibited. Synthetic data is permitted only in isolated automated tests. The future hosted Supabase environment must use the same production-oriented architecture and version-controlled migrations.**

- **Isolated Test Supabase Stack (`dental_clinic_test`):** Configured [tests/supabase-env/supabase/config.jsonc](file:///c:/dental%20clinic/tests/supabase-env/supabase/config.jsonc), [scripts/run-db-tests.mjs](file:///c:/dental%20clinic/scripts/run-db-tests.mjs), and [scripts/run-e2e-tests.mjs](file:///c:/dental%20clinic/scripts/run-e2e-tests.mjs) on ports `55420–55427` with safety guards in [scripts/lib/localSupabase.mjs](file:///c:/dental%20clinic/scripts/lib/localSupabase.mjs) so `npm run test:db` and `npm run test:e2e` never touch operational local `postgres`.
- **Safe Quarantine of Pre-Isolation Test Artifacts:** Created verified `pg_dump` backup, disabled the 57 leaked `test.*@dsd-clinic.local` users and 3 `NY*` test branches without disabling `trg_audit_events_immutable` or deleting `audit_events`, and cleared literal `'Placeholder — ...'` address strings to `NULL`.
- **Additive Migration `0009` ([202612020009_strict_scheduling_org_edit.sql](file:///c:/dental%20clinic/supabase/migrations/202612020009_strict_scheduling_org_edit.sql)):** Enabled strict schedule enforcement by default, removed the `07:00–20:00` slot fallback, added audited `scheduling.override_unconfigured_booking` (60th permission), `get_scheduling_configuration_status()`, and `update_organization()`.
- **UI & Diagnostics Hardening:** Added Edit Organization & Edit Branch Contact forms, `"Unconfigured"` schedule warnings + override controls in appointment booking/rescheduling, branch-IANA-timezone date defaults (`getTodayInTimezone()`), and live PostgreSQL + Auth health probe on `SystemStatusPage`.
