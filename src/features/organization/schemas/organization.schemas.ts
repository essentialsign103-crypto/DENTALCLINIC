import { z } from 'zod';
import { nonEmptyTextSchema, uuidSchema } from '@/schemas/common.schema';

export const DEPARTMENT_TYPE_OPTIONS = [
  { value: 'reception', label: 'Reception' },
  { value: 'triage', label: 'Triage' },
  { value: 'dental', label: 'Dental Clinic' },
  { value: 'investigation', label: 'Investigation & X-Ray' },
  { value: 'treatment', label: 'Treatment' },
  { value: 'pharmacy', label: 'Pharmacy' },
  { value: 'cashier', label: 'Cashier' },
  { value: 'other', label: 'Other' },
] as const;

export const ROOM_TYPE_OPTIONS = [
  { value: 'reception_desk', label: 'Reception Desk' },
  { value: 'triage', label: 'Triage Bay' },
  { value: 'dental_operatory', label: 'Dental Operatory' },
  { value: 'xray_imaging', label: 'X-Ray / Imaging' },
  { value: 'laboratory', label: 'Laboratory' },
  { value: 'treatment', label: 'Treatment Room' },
  { value: 'pharmacy_counter', label: 'Pharmacy Counter' },
  { value: 'cashier_desk', label: 'Cashier Desk' },
  { value: 'general', label: 'General Room' },
] as const;

export const departmentTypeSchema = z.enum([
  'reception',
  'triage',
  'dental',
  'investigation',
  'treatment',
  'pharmacy',
  'cashier',
  'other',
]);

export const roomTypeSchema = z.enum([
  'reception_desk',
  'triage',
  'dental_operatory',
  'xray_imaging',
  'laboratory',
  'treatment',
  'pharmacy_counter',
  'cashier_desk',
  'general',
]);

export const createBranchSchema = z.object({
  code: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => /^[A-Z0-9]{2,10}$/.test(v), {
      message: 'Branch code must be 2–10 uppercase letters or digits.',
    }),
  name: nonEmptyTextSchema('Branch name', 120).refine(
    (v) => v.length >= 2,
    'Branch name must be at least 2 characters.',
  ),
  city: z.string().trim().max(100).optional().default(''),
  region: z.string().trim().max(100).optional().default(''),
  addressLine: z.string().trim().max(255).optional().default(''),
  timezone: nonEmptyTextSchema('Timezone', 64).default('Africa/Addis_Ababa'),
});

export const createDepartmentSchema = z.object({
  code: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => /^[A-Z0-9_-]{2,32}$/.test(v), {
      message:
        'Department code must be 2–32 uppercase letters, digits, hyphens, or underscores.',
    }),
  name: nonEmptyTextSchema('Department name', 120).refine(
    (v) => v.length >= 2,
    'Department name must be at least 2 characters.',
  ),
  departmentType: departmentTypeSchema,
  description: z.string().trim().max(255).optional().default(''),
});

export const createRoomSchema = z.object({
  departmentId: uuidSchema,
  roomCode: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => /^[A-Z0-9_-]{2,32}$/.test(v), {
      message:
        'Room code must be 2–32 uppercase letters, digits, hyphens, or underscores.',
    }),
  name: nonEmptyTextSchema('Room name', 120),
  roomType: roomTypeSchema,
  floorLabel: z.string().trim().max(80).optional().default(''),
});

export type CreateBranchFormInput = z.input<typeof createBranchSchema>;
export type CreateBranchFormValues = z.output<typeof createBranchSchema>;
export type CreateDepartmentFormInput = z.input<typeof createDepartmentSchema>;
export type CreateDepartmentFormValues = z.output<
  typeof createDepartmentSchema
>;
export type CreateRoomFormInput = z.input<typeof createRoomSchema>;
export type CreateRoomFormValues = z.output<typeof createRoomSchema>;
