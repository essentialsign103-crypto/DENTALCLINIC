# Dr. Sadam Speciality Dental Clinic — Workspace Memory & Engineering Charter

This workspace is the authoritative base for the **Dr. Sadam Speciality Dental Clinic — Multi-Branch Digital Clinic Management System**.

> **Current Status:** Specification baseline & development order confirmed in memory. **Do NOT build or scaffold application code unless the user explicitly instructs to start a phase/step.**

> **Permanent Operational System Directive (Mandatory for Every Phase):**  
> **Dr. Sadam Speciality Dental Clinic is being developed as a real, local-first, database-backed operational system. Demonstration behavior, simulated operational data, and prototype-only implementations are prohibited. Synthetic data is permitted only in isolated automated tests. The future hosted Supabase environment must use the same production-oriented architecture and version-controlled migrations.**

---

## 1. Authoritative Baseline Documents (Must Read Before Any Design or Code)

Always treat these documents as the source of truth:
- Full functional requirements: [docs/system-overview.md](docs/system-overview.md)
- Full technical architecture: [docs/technology-overview.md](docs/technology-overview.md)
- Confirmed phase/step roadmap & entity checklist: [docs/development-roadmap.md](docs/development-roadmap.md)

---

## 2. Non-Negotiable Architecture & Domain Rules

1. **Multi-Branch & Portable Foundation**
   - Stack: **React + Vite + TypeScript** (`Tailwind CSS`, `shadcn/ui`, `React Router`, `TanStack Query`, `React Hook Form`, `Zod`, `Recharts`), **Supabase + PostgreSQL**, **Cloudflare Pages**, **GitLab**, **Vitest + Playwright**.
   - Keep business logic portable in standard PostgreSQL / SQL and clean service abstractions — never lock core business rules to proprietary hosting features.
   - Never hardcode branch names/codes (e.g., `AA`, `DD`, `HR`), department names, room names/numbers (e.g., `Room 09`), employee names, or patient IDs.

2. **Strict Patient & Clinical Identity Separation**
   - Keep `patients` (permanent ID: `DSD-P-0000125`), `patient_branch_registrations` (`0000125-AA`, numeric part before branch acronym), `visits` (`20261202-00045-AA`), and `department_orders` (`ORD-000234`) as distinct tables/entities.
   - Generate all patient, registration, visit, and order numbers in atomic backend PostgreSQL sequences/transactions — **never** in the frontend.
   - Online self-registrations must require branch reception review/verification and must **never** auto-convert into approved clinic visits.
   - Always check for existing patient matches before creating a new patient record; never auto-merge patients solely on matching name or phone.

3. **Configurable Non-Linear Patient Journey & Orders**
   - Workflows and department transitions must be data-driven (`workflow_definitions`, `workflow_transitions`), never a hardcoded linear path.
   - Support simultaneous orders, explicit arrival confirmation (`Sent` vs `Patient arrived`), linked **return referrals** (e.g., `Dentist Room 09 -> X-ray -> Dentist Room 09`), and audited emergency priority overrides.
   - Waiting-room displays must show queue numbers, room, and status **only** — never expose patient names, diagnoses, or sensitive clinical details.

4. **Security, RBAC, Branch Isolation & Auditability**
   - Enforce Role-Based Access Control and branch/department isolation in **PostgreSQL RLS and backend functions**, never just in the UI.
   - Support all 11 roles (`Central Super Administrator`, `Branch Manager`, `Receptionist`, `Triage Staff`, `Dentist`, `Investigation Staff`, `Treatment Staff`, `Pharmacist`, `Cashier`, `Inventory Manager`, `Auditor`) and multi-role users with full per-employee action attribution.
   - Never expose service-role keys in frontend code or store passwords in application tables.
   - Completed clinical records must never be silently overwritten; corrections must preserve audit history.
   - Protect `audit_events` from modification or deletion by ordinary users.
   - Track clinical completion and financial completion independently; never mark an invoice settled merely by opening it.
   - Use private storage buckets and short-lived authorized URLs for clinical files/X-rays.
   - **Never** use real patient data in development or staging.

5. **Network & Offline Resilience**
   - Provide clear connection status, idempotency keys against duplicate submissions, conflict detection, and safe sync for explicitly approved offline workflows. Never pretend a critical transaction is saved if central database confirmation has not succeeded.

---

## 3. Confirmed Order of Development (Execute Sequentially, Never Out of Order)

Follow [docs/development-roadmap.md](docs/development-roadmap.md) strictly — do not advance to the next phase/step until the current one is implemented, documented, and passes its tests:

- **Phase 1 — Foundation:**
  1. Project foundation (shell, tooling, `audit_events` + `system_settings` core, idempotency foundation)
  2. Authentication
  3. Organization and branches (plus base `departments` & `rooms` schema)
  4. User roles and permissions (RBAC + PostgreSQL RLS + branch isolation tests)
- **Phase 2 — Patient Management:**
  5. Patient identity and registration (permanent ID, branch registration, duplicate detection, online & walk-in registration, visit creation)
- **Phase 3 — Clinic Operations:**
  6. Reception and check-in (including appointment booking/arrival distinction)
  7. Queue management (live queues + privacy-safe waiting-room display)
  8. Department configuration (configurable rooms, staff/dentist schedules, availability)
  9. Digital patient journey (configurable non-linear workflow engine & emergency priority)
  10. Department orders (all 12 statuses, arrival confirmation, return referrals, Realtime + reconciliation)
- **Phase 4 — Clinical Management:**
  11. Clinical records (encounters, medical history, allergies, immutable audit history, private attachments)
  12. Dental chart (tooth-level exam/diagnoses/procedures/images)
  13. Investigation management (X-ray/lab orders, findings, linked clinician return)
  14. Treatment management (procedures + prescriptions)
- **Phase 5 — Financial and Inventory Management:**
  15. Pharmacy (prescription review, dispensing, stock integration)
  16. Billing (service catalog, invoices, authorized discounts/payments/refunds, receipts)
  17. Inventory (medications, dental materials, expiry, low-stock alerts, branch transfers)
- **Phase 6 — Management and Analytics:**
  18. Reports and analytics (Central & Branch dashboards, operational/financial/audit reports)
  19. Notifications (in-app operational/clinical/inventory/appointment alerts)
- **Phase 7 — Production Readiness:**
  20. Production hardening (security/RLS testing, offline/retry verification, backup & tested restoration, performance testing, UAT, training, production deployment)

---

## 4. Per-Module Checklist Before Coding

1. Read relevant sections in [docs/system-overview.md](docs/system-overview.md) and [docs/technology-overview.md](docs/technology-overview.md).
2. Check unresolved clarifications in [docs/development-roadmap.md §5](docs/development-roadmap.md#5-clarifications-to-confirm-before-locking-irreversible-decisions) and ask before locking irreversible choices.
3. Design schema/migration -> RBAC/RLS -> backend transactional operations -> Zod/server validation -> UI states (loading/empty/error/success) -> modular TypeScript slice -> Vitest + Playwright + security tests -> update `docs/`.
