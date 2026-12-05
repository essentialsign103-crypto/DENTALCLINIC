# DR. SADAM SPECIALITY DENTAL CLINIC
# COMPLETE TECHNOLOGY OVERVIEW
## Technical Architecture and Development Specification

---

## 1. Technical Vision

The system must be built using modern, maintainable, secure, and scalable technologies.

The architecture must support:

- Multiple branches.
- Many employees.
- Many concurrent patients.
- Real-time department communication.
- Secure clinical records.
- Large amounts of historical data.
- Future integrations.
- Future database upgrades.
- Migration to a rented or enterprise infrastructure provider.

The most important technical principle is:

**The application must not depend on one hosting provider or one database company's proprietary features for its fundamental business logic.**

We want to be able to upgrade infrastructure without rebuilding the entire application.

---

## 2. Recommended Technology Stack

### Frontend

**React + Vite + TypeScript**

Responsibilities:
- Application interface.
- Patient registration pages.
- Employee dashboards.
- Department workspaces.
- Patient journey visualization.
- Queue interfaces.
- Management dashboards.

Supporting tools:

- Tailwind CSS — styling.
- shadcn/ui — reusable interface components.
- React Router — application navigation.
- TanStack Query — server data fetching and caching.
- React Hook Form — form management.
- Zod — frontend input validation.
- Recharts — reporting and analytics charts.

### Backend and database

**Supabase + PostgreSQL**

Responsibilities:
- Database storage.
- Authentication.
- Authorization integration.
- Real-time updates.
- Secure file storage.
- Server-side business logic.

PostgreSQL is the primary data foundation.

The system must use standard PostgreSQL data structures and carefully designed database migrations so that the database can later be moved to another PostgreSQL hosting provider.

### Hosting

**Cloudflare Pages**

Responsibilities:
- Host the React frontend.
- Deliver static application assets.
- Support production and preview deployments.
- Connect the application to the backend.

The database and backend services remain separate from the frontend hosting.

### Source control

**GitLab**

Responsibilities:
- Store source code.
- Track changes.
- Maintain branches.
- Review code.
- Run automated tests.
- Manage deployment pipelines.

### Development environment

- Visual Studio Code.
- Node.js LTS.
- npm.
- Git.
- GitLab.
- Supabase CLI.
- PostgreSQL tools.
- Browser developer tools.

---

## 3. High-Level Architecture

The architecture should follow this structure:

PATIENTS AND EMPLOYEES  
↓  
REACT + TYPESCRIPT APPLICATION  
↓  
APPLICATION SERVICE / DATA ACCESS LAYER  
↓  
AUTHENTICATION AND AUTHORIZATION  
↓  
BACKEND BUSINESS LOGIC  
↓  
POSTGRESQL DATABASE  
↓  
FILE STORAGE / REAL-TIME EVENTS / BACKUPS

### Important architecture rule

The frontend must never directly control critical business rules.

Examples of critical operations:

- Creating permanent patient IDs.
- Approving registrations.
- Creating visits.
- Moving patients between departments.
- Assigning orders.
- Recording payments.
- Changing permissions.
- Performing financial corrections.

These operations must be validated and executed by trusted backend logic.

---

## 4. Frontend Architecture

Use a modular frontend structure.

Suggested folder organization:

```text
src/
  app/
    router/
    providers/
    layouts/

  components/
    ui/
    shared/
    forms/
    tables/

  features/
    authentication/
    dashboard/
    patients/
    registration/
    appointments/
    reception/
    queues/
    patient-journey/
    departments/
    clinical-records/
    dental-chart/
    investigations/
    treatment/
    pharmacy/
    billing/
    inventory/
    staff/
    branches/
    reports/
    notifications/
    settings/

  services/
    api/
    auth/
    realtime/

  hooks/
  types/
  schemas/
  utils/

  styles/
```

Each feature should contain its own:

- Components.
- Pages.
- Data access.
- Validation schemas.
- Types.
- Business interface logic.
- Tests.

Do not put the entire application into one large component.

### Interface design principles

- Professional clinical interface.
- Clear visual hierarchy.
- Simple navigation.
- Responsive layouts.
- Fast search.
- Accessible forms.
- Clear status indicators.
- Consistent tables.
- Useful empty states.
- Clear loading and error states.

