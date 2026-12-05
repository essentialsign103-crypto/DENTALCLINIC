import { describe, expect, it } from 'vitest';
import {
  createEmployeeWithAuthSchema,
  createRoleSchema,
  employeeCodeSchema,
} from './staff.schemas';

describe('staff and role validation schemas', () => {
  it('normalizes employee codes to uppercase and rejects invalid formats', () => {
    const valid = employeeCodeSchema.safeParse('emp-010');
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data).toBe('EMP-010');
    }
    expect(employeeCodeSchema.safeParse('e1').success).toBe(false);
    expect(employeeCodeSchema.safeParse('EMP 01').success).toBe(false);
  });

  it('enforces strong password policy on new staff account creation', () => {
    expect(
      createEmployeeWithAuthSchema.safeParse({
        email: 'dentist@dsd-clinic.local',
        password: 'weak',
        employeeCode: 'EMP-020',
        fullName: 'Dr. Fictional Dentist',
      }).success,
    ).toBe(false);

    expect(
      createEmployeeWithAuthSchema.safeParse({
        email: 'dentist@dsd-clinic.local',
        password: 'StrongPassword!1',
        employeeCode: 'EMP-020',
        fullName: 'Dr. Fictional Dentist',
      }).success,
    ).toBe(true);
  });

  it('validates custom role code and scope', () => {
    const parsed = createRoleSchema.safeParse({
      code: 'ortho_lead',
      name: 'Orthodontics Lead',
      roleScope: 'branch',
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.code).toBe('ORTHO_LEAD');
    }
  });
});
