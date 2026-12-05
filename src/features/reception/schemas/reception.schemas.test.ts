import { describe, expect, it } from 'vitest';
import {
  cancelAppointmentSchema,
  checkInPatientSchema,
  createAppointmentSchema,
  rescheduleAppointmentSchema,
} from './reception.schemas';

const SAMPLE_UUID_A = '11111111-1111-4111-8111-111111111111';
const SAMPLE_UUID_B = '22222222-2222-4222-8222-222222222222';
const SAMPLE_UUID_C = '33333333-3333-4333-8333-333333333333';

describe('createAppointmentSchema', () => {
  it('accepts valid reception booking with optional provider', () => {
    const parsed = createAppointmentSchema.safeParse({
      branchId: SAMPLE_UUID_A,
      patientId: SAMPLE_UUID_B,
      departmentId: SAMPLE_UUID_C,
      providerEmployeeId: '',
      scheduledDate: '2026-12-03',
      scheduledStartTime: '09:30',
      durationMinutes: 30,
      bookingSource: 'reception',
      reason: 'Routine dental checkup',
      notes: 'Morning slot preferred',
    });

    expect(parsed.success).toBe(true);
  });

  it('rejects invalid time format and out-of-range duration', () => {
    const badTime = createAppointmentSchema.safeParse({
      branchId: SAMPLE_UUID_A,
      patientId: SAMPLE_UUID_B,
      departmentId: SAMPLE_UUID_C,
      providerEmployeeId: '',
      scheduledDate: '2026-12-03',
      scheduledStartTime: '25:99',
      durationMinutes: 3,
      bookingSource: 'phone',
      reason: 'Checkup',
      notes: '',
    });

    expect(badTime.success).toBe(false);
    if (!badTime.success) {
      const fields = badTime.error.issues.map((i) => i.path[0]);
      expect(fields).toContain('scheduledStartTime');
      expect(fields).toContain('durationMinutes');
    }
  });

  it('rejects missing/short appointment reason and invalid date', () => {
    const parsed = createAppointmentSchema.safeParse({
      branchId: SAMPLE_UUID_A,
      patientId: SAMPLE_UUID_B,
      departmentId: SAMPLE_UUID_C,
      providerEmployeeId: '',
      scheduledDate: '03-12-2026',
      scheduledStartTime: '14:00',
      durationMinutes: 45,
      bookingSource: 'referral',
      reason: 'A',
      notes: '',
    });

    expect(parsed.success).toBe(false);
  });
});

describe('rescheduleAppointmentSchema & cancelAppointmentSchema', () => {
  it('requires at least 3 characters for reschedule reason', () => {
    const shortReason = rescheduleAppointmentSchema.safeParse({
      newDate: '2026-12-04',
      newStartTime: '10:00',
      durationMinutes: 30,
      newDepartmentId: SAMPLE_UUID_C,
      newProviderEmployeeId: '',
      reason: 'no',
      notes: '',
    });

    expect(shortReason.success).toBe(false);

    const valid = rescheduleAppointmentSchema.safeParse({
      newDate: '2026-12-04',
      newStartTime: '10:00',
      durationMinutes: 30,
      newDepartmentId: SAMPLE_UUID_C,
      newProviderEmployeeId: SAMPLE_UUID_A,
      reason: 'Patient requested afternoon shift',
      notes: '',
    });

    expect(valid.success).toBe(true);
  });

  it('requires cancellation reason of at least 3 characters', () => {
    expect(
      cancelAppointmentSchema.safeParse({ reason: 'ab', notes: '' }).success,
    ).toBe(false);
    expect(
      cancelAppointmentSchema.safeParse({
        reason: 'Patient cancelled by phone',
        notes: 'Will rebook next week',
      }).success,
    ).toBe(true);
  });
});

describe('checkInPatientSchema', () => {
  it('allows standard walk-in check-in without repeat override reason', () => {
    const parsed = checkInPatientSchema.safeParse({
      branchId: SAMPLE_UUID_A,
      patientId: SAMPLE_UUID_B,
      departmentId: SAMPLE_UUID_C,
      initialVisitStatus: 'checked_in',
      visitType: 'walk_in',
      chiefReason: 'Acute molar pain',
      notes: '',
      allowRepeatSameDayVisit: false,
      repeatVisitReason: '',
    });

    expect(parsed.success).toBe(true);
  });

  it('requires documented reason when repeat same-day visit override is enabled', () => {
    const missingReason = checkInPatientSchema.safeParse({
      branchId: SAMPLE_UUID_A,
      patientId: SAMPLE_UUID_B,
      departmentId: SAMPLE_UUID_C,
      initialVisitStatus: 'awaiting_next_step',
      visitType: 'emergency',
      chiefReason: 'Post-extraction bleeding',
      notes: '',
      allowRepeatSameDayVisit: true,
      repeatVisitReason: '  ',
    });

    expect(missingReason.success).toBe(false);
    if (!missingReason.success) {
      expect(missingReason.error.issues[0]?.path).toEqual([
        'repeatVisitReason',
      ]);
    }

    const withReason = checkInPatientSchema.safeParse({
      branchId: SAMPLE_UUID_A,
      patientId: SAMPLE_UUID_B,
      departmentId: SAMPLE_UUID_C,
      initialVisitStatus: 'awaiting_next_step',
      visitType: 'emergency',
      chiefReason: 'Post-extraction bleeding',
      notes: '',
      allowRepeatSameDayVisit: true,
      repeatVisitReason: 'Returned same evening with swelling',
    });

    expect(withReason.success).toBe(true);
  });
});
