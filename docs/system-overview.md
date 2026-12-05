# DR. SADAM SPECIALITY DENTAL CLINIC
# COMPLETE DIGITAL CLINIC MANAGEMENT SYSTEM
## Master System Overview and Functional Requirements

**Project:** Multi-Branch Dental Clinic Management System  
**Organization:** Dr. Sadam Speciality Dental Clinic  
**Document purpose:** Define the complete system to be designed and developed from zero.

---

## 1. Project Vision

We are building a complete digital operating system for a dental clinic organization with multiple branches.

The system must connect patients, receptionists, nurses, dentists, investigation rooms, treatment departments, pharmacy, cashiers, branch managers, and central administrators in one coordinated platform.

The main objective is to eliminate unnecessary paper-based processes, disconnected communication, duplicate patient records, lost referrals, unclear responsibilities, and manual tracking.

The system must make the clinic's daily operations digital, organized, traceable, and measurable.

### Core principles

1. One connected system for all branches.
2. One permanent identity for each patient.
3. Branch-specific registration and visit management.
4. Digital communication between departments.
5. Configurable patient journeys.
6. Clear responsibilities for every employee.
7. Real-time queues and workflow updates.
8. Secure patient records and role-based access.
9. Complete activity history and accountability.
10. Expandable architecture for future branches and infrastructure.

This is not just a website or a basic patient management application. It is a complete clinic operations platform.

---

## 2. Organization and Branch Structure

The organization has a central administration level and multiple branches.

Example branches:

- Addis Ababa — AA
- Dire Dawa — DD
- Haramaya — HR

The system must support adding new branches without changing the fundamental architecture.

### Organization hierarchy

Organization
- Central administration
- Branch management
  - Reception
  - Triage
  - Dental rooms
  - Investigation and X-ray
  - Treatment
  - Pharmacy
  - Cashier
  - Other configurable departments

Each branch manages its own daily operations, employees, rooms, queues, and patient visits.

Central administration can monitor all branches according to its assigned permissions.

### Branch isolation

A receptionist assigned to Addis Ababa must not automatically access the operational patient queues of Dire Dawa.

Branch managers see their own branch unless explicitly granted wider access.

Central administrators may access cross-branch information according to their authorization.

The system must enforce these restrictions in the backend, not only hide information in the user interface.

---

## 3. Patient Identity and Registration

Patient management is one of the most important modules.

The system must distinguish between:

- Permanent patient identity.
- Branch-specific registration.
- Individual clinic visits.
- Individual clinical orders.

### 3.1 Permanent patient identity

Every patient receives one permanent patient ID.

Example:

`DSD-P-0000125`

This identity remains the same even when the patient visits another branch.

### 3.2 Branch registration identity

A branch-specific registration number identifies the patient's registration at a particular branch.

Examples:

- `0000125-AA`
- `0000126-DD`
- `0000127-HR`

The numeric part must appear before the branch acronym.

The number must be generated securely by the backend using an atomic database sequence or transaction. The frontend must never invent patient identification numbers.

### 3.3 Visit identification

Every individual visit must have a separate visit ID.

Example:

`20261202-00045-AA`

A patient can have multiple visits under one permanent patient ID.

### 3.4 Digital order identification

Every referral or department order must have a unique identifier.

Example:

`ORD-000234`

The system must connect the order to the patient, visit, source department, destination department, responsible employee, and relevant clinical record.

---

## 4. Patient Registration Channels

The system must support two registration methods.

### A. Online self-registration

A patient opens the clinic's public website and chooses the patient registration option.

The registration process:

1. Patient opens the registration page.
2. Selects the preferred branch.
3. Enters personal information.
4. Provides a phone number and other required contact details.
5. Provides relevant registration information.
6. Submits the request.
7. Receives a registration reference number and confirmation.
8. The request appears in the selected branch's reception dashboard.
9. Reception staff review and verify the information.
10. Reception approves, rejects, or requests correction.

The online request must not automatically become an approved clinic visit.

### B. Reception registration

Reception staff can register walk-in patients directly.

They can:

- Search existing patients.
- Register new patients.
- Correct permitted demographic information.
- Verify identity.
- Create a new visit.
- Record missing information.
- Check the patient into the clinic.

### 4.1 Existing patient detection

