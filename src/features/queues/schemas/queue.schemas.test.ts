import { describe, expect, it } from 'vitest';
import {
  changeQueuePrioritySchema,
  createQueueEntrySchema,
  issueDisplayTokenSchema,
  queueActionReasonSchema,
  transferQueueSchema,
} from './queue.schemas';

const UUID_A = '11111111-1111-4111-8111-111111111111';
const UUID_B = '22222222-2222-4222-8222-222222222222';
const UUID_C = '33333333-3333-4333-8333-333333333333';

describe('Step 7 Queue Zod Schemas', () => {
  it('validates standard queue entry creation without emergency reason', () => {
    const parsed = createQueueEntrySchema.safeParse({
      branchId: UUID_A,
      visitId: UUID_B,
      departmentId: UUID_C,
      priority: 'normal',
      roomId: '',
      priorityReason: '',
      notes: 'Patient arrived at front desk',
    });

    expect(parsed.success).toBe(true);
  });

  it('requires audited reason when emergency priority is assigned on creation', () => {
    const missing = createQueueEntrySchema.safeParse({
      branchId: UUID_A,
      visitId: UUID_B,
      departmentId: UUID_C,
      priority: 'emergency',
      roomId: '',
      priorityReason: 'ab',
      notes: '',
    });

    expect(missing.success).toBe(false);
    if (!missing.success) {
      expect(missing.error.issues[0]?.path).toEqual(['priorityReason']);
    }

    const valid = createQueueEntrySchema.safeParse({
      branchId: UUID_A,
      visitId: UUID_B,
      departmentId: UUID_C,
      priority: 'emergency',
      roomId: '',
      priorityReason: 'Severe acute dental swelling and bleeding',
      notes: '',
    });
    expect(valid.success).toBe(true);
  });

  it('requires documented reason for priority updates and skip/cancel actions', () => {
    expect(
      queueActionReasonSchema.safeParse({ reason: 'ok', notes: '' }).success,
    ).toBe(false);
    expect(
      queueActionReasonSchema.safeParse({
        reason: 'No response after 3 waiting-room calls',
        notes: '',
      }).success,
    ).toBe(true);

    expect(
      changeQueuePrioritySchema.safeParse({
        newPriority: 'urgent',
        reason: 'no',
        notes: '',
      }).success,
    ).toBe(false);
    expect(
      changeQueuePrioritySchema.safeParse({
        newPriority: 'urgent',
        reason: 'Elevated pain noted by triage nurse',
        notes: '',
      }).success,
    ).toBe(true);
  });

  it('validates queue transfer and kiosk display token parameters', () => {
    expect(
      transferQueueSchema.safeParse({
        targetDepartmentId: UUID_C,
        targetRoomId: '',
        reason: 'Referred to X-ray imaging',
        notes: '',
      }).success,
    ).toBe(true);

    expect(
      issueDisplayTokenSchema.safeParse({
        label: 'A',
        expiresInHours: 24,
      }).success,
    ).toBe(false);
    expect(
      issueDisplayTokenSchema.safeParse({
        label: 'Dental Corridor TV 1',
        expiresInHours: 48,
      }).success,
    ).toBe(true);
  });
});
