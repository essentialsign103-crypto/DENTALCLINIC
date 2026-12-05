import { z } from 'zod';

export const nonEmptyTextSchema = (label: string, maxLength = 255) =>
  z
    .string()
    .trim()
    .min(1, `${label} is required.`)
    .max(maxLength, `${label} must be ${maxLength} characters or fewer.`);

export const idempotencyKeySchema = z
  .string()
  .trim()
  .min(8, 'Idempotency key is too short.')
  .max(128, 'Idempotency key is too long.');

export const uuidSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    'Must be a valid UUID.',
  );
