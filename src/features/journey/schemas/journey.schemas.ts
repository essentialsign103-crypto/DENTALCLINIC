import { z } from 'zod';

export const createDepartmentOrderFormSchema = z
  .object({
    originDepartmentId: z.string().uuid('Select an originating department.'),
    originRoomId: z.string().optional().default(''),
    destinationDepartmentId: z
      .string()
      .uuid('Select a destination department.'),
    destinationRoomId: z.string().optional().default(''),
    orderType: z.enum([
      'triage',
      'consultation',
      'investigation',
      'treatment',
      'pharmacy',
      'cashier',
      'return_referral',
      'other',
    ]),
    requestedService: z
      .string()
      .trim()
      .min(2, 'Requested service must be at least 2 characters.')
      .max(200),
    clinicalReason: z
      .string()
      .trim()
      .min(3, 'Clinical reason or routing note (at least 3 characters) is required.')
      .max(1000),
    instructions: z.string().trim().max(1000).optional().default(''),
    priority: z.enum(['normal', 'priority', 'urgent', 'emergency']),
    priorityReason: z.string().trim().max(500).optional().default(''),
  })
  .superRefine((val, ctx) => {
    if (
      val.priority === 'emergency' &&
      val.priorityReason.trim().length < 5
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['priorityReason'],
        message:
          'Emergency priority requires a documented reason (at least 5 characters).',
      });
    }
  });

export type CreateDepartmentOrderFormValues = z.infer<
  typeof createDepartmentOrderFormSchema
>;

export const triageAssessmentFormSchema = z.object({
  triageDepartmentId: z.string().uuid('Select a triage department.'),
  chiefComplaint: z
    .string()
    .trim()
    .min(3, 'Chief complaint is required (at least 3 characters).')
    .max(500),
  painScore: z
    .string()
    .trim()
    .optional()
    .default('')
    .refine(
      (v) => v === '' || (/^\d+$/.test(v) && Number(v) >= 0 && Number(v) <= 10),
      'Pain score must be an integer between 0 and 10.',
    ),
  temperatureC: z
    .string()
    .trim()
    .optional()
    .default('')
    .refine(
      (v) =>
        v === '' ||
        (!Number.isNaN(Number(v)) && Number(v) >= 30 && Number(v) <= 45),
      'Temperature must be between 30.0 and 45.0 °C.',
    ),
  systolicBp: z
    .string()
    .trim()
    .optional()
    .default('')
    .refine(
      (v) =>
        v === '' || (/^\d+$/.test(v) && Number(v) >= 40 && Number(v) <= 300),
      'Systolic BP must be between 40 and 300.',
    ),
  diastolicBp: z
    .string()
    .trim()
    .optional()
    .default('')
    .refine(
      (v) =>
        v === '' || (/^\d+$/.test(v) && Number(v) >= 20 && Number(v) <= 200),
      'Diastolic BP must be between 20 and 200.',
    ),
  pulseBpm: z
    .string()
    .trim()
    .optional()
    .default('')
    .refine(
      (v) =>
        v === '' || (/^\d+$/.test(v) && Number(v) >= 20 && Number(v) <= 260),
      'Pulse must be between 20 and 260 bpm.',
    ),
  allergyAlert: z.boolean().default(false),
  allergySummary: z.string().trim().max(500).optional().default(''),
  triageUrgency: z.enum(['normal', 'priority', 'urgent', 'emergency']),
  assessmentNotes: z.string().trim().max(1000).optional().default(''),
});

export type TriageAssessmentFormValues = z.infer<
  typeof triageAssessmentFormSchema
>;

export const escalateJourneyPrioritySchema = z.object({
  priority: z.enum(['normal', 'priority', 'urgent', 'emergency']),
  reason: z
    .string()
    .trim()
    .min(5, 'A documented reason (at least 5 characters) is required.')
    .max(500),
});

export type EscalateJourneyPriorityFormValues = z.infer<
  typeof escalateJourneyPrioritySchema
>;

export const upsertWorkflowTransitionFormSchema = z.object({
  fromDepartmentType: z.enum([
    'reception',
    'triage',
    'dental',
    'investigation',
    'treatment',
    'pharmacy',
    'cashier',
    'other',
  ]),
  toDepartmentType: z.enum([
    'reception',
    'triage',
    'dental',
    'investigation',
    'treatment',
    'pharmacy',
    'cashier',
    'other',
  ]),
  transitionLabel: z
    .string()
    .trim()
    .min(3, 'Transition label must be at least 3 characters.')
    .max(120),
  defaultOrderType: z.enum([
    'triage',
    'consultation',
    'investigation',
    'treatment',
    'pharmacy',
    'cashier',
    'return_referral',
    'other',
  ]),
  requiresClinicalReason: z.boolean().default(true),
  isReturnTransition: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

export type UpsertWorkflowTransitionFormValues = z.infer<
  typeof upsertWorkflowTransitionFormSchema
>;