The interface should prioritize speed and clarity because reception and clinical employees use it throughout the day.

---

## 5. Database Architecture

Use PostgreSQL as the main relational database.

### Core database groups

**Organization**
- organizations
- branches
- departments
- rooms

**Users and permissions**
- user_profiles
- employees
- roles
- permissions
- user_roles
- role_permissions
- employee_branch_assignments

**Patient management**
- patients
- patient_contacts
- patient_branch_registrations
- registration_requests
- appointments
- visits

**Clinic operations**
- queues
- patient_journeys
- department_orders
- order_events
- workflow_definitions
- workflow_transitions

**Clinical**
- clinical_encounters
- medical_histories
- allergies
- dental_charts
- diagnoses
- treatment_plans
- procedures
- investigations
- investigation_results
- prescriptions

**Finance**
- service_catalog
- invoices
- invoice_items
- payments
- refunds

**Inventory**
- inventory_items
- stock_movements
- stock_locations
- stock_transfers

**Communication**
- notifications
- internal_messages
- attachments

**Governance**
- audit_events
- system_settings

### Database rules

1. Use UUID primary keys for internal record identity.
2. Use separate human-readable patient, visit, and order numbers.
3. Use foreign keys to protect relationships.
4. Use indexes for frequently searched fields.
5. Add created_at and updated_at timestamps.
6. Store branch ownership on branch-specific records.
7. Use database transactions for critical operations.
8. Prevent duplicate submissions using unique constraints and idempotency keys where appropriate.
9. Use soft deletion only where justified and retain appropriate audit records.
10. Maintain version-controlled database migrations.

### Patient identity design

The patient table stores permanent patient identity.

The patient branch registration table stores branch-specific registration.

The visits table stores individual visits.

The orders table stores department-to-department requests.

Do not combine these four concepts into one table.

### Number generation

Patient and visit numbers must be generated on the backend.

Use PostgreSQL sequences or transactional counters.

The frontend requests a new patient or visit operation and receives the generated number.

Never generate a permanent identity by counting frontend records.

---

## 6. Authentication and Authorization

Use Supabase Auth initially.

Every employee must authenticate before accessing the operational system.

### Authorization model

Use role-based access control combined with branch and department assignments.

A user's access decision must consider:

- Who is the user?
- What role do they have?
- Which branch are they assigned to?
- Which department can they access?
- What action are they trying to perform?
- Is the record within their permitted scope?

### Database protection

Use PostgreSQL Row Level Security (RLS) for records that require access restrictions.

Important:

RLS policies must be carefully tested.

Never rely only on frontend navigation or hidden buttons to protect patient records.

Service-role credentials must never be exposed in browser code.

Administrative operations must run through trusted backend functions.

---

## 7. Backend Business Logic

The system should use database functions, secure server-side functions, and transactional operations for critical workflows.

Examples:

- submit_registration_request()
- approve_registration_request()
- create_or_match_patient()
- create_patient_visit()
- check_in_patient()
- create_department_order()
- acknowledge_department_order()
- record_patient_arrival()
- start_department_service()
- complete_department_order()
- return_patient_to_requesting_department()
- create_invoice()
- record_payment()
- dispense_prescription()

These are conceptual operation names, not pre-existing functions.

Each operation must validate its input, user permission, branch scope, and current record status.

### Transaction example

When a patient is checked in:

1. Validate the receptionist's permission.
2. Confirm the patient and branch.
3. Confirm the visit is eligible for check-in.
4. Generate the visit number.
5. Create the visit record.
6. Create the initial queue or workflow entry.
7. Record the audit event.
8. Commit all related changes together.

If a required step fails, the transaction should not leave the patient in a partially created state.

---

## 8. Real-Time Communication

Use Supabase Realtime initially for appropriate live updates.

Examples:

- New registration request appears at reception.
- Patient arrives at a department.
- Dentist creates an investigation order.
- Investigation department receives the order.
- X-ray result becomes available.
- Patient returns to the dentist queue.
- Cashier receives a new invoice.

Real-time updates are a convenience layer, not the source of truth.

The database remains authoritative.

The application must refresh or reconcile data after reconnection.

Do not assume every browser always receives every real-time event.

---

