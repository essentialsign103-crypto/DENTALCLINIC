import { execSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { getLocalSupabaseConfig } from './lib/localSupabase.mjs';

const ROOT_DIR = process.cwd();
const TEST_WORKDIR = path.join(ROOT_DIR, 'tests', 'supabase-env');
const TEST_SUPABASE_DIR = path.join(TEST_WORKDIR, 'supabase');
const SRC_SUPABASE_DIR = path.join(ROOT_DIR, 'supabase');

const DB_TEST_FILES = [
  'tests/database/auth-rls.test.mjs',
  'tests/database/org-branches-rls.test.mjs',
  'tests/database/rbac-rls.test.mjs',
  'tests/database/patients-registrations-rls.test.mjs',
  'tests/database/reception-checkin-rls.test.mjs',
  'tests/database/queue-management-rls.test.mjs',
  'tests/database/scheduling-availability-rls.test.mjs',
  'tests/database/digital-journey-rls.test.mjs',
];

function syncTestSupabaseSources() {
  for (const sub of ['migrations', 'functions']) {
    const src = path.join(SRC_SUPABASE_DIR, sub);
    const dst = path.join(TEST_SUPABASE_DIR, sub);
    fs.rmSync(dst, { recursive: true, force: true });
    fs.cpSync(src, dst, { recursive: true });
  }
  fs.copyFileSync(
    path.join(SRC_SUPABASE_DIR, 'seed.sql'),
    path.join(TEST_SUPABASE_DIR, 'seed.sql'),
  );
}

function isTestStackRunning() {
  try {
    const out = execSync(
      `npx supabase --workdir "${TEST_WORKDIR}" status -o json`,
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
    const parsed = JSON.parse(out);
    return Boolean(parsed.API_URL || parsed.api_url);
  } catch {
    return false;
  }
}

export function prepareIsolatedTestSupabase({ reset = true } = {}) {
  syncTestSupabaseSources();

  if (!isTestStackRunning()) {
    console.log('Starting isolated test Supabase stack (dental_clinic_test)...');
    execSync(`npx supabase --workdir "${TEST_WORKDIR}" start`, {
      stdio: 'inherit',
    });
  } else if (reset) {
    console.log('Resetting isolated test database (dental_clinic_test)...');
    execSync(`npx supabase --workdir "${TEST_WORKDIR}" db reset --yes`, {
      stdio: 'inherit',
    });
  }

  const config = getLocalSupabaseConfig({
    workdir: TEST_WORKDIR,
    requireIsolatedTestTarget: true,
  });

  // Ensure Edge Runtime container is running after cold Docker restarts
  try {
    execSync('docker start supabase_edge_runtime_dental_clinic_test', {
      stdio: 'ignore',
    });
  } catch {
    // Ignore if already running or managed directly by supabase start
  }

  return config;
}

function main() {
  const prepareOnly = process.argv.includes('--prepare-only');
  const noReset = process.argv.includes('--no-reset');
  const config = prepareIsolatedTestSupabase({ reset: !noReset });

  if (prepareOnly) {
    console.log(
      `Isolated test stack ready at ${config.url} (${config.dbContainer}).`,
    );
    return;
  }

  const testEnv = {
    ...process.env,
    SUPABASE_URL: config.url,
    SUPABASE_ANON_KEY: config.anonKey,
    SUPABASE_SERVICE_ROLE_KEY: config.serviceRoleKey,
    SUPABASE_DB_CONTAINER: config.dbContainer,
  };

  const onlyArg = process.argv.find((a) => a.startsWith('--only='))?.slice(7);
  const filesToRun = onlyArg
    ? DB_TEST_FILES.filter((f) => f.includes(onlyArg))
    : DB_TEST_FILES;

  for (const file of filesToRun) {
    console.log(`\nRunning ${file} against ${config.dbContainer}...`);
    const result = spawnSync('node', [file], {
      stdio: 'inherit',
      env: testEnv,
    });
    if (result.status !== 0) {
      process.exit(result.status ?? 1);
    }
  }
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('run-db-tests.mjs')) {
  main();
}
