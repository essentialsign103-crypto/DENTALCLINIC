import { execSync } from 'node:child_process';

/**
 * Resolves local Supabase URL, keys, and DB container name from explicit env
 * vars or `supabase status -o json`, strictly verifying localhost-only targets.
 */
export function getLocalSupabaseConfig(options = {}) {
  const { workdir = null, requireIsolatedTestTarget = false } = options;

  const envUrl = process.env.SUPABASE_URL?.trim();
  const envAnonKey = process.env.SUPABASE_ANON_KEY?.trim();
  const envServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const envContainer = process.env.SUPABASE_DB_CONTAINER?.trim();

  let url;
  let anonKey;
  let serviceRoleKey;
  let dbContainer;

  if (envUrl && envServiceKey) {
    assertLocalhostOnly(envUrl);
    url = envUrl;
    anonKey = envAnonKey || '';
    serviceRoleKey = envServiceKey;
    dbContainer = envContainer || 'supabase_db_dental_clinic';
  } else {
    const workdirFlag = workdir ? ` --workdir "${workdir}"` : '';
    const raw = execSync(`npx supabase${workdirFlag} status -o json`, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const parsed = JSON.parse(raw);
    url = parsed.API_URL || parsed.api_url;
    anonKey = parsed.ANON_KEY || parsed.anon_key;
    serviceRoleKey = parsed.SERVICE_ROLE_KEY || parsed.service_role_key;
    dbContainer =
      envContainer ||
      (workdir ? 'supabase_db_dental_clinic_test' : 'supabase_db_dental_clinic');

    if (!url || !anonKey || !serviceRoleKey) {
      throw new Error(
        'Unable to read local Supabase URL or keys from `supabase status -o json`. Ensure `supabase start` is running.',
      );
    }

    assertLocalhostOnly(url);
  }

  if (requireIsolatedTestTarget) {
    const parsedUrl = new URL(url);
    if (
      parsedUrl.port === '54421' ||
      dbContainer === 'supabase_db_dental_clinic'
    ) {
      throw new Error(
        'SAFETY BLOCK: Automated database tests must target the isolated test database (dental_clinic_test / port 55421), never the operational local database.',
      );
    }
  }

  return { url, anonKey, serviceRoleKey, dbContainer };
}

export function assertLocalhostOnly(supabaseUrl) {
  const parsed = new URL(supabaseUrl);
  const allowedHosts = new Set(['127.0.0.1', 'localhost']);
  if (!allowedHosts.has(parsed.hostname)) {
    throw new Error(
      `Refusing to run local dev tooling against non-local host "${parsed.hostname}".`,
    );
  }
}