Before creating a new patient, the system must search for possible existing records.

Search fields should include:

- Patient ID.
- Full name.
- Phone number.
- Date of birth, where available.
- Other approved identifying details.

If a possible match exists, reception must review it before creating another patient record.

The system must not automatically merge patients just because their names or phone numbers match.

### 4.2 Registration statuses

- Submitted
- Under review
- Awaiting patient information
- Approved
- Rejected
- Duplicate suspected
- Cancelled

All approval and correction actions must be recorded.

---

## 5. Reception and Patient Check-In

Reception is the starting point of the physical patient journey.

The reception dashboard must display:

- Online registration requests.
- Walk-in registrations.
- Patients waiting for verification.
- Approved registrations.
- Patients waiting for check-in.
- Patients currently checked in.
- Patients with incomplete information.
- Patients with appointments.
- Patients requiring urgent attention.

### Reception workflow

1. Search for the patient.
2. Verify the patient's identity.
3. Confirm or update permitted demographic details.
4. Identify the selected branch.
5. Create or select the appropriate visit.
6. Record appointment or walk-in status.
7. Check the patient in.
8. Generate the visit number.
9. Send the patient to the first required department.
10. Track the patient's journey.

The receptionist must be able to see where the patient currently is and which department is responsible for the next step.

---

## 6. Appointment Management

The system should provide:

- Appointment booking.
- Appointment calendar.
- Dentist availability.
- Room availability.
- Appointment confirmation.
- Rescheduling.
- Cancellation.
- No-show tracking.
- Walk-in prioritization.
- Appointment reminders.

Appointments must be branch-specific and connected to the patient record.

The system must distinguish between an appointment and an actual visit. A patient with an appointment is not considered checked in until reception confirms arrival.

---

## 7. Digital Patient Journey and Department Workflow

This is the central operational feature of the system.

The patient must move between departments through digital orders rather than paper referral slips.

The workflow must be configurable because not every patient follows the same path.

### Example patient journey

Patient registration  
↓  
Reception verification and check-in  
↓  
Triage  
↓  
Dentist — Room 09  
↓  
Investigation / X-ray, if required  
↓  
Return to Dentist — Room 09  
↓  
Treatment room, if required  
↓  
Pharmacy, if medication is prescribed  
↓  
Cashier  
↓  
Final checkout and follow-up

This is an example, not a fixed sequence.

The dentist may send a patient directly to treatment, request investigation, send the patient back to another room, or create multiple required orders.

### 7.1 Department dashboards

Each department must have its own dashboard.

For example:

**Triage dashboard**
- Patients waiting for triage.
- Patients currently being assessed.
- Patient arrival confirmation.
- Vital signs and relevant assessment information.
- Completion and referral actions.

**Dentist dashboard**
- Patients referred to the dentist.
- Waiting list.
- Patient examination.
- Clinical notes and diagnosis.
- Treatment planning.
- Investigation orders.
- Treatment referrals.
- Follow-up instructions.

**Investigation / X-ray dashboard**
- Incoming investigation orders.
- Patient arrival confirmation.
- Examination status.
- Image or result attachment.
- Findings and report.
- Completion and return to the requesting clinician.

**Treatment dashboard**
- Incoming treatment orders.
- Treatment queue.
- Procedure information.
- Treatment progress.
- Completion status.
- Clinical documentation.

**Pharmacy dashboard**
- Prescriptions.
- Medication dispensing.
- Availability information.
- Dispensing status.
- Prescription history.

**Cashier dashboard**
- Outstanding charges.
- Approved invoices.
- Payments.
- Payment methods.
- Receipts.
- Outstanding balances.
- Refunds according to permission.

### 7.2 Digital department orders

Each order must contain:

- Order ID.
- Patient ID.
- Visit ID.
- Source department.
- Destination department.
- Requesting employee.
- Assigned employee, where applicable.
- Clinical reason.
- Requested service.
- Priority.
- Creation time.
- Acknowledgement time.
- Patient arrival time.
- Work start time.
- Completion time.
- Clinical result or response.
- Status.
- Cancellation or rejection reason, where applicable.

### 7.3 Order statuses

- Draft
- Sent
- Received
- Acknowledged
- Patient waiting
- Patient arrived
- In progress
- Completed
- Returned to requesting department
- Rejected
- Cancelled
- On hold

