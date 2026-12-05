import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { prepareIsolatedTestSupabase } from './run-db-tests.mjs';

const TEST_VITE_URL = 'http://127.0.0.1:5174';
const ENV_E2E_PATH = path.join(process.cwd(), '.env.e2e.local');

async function waitForServer(url, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Wait for Vite startup
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for test Vite server at ${url}`);
}

async function main() {
  const config = prepareIsolatedTestSupabase({ reset: true });

  // Write `.env.e2e.local` so `--mode e2e` strictly overrides `.env.local` and targets `dental_clinic_test` (55421).
  fs.writeFileSync(
    ENV_E2E_PATH,
    [
      'VITE_APP_NAME="Dr. Sadam Speciality Dental Clinic"',
      'VITE_APP_ENV="development"',
      `VITE_SUPABASE_URL="${config.url}"`,
      `VITE_SUPABASE_ANON_KEY="${config.anonKey}"`,
    ].join('\n') + '\n',
    'utf8',
  );

  console.log(`Starting Vite E2E server on ${TEST_VITE_URL} -> ${config.url}...`);
  const viteProc = spawn(
    process.platform === 'win32' ? 'npx.cmd' : 'npx',
    ['vite', '--mode', 'e2e', '--host', '127.0.0.1', '--port', '5174', '--strictPort'],
    {
      stdio: 'inherit',
      shell: process.platform === 'win32',
    },
  );

  try {
    await waitForServer(TEST_VITE_URL);
    const pwArgs = ['playwright', 'test', ...process.argv.slice(2)];
    const result = spawnSync(
      process.platform === 'win32' ? 'npx.cmd' : 'npx',
      pwArgs,
      {
        stdio: 'inherit',
        shell: process.platform === 'win32',
        env: {
          ...process.env,
          SUPABASE_URL: config.url,
          SUPABASE_ANON_KEY: config.anonKey,
          SUPABASE_SERVICE_ROLE_KEY: config.serviceRoleKey,
          SUPABASE_DB_CONTAINER: config.dbContainer,
        },
      },
    );
    if (result.status !== 0) {
      process.exit(result.status ?? 1);
    }
  } finally {
    fs.rmSync(ENV_E2E_PATH, { force: true });
    if (process.platform === 'win32' && viteProc.pid) {
      spawnSync('taskkill', ['/pid', String(viteProc.pid), '/T', '/F'], {
        stdio: 'ignore',
      });
    } else {
      viteProc.kill('SIGTERM');
    }
  }
}

main().catch((err) => {
  fs.rmSync(ENV_E2E_PATH, { force: true });
  console.error('E2E runner failed:', err);
  process.exit(1);
});
