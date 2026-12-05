import { z } from 'zod';

const timeSchema = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Enter a valid time (HH:MM).');

const dateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid date (YYYY-MM-DD).');

export const roomReservationModeSchema = z.enum([
  'optional',
  'auto_assign',
  'required',
]);

export const workingPeriodSchema = z
  .object({
    dayOfWeek: z.coerce.number().int().min(0).max(6),
    periodType: z.enum(['working', 'break']),
    isClosedDay: z.boolean(),
    startTime: timeSchema.nullable(),
    endTime: timeSchema.nullable(),
    effectiveFrom: dateSchema,
    effectiveTo: dateSchema.nullable(),
    shiftLabel: z.string().trim().max(80).nullable().optional(),
    notes: z.string().trim().max(240).nullable().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.isClosedDay) {
      if (val.periodType !== 'working') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['periodType'],
          message: 'Closed day entries must have working period type.',
        });
      }
      return;
    }

    if (!val.startTime || !val.endTime) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['startTime'],
        message: 'Open working/break periods require start and end times.',
      });
      return;
    }

    if (val.endTime.slice(0, 5) <= val.startTime.slice(0, 5)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endTime'],
        message: 'End time must be strictly after start time.',
      });
    }

    if (val.effectiveTo && val.effectiveTo < val.effectiveFrom) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['effectiveTo'],
        message: 'Effective end date cannot precede start date.',
      });
    }
  });

export const branchScheduleSettingsSchema = z.object({
  timezone: z.string().trim().min(2, 'Select a valid IANA timezone.'),
  requireExplicitSchedule: z.boolean(),
  defaultSlotIntervalMinutes: z.coerce
    .number()
    .int()
    .min(5, 'Minimum interval is 5 minutes.')
    .max(120, 'Maximum interval is 120 minutes.'),
});

export const departmentScheduleSettingsSchema = z.object({
  roomReservationMode: roomReservationModeSchema,
  requireExplicitSchedule: z.boolean(),
  slotIntervalMinutes: z.coerce.number().int().min(5).max(120),
  defaultDurationMinutes: z.coerce.number().int().min(5).max(480),
  bufferMinutes: z.coerce.number().int().min(0).max(120),
});

export const clinicianProfileSettingsSchema = z.object({
  acceptsAppointments: z.boolean(),
  requireExplicitSchedule: z.boolean(),
  slotIntervalMinutes: z.coerce.number().int().min(5).max(120),
  defaultDurationMinutes: z.coerce.number().int().min(5).max(480),
  bufferMinutes: z.coerce.number().int().min(0).max(120),
  notes: z.string().trim().max(300),
});

export const createScheduleExceptionSchema = z
  .object({
    branchId: z.string().uuid(),
    scopeType: z.enum(['branch', 'department', 'employee', 'clinician', 'room']),
    exceptionType: z.enum([
      'holiday',
      'branch_closure',
      'department_closure',
      'special_hours',
      'employee_leave',
      'clinician_unavailable',
      'room_maintenance',
      'room_cleaning',
      'equipment_unavailable',
      'room_closure',
    ]),
    startDate: dateSchema,
    endDate: dateSchema,
    isFullDay: z.boolean(),
    startTime: z.string().trim(),
    endTime: z.string().trim(),
    departmentId: z.string().trim(),
    employeeId: z.string().trim(),
    roomId: z.string().trim(),
    title: z.string().trim().min(2, 'Enter a descriptive exception title.'),
    publicLabel: z.string().trim().max(80),
    privateReason: z.string().trim().max(500),
    autoApprove: z.boolean(),
  })
  .superRefine((val, ctx) => {
    if (val.endDate < val.startDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endDate'],
        message: 'End date cannot precede start date.',
      });
    }

    if (val.scopeType === 'department' && !val.departmentId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['departmentId'],
        message: 'Select a department for department-scoped exceptions.',
      });
    }

    if (
      (val.scopeType === 'employee' || val.scopeType === 'clinician') &&
      !val.employeeId
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['employeeId'],
        message: 'Select an employee or clinician.',
      });
    }

    if (val.scopeType === 'room' && !val.roomId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['roomId'],
        message: 'Select a room for room-scoped exceptions.',
      });
    }

    if (val.exceptionType === 'special_hours' || !val.isFullDay) {
      if (!val.startTime || !val.endTime) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['startTime'],
          message:
            'Provide start and end times for partial-day or special-hours entries.',
        });
      } else if (val.endTime.slice(0, 5) <= val.startTime.slice(0, 5)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['endTime'],
          message: 'End time must be strictly after start time.',
        });
      }
    }
  });

export type CreateScheduleExceptionFormValues = z.infer<
  typeof createScheduleExceptionSchema
>;
