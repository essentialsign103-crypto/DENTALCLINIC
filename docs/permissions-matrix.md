# Role and Permission Matrix (Phase 1 Step 4 + Phase 2 Step 5 + Phase 3 Steps 6–8)

**Project:** Dr. Sadam Speciality Dental Clinic — Multi-Branch Digital Clinic Management System  
**Authoritative Migrations:** [202612020004_rbac_employees_rls.sql](../supabase/migrations/202612020004_rbac_employees_rls.sql), [202612020005_patients_registrations.sql](../supabase/migrations/202612020005_patients_registrations.sql), [202612020006_reception_appointments_checkin.sql](../supabase/migrations/202612020006_reception_appointments_checkin.sql), [202612020007_queue_management.sql](../supabase/migrations/202612020007_queue_management.sql), [202612020008_department_scheduling_availability.sql](../supabase/migrations/202612020008_department_scheduling_availability.sql)

This document defines the initial configurable role catalog, granular permission codes, least-privilege defaults, and backend enforcement rules implemented in Phase 1 Step 4. All roles and role-permission mappings are stored dynamically in PostgreSQL (`public.roles`, `public.permissions`, `public.role_permissions`) — no role checks or branch privileges are hardcoded to fixed employee IDs or branch codes.

---

## 1. Initial Role Catalog (14 Configurable Roles)

