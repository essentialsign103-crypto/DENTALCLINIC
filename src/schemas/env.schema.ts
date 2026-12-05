import { z } from 'zod';

export const appEnvironmentSchema = z.enum([
  'development',
  'staging',
  'production',
]);

const optionalHttpUrlSchema = z
  .string()
  .trim()
  .refine(
    (value) => {
      if (value === '') return true;
      try {
        const parsed = new URL(value);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:';
      } catch {
        return false;
      }
    },
    { message: 'Must be a valid http(s) URL when provided.' },
  );

export const rawEnvSchema = z.object({
  VITE_APP_NAME: z
    .string()
    .trim()
    .min(1)
    .default('Dr. Sadam Speciality Dental Clinic'),
  VITE_APP_ENV: appEnvironmentSchema.default('development'),
  VITE_SUPABASE_URL: optionalHttpUrlSchema.default(''),
  VITE_SUPABASE_ANON_KEY: z.string().trim().default(''),
});

export type RawEnvInput = z.input<typeof rawEnvSchema>;
export type ParsedEnv = z.output<typeof rawEnvSchema>;
