import type { RoadmapStepSummary } from '@/types/foundation';

export const ROADMAP_STEPS: RoadmapStepSummary[] = [
  {
    stepNumber: 1,
    phaseNumber: 1,
    phaseTitle: 'Phase 1 — Foundation',
    title: 'Project Foundation',
    summary:
      'React + Vite + TypeScript shell, Tailwind + shadcn/ui, React Router, TanStack Query, RHF + Zod, providers, safe env config, and Git setup.',
    status: 'completed',
  },
  {
    stepNumber: 2,
    phaseNumber: 1,
    phaseTitle: 'Phase 1 — Foundation',
    title: 'Authentication',
    summary:
      'Supabase Auth integration, session lifecycle, password reset, and protected route guards.',
    status: 'completed',
  },
  {
    stepNumber: 3,
    phaseNumber: 1,
    phaseTitle: 'Phase 1 — Foundation',
    title: 'Organization and Branches',
    summary:
      'Multi-branch hierarchy, base configurable departments, and room tables without hardcoded identifiers.',
    status: 'completed',
  },
  {
    stepNumber: 4,
    phaseNumber: 1,
    phaseTitle: 'Phase 1 — Foundation',
    title: 'User Roles and Permissions',
    summary:
      'Configurable roles, granular permissions, multi-branch employee assignments, immutable audit events, and PostgreSQL RLS branch isolation.',
    status: 'completed',
  },
  {
    stepNumber: 5,
    phaseNumber: 2,
    phaseTitle: 'Phase 2 — Patient Management',
    title: 'Patient Identity and Registration',
    summary:
      'Separated permanent patient IDs, branch registrations, minimal visit records, duplicate detection, online self-registration, and walk-in workflows.',
    status: 'completed',
  },
  {
    stepNumber: 6,
    phaseNumber: 3,
    phaseTitle: 'Phase 3 — Clinic Operations',
    title: 'Reception and Check-In',
    summary:
      'Branch appointments distinct from visits, reception dashboard, and transactional patient check-in.',
    status: 'completed',
  },
  {
    stepNumber: 7,
    phaseNumber: 3,
    phaseTitle: 'Phase 3 — Clinic Operations',
    title: 'Queue Management',
    summary:
      'Live branch & department queues, calling/arrival/service transitions, room/priority controls, and privacy-safe TV displays.',
    status: 'completed',
  },
  {
    stepNumber: 8,
    phaseNumber: 3,
    phaseTitle: 'Phase 3 — Clinic Operations',
    title: 'Department Configuration',
    summary:
      'Branch & department schedules, employee shifts, clinician appointment windows, room availability, exceptions calendar, and cross-branch reservations.',
    status: 'completed',
  },
  {
    stepNumber: 9,
    phaseNumber: 3,
    phaseTitle: 'Phase 3 — Clinic Operations',
    title: 'Digital Patient Journey',
    summary:
      'Data-driven non-linear workflow definitions, transitions, and audited emergency priority escalation.',
    status: 'planned',
  },
  {
    stepNumber: 10,
    phaseNumber: 3,
    phaseTitle: 'Phase 3 — Clinic Operations',
    title: 'Department Orders',
    summary:
      '12-status order lifecycle, arrival confirmation, simultaneous orders, linked return referrals, and Realtime reconciliation.',
    status: 'planned',
  },
  {
    stepNumber: 11,
    phaseNumber: 4,
    phaseTitle: 'Phase 4 — Clinical Management',
    title: 'Clinical Records',
    summary:
      'Encounters, medical histories, allergies, immutable audit corrections, and private signed-URL attachments.',
    status: 'planned',
  },
  {
    stepNumber: 12,
    phaseNumber: 4,
    phaseTitle: 'Phase 4 — Clinical Management',
    title: 'Dental Chart',
    summary:
      'Consistent clinic-configured tooth numbering standard with tooth-level examinations, diagnoses, and treatment history.',
    status: 'planned',
  },
  {
    stepNumber: 13,
    phaseNumber: 4,
    phaseTitle: 'Phase 4 — Clinical Management',
    title: 'Investigation Management',
    summary:
      'X-ray/lab order intake, arrival verification, findings attachments, and return referral to requesting clinician.',
    status: 'planned',
  },
  {
    stepNumber: 14,
    phaseNumber: 4,
    phaseTitle: 'Phase 4 — Clinical Management',
    title: 'Treatment Management',
    summary:
      'Procedure execution tracking, completion documentation, and clinical prescriptions.',
    status: 'planned',
  },
  {
    stepNumber: 15,
    phaseNumber: 5,
    phaseTitle: 'Phase 5 — Financial and Inventory Management',
    title: 'Pharmacy',
    summary:
      'Prescription review, medication availability, and transactional dispensing workflow.',
    status: 'planned',
  },
  {
    stepNumber: 16,
    phaseNumber: 5,
    phaseTitle: 'Phase 5 — Financial and Inventory Management',
    title: 'Billing',
    summary:
      'Service catalog, invoices, authorized discounts/refunds, confirmed payments, receipts, and separate financial state.',
    status: 'planned',
  },
  {
    stepNumber: 17,
    phaseNumber: 5,
    phaseTitle: 'Phase 5 — Financial and Inventory Management',
    title: 'Inventory',
    summary:
      'Medications, dental materials, expiry tracking, low-stock alerts, branch stock, and authorized transfers.',
    status: 'planned',
  },
  {
    stepNumber: 18,
    phaseNumber: 6,
    phaseTitle: 'Phase 6 — Management and Analytics',
    title: 'Reports and Analytics',
    summary:
      'Central & branch KPIs, operational metrics, financial summaries, and read-only auditor reports.',
    status: 'planned',
  },
  {
    stepNumber: 19,
    phaseNumber: 6,
    phaseTitle: 'Phase 6 — Management and Analytics',
    title: 'Notifications',
    summary:
      'In-app operational, clinical, arrival, delayed-order, inventory, and appointment alerts.',
    status: 'planned',
  },
  {
    stepNumber: 20,
    phaseNumber: 7,
    phaseTitle: 'Phase 7 — Production Readiness',
    title: 'Production Hardening',
    summary:
      'RLS security tests, offline resilience verification, tested backup restoration, performance testing, UAT, and deployment.',
    status: 'planned',
  },
];