Reconciled from Step 4 staff governance requirements and [docs/system-overview.md §14](./system-overview.md#14-staff-roles-and-access-control) (`Triage Staff`, `Treatment Staff`, and `Auditor` included alongside `Dental Assistant`, `Nurse`, and `Records / Reporting Officer`):

| Role Code | Display Name | Scope | System Role | Primary Domain Purpose |
| --- | --- | --- | --- | --- |
| `CENTRAL_SUPER_ADMIN` | Central Super Administrator | `global` | `true` | Organization-wide governance, branch creation/configuration, user/role administration, and authorized cross-branch oversight |
| `BRANCH_MANAGER` | Branch Manager | `branch` | `true` | Operational oversight, staff directory viewing, department/room configuration, and branch reporting within assigned branches |
| `RECEPTIONIST` | Receptionist | `branch` | `false` | Registration review/verification, appointments, check-in, and routing within assigned branches |
| `DENTIST` | Dentist | `branch` | `false` | Clinical examination, diagnosis, dental charting, treatment plans, clinical orders, and follow-up within assigned branches |
| `DENTAL_ASSISTANT` | Dental Assistant | `branch` | `false` | Chairside dental assistance and clinical support within assigned branches |
| `NURSE` | Nurse | `branch` | `false` | Nursing care, vitals support, and clinical assistance within assigned branches |
| `TRIAGE_STAFF` | Triage Staff | `branch` | `false` | Triage queue assessment, vitals capture, and clinical routing within assigned branches |
| `INVESTIGATION_XRAY_STAFF` | Investigation / X-ray Staff | `branch` | `false` | Investigation queue, arrival verification, imaging/reports, and return referrals within assigned branches |
| `TREATMENT_STAFF` | Treatment Staff | `branch` | `false` | Treatment queue, procedure execution, and treatment documentation within assigned branches |
| `PHARMACIST` | Pharmacist | `branch` | `false` | Prescription review, dispensing, and pharmacy stock management within assigned branches |
| `CASHIER` | Cashier | `branch` | `false` | Invoices, payment confirmation, receipts, and authorized billing operations within assigned branches |
| `INVENTORY_MANAGER` | Inventory Manager | `branch` | `false` | Stock management, movements, expiry alerts, and branch inventory reporting |
| `RECORDS_REPORTING_OFFICER` | Records / Reporting Officer | `branch` | `false` | Operational records oversight and branch reporting within authorized branches |
| `AUDITOR` | Auditor | `global` | `true` | Strict read-only access to immutable `audit_events`, permission matrix inspection, and cross-branch operational/financial oversight |

---

## 2. Granular Permission Catalog (29 Permissions Across 10 Modules)

Permissions are grouped by domain module (`public.permissions`):

| Module | Permission Code | Description |
| --- | --- | --- |
| `organization` | `organization.view` | View central organization profile and overview |
| `organization` | `organization.manage` | Edit central organization configuration |
| `branches` | `branches.view` | View clinic branches within authorized scope |
| `branches` | `branches.manage` | Create, update, and activate/deactivate clinic branches |
| `departments` | `departments.view` | View departments within authorized branches |
| `departments` | `departments.manage` | Create and manage departments within authorized branches |
| `rooms` | `rooms.view` | View rooms within authorized branches |
| `rooms` | `rooms.manage` | Create, configure, and update rooms within authorized branches |
| `employees` | `employees.view` | View staff directory and branch assignments within authorized scope |
| `employees` | `employees.create` | Provision new employee accounts and profiles |
| `employees` | `employees.update` | Update employee profile details and branch assignments |
| `employees` | `employees.deactivate` | Activate or deactivate employee accounts |
| `roles` | `roles.assign` | Assign roles to employees within authorized scope |
| `roles` | `roles.revoke` | Revoke role assignments from employees |
| `roles` | `permissions.view` | View role definitions and permission catalogs |
| `roles` | `roles_permissions.manage` | Create custom roles and modify role-permission mappings |
| `audit` | `audit_logs.view` | Read immutable system audit history within authorized scope |
| `reports` | `reports.branch.view` | View branch-level operational and financial reports |
| `reports` | `reports.cross_branch.view` | View consolidated organization-wide cross-branch reports |
| `patients` | `patients.view` | View patient profiles and permitted demographic details |
| `patients` | `patients.search` | Search global/branch patients and inspect possible duplicate matches |
| `patients` | `patients.create` | Create new permanent global patient records |
| `patients` | `patients.update` | Update permitted patient demographic and contact details |
| `patients` | `patient_registrations.view` | View branch patient registrations and incoming registration requests |
| `patients` | `patient_registrations.create` | Register existing or new walk-in patients at authorized branches |
| `patients` | `patient_registrations.verify` | Review duplicates, verify online requests, and approve branch registrations |
| `patients` | `patient_registrations.reject` | Mark awaiting info, suspect duplicate, reject, or cancel registration requests |
| `visits` | `visits.view` | View patient visits within authorized branches |
| `visits` | `visits.create` | Open minimal walk-in visit records for registered patients |

---

## 3. Initial Role-to-Permission Matrix

Legend: `Yes` = granted by default in migrations; `-` = not granted by default (follows least privilege).

| Permission Code | `CENTRAL_SUPER_ADMIN` | `BRANCH_MANAGER` | `RECEPTIONIST` | `AUDITOR` | `RECORDS_REPORTING_OFFICER` | `INVENTORY_MANAGER` | Other Clinical/Ancillary Roles* |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `organization.view` | Yes | Yes | - | Yes | Yes | - | - |
| `organization.manage` | Yes | - | - | - | - | - | - |
| `branches.view` | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| `branches.manage` | Yes | - | - | - | - | - | - |
| `departments.view` | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| `departments.manage` | Yes | Yes | - | - | - | - | - |
| `rooms.view` | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| `rooms.manage` | Yes | Yes | - | - | - | - | - |
| `employees.view` | Yes | Yes | - | Yes | - | - | - |
| `employees.create` | Yes | - | - | - | - | - | - |
| `employees.update` | Yes | - | - | - | - | - | - |
| `employees.deactivate` | Yes | - | - | - | - | - | - |
| `roles.assign` | Yes | - | - | - | - | - | - |
| `roles.revoke` | Yes | - | - | - | - | - | - |
| `permissions.view` | Yes | - | - | Yes | - | - | - |
| `roles_permissions.manage` | Yes | - | - | - | - | - | - |
| `audit_logs.view` | Yes | - | - | Yes | - | - | - |
| `reports.branch.view` | Yes | Yes | - | Yes | Yes | Yes | - |
| `reports.cross_branch.view` | Yes | - | - | Yes | - | - | - |
| `patients.view` | Yes | Yes | Yes | Yes | Yes | - | - |
| `patients.search` | Yes | Yes | Yes | - | Yes | - | - |
| `patients.create` | Yes | Yes | Yes | - | - | - | - |
| `patients.update` | Yes | Yes | Yes | - | - | - | - |
| `patient_registrations.view` | Yes | Yes | Yes | Yes | Yes | - | - |
| `patient_registrations.create` | Yes | Yes | Yes | - | - | - | - |
| `patient_registrations.verify` | Yes | Yes | Yes | - | - | - | - |
| `patient_registrations.reject` | Yes | Yes | Yes | - | - | - | - |
| `visits.view` | Yes | Yes | Yes | Yes | Yes | - | - |
| `visits.create` | Yes | Yes | Yes | - | - | - | - |

### Phase 3 — Step 6: Reception, Appointments & Check-In Permissions

| Permission Code | Central Admin | Branch Manager | Receptionist | Records / Reporting | Auditor (Read-Only) | Clinical & Ancillary Roles* |
| --- | :---: | :---: | :---: | :---: | :---: | :---: |
| `reception.dashboard.view` | Yes | Yes | Yes | - | Yes | - |
| `appointments.view` | Yes | Yes | Yes | Yes | Yes | - |
| `appointments.create` | Yes | Yes | Yes | - | - | - |
| `appointments.update` | Yes | Yes | Yes | - | - | - |
| `appointments.reschedule` | Yes | Yes | Yes | - | - | - |
| `appointments.cancel` | Yes | Yes | Yes | - | - | - |
| `visits.check_in` | Yes | Yes | Yes | - | - | - |

*\*Other Clinical & Ancillary Branch Roles (`DENTIST`, `DENTAL_ASSISTANT`, `NURSE`, `TRIAGE_STAFF`, `INVESTIGATION_XRAY_STAFF`, `TREATMENT_STAFF`, `PHARMACIST`, `CASHIER`) do not receive broad `patients.view` or `appointments` access until their clinical modules arrive; active clinicians are listed safely as schedulable providers via `list_branch_appointment_providers(branch_id)`.*

### Phase 3 — Step 7: Digital Queue & Waiting-Room Display Permissions (15 New Permissions; 51 Total)

| Permission Code | `CENTRAL_SUPER_ADMIN` | `BRANCH_MANAGER` | `RECEPTIONIST` | `TRIAGE_STAFF` / `DENTIST` / `TREATMENT_STAFF` | `INVESTIGATION_XRAY_STAFF` / `PHARMACIST` / `CASHIER` | `DENTAL_ASSISTANT` / `NURSE` | `AUDITOR` / `RECORDS_REPORTING` |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `queues.view` | Yes | Yes | Yes | Yes (Dept*) | Yes (Dept*) | Yes (Dept*) | Yes |
| `queues.view_all_departments` | Yes | Yes | Yes | - | - | - | Yes |
| `queues.create` | Yes | Yes | Yes | Yes (`TRIAGE_STAFF`, `DENTIST`) | - | - | - |
| `queues.call` | Yes | Yes | Yes | Yes (Dept*) | Yes (Dept*) | Yes (Dept*) | - |
| `queues.recall` | Yes | Yes | Yes | Yes (Dept*) | Yes (Dept*) | Yes (Dept*) | - |
| `queues.acknowledge_arrival` | Yes | Yes | Yes | Yes (Dept*) | Yes (Dept*) | Yes (Dept*) | - |
| `queues.start_service` | Yes | Yes | - | Yes (Dept*) | Yes (Dept*) | - | - |
| `queues.complete_service` | Yes | Yes | - | Yes (Dept*) | Yes (Dept*) | - | - |
| `queues.skip` | Yes | Yes | Yes | Yes (Dept*) | Yes (Dept*) | - | - |
| `queues.transfer` | Yes | Yes | Yes | Yes (Dept*) | - | - | - |
| `queues.assign_room` | Yes | Yes | Yes | Yes (Dept*) | Yes (Dept*) | Yes (Dept*) | - |
| `queues.change_priority` | Yes | Yes | Yes | Yes (Dept*) | - | - | - |
| `queues.emergency_override` | Yes | Yes | - | Yes (Dept*) | - | - | - |
| `queues.display.view` | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| `queues.display.manage` | Yes | Yes | Yes | - | - | - | - |

*\*`Dept*` enforces Hybrid Department Isolation (`has_department_queue_access(branch_id, department_id)`): when explicit `employee_department_assignments` rows exist for that employee in the branch, access is restricted strictly to those explicitly assigned departments; otherwise it defaults automatically to departments whose `department_type` matches the staff role's `default_department_type`. `INVENTORY_MANAGER` receives zero queue permissions.*

### Phase 3 — Step 8 & Hardening: Department Configuration, Schedules & Override Permissions (9 New Permissions; 60 Total)

| Permission Code | `CENTRAL_SUPER_ADMIN` | `BRANCH_MANAGER` | `RECEPTIONIST` | Clinical Roles* | `RECORDS_REPORTING_OFFICER` | `AUDITOR` (Read-Only) | `INVENTORY_MANAGER` |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `scheduling.view` | Yes | Yes | Yes (Masked**) | Yes (Masked**) | Yes (Masked**) | Yes (Masked**) | - |
| `scheduling.manage_branch` | Yes | Yes (Branch) | - | - | - | - | - |
| `scheduling.manage_department` | Yes | Yes (Branch) | - | - | - | - | - |
| `scheduling.manage_employee` | Yes | Yes (Branch) | - | - | - | - | - |
| `scheduling.manage_clinician` | Yes | Yes (Branch) | - | - | - | - | - |
| `scheduling.manage_room` | Yes | Yes (Branch) | - | - | - | - | - |
| `scheduling.manage_exceptions` | Yes | Yes (Branch) | - | - | - | - | - |
| `scheduling.approve_exceptions` | Yes | Yes (Branch) | - | - | - | - | - |
| `scheduling.override_unconfigured_booking` | Yes | Yes (Branch) | - | - | - | - | - |

*\*`Clinical Roles` cover `DENTIST`, `DENTAL_ASSISTANT`, `NURSE`, `TRIAGE_STAFF`, `INVESTIGATION_XRAY_STAFF`, `TREATMENT_STAFF`, `PHARMACIST`, `CASHIER`.*  
*\*\*`Masked**`: `private_reason` and `review_notes` on `schedule_exceptions` are excluded from authenticated direct-table column `GRANT SELECT` and stripped to `NULL` (with employee/clinician leave titles sanitized to `public_label`, e.g. `Staff Unavailable`) unless the caller holds `scheduling.manage_exceptions`, `scheduling.approve_exceptions`, or is viewing their own leave.*

---

## 4. Enforcement & Governance Guarantees

1. **PostgreSQL Enforcement First:** Every sensitive table query and `SECURITY DEFINER` RPC checks `is_active_user()`, `has_branch_access(branch_id)`, and `has_permission(permission_code, branch_id)` directly in SQL. UI permission checks (`hasPermission(...)`) are strictly presentation helpers.
2. **Branch-Scoped Integrity (`validate_user_role_assignment` trigger):**
   - `branch` roles (`role_scope = 'branch'`) require a non-null `branch_id` **and** an active matching row in `employee_branch_assignments`.
   - `global` roles (`role_scope = 'global'`, i.e., `CENTRAL_SUPER_ADMIN`, `AUDITOR`, or future global roles) must have `branch_id IS NULL`.
   - When a branch assignment is deactivated via `set_employee_branch_assignments`, active branch-scoped `user_roles` in removed branches are automatically revoked and audited.
3. **Self-Service Privilege Escalation Prevention:** Direct `INSERT` / `UPDATE` / `DELETE` on `employees`, `roles`, `permissions`, `role_permissions`, `employee_branch_assignments`, and `user_roles` are revoked from `PUBLIC`, `anon`, and `authenticated`. `Branch Manager` and other non-central roles cannot assign `global` roles or grant permissions across unassigned branches.
4. **Anti-Lockout Safeguards:**
   - `set_employee_active_status` and `revoke_employee_role` block deactivating or revoking the last remaining active `CENTRAL_SUPER_ADMIN`.
   - `set_role_permissions` blocks removing any of the 8 essential governance permissions (`employees.view`, `employees.create`, `employees.update`, `employees.deactivate`, `roles.assign`, `roles.revoke`, `permissions.view`, `roles_permissions.manage`) from `CENTRAL_SUPER_ADMIN`.
5. **Auditor Separation of Duties:** `AUDITOR` has strictly read-only cross-branch access (`audit_logs.view`, `employees.view`, `permissions.view`, `reports.cross_branch.view`, `reception.dashboard.view`, `appointments.view`, and organization/branch/department/room read policies) and holds zero write/create/update/delete permissions anywhere in the database.
