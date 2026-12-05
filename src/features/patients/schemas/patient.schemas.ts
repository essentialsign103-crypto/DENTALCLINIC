import { z } from 'zod';
import { nonEmptyTextSchema, uuidSchema } from '@/schemas/common.schema';
import { getTodayInTimezone } from '@/utils/format';

const optionalDateSchema = z
  .string()
  .trim()
  .refine((val) => {
    if (!val) return true;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
    const parsed = new Date(`${val}T00:00:00Z`);
    if (Number.isNaN(parsed.getTime())) return false;
    const todayIso = getTodayInTimezone('Africa/Addis_Ababa');
    return val >= '1900-01-01' && val <= todayIso;
  }, 'Enter a valid date of birth (1900-01-01 through today).');

const phoneRequiredSchema = z
  .string()
  .trim()
  .min(6, 'Phone number must be at least 6 digits.')
  .max(32, 'Phone number must be 32 characters or fewer.')
  .refine(
    (val) => val.replace(/\D/g, '').length >= 6,
    'Phone number must contain at least 6 digits.',
  );

const optionalPhoneSchema = z
  .string()
  .trim()
  .max(32, 'Phone number must be 32 characters or fewer.')
  .refine(
    (val) => !val || val.replace(/\D/g, '').length >= 6,
    'If provided, phone number must contain at least 6 digits.',
  );

const optionalEmailSchema = z
  .string()
  .trim()
  .max(120, 'Email must be 120 characters or fewer.')
  .refine(
    (val) => !val || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val),
    'Enter a valid email address.',
  );

export const patientSexSchema = z.enum([
  'male',
  'female',
  'other',
  'unknown',
]);

export const publicOnlineRegistrationSchema = z.object({
  branchId: uuidSchema,
  firstName: nonEmptyTextSchema('First name', 80),
  middleName: z.string().trim().max(80, 'Middle name is too long.'),
  lastName: nonEmptyTextSchema('Last name', 80),
  dateOfBirth: optionalDateSchema,
  sex: patientSexSchema,
  phone: phoneRequiredSchema,
  alternativePhone: optionalPhoneSchema,
  email: optionalEmailSchema,
  city: z.string().trim().max(80),
  subcity: z.string().trim().max(80),
  addressLine: z.string().trim().max(240),
  emergencyContactName: z.string().trim().max(120),
  emergencyContactPhone: optionalPhoneSchema,
  emergencyContactRelation: z.string().trim().max(60),
  preferredVisitNotes: z.string().trim().max(400),
});

export type PublicOnlineRegistrationFormValues = z.infer<
  typeof publicOnlineRegistrationSchema
>;

export const publicStatusLookupSchema = z.object({
  referenceNumber: z
    .string()
    .trim()
    .min(6, 'Enter your registration reference number.')
    .max(64),
  lookupCode: z
    .string()
    .trim()
    .min(6, 'Enter your 10-character verification code.')
    .max(32),
});

export type PublicStatusLookupFormValues = z.infer<
  typeof publicStatusLookupSchema
>;

export const walkInNewPatientSchema = z.object({
  branchId: uuidSchema,
  firstName: nonEmptyTextSchema('First name', 80),
  middleName: z.string().trim().max(80),
  lastName: nonEmptyTextSchema('Last name', 80),
  dateOfBirth: optionalDateSchema,
  sex: patientSexSchema,
  phone: phoneRequiredSchema,
  alternativePhone: optionalPhoneSchema,
  email: optionalEmailSchema,
  city: z.string().trim().max(80),
  subcity: z.string().trim().max(80),
  addressLine: z.string().trim().max(240),
  emergencyContactName: z.string().trim().max(120),
  emergencyContactPhone: optionalPhoneSchema,
  emergencyContactRelation: z.string().trim().max(60),
  registrationNotes: z.string().trim().max(400),
  duplicateReviewNotes: z.string().trim().max(400),
  confirmDistinctDespiteMatches: z.boolean(),
  createInitialVisit: z.boolean(),
  visitType: z.enum(['walk_in', 'scheduled', 'follow_up', 'emergency']),
  visitNotes: z.string().trim().max(400),
});

export type WalkInNewPatientFormValues = z.infer<typeof walkInNewPatientSchema>;

export const updatePatientProfileSchema = z.object({
  firstName: nonEmptyTextSchema('First name', 80),
  middleName: z.string().trim().max(80),
  lastName: nonEmptyTextSchema('Last name', 80),
  dateOfBirth: optionalDateSchema,
  sex: patientSexSchema,
  phone: phoneRequiredSchema,
  alternativePhone: optionalPhoneSchema,
  email: optionalEmailSchema,
  city: z.string().trim().max(80),
  subcity: z.string().trim().max(80),
  addressLine: z.string().trim().max(240),
  emergencyContactName: z.string().trim().max(120),
  emergencyContactPhone: optionalPhoneSchema,
  emergencyContactRelation: z.string().trim().max(60),
});

export type UpdatePatientProfileFormValues = z.infer<
  typeof updatePatientProfileSchema
>;

export const rejectRequestSchema = z.object({
  rejectionReason: nonEmptyTextSchema('Rejection reason', 400).refine(
    (v) => v.trim().length >= 3,
    'Rejection reason must be at least 3 characters.',
  ),
  reviewNotes: z.string().trim().max(400),
});

export type RejectRequestFormValues = z.infer<typeof rejectRequestSchema>;
