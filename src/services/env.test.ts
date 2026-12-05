import { describe, expect, it } from 'vitest';
import { parsePublicRuntimeConfig } from './env';

describe('parsePublicRuntimeConfig', () => {
  it('returns unconfigured status with defaults when optional values are empty', () => {
    const config = parsePublicRuntimeConfig({
      VITE_APP_NAME: '',
      VITE_APP_ENV: '',
      VITE_SUPABASE_URL: '',
      VITE_SUPABASE_ANON_KEY: '',
    });

    expect(config.appName).toBe('Dr. Sadam Speciality Dental Clinic');
    expect(config.appEnv).toBe('development');
    expect(config.backendConfigStatus).toBe('unconfigured');
    expect(config.supabaseUrl).toBeNull();
    expect(config.hasSupabaseAnonKey).toBe(false);
    expect(config.configWarnings).toHaveLength(0);
  });

  it('marks config invalid when URL is provided without anon key', () => {
    const config = parsePublicRuntimeConfig({
      VITE_SUPABASE_URL: 'https://example.supabase.co',
      VITE_SUPABASE_ANON_KEY: '',
    });

    expect(config.backendConfigStatus).toBe('invalid');
    expect(config.configWarnings.length).toBeGreaterThan(0);
  });

  it('marks config invalid when Supabase URL is malformed', () => {
    const config = parsePublicRuntimeConfig({
      VITE_SUPABASE_URL: 'not-a-valid-url',
      VITE_SUPABASE_ANON_KEY: 'public-anon-key-example',
    });

    expect(config.backendConfigStatus).toBe('invalid');
    expect(config.supabaseUrl).toBeNull();
  });

  it('marks config configured without exposing raw anon key value', () => {
    const config = parsePublicRuntimeConfig({
      VITE_APP_ENV: 'staging',
      VITE_SUPABASE_URL: 'https://example.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'public-anon-key-example',
    });

    expect(config.appEnv).toBe('staging');
    expect(config.backendConfigStatus).toBe('configured');
    expect(config.supabaseUrl).toBe('https://example.supabase.co');
    expect(config.hasSupabaseAnonKey).toBe(true);
    expect(JSON.stringify(config)).not.toContain('public-anon-key-example');
  });
});