## 9. File and Document Storage

Use secure object storage for:

- X-ray images.
- Clinical images.
- Patient documents.
- Investigation reports.
- Receipts where required.
- Other approved attachments.

Store file metadata in PostgreSQL.

The metadata should include:

- Patient ID.
- Visit ID, where relevant.
- File category.
- Storage reference.
- Uploading user.
- Branch.
- Upload timestamp.
- Access permissions.

Use private storage buckets and short-lived authorized access URLs where appropriate.

Do not make clinical files publicly accessible.

---

## 10. Security Architecture

Security must be part of the first implementation phase.

Required controls:

- HTTPS.
- Secure authentication.
- Strong password handling through the authentication provider.
- Role-based access.
- Branch-level authorization.
- Database RLS.
- Server-side validation.
- Input validation.
- Secure file storage.
- Rate limiting where appropriate.
- Audit logging.
- Session management.
- Dependency updates.
- Secret management.
- Backup protection.
- Secure error handling.

Do not store passwords directly in application tables.

Do not store service-role secrets in frontend environment variables.

Do not include patient information in public URLs, logs, or analytics tools unnecessarily.

Sensitive clinical records must not be sent to general-purpose AI services unless the clinic has explicitly approved the integration and appropriate privacy and security protections are in place.

---

## 11. Backup and Recovery

Patient records are critical business information.

The production environment must have:

- Automatic database backups.
- Independent off-site backups.
- Secure file backups.
- Backup retention rules.
- Documented recovery procedures.
- Regular restoration tests.
- Recovery objectives defined by the organization.

A backup is not proven useful until restoration has been tested.

The free development environment must never be treated as a complete production backup strategy.

---

## 12. Hosting and Infrastructure Strategy

### Initial development

Use low-cost or free services for development and testing with fictional data.

Possible initial setup:

- React + Vite frontend.
- Supabase development database.
- GitLab repository.
- Cloudflare Pages preview deployment.

### Production

Before using real patient data, select infrastructure based on:

- Reliability.
- Backup and recovery.
- Data privacy.
- Access control.
- Performance.
- Support.
- Service terms.
- Data location requirements.
- Long-term cost.

The future infrastructure could be rented from a larger organization or cloud provider.

### Database portability

Keep PostgreSQL as the database foundation.

Use standard SQL where possible.

Keep business rules documented and version-controlled.

Avoid unnecessary dependence on provider-specific features.

Create a migration plan that covers:

- Database schema.
- Patient data.
- Clinical attachments.
- Authentication and user migration.
- Access policies.
- Real-time behavior.
- Backup restoration.
- DNS and application configuration.

Moving a database is not just copying tables. The complete application must be tested after migration.

---

## 13. Development and Version Control

Use GitLab as the source of truth.

Suggested branches:

- main — production-ready code.
- staging — testing and acceptance.
- feature branches — individual development tasks.

Every change should be reviewed and tested before reaching production.

Database migrations must be committed with the application changes that depend on them.

Never make undocumented manual schema changes in production.

### Environments

**Development**
- Fictional data.
- Feature development.
- Developer testing.

**Staging**
- Complete workflow testing.
- Staff acceptance testing.
- Simulated branch operations.

**Production**
- Approved application.
- Real patient data.
- Production security.
- Monitored backups.

Do not use real patient information in development or staging unless the clinic has approved a properly protected test-data process.

---

## 14. Testing Strategy

### Unit testing
Use Vitest for:
- Business rules.
- Validation.
- Utility functions.
- Status transitions.
- Data transformation.

### Component testing
Test:
- Forms.
- Tables.
- Dialogs.
- Dashboards.
- Role-specific interfaces.

### End-to-end testing
Use Playwright to test complete journeys.

Example:

1. Patient submits online registration.
2. Correct branch receives the request.
3. Reception approves registration.
4. Reception checks the patient in.
5. Triage receives the patient.
6. Dentist creates an X-ray order.
7. X-ray acknowledges the order.
8. Patient arrives.
9. Investigation is completed.
10. Patient returns to the dentist.
11. Dentist completes the treatment plan.
12. Cashier records payment.
13. Visit is completed.

### Security testing

Test that:

