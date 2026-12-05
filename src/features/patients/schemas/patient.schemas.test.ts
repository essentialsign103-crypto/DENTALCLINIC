import { describe, expect, it } from 'vitest';
import {
  publicOnlineRegistrationSchema,
  publicStatusLookupSchema,
  rejectRequestSchema,
  updatePatientProfileSchema,
  walkInNewPatientSchema,
} from './patient.schemas';

const VALID_BRANCH_ID = '11111111-1111-4111-8111-111111111111';

describe('patient Zod schemas', () => {
  it('validates online public registration payloads and rejects invalid dates/phones', () => {
    const valid = publicOnlineRegistrationSchema.safeParse({
      branchId: VALID_BRANCH_ID,
      firstName: 'Selam',
      middleName: 'Tesfaye',
      lastName: 'Bekele',
      dateOfBirth: '1994-05-12',
      sex: 'female',
      phone: '+251900112233',
      alternativePhone: '',
      email: 'selam.test@example.invalid',
      city: 'Addis Ababa',
      subcity: 'Bole',
      addressLine: 'Test Street 1',
      emergencyContactName: 'Dawit Tesfaye',
      emergencyContactPhone: '0911223344',
      emergencyContactRelation: 'Brother',
      preferredVisitNotes: 'Morning preferred',
    });
    expect(valid.success).toBe(true);

    const badPhoneAndFutureDob = publicOnlineRegistrationSchema.safeParse({
      branchId: VALID_BRANCH_ID,
      firstName: 'Selam',
      middleName: '',
      lastName: 'Bekele',
      dateOfBirth: '2099-01-01',
      sex: 'female',
      phone: '123',
      alternativePhone: '',
      email: 'not-an-email',
      city: '',
      subcity: '',
      addressLine: '',
      emergencyContactName: '',
      emergencyContactPhone: '',
      emergencyContactRelation: '',
      preferredVisitNotes: '',
    });
    expect(badPhoneAndFutureDob.success).toBe(false);
    if (!badPhoneAndFutureDob.success) {
      const fields = badPhoneAndFutureDob.error.issues.map((i) =>
        i.path.join('.'),
      );
      expect(fields).toContain('phone');
      expect(fields).toContain('dateOfBirth');
      expect(fields).toContain('email');
    }
  });

  it('requires valid reference number & verification code for status lookup', () => {
    expect(
      publicStatusLookupSchema.safeParse({
        referenceNumber: 'REG-20261202-00001-AA',
        lookupCode: 'K7M3P9W2R4',
      }).success,
    ).toBe(true);

    expect(
      publicStatusLookupSchema.safeParse({
        referenceNumber: '12',
        lookupCode: 'abc',
      }).success,
    ).toBe(false);
  });

  it('enforces rejection reason length and demographic/walk-in schemas', () => {
    expect(
      rejectRequestSchema.safeParse({
        rejectionReason: 'Duplicate submission verified',
        reviewNotes: '',
      }).success,
    ).toBe(true);

    expect(
      rejectRequestSchema.safeParse({
        rejectionReason: 'No',
        reviewNotes: '',
      }).success,
    ).toBe(false);

    expect(
      walkInNewPatientSchema.safeParse({
        branchId: VALID_BRANCH_ID,
        firstName: 'Abebe',
        middleName: '',
        lastName: 'Tadesse',
        dateOfBirth: '1988-02-10',
        sex: 'male',
        phone: '0911000099',
        alternativePhone: '',
        email: '',
        city: 'Dire Dawa',
        subcity: '',
        addressLine: '',
        emergencyContactName: '',
        emergencyContactPhone: '',
        emergencyContactRelation: '',
        registrationNotes: '',
        duplicateReviewNotes: '',
        confirmDistinctDespiteMatches: false,
        createInitialVisit: true,
        visitType: 'walk_in',
        visitNotes: 'Initial dental checkup',
      }).success,
    ).toBe(true);

    expect(
      updatePatientProfileSchema.safeParse({
        firstName: 'Abebe',
        middleName: '',
        lastName: 'Tadesse',
        dateOfBirth: '',
        sex: 'male',
        phone: '0911000099',
        alternativePhone: '',
        email: '',
        city: '',
        subcity: '',
        addressLine: '',
        emergencyContactName: '',
        emergencyContactPhone: '',
        emergencyContactRelation: '',
      }).success,
    ).toBe(true);
  });
});
