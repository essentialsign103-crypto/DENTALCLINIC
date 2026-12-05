import { z } from 'zod';
import { nonEmptyTextSchema, uuidSchema } from '@/schemas/common.schema';
import {
  emailSchema,
  passwordComplexitySchema,
} from '@/features/authentication/schemas/auth.schemas';

export const employeeCodeSchema = z
  .string()
  .trim()
  .transform((v) => v.toUpperCase())
  .refine((v) => /^[A-Z0-9_-]{3,32}$/.test(v), {
    message:
      'Employee code must be 3–32 uppercase letters, digits, hyphens, or underscores.',
  });

export const createEmployeeWithAuthSchema = z.object({
  email: emailSchema,
  password: passwordComplexitySchema,
  employeeCode: employeeCodeSchema,
  fullName: nonEmptyTextSchema('Full name', 120).refine(
    (v) => v.length >= 2,
    'Full name must be at least 2 characters.',
  ),
  phone: z.string().trim().max(40).optional().default(''),
  jobTitle: z.string().trim().max(100).optional().default(''),
});

export const linkExistingEmployeeSchema = z.object({
  userId: uuidSchema,
  employeeCode: employeeCodeSchema,
  fullName: nonEmptyTextSchema('Full name', 120).refine(
    (v) => v.length >= 2,
    'Full name must be at least 2 characters.',
  ),
  phone: z.string().trim().max(40).optional().default(''),
  jobTitle: z.string().trim().max(100).optional().default(''),
});

export const updateEmployeeSchema = z.object({
  fullName: nonEmptyTextSchema('Full name', 120).refine(
    (v) => v.length >= 2,
    'Full name must be at least 2 characters.',
  ),
  phone: z.string().trim().max(40).optional().default(''),
  jobTitle: z.string().trim().max(100).optional().default(''),
});

export const createRoleSchema = z.object({
  code: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => /^[A-Z0-9_]{2,48}$/.test(v), {
      message:
        'Role code must be 2–48 uppercase letters, digits, or underscores.',
    }),
  name: nonEmptyTextSchema('Role name', 100).refine(
    (v) => v.length >= 2,
    'Role name must be at least 2 characters.',
  ),
  roleScope: z.enum(['branch', 'global']),
  description: z.string().trim().max(255).optional().default(''),
});

export type CreateEmployeeWithAuthFormInput = z.input<
  typeof createEmployeeWithAuthSchema
>;
export type CreateEmployeeWithAuthFormValues = z.output<
  typeof createEmployeeWithAuthSchema
>;
export type LinkExistingEmployeeFormInput = z.input<
  typeof linkExistingEmployeeSchema
>;
export type LinkExistingEmployeeFormValues = z.output<
  typeof linkExistingEmployeeSchema
>;
export type UpdateEmployeeFormInput = z.input<typeof updateEmployeeSchema>;
export type UpdateEmployeeFormValues = z.output<typeof updateEmployeeSchema>;
export type CreateRoleFormInput = z.input<typeof createRoleSchema>;
export type CreateRoleFormValues = z.output<typeof createRoleSchema>;
