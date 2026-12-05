import { describe, expect, it } from 'vitest';
import {
  branchScheduleSettingsSchema,
  clinicianProfileSettingsSchema,
  createScheduleExceptionSchema,
  departmentScheduleSettingsSchema,
  workingPeriodSchema,
} from './scheduling.schemas';

describe('Step 8 Scheduling & Availability Zod Schemas', () => {
  it('validates working session, break, and closed day period entries', () => {
    const validOpen = workingPeriodSchema.safeParse({
      dayOfWeek: 1,
      periodType: 'working',
      isClosedDay: false,
      startTime: '08:00',
      endTime: '17:00',
      effectiveFrom: '2026-12-01',
      effectiveTo: null,
    });
    expect(validOpen.success).toBe(true);

    const invalidTimeOrder = workingPeriodSchema.safeParse({
      dayOfWeek: 1,
      periodType: 'working',
      isClosedDay: false,
      startTime: '17:00',
      endTime: '08:00',
      effectiveFrom: '2026-12-01',
      effectiveTo: null,
    });
    expect(invalidTimeOrder.success).toBe(false);

    const validClosed = workingPeriodSchema.safeParse({
      dayOfWeek: 6,
      periodType: 'working',
      isClosedDay: true,
      startTime: null,
      endTime: null,
      effectiveFrom: '2026-12-01',
      effectiveTo: null,
    });
    expect(validClosed.success).toBe(true);
  });

  it('validates branch, department, and clinician scheduling configuration schemas', () => {
    expect(
      branchScheduleSettingsSchema.safeParse({
        timezone: 'Africa/Addis_Ababa',
        requireExplicitSchedule: true,
        defaultSlotIntervalMinutes: 30,
      }).success,
    ).toBe(true);

    expect(
      departmentScheduleSettingsSchema.safeParse({
        roomReservationMode: 'required',
        requireExplicitSchedule: true,
        slotIntervalMinutes: 20,
        defaultDurationMinutes: 40,
        bufferMinutes: 10,
      }).success,
    ).toBe(true);

    expect(
      clinicianProfileSettingsSchema.safeParse({
        acceptsAppointments: true,
        requireExplicitSchedule: false,
        slotIntervalMinutes: 15,
        defaultDurationMinutes: 30,
        bufferMinutes: 5,
        notes: 'Morning consultation block',
      }).success,
    ).toBe(true);
  });

  it('enforces target resource and time rules on schedule exceptions', () => {
    const missingEmployee = createScheduleExceptionSchema.safeParse({
      branchId: '11111111-1111-4111-8111-111111111111',
      scopeType: 'employee',
      exceptionType: 'employee_leave',
      startDate: '2026-12-10',
      endDate: '2026-12-12',
      isFullDay: true,
      startTime: '',
      endTime: '',
      departmentId: '',
      employeeId: '',
      roomId: '',
      title: 'Annual leave',
      publicLabel: '',
      privateReason: 'Personal travel',
      autoApprove: true,
    });
    expect(missingEmployee.success).toBe(false);

    const badSpecialHours = createScheduleExceptionSchema.safeParse({
      branchId: '11111111-1111-4111-8111-111111111111',
      scopeType: 'branch',
      exceptionType: 'special_hours',
      startDate: '2026-12-15',
      endDate: '2026-12-15',
      isFullDay: false,
      startTime: '14:00',
      endTime: '10:00',
      departmentId: '',
      employeeId: '',
      roomId: '',
      title: 'Saturday clinic half-day',
      publicLabel: '',
      privateReason: '',
      autoApprove: true,
    });
    expect(badSpecialHours.success).toBe(false);

    const validRoomMaint = createScheduleExceptionSchema.safeParse({
      branchId: '11111111-1111-4111-8111-111111111111',
      scopeType: 'room',
      exceptionType: 'room_maintenance',
      startDate: '2026-12-15',
      endDate: '2026-12-15',
      isFullDay: false,
      startTime: '12:00',
      endTime: '14:00',
      departmentId: '22222222-2222-4222-8222-222222222222',
      employeeId: '',
      roomId: '33333333-3333-4333-8333-333333333333',
      title: 'X-Ray Calibration',
      publicLabel: 'Scheduled Maintenance',
      privateReason: '',
      autoApprove: true,
    });
    expect(validRoomMaint.success).toBe(true);
  });
});
