import { z } from 'zod';
import { nonEmptyTextSchema, uuidSchema } from '@/schemas/common.schema';

const timeStringSchema = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Enter a valid time (HH:MM).');

const dateStringSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid appointment date (YYYY-MM-DD).');

export const bookingSourceSchema = z.enum([
  'reception',
  'phone',
  'online_followup',
  'walk_in_converted',
  'referral',
]);

export const createAppointmentSchema = z.object({
  branchId: uuidSchema,
  patientId: uuidSchema,
  departmentId: uuidSchema,
  providerEmployeeId: z.string().trim(),
  roomId: z.string().trim().optional(),
  scheduledDate: dateStringSchema,
  scheduledStartTime: timeStringSchema,
  durationMinutes: z.coerce
    .number()
    .int()
    .min(5, 'Minimum duration is 5 minutes.')
    .max(480, 'Maximum duration is 480 minutes.'),
  bookingSource: bookingSourceSchema,
  reason: nonEmptyTextSchema('Appointment reason', 240).refine(
    (v) => v.trim().length >= 2,
    'Appointment reason must be at least 2 characters.',
  ),
  notes: z.string().trim().max(500),
});

export type CreateAppointmentFormValues = z.infer<
  typeof createAppointmentSchema
>;

export const rescheduleAppointmentSchema = z.object({
  newDate: dateStringSchema,
  newStartTime: timeStringSchema,
  durationMinutes: z.coerce
    .number()
    .int()
    .min(5, 'Minimum duration is 5 minutes.')
    .max(480, 'Maximum duration is 480 minutes.'),
  newDepartmentId: uuidSchema,
  newProviderEmployeeId: z.string().trim(),
  newRoomId: z.string().trim().optional(),
  reason: nonEmptyTextSchema('Reschedule reason', 300).refine(
    (v) => v.trim().length >= 3,
    'Reschedule reason must be at least 3 characters.',
  ),
  notes: z.string().trim().max(500),
});

export type RescheduleAppointmentFormValues = z.infer<
  typeof rescheduleAppointmentSchema
>;

export const cancelAppointmentSchema = z.object({
  reason: nonEmptyTextSchema('Cancellation reason', 300).refine(
    (v) => v.trim().length >= 3,
    'Cancellation reason must be at least 3 characters.',
  ),
  notes: z.string().trim().max(500),
});

export type CancelAppointmentFormValues = z.infer<
  typeof cancelAppointmentSchema
>;

export const checkInPatientSchema = z
  .object({
    branchId: uuidSchema,
    patientId: uuidSchema,
    departmentId: uuidSchema,
    initialVisitStatus: z.enum(['checked_in', 'awaiting_next_step']),
    visitType: z.enum(['walk_in', 'scheduled', 'follow_up', 'emergency']),
    chiefReason: z.string().trim().max(240),
    notes: z.string().trim().max(500),
    allowRepeatSameDayVisit: z.boolean(),
    repeatVisitReason: z.string().trim().max(300),
  })
  .refine(
    (val) => !val.allowRepeatSameDayVisit || val.repeatVisitReason.length >= 3,
    {
      path: ['repeatVisitReason'],
      message:
        'Provide a reason (at least 3 characters) when authorizing a repeat same-day visit.',
    },
  );

export type CheckInPatientFormValues = z.infer<typeof checkInPatientSchema>;
