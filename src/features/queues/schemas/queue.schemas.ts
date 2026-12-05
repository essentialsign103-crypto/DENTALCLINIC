import { z } from 'zod';
import { uuidSchema } from '@/schemas/common.schema';

export const queuePrioritySchema = z.enum([
  'normal',
  'priority',
  'urgent',
  'emergency',
]);

export const createQueueEntrySchema = z
  .object({
    branchId: uuidSchema,
    visitId: uuidSchema,
    departmentId: uuidSchema,
    priority: queuePrioritySchema,
    roomId: z.string().trim(),
    priorityReason: z.string().trim().max(300),
    notes: z.string().trim().max(300),
  })
  .refine(
    (val) => val.priority !== 'emergency' || val.priorityReason.length >= 3,
    {
      path: ['priorityReason'],
      message:
        'An audited reason (at least 3 characters) is required when assigning emergency priority.',
    },
  );

export type CreateQueueEntryFormValues = z.infer<typeof createQueueEntrySchema>;

export const queueActionReasonSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, 'Provide a clear reason (at least 3 characters).')
    .max(300, 'Reason cannot exceed 300 characters.'),
  notes: z.string().trim().max(300),
});

export type QueueActionReasonFormValues = z.infer<
  typeof queueActionReasonSchema
>;

export const changeQueuePrioritySchema = z.object({
  newPriority: queuePrioritySchema,
  reason: z
    .string()
    .trim()
    .min(3, 'Document a reason (at least 3 characters) for changing priority.')
    .max(300, 'Reason cannot exceed 300 characters.'),
  notes: z.string().trim().max(300),
});

export type ChangeQueuePriorityFormValues = z.infer<
  typeof changeQueuePrioritySchema
>;

export const transferQueueSchema = z.object({
  targetDepartmentId: uuidSchema,
  targetRoomId: z.string().trim(),
  reason: z.string().trim().max(300),
  notes: z.string().trim().max(300),
});

export type TransferQueueFormValues = z.infer<typeof transferQueueSchema>;

export const issueDisplayTokenSchema = z.object({
  label: z
    .string()
    .trim()
    .min(2, 'Enter a screen label (at least 2 characters).')
    .max(80, 'Label cannot exceed 80 characters.'),
  expiresInHours: z.coerce
    .number()
    .int()
    .min(1, 'Minimum lifetime is 1 hour.')
    .max(720, 'Maximum lifetime is 720 hours (30 days).'),
});

export type IssueDisplayTokenFormValues = z.infer<
  typeof issueDisplayTokenSchema
>;