The system must distinguish between an order being sent and the patient physically arriving at the destination department.

### 7.4 Returning patients to previous departments

The system must support return referrals.

Example:

Dentist Room 09 → X-ray → Dentist Room 09.

The X-ray department completes the order and sends the patient back to the requesting dentist.

The original order and return action must remain linked.

### 7.5 Multiple orders

A dentist may request more than one service.

The system must support multiple simultaneous orders while clearly showing which services are pending and which are completed.

### 7.6 Emergency priority

Authorized staff must be able to mark an order or patient journey as urgent or emergency.

Emergency patients must receive appropriate priority and be clearly visible to authorized departments.

The system must record who changed the priority and why.

---

## 8. Clinical Records and Dental Management

The system must maintain a structured clinical record for each patient.

Expected clinical information includes:

- Medical history.
- Dental history.
- Allergies.
- Current medications.
- Clinical notes.
- Diagnoses.
- Dental examinations.
- Treatment plans.
- Prescriptions.
- Investigation requests.
- Investigation results.
- Procedures performed.
- Follow-up instructions.
- Clinical attachments.

### Dental-specific functionality

The platform should support:

- Dental charting.
- Tooth-level examination.
- Tooth-level diagnoses.
- Treatment planning.
- Procedure recording.
- Treatment history.
- Before-and-after images.
- X-ray attachments.
- Clinical notes.

The dental chart should use a consistent tooth numbering standard selected by the clinic.

Clinical entries should identify the author, date, time, and relevant visit.

Completed clinical records must not be silently overwritten. Corrections should preserve an audit history.

---

## 9. Communication Between Employees

The system must provide organized internal communication.

However, clinical orders and medical decisions must be recorded in the patient's official clinical record.

The system should support:

- Department notifications.
- Order notifications.
- Staff-to-staff messages.
- Task assignments.
- Delayed-order alerts.
- Patient arrival alerts.
- Emergency alerts.
- Internal announcements.

Messages must follow role and branch permissions.

Casual staff chat must never replace clinical documentation.

---

## 10. Patient Queue and Waiting Room

Each department needs a live queue.

The queue should show:

- Queue number.
- Waiting time.
- Priority.
- Assigned room.
- Current status.
- Arrival time.
- Responsible employee.

A waiting-room display should use queue numbers rather than exposing patient names, diagnoses, or sensitive information.

Authorized employees can see the patient's identity in their secure dashboards.

The system should support calling the next patient and recording whether the patient responded.

---

## 11. Billing and Financial Management

The system must support:

- Service pricing.
- Treatment charges.
- Investigation charges.
- Pharmacy charges.
- Invoices.
- Discounts with authorization.
- Payments.
- Receipts.
- Outstanding balances.
- Refunds with authorization.
- Daily cash reports.
- Branch financial reports.

Financial records must be connected to visits and services.

A patient should not be marked financially settled merely because a cashier opened the invoice.

Payment confirmation must be recorded.

Clinical completion and financial completion must be tracked as separate states.

---

## 12. Inventory and Pharmacy Management

Inventory functionality should include:

- Medication records.
- Dental materials.
- Medical supplies.
- Stock levels.
- Stock movements.
- Stock receiving.
- Stock usage.
- Expiry tracking.
- Low-stock alerts.
- Branch-specific inventory.
- Authorized stock transfers.

The system should eventually connect materials consumed during treatment with inventory records.

---

## 13. Staff, Rooms, and Department Management

Management must be able to configure:

- Branches.
- Departments.
- Rooms.
- Employees.
- Employee roles.
- Working schedules.
- Dentist availability.
- Room availability.
- Staff assignments.
- Department workflow rules.

Room names and numbers must be configurable.

Example: Room 09, Room 10, X-ray Room, Treatment Room.

The workflow engine must not depend on hardcoded room names.

---

## 14. User Roles and Permissions

The system should support the following roles.

**Central Super Administrator**
- Organization-wide configuration.
- Branch management.
- User and role management.
- System configuration.
- Authorized cross-branch reporting.

**Branch Manager**
- Branch operations.
- Staff and room monitoring.
- Branch reports.
- Operational oversight.