- One branch cannot access another branch's restricted records.
- Unauthorized users cannot approve registrations.
- A cashier cannot modify clinical diagnoses without permission.
- A receptionist cannot alter financial transactions without permission.
- Public users cannot access private patient records.
- Users cannot bypass authorization through direct API requests.

---

## 15. Monitoring and Maintenance

The production system should eventually include:

- Error monitoring.
- Application performance monitoring.
- Database monitoring.
- Backup monitoring.
- Failed job alerts.
- Authentication alerts.
- Security event logging.
- Uptime monitoring.

Sentry or a similar monitoring service can be considered, with appropriate controls to avoid sending sensitive patient data in error reports.

---

## 16. Future Integrations

The architecture should allow future integration with:

- SMS providers.
- Email services.
- Payment providers.
- Medical imaging systems.
- Laboratory systems.
- Accounting software.
- External appointment platforms.
- Patient portals.
- Approved AI-assisted administrative tools.

Integrations should use documented APIs and permission-controlled access.

Clinical AI features must be separately assessed for safety, privacy, accuracy, and clinical responsibility.

---

## 17. Recommended Project Structure

```text
dental-clinic-system/
  frontend/
    src/
    public/

  backend/
    functions/
    migrations/
    policies/

  database/
    schema/
    seeds/
    tests/

  docs/
    system-overview.md
    technology-overview.md
    database-design.md
    workflow-specification.md
    permissions-matrix.md
    api-documentation.md
    deployment-guide.md
    backup-recovery-guide.md

  tests/
    unit/
    integration/
    e2e/

  .gitignore
  README.md
  package.json
```

The exact folder structure may be refined during implementation, but frontend, backend, database, documentation, and tests must remain organized.

---

## 18. Implementation Order

Do not build all modules simultaneously.

Build in this order:

1. Project foundation.
2. Authentication.
3. Organization and branches.
4. User roles and permissions.
5. Patient identity and registration.
6. Reception and check-in.
7. Queue management.
8. Department configuration.
9. Digital patient journey.
10. Department orders.
11. Clinical records.
12. Dental chart.
13. Investigation management.
14. Treatment management.
15. Pharmacy.
16. Billing.
17. Inventory.
18. Reports and analytics.
19. Notifications.
20. Production hardening.

Every phase must be tested before the next phase depends on it.

---

## 19. Technology Decisions We Must Preserve

1. React + Vite + TypeScript for the frontend.
2. PostgreSQL as the main relational database.
3. Supabase initially for managed backend services.
4. Cloudflare Pages for frontend hosting.
5. GitLab for source control and CI/CD.
6. Server-side validation for critical operations.
7. Database-level branch and role security.
8. Configurable workflow engine.
9. Version-controlled database migrations.
10. Separate development, staging, and production environments.
11. Portable database design for future infrastructure migration.
12. No real patient data in an unapproved development environment.

---

## 20. Instructions to the AI Development Team

You are helping build a real multi-branch dental clinic management system.

Do not begin by creating random interface screens.

First understand the System Overview document and this Technology Overview document.

Before writing each module:

1. Read the relevant functional requirements.
2. Define the database schema.
3. Define permissions.
4. Define backend operations.
5. Define validation rules.
6. Define loading, success, and failure states.
7. Design the interface.
8. Implement the functionality.
9. Write tests.
10. Update technical documentation.

Use TypeScript consistently.

Keep modules maintainable.

Use reusable components.

Keep database migrations version-controlled.

Do not hardcode business rules in the frontend.

Do not expose privileged credentials.

Do not claim a feature is complete when it is only a visual mockup.

Do not move to the next phase until the current phase works and has passed its relevant tests.

When a requirement is unclear, explain the ambiguity and propose a safe implementation before making an irreversible architectural decision.

> **Permanent Operational System Directive (Mandatory for Every Phase):**  
> **Dr. Sadam Speciality Dental Clinic is being developed as a real, local-first, database-backed operational system. Demonstration behavior, simulated operational data, and prototype-only implementations are prohibited. Synthetic data is permitted only in isolated automated tests. The future hosted Supabase environment must use the same production-oriented architecture and version-controlled migrations.**

**Final technical objective:** Build a maintainable, secure, scalable dental clinic platform whose application, database, and infrastructure can evolve independently as the organization grows.
