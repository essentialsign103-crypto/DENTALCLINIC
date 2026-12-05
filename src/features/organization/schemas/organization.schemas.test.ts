import { describe, expect, it } from 'vitest';
import {
  createBranchSchema,
  createDepartmentSchema,
  createRoomSchema,
} from './organization.schemas';

describe('organization validation schemas', () => {
  it('normalizes branch codes to uppercase and rejects invalid codes', () => {
    const valid = createBranchSchema.safeParse({
      code: 'aa',
      name: 'Sample Branch',
      city: 'Sample City',
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.code).toBe('AA');
    }

    expect(
      createBranchSchema.safeParse({ code: 'a', name: 'Too Short' }).success,
    ).toBe(false);
    expect(
      createBranchSchema.safeParse({ code: 'AA-1', name: 'Bad Symbol' })
        .success,
    ).toBe(false);
  });

  it('validates department code and type enum', () => {
    const valid = createDepartmentSchema.safeParse({
      code: 'ortho_1',
      name: 'Orthodontics',
      departmentType: 'dental',
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.code).toBe('ORTHO_1');
    }

    expect(
      createDepartmentSchema.safeParse({
        code: 'DENT',
        name: 'Bad Type',
        departmentType: 'unknown',
      }).success,
    ).toBe(false);
  });

  it('validates room department UUID and room code', () => {
    expect(
      createRoomSchema.safeParse({
        departmentId: '550e8400-e29b-41d4-a716-446655440000',
        roomCode: 'rm-01',
        name: 'Operatory 1',
        roomType: 'dental_operatory',
      }).success,
    ).toBe(true);

    expect(
      createRoomSchema.safeParse({
        departmentId: 'not-a-uuid',
        roomCode: 'RM-01',
        name: 'Operatory 1',
        roomType: 'dental_operatory',
      }).success,
    ).toBe(false);
  });
});