**Receptionist**
- Patient registration.
- Patient verification.
- Appointments.
- Check-in.
- Patient routing.

**Triage Staff**
- Triage queue.
- Assessment.
- Relevant clinical documentation.
- Referrals.

**Dentist**
- Clinical records.
- Diagnosis.
- Treatment plans.
- Clinical orders.
- Follow-up.

**Investigation Staff**
- Investigation queue.
- Patient arrival.
- Results and reports.
- Completion of investigation orders.

**Treatment Staff**
- Treatment orders.
- Procedure documentation.
- Treatment completion.

**Pharmacist**
- Prescription review.
- Dispensing.
- Pharmacy inventory.

**Cashier**
- Invoices.
- Payments.
- Receipts.
- Financial transactions.

**Inventory Manager**
- Stock management.
- Stock movement.
- Inventory reports.

**Auditor**
- Authorized read-only access to relevant activity and financial records.

Permissions must be configurable. One employee may have multiple authorized roles, but every action must be associated with the employee who performed it.

---

## 15. Central Administration Dashboard

Central management needs a consolidated view of the organization.

The dashboard should include:

- Total patients.
- New registrations.
- Daily visits.
- Active patients in the clinic.
- Branch activity.
- Department workload.
- Appointment statistics.
- Waiting times.
- Completed visits.
- Cancelled visits.
- Revenue summaries.
- Staff activity.
- Service utilization.
- Operational alerts.

Reports must support filtering by branch, department, employee, and date.

Access to patient-level details must remain permission-controlled.

---

## 16. Notifications and Alerts

The system should provide:

- New online registration alerts.
- Registration approval notifications.
- New department order notifications.
- Patient arrival alerts.
- Delayed order alerts.
- Emergency alerts.
- Appointment reminders.
- Low inventory alerts.
- Payment notifications.
- Follow-up reminders.

Notifications should be available in the application.

SMS, email, or messaging integrations can be added later.

---

## 17. Audit Trail and Accountability

Important activities must be recorded.

Examples:

- Patient created.
- Patient information updated.
- Registration approved.
- Visit checked in.
- Order created.
- Order acknowledged.
- Patient arrived.
- Clinical record completed.
- Payment received.
- Invoice changed.
- Prescription dispensed.
- User permissions changed.

Each audit event should record:

- User.
- Action.
- Entity affected.
- Date and time.
- Branch.
- Previous value where appropriate.
- New value where appropriate.
- Relevant reason or context.

Audit records must be protected from ordinary users modifying or deleting them.

---

## 18. Patient Privacy and Security

Patient information is confidential.

The system must implement:

- Secure authentication.
- Role-based access control.
- Branch-level access restrictions.
- Database-level access policies.
- Secure file storage.
- Encrypted communication.
- Session management.
- Password reset.
- Audit logs.
- Backup and recovery procedures.
- Protection against unauthorized data access.

The application must collect only necessary patient information and expose only the information required for each employee's job.

Real patient data must not be used during development or testing.

---

## 19. Reports and Analytics

Reports should include:

- Daily patient visits.
- New registrations.
- Returning patients.
- Branch performance.
- Dentist activity.
- Treatment statistics.
- Investigation statistics.
- Average waiting times.
- Patient journey duration.
- Revenue and payment reports.
- Inventory usage.
- Appointment attendance.
- Cancelled and delayed orders.

Reports should support date filters and authorized exports.

---

## 20. Offline and Network Resilience

The system should be designed for unreliable internet conditions.

Important requirements:

- Clear connection status.
- Safe handling of temporary disconnections.
- No silent loss of submitted data.
- Retry handling.
- Duplicate submission protection.
- Conflict detection.
- Safe synchronization.

Offline operation must be limited to explicitly designed workflows.

The system must never pretend that a critical transaction was saved to the central database if it was not confirmed.

A local offline queue should synchronize safely when connectivity returns.

---

## 21. Main Data Entities

The database must be designed around these core entities:

1. Organization
2. Branch
3. Department
4. Room
5. User
6. Employee profile
7. Role
8. Permission
9. User-role assignment
10. Patient
11. Patient contact
12. Patient branch registration
13. Registration request
14. Appointment
15. Visit
16. Queue entry
17. Patient journey
18. Department order
19. Order event
20. Clinical encounter
21. Medical history
22. Dental chart
23. Diagnosis
24. Treatment plan
25. Procedure
26. Investigation
27. Investigation result
28. Prescription
29. Medication
30. Inventory item
31. Stock movement
32. Invoice
33. Invoice item
34. Payment
35. Refund
36. Notification
37. Internal message
38. Audit event
39. Attachment
40. Workflow configuration

All important records must have appropriate relationships, ownership, timestamps, and branch scope.

---

## 22. Main System Navigation

The application should provide role-specific navigation.

Common navigation areas:

- Dashboard
- Patients
- Registration requests
- Appointments
- Reception
- Patient queue
- Department workspace
- Patient journey
- Clinical records
- Dental chart
- Investigations
- Treatment
- Pharmacy
- Billing
- Inventory
- Staff
- Rooms
- Reports
- Notifications
- Settings
- Audit history

Users should see only the navigation items they are authorized to access.

---

## 23. Development Phases

### Phase 1 — Foundation
- Project setup.
- Authentication.
- Organization and branches.
- User roles and permissions.
- Database foundation.
- Core application layout.

### Phase 2 — Patient management
- Online registration.
- Reception registration.
- Duplicate detection.
- Patient identity.
- Branch registration.
- Patient search.
- Visit creation.

### Phase 3 — Clinic operations
- Check-in.
- Queue management.
- Department dashboards.
- Room management.
- Digital department orders.
- Patient journey.
- Return referrals.
- Real-time updates.

### Phase 4 — Clinical management
- Clinical records.
- Dental chart.
- Diagnosis.
- Treatment planning.
- Investigation results.
- Prescriptions.

### Phase 5 — Financial and inventory management
- Billing.
- Payments.
- Receipts.
- Pharmacy.
- Inventory.
- Financial reporting.

### Phase 6 — Management and analytics
- Central dashboard.
- Branch reports.
- Staff performance.
- Operational analytics.
- Notifications.
- Audit reporting.

### Phase 7 — Production readiness
- Security testing.
- Backup and recovery.
- Performance testing.
- User acceptance testing.
- Staff training.
- Production deployment.

---

## 24. Definition of a Successful System

The system is successful when:

1. A patient can submit an online registration request.
2. Only the selected branch's authorized reception team receives that request.
3. Reception can identify existing patients and prevent unnecessary duplicates.
4. Reception can create walk-in registrations.
5. Every visit receives a unique visit identity.
6. Patients can move digitally between departments.
7. Departments can receive, acknowledge, and complete orders.
8. Patients can return to previous departments.
9. Employees can see their responsibilities clearly.
10. Managers can monitor branch operations.
11. Central management can monitor authorized cross-branch activity.
12. Clinical records are safely maintained.
13. Billing and payments are traceable.
14. Important actions have audit histories.
15. Patient data remains protected.
16. The system can grow as the organization expands.

---

## 25. Instructions to the AI Development Team

Treat this document as the functional source of truth.

Before implementing a feature:

1. Understand the clinic workflow.
2. Identify the responsible role.
3. Identify the relevant branch and department.
4. Identify the required database entities.
5. Identify permissions and privacy requirements.
6. Define the business rules.
7. Define success and failure states.
8. Design the interface.
9. Implement backend validation.
10. Test the complete workflow.

Do not build disconnected screens that only look functional.

Every important button must perform a real action and save the correct information.

Do not hardcode branch names, department names, room numbers, employee names, or patient IDs.

Do not build the patient journey as a fixed linear sequence.

Do not allow the frontend to bypass backend permissions.

Do not create duplicate patient identities without a deliberate, authorized process.

Do not use real patient information in development.

Build in small, testable modules and maintain working functionality after every development phase.

> **Permanent Operational System Directive (Mandatory for Every Phase):**  
> **Dr. Sadam Speciality Dental Clinic is being developed as a real, local-first, database-backed operational system. Demonstration behavior, simulated operational data, and prototype-only implementations are prohibited. Synthetic data is permitted only in isolated automated tests. The future hosted Supabase environment must use the same production-oriented architecture and version-controlled migrations.**

**Final objective:** A reliable, secure, scalable, paperless dental clinic operating system that connects every branch, employee, department, and patient in one coordinated platform.
