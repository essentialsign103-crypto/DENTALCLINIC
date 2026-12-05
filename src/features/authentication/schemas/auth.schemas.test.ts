import { describe, expect, it } from 'vitest';
import {
  forgotPasswordSchema,
  loginSchema,
  profileUpdateSchema,
  resetPasswordSchema,
} from './auth.schemas';

describe('authentication validation schemas', () => {
  it('validates login email and non-empty password', () => {
    expect(
      loginSchema.safeParse({
        email: 'staff@dsd-clinic.local',
        password: 'any-password',
      }).success,
    ).toBe(true);

    expect(
      loginSchema.safeParse({
        email: 'not-an-email',
        password: '',
      }).success,
    ).toBe(false);
  });

  it('enforces strong password rules and confirmation match', () => {
    expect(
      resetPasswordSchema.safeParse({
        newPassword: 'weak',
        confirmPassword: 'weak',
      }).success,
    ).toBe(false);

    expect(
      resetPasswordSchema.safeParse({
        newPassword: 'StrongPassword!1',
        confirmPassword: 'DifferentPassword!1',
      }).success,
    ).toBe(false);

    expect(
      resetPasswordSchema.safeParse({
        newPassword: 'StrongPassword!1',
        confirmPassword: 'StrongPassword!1',
      }).success,
    ).toBe(true);
  });

  it('validates forgot-password email and profile name length', () => {
    expect(
      forgotPasswordSchema.safeParse({ email: 'doctor@dsd-clinic.local' })
        .success,
    ).toBe(true);
    expect(profileUpdateSchema.safeParse({ fullName: 'A' }).success).toBe(
      false,
    );
    expect(
      profileUpdateSchema.safeParse({ fullName: 'Dr. Test Dentist' }).success,
    ).toBe(true);
  });
});
