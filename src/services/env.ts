import { rawEnvSchema } from '@/schemas/env.schema';
import type {
  BackendConfigStatus,
  PublicRuntimeConfig,
} from '@/types/foundation';

/**
 * Parses public VITE_* runtime environment variables without throwing at import time
 * and without ever exposing raw credentials or inventing backend values.
 */
export function parsePublicRuntimeConfig(
  rawEnv: Record<string, unknown> = import.meta.env,
): PublicRuntimeConfig {
  const sanitizedInput = {
    VITE_APP_NAME:
      typeof rawEnv.VITE_APP_NAME === 'string' && rawEnv.VITE_APP_NAME.trim()
        ? rawEnv.VITE_APP_NAME
        : undefined,
    VITE_APP_ENV:
      typeof rawEnv.VITE_APP_ENV === 'string' && rawEnv.VITE_APP_ENV.trim()
        ? rawEnv.VITE_APP_ENV
        : undefined,
    VITE_SUPABASE_URL:
      typeof rawEnv.VITE_SUPABASE_URL === 'string'
        ? rawEnv.VITE_SUPABASE_URL
        : undefined,
    VITE_SUPABASE_ANON_KEY:
      typeof rawEnv.VITE_SUPABASE_ANON_KEY === 'string'
        ? rawEnv.VITE_SUPABASE_ANON_KEY
        : undefined,
  };

  const result = rawEnvSchema.safeParse(sanitizedInput);
  const warnings: string[] = [];

  if (!result.success) {
    for (const issue of result.error.issues) {
      const path = issue.path.join('.') || 'environment';
      warnings.push(`${path}: ${issue.message}`);
    }

    return {
      appName: 'Dr. Sadam Speciality Dental Clinic',
      appEnv: 'development',
      supabaseUrl: null,
      hasSupabaseAnonKey: false,
      backendConfigStatus: 'invalid',
      configWarnings: warnings,
    };
  }

  const supabaseUrl = result.data.VITE_SUPABASE_URL || null;
  const hasSupabaseAnonKey = Boolean(result.data.VITE_SUPABASE_ANON_KEY);

  let backendConfigStatus: BackendConfigStatus = 'unconfigured';
  if (supabaseUrl && hasSupabaseAnonKey) {
    backendConfigStatus = 'configured';
  } else if (supabaseUrl || hasSupabaseAnonKey) {
    backendConfigStatus = 'invalid';
    warnings.push(
      'Both VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY must be set together.',
    );
  }

  return {
    appName: result.data.VITE_APP_NAME,
    appEnv: result.data.VITE_APP_ENV,
    supabaseUrl,
    hasSupabaseAnonKey,
    backendConfigStatus,
    configWarnings: warnings,
  };
}

export const publicRuntimeConfig = parsePublicRuntimeConfig();
