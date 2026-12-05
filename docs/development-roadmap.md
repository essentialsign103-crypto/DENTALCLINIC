# DR. SADAM SPECIALITY DENTAL CLINIC
# CONFIRMED ORDER OF DEVELOPMENT & BASELINE ROADMAP

**Status:** Authoritative baseline roadmap. Active implementation tracking lives in [development-progress.md](./development-progress.md) (Phase 1 Steps 1–4, Phase 2 Step 5, and Phase 3 Steps 6–8 complete; awaiting Phase 3 Step 9 approval).  

> **Permanent Operational System Directive:** **Dr. Sadam Speciality Dental Clinic is being developed as a real, local-first, database-backed operational system. Demonstration behavior, simulated operational data, and prototype-only implementations are prohibited. Synthetic data is permitted only in isolated automated tests. The future hosted Supabase environment must use the same production-oriented architecture and version-controlled migrations.**
**Authoritative Baseline Documents:**
- [System Overview & Functional Requirements](./system-overview.md)
- [Technology Overview & Architecture Specification](./technology-overview.md)

---

## 1. Purpose of This Document

This roadmap unifies the **7 Functional Development Phases** ([System Overview §23](./system-overview.md#23-development-phases)) with the **20 Technical Implementation Steps** ([Technology Overview §18](./technology-overview.md#18-implementation-order)) and reconciles cross-cutting dependencies across both specifications so that when development begins, every phase builds cleanly on a verified foundation and no requirement is missed.

---

## 2. Confirmed Order of Development (7 Phases / 20 Steps)

### Phase 1 — Foundation
*Goal: Establish the portable PostgreSQL + Supabase foundation, modular React + Vite + TypeScript frontend, authentication, organization/branch hierarchy, immutable audit infrastructure, and RBAC + RLS security.*

1. **Step 1 — Project foundation**
   - Initialize repository structure (`frontend/`, `backend/`, `database/`, `docs/`, `tests/`), TypeScript strict config, Vite, Tailwind CSS, `shadcn/ui`, React Router, TanStack Query, React Hook Form, Zod, Vitest, Playwright.
   - Establish core application shell/layout, role-aware navigation skeleton, connection-status indicator shell, and portable SQL migration workflow.
   - Provision core `system_settings` and `audit_events` foundation tables (protected from user update/delete) plus idempotency support for critical transactions.
2. **Step 2 — Authentication**
   - Integrate Supabase Auth, session management, password reset, authenticated route guards, and secure error handling (no passwords in app tables; no service-role keys in frontend).
3. **Step 3 — Organization and branches**
   - Implement `organizations`, `branches` (e.g., Addis Ababa `AA`, Dire Dawa `DD`, Haramaya `HR`, expandable without architectural changes), plus base `departments` and `rooms` tables so downstream reception/queue steps never hardcode department or room names.
4. **Step 4 — User roles and permissions**
   - Implement `user_profiles`, `employees`, `roles`, `permissions`, `user_roles`, `role_permissions`, and `employee_branch_assignments` supporting the reconciled 14 configurable initial roles (Central Super Administrator, Branch Manager, Receptionist, Dentist, Dental Assistant, Nurse, Triage Staff, Investigation / X-ray Staff, Treatment Staff, Pharmacist, Cashier, Inventory Manager, Records / Reporting Officer, Auditor) and multi-role assignment with per-employee attribution (department-specific staff scheduling/assignments are staged with Phase 3 Step 8 Department configuration).
   - Implement and test PostgreSQL Row Level Security (RLS) policies enforcing backend branch isolation and role scope.
   - **Phase 1 Exit Gate:** Auth, branch isolation RLS tests, permission matrix enforcement, and core layout verified before Phase 2 begins.

---

### Phase 2 — Patient Management
*Goal: Establish separate permanent patient identity, branch registration, visit creation, online/walk-in registration, and duplicate prevention.*

5. **Step 5 — Patient identity and registration**
   - Implemented `patients` (`DSD-P-0000125`), `patient_contacts`, `patient_branch_registrations` (`0000125-AA`, `0000125-DD` — mirroring permanent patient numeric ID before branch acronym, generated via atomic PostgreSQL transactions/sequences), `registration_requests`, and minimal `visits` (`20261202-00045-AA`) as strictly separated entities.
   - Built **Online Self-Registration** public workflow (branch selection, review step, reference number `REG-YYYYMMDD-NNNNN-<BRANCH>` + one-time verification code confirmation, status `submitted` — never auto-converted to an approved visit).
   - Built **Reception Registration** & **Existing Patient Detection** (search by Patient ID, branch registration number, full name, phone, DOB; mandatory review of suspected matches & shared family phones without auto-merging).
   - Implemented all 7 registration statuses (`submitted`, `under_review`, `awaiting_patient_information`, `duplicate_suspected`, `approved`, `rejected`, `cancelled`) with full audit logging.
   - **Phase 2 Exit Gate:** Verified atomic ID generation, duplicate-detection UX + backend checks, online-to-branch-reception isolation, Edge Function runtime, and fictional test-data unit/integration checks.

---

### Phase 3 — Clinic Operations
*Goal: Connect appointments, reception check-in, live department queues, configurable non-linear patient journeys, digital orders, return referrals, and real-time updates.*

6. **Step 6 — Reception and check-in (including Appointment Management)** *(Completed)*
   - Implemented `appointments` (`APT-YYYYMMDD-NNNNN-<BRANCH>`), `appointment_status_history`, branch-scoped booking, confirmation, rescheduling, cancellation with required reason, no-show & reinstatement tracking, provider & patient overlap prevention (`tstzrange`), and optional department-level booking (`provider_employee_id = NULL`) strictly separated from `visits` until arrival.
   - Implemented the Reception Dashboard (`/reception`), Appointments directory (`/appointments`), Booking (`/appointments/new`), Detail & Arrival Check-In (`/appointments/:appointmentId`), Walk-In Check-In (`/reception/check-in`), and atomic `check_in_patient()` RPC (verifying active branch registration, preventing accidental duplicate open same-day visits with audited repeat override + reason, routing initial department/status, idempotent replay, Supabase Realtime sync, and immutable audit events).
7. **Step 7 — Queue management** *(Completed)*
   - Implemented `queue_counters` (`AA-TRI-001` configurable template & per-branch/dept/date atomic counters), `queue_entries`, `queue_status_history`, `queue_calls`, `queue_display_tokens`, `employee_department_assignments`, and hybrid department isolation (`has_department_queue_access()`).
   - Implemented atomic check-in enqueueing, Reception Queue Board (`/reception/queue`), Department Queue Workspaces (`/department-queues`, `/department-queues/:departmentId`) supporting all 9 statuses, physical-arrival gate (`Arrived` required before `In Service`), calling/recall, skip/restore, room assignment, audited priority & emergency escalation, transfers, same-department re-entry on returning visits, Supabase Realtime + reconnect reconciliation.
   - Implemented privacy-safe **Waiting-Room Display** (`/queue-display/:branchCode/:departmentCode`) supporting authenticated staff sessions (`queues.display.view`) and scoped SHA-256-hashed kiosk tokens (`?token=...` via [queue-display](../supabase/functions/queue-display/index.ts)) displaying queue numbers, rooms, and statuses only with zero patient PII.
8. **Step 8 — Department configuration** *(Completed)*
   - Implemented configurable `branch_working_hours`, `department_working_hours`, `employee_working_hours`, `clinician_availability_profiles`, `clinician_availability_hours`, `room_working_hours`, `schedule_exceptions` (holidays, closures, special operating hours, leave, maintenance with branch/admin approval and masked leave reasons), and cross-branch PostgreSQL GIST `appointment_resource_reservations`.
   - Upgraded `create_appointment()`, `reschedule_appointment()`, `update_appointment_status()`, `CreateAppointmentPage`, and `AppointmentDetailsPage` with branch-timezone slot generation (`get_available_appointment_slots()`), configurable room reservation policies (`optional` / `auto_assign` / `required`), turnaround buffers, and cross-branch patient & clinician overlap prevention.
9. **Step 9 — Digital patient journey**
   - Implement configurable `workflow_definitions`, `workflow_transitions`, and `patient_journeys` supporting non-linear clinical paths (never hardcoded linear sequences), multi-step tracking for reception, and emergency priority escalation with mandatory reason & actor audit.
10. **Step 10 — Department orders (and Real-Time Sync)**
    - Implement `department_orders` (`ORD-000234`) and `order_events` with all 12 statuses (`Draft`, `Sent`, `Received`, `Acknowledged`, `Patient waiting`, `Patient arrived`, `In progress`, `Completed`, `Returned to requesting department`, `Rejected`, `Cancelled`, `On hold`).
    - Enforce distinction between *order sent* and *patient physically arrived*, multiple simultaneous orders, and linked **return referrals** (e.g., Dentist Room 09 → X-ray → Dentist Room 09).
    - Build department dashboards (Triage, Dentist, Investigation/X-ray, Treatment, Pharmacy, Cashier shells) wired with Supabase Realtime + authoritative database reconciliation on reconnect, plus role/branch-scoped `internal_messages` separated from clinical documentation.
    - **Phase 3 Exit Gate:** Complete multi-department journey E2E test (registration → approval → check-in → triage → dentist → order → arrival → return referral) and cross-branch isolation pass.

---

### Phase 4 — Clinical Management
*Goal: Deliver complete, auditable, tooth-level dental clinical records, investigation attachments, and prescriptions.*

11. **Step 11 — Clinical records**
    - Implement `clinical_encounters`, `medical_histories`, `allergies`, diagnoses (`diagnoses`), treatment plans (`treatment_plans`), clinical notes, follow-up instructions, and private `attachments` storage (private object storage buckets + signed short-lived URLs + PostgreSQL metadata).
    - Enforce immutability of completed clinical records (corrections preserve full audit history; every entry identifies author, date, time, visit).
12. **Step 12 — Dental chart**
    - Implement `dental_charts` using a clinic-configured consistent tooth numbering standard, supporting tooth-level examinations, tooth-level diagnoses, treatment planning, procedure history, and before/after clinical images.
13. **Step 13 — Investigation management**
    - Implement `investigations` and `investigation_results` with Investigation/X-ray dashboard, patient arrival confirmation, X-ray/result attachments, clinical findings/report, completion, and linked return to requesting clinician.
14. **Step 14 — Treatment management (and Prescriptions core)**
    - Implement `procedures` (treatment execution, progress, completion, clinical documentation) and `prescriptions` (authored in clinical encounter, routed to Pharmacy).
    - **Phase 4 Exit Gate:** Clinical record immutability, private attachment authorization, dental charting, investigation return loop, and prescription creation verified end-to-end.

---

### Phase 5 — Financial and Inventory Management
*Goal: Connect pharmacy dispensing, billing/payments/receipts, and branch inventory/stock transfers while keeping clinical and financial completion states strictly separate.*

15. **Step 15 — Pharmacy**
    - Implement `medications` and Pharmacy dashboard (prescription review, availability lookup, `dispense_prescription()` transactional workflow, dispensing status, prescription history, audit logging).
16. **Step 16 — Billing**
    - Implement `service_catalog`, `invoices`, `invoice_items`, `payments`, and `refunds`.
    - Connect treatment, investigation, and pharmacy charges to visits/services; enforce authorized discounts/refunds; record explicit payment confirmations (never mark settled just by opening an invoice); track clinical completion and financial completion separately; generate receipts, daily cash reports, and branch financial reports.
17. **Step 17 — Inventory**
    - Implement `inventory_items`, `stock_locations`, `stock_movements`, and `stock_transfers` (medications, dental materials, supplies; receiving, usage, expiry tracking, low-stock alerts, branch-specific inventory, authorized inter-branch transfers, and treatment material consumption links).
    - **Phase 5 Exit Gate:** Full financial & pharmacy/inventory lifecycle tested (charge generation → invoice → discount/payment/refund authorization → stock deduction → financial report reconciliation).

---

### Phase 6 — Management and Analytics
*Goal: Provide central and branch oversight, operational analytics, unified notifications, and auditor reporting.*

18. **Step 18 — Reports and analytics**
    - Implement Central Administration Dashboard & Branch Manager reports (total patients, new/returning patients, daily visits, active patients, branch activity, department workload, appointment attendance, waiting times, patient journey duration, completed/cancelled visits, revenue summaries, staff activity, service utilization, inventory usage, cancelled/delayed orders).
    - Support filtering by branch, department, employee, and date, authorized exports, and Auditor read-only audit reporting.
19. **Step 19 — Notifications**
    - Implement `notifications` center and real-time/event triggers for: new online registrations, registration approvals, new department orders, patient arrivals, delayed orders, emergency alerts, appointment reminders, low inventory, payments, and follow-up reminders (designed cleanly for future SMS/email/messaging adapters).
    - **Phase 6 Exit Gate:** Cross-branch reporting permissions verified, KPI calculations tested against seeded operational data, and notification/audit feeds verified.

---

### Phase 7 — Production Readiness
*Goal: Harden security, resilience, performance, backups, and operational readiness prior to using real patient data.*

20. **Step 20 — Production hardening**
    - Security testing & RLS penetration suite (cross-branch checks, privilege escalation checks, public unauthenticated access denial, direct API bypass attempts).
    - Offline & network resilience verification (explicit offline-safe workflow queue, retry, idempotency duplicate-submission protection, conflict detection, honest connectivity/failure UX).
    - Backup & recovery automation + documented **restoration test** verification.
    - Performance testing, error/uptime/auth monitoring integration (without leaking sensitive patient data), staging UAT with fictional data, staff training documentation, deployment guides, and production deployment (Cloudflare Pages + production PostgreSQL/Supabase + GitLab CI/CD).

---

## 3. Complete Entity Coverage Verification (40+ Core Entities)

Every entity required by [System Overview §21](./system-overview.md#21-main-data-entities) and [Technology Overview §5](./technology-overview.md#5-database-architecture) is accounted for:

| Domain | Entities |
| :--- | :--- |
| **Organization** | `organizations`, `branches`, `departments`, `rooms` |
| **Users & RBAC** | `auth.users` (provider), `user_profiles`, `employees`, `roles`, `permissions`, `user_roles`, `role_permissions`, `employee_branch_assignments`, `employee_department_assignments`, `employee_working_hours`, `clinician_availability_profiles`, `clinician_availability_hours` |
| **Patients & Visits** | `patients`, `patient_contacts`, `patient_branch_registrations`, `registration_requests`, `appointments`, `appointment_resource_reservations`, `visits` |
| **Clinic Operations** | `queue_entries`, `queue_counters`, `queue_calls`, `branch_working_hours`, `department_working_hours`, `room_working_hours`, `schedule_exceptions`, `patient_journeys`, `department_orders`, `order_events`, `workflow_definitions`, `workflow_transitions` |
| **Clinical** | `clinical_encounters`, `medical_histories`, `allergies`, `dental_charts`, `diagnoses`, `treatment_plans`, `procedures`, `investigations`, `investigation_results`, `prescriptions`, `medications` |
| **Finance** | `service_catalog`, `invoices`, `invoice_items`, `payments`, `refunds` |
| **Inventory** | `inventory_items`, `stock_locations`, `stock_movements`, `stock_transfers` |
| **Communication** | `notifications`, `internal_messages`, `attachments` |
| **Governance** | `audit_events`, `system_settings` |

---

## 4. Mandatory Per-Module Execution Protocol

Before writing code for any step/module:
1. Read the relevant sections of [system-overview.md](./system-overview.md) and [technology-overview.md](./technology-overview.md).
2. Define/verify the PostgreSQL schema & version-controlled migration.
3. Define role & branch permissions and RLS policies.
4. Define server-side transactional operations and validation rules.
5. Define Zod schemas, loading, empty, success, and failure states (including offline/retry behavior).
6. Design and implement modular TypeScript frontend feature slice (`src/features/<module>/`).
7. Write and run Vitest unit/component tests, RLS/security checks, and Playwright E2E journeys using fictional data only.
8. Update technical documentation in `docs/` (`database-design.md`, `workflow-specification.md`, `permissions-matrix.md`, `api-documentation.md`, etc.).

---

## 5. Clarifications to Confirm Before Locking Irreversible Decisions

Per [Technology Overview §20](./technology-overview.md#20-instructions-to-the-ai-development-team), confirm these details with the user before finalizing the corresponding migrations/modules:
1. **Tooth Numbering Standard (Phase 4 / Step 12):** Recommend **FDI World Dental Federation (ISO 3950)** as clinic default (configurable in `system_settings`), vs Universal (1–32 / A–T).
2. **Branch Registration Numbering Sequence (Confirmed in Step 5):** Mirrors the patient's permanent 7-digit sequence (`DSD-P-0000125` → `0000125-AA` at Addis Ababa, `0000125-DD` at Dire Dawa).
3. **Daily Visit Number Reset & Timezone (Confirmed in Step 5):** `YYYYMMDD-NNNNN-BRANCH` daily per-branch counter in branch timezone (`Africa/Addis_Ababa`, UTC+3), paired with optional minimal walk-in visit creation (`registered` status) in Step 5 while deferring check-in/queues to Step 6.
4. **Online Registration Reference Number & Status Lookup (Confirmed in Step 5):** `REG-YYYYMMDD-NNNNN-<BRANCH>` plus one-time SHA-256-hashed verification secret enabling strictly non-PII status lookup alongside all 7 registration statuses.
5. **Appointment Overlap & Repeat Same-Day Check-In Rules (Confirmed in Step 6, Extended Cross-Branch in Step 8):** Strict PostgreSQL `tstzrange` overlap prevention and `appointment_resource_reservations` GIST exclusion constraints enforce active booking isolation for patients and clinicians across ALL clinic branches (plus per-room locks when reserved or required), while allowing department-level bookings (`provider_employee_id = NULL` / `room_reservation_mode = 'optional'`). Duplicate open same-day check-ins (`checked_in`, `awaiting_next_step`, `in_progress`) remain blocked unless reception explicitly authorizes a repeat visit with a documented reason (`>= 3` chars).
6. **Hybrid Department Queue Access & Tokenized Kiosk Waiting Display (Confirmed in Step 7):** Clinical department queues enforce `employee_department_assignments` when configured and fall back to clinical role `default_department_type` when unset (while Reception, Managers, Reporting, and Auditor hold branch-wide `queues.view_all_departments`). Public TV waiting displays require either an authenticated `queues.display.view` session or a scoped rotatable kiosk token (`?token=...`) via the zero-PII `queue-display` Edge Function.
7. **Department Configuration, Schedules, Exceptions & Buffers (Confirmed in Step 8):** (a) Unconfigured branches/departments/clinicians/rooms allow fallback booking (still validating active status, exceptions, and cross-branch conflicts) until explicit recurring schedules are saved or `require_explicit_schedule = true` is toggled — zero assumed clinic opening hours are seeded; (b) `departments.room_reservation_mode` supports `'optional'`, `'auto_assign'`, and `'required'`; (c) both `BRANCH_MANAGER` (branch-scoped) and `CENTRAL_SUPER_ADMIN` hold `scheduling.approve_exceptions`, while private leave reasons remain masked from reception/booking staff; (d) slot grids, default durations, and turnaround buffers (`0` min default) are configurable per department & clinician.
8. **Billing & Checkout Gate Rules (Phase 3–5 / Steps 9, 16):** Confirm whether services can require prepayment, post-treatment cashier settlement, or branch-configurable rules with emergency bypass.
9. **Offline-Permitted Workflows (Phase 1 / Phase 7):** Confirm which forms can queue offline safely (e.g., draft intake / non-final clinical notes) vs operations requiring live central DB confirmation (ID minting, approvals, payments, refunds, permission changes).
