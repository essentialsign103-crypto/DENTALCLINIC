import { execSync } from 'node:child_process';
import crypto from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { getLocalSupabaseConfig } from '../../scripts/lib/localSupabase.mjs';

const { url, anonKey, serviceRoleKey, dbContainer } = getLocalSupabaseConfig({
  requireIsolatedTestTarget: true,
});

function runPsql(sql) {
  return execSync(
    `docker exec -i ${dbContainer} psql -U postgres -d postgres -v ON_ERROR_STOP=1 -At`,
    { input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] },
  );
}

async function signOutUi(page) {
  await page.getByRole('button', { name: /Sign Out/i }).click();
  await expect(page.getByLabel('Email Address')).toBeVisible({ timeout: 15000 });
}

async function signInUi(page, email, password) {
  await page.goto('/login');
  await page.getByLabel('Email Address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: /Sign In/i }).click();
  await expect(page.getByRole('button', { name: /Sign Out/i })).toBeVisible({
    timeout: 15000,
  });
}

test.describe('Real Browser E2E against Local Test Supabase (dental_clinic_test)', () => {
  const adminClient = createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const suffix = crypto.randomBytes(4).toString('hex');
  const password = `E2eTest!${crypto.randomBytes(6).toString('hex')}9aA#`;

  const centralEmail = `e2e.central.${suffix}@dsd-clinic.local`;
  const recAAEmail = `e2e.recaa.${suffix}@dsd-clinic.local`;
  const recDDEmail = `e2e.recdd.${suffix}@dsd-clinic.local`;
  const auditorEmail = `e2e.auditor.${suffix}@dsd-clinic.local`;

  let branchAAId = '';
  let branchDDId = '';
  let deptAADentalId = '';

  test.beforeAll(async () => {
    const { data: branches, error: brErr } = await adminClient
      .from('branches')
      .select('id, code')
      .in('code', ['AA', 'DD']);
    if (brErr) throw brErr;
    branchAAId = branches.find((b) => b.code === 'AA').id;
    branchDDId = branches.find((b) => b.code === 'DD').id;

    const { data: depts, error: dErr } = await adminClient
      .from('departments')
      .select('id, department_type')
      .eq('branch_id', branchAAId);
    if (dErr) throw dErr;
    deptAADentalId = depts.find((d) => d.department_type === 'dental').id;

    const { data: roles, error: rErr } = await adminClient
      .from('roles')
      .select('id, code');
    if (rErr) throw rErr;
    const roleMap = new Map(roles.map((r) => [r.code, r.id]));

    const centralAuth = await adminClient.auth.admin.createUser({
      email: centralEmail,
      password,
      email_confirm: true,
      user_metadata: { full_name: 'E2E Central Admin' },
    });
    if (centralAuth.error) throw centralAuth.error;
    runPsql(
      `SELECT public.recover_central_super_admin('${centralAuth.data.user.id}'::uuid, 'EMP-E2EC-${suffix.toUpperCase()}');`,
    );

    const centralClient = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const signRes = await centralClient.auth.signInWithPassword({
      email: centralEmail,
      password,
    });
    if (signRes.error) throw signRes.error;

    async function provision(email, code, name, primaryBranch, branchIds, roleList) {
      const u = await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: name },
      });
      if (u.error) throw u.error;
      const res = await centralClient.rpc('provision_employee_profile', {
        p_user_id: u.data.user.id,
        p_employee_code: `${code}-${suffix.toUpperCase()}`,
        p_full_name: name,
        p_primary_branch_id: primaryBranch,
        p_branch_ids: branchIds,
        p_role_assignments: roleList,
      });
      if (res.error) throw res.error;
    }

    await provision(
      recAAEmail,
      'EMP-E2ERAA',
      'E2E Receptionist AA',
      branchAAId,
      [branchAAId],
      [{ role_id: roleMap.get('RECEPTIONIST'), branch_id: branchAAId }],
    );
    await provision(
      recDDEmail,
      'EMP-E2ERDD',
      'E2E Receptionist DD',
      branchDDId,
      [branchDDId],
      [{ role_id: roleMap.get('RECEPTIONIST'), branch_id: branchDDId }],
    );
    await provision(
      auditorEmail,
      'EMP-E2EAUD',
      'E2E Auditor',
      branchAAId,
      [branchAAId, branchDDId],
      [{ role_id: roleMap.get('AUDITOR'), branch_id: null }],
    );
  });

  test('auth, live System Status health probe, and persistent Organization/Branch editing', async ({
    page,
  }) => {
    // Verify invalid login error
    await page.goto('/login');
    await page.getByLabel('Email Address').fill(centralEmail);
    await page.getByLabel('Password', { exact: true }).fill('WrongPassword!123');
    await page.getByRole('button', { name: /Sign In/i }).click();
    await expect(page.getByText(/Incorrect email or password/i)).toBeVisible();

    await signInUi(page, centralEmail, password);

    // Live PostgreSQL health probe on /system-status
    await page.goto('/system-status');
    await expect(
      page.getByRole('heading', { name: 'Runtime Diagnostics' }),
    ).toBeVisible();
    await expect(page.getByText(/Connected \(\d+ ms\)/i)).toBeVisible();
    await expect(page.getByText(/Sample Idempotency Key/i)).toHaveCount(0);

    // Edit Organization and verify persistence after reload
    await page.goto('/organization');
    await expect(page.getByText('Contact Details Unconfigured')).toBeVisible();
    await page.getByRole('button', { name: 'Edit Details' }).click();
    await page.getByLabel(/Headquarters Address/i).fill('Bole Medhanialem, Addis Ababa');
    await page.getByLabel(/Central Phone/i).fill('+251116000100');
    await page.getByRole('button', { name: 'Save Organization Details' }).click();
    await expect(page.getByText('Bole Medhanialem, Addis Ababa')).toBeVisible();

    await page.reload();
    await expect(page.getByText('Bole Medhanialem, Addis Ababa')).toBeVisible();

    // Edit AA Branch contact details and verify persistence
    await page.goto(`/organization/branches/${branchAAId}`);
    await expect(page.getByText('Contact Unconfigured')).toBeVisible();
    await page.getByRole('button', { name: /Edit Contact & Details/i }).click();
    await page.getByLabel(/Street Address/i).fill('Bole Road Suite 204');
    await page.getByLabel(/^Phone$/i).fill('+251116111222');
    await page.getByRole('button', { name: 'Save Branch Details' }).click();
    await expect(page.getByText('Bole Road Suite 204')).toBeVisible();
    await expect(page.getByText('Contact Unconfigured')).toHaveCount(0);
  });

  test('public registration -> strict unconfigured warning -> schedule config -> booking -> check-in -> queue -> isolation & auditor RBAC', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    // 1. Public Online Self-Registration
    await page.goto('/register');
    await page.getByLabel(/Preferred Clinic Branch/i).selectOption(branchAAId);
    await page.getByLabel(/First Name \*/i).fill('Selam');
    await page.getByLabel(/Last Name \*/i).fill(`Tadesse_${suffix}`);
    const phone = `+2519118${suffix.slice(0, 5).replace(/[^0-9]/g, '7')}`;
    await page.getByLabel(/Primary Phone \*/i).fill(phone);
    await page.getByRole('button', { name: /Review Registration Details/i }).click();
    await page.getByRole('button', { name: /Confirm|Submit/i }).click();

    const refEl = page.getByTestId('submission-reference-number');
    await expect(refEl).toBeVisible();
    const refNum = (await refEl.textContent())?.trim() ?? '';
    expect(refNum).toMatch(/^REG-/);

    // 2. Central Admin configures AA branch & dental hours for today + tomorrow
    await signInUi(page, centralEmail, password);
    await page.goto(`/appointments/new?branchId=${branchAAId}`);
    await expect(
      page.getByText(/Schedule Configuration Required Before Booking/i),
    ).toBeVisible();

    // Configure AA branch + dental working hours in /scheduling
    const centralClient = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    await centralClient.auth.signInWithPassword({ email: centralEmail, password });
    const days = [0, 1, 2, 3, 4, 5, 6].map((dow) => ({
      dayOfWeek: dow,
      periodType: 'working',
      isClosedDay: false,
      startTime: '08:00',
      endTime: '18:00',
      effectiveFrom: '2026-01-01',
      effectiveTo: null,
    }));
    await centralClient.rpc('set_branch_working_hours', {
      p_branch_id: branchAAId,
      p_periods: days,
    });
    await centralClient.rpc('set_department_working_hours', {
      p_branch_id: branchAAId,
      p_department_id: deptAADentalId,
      p_periods: days,
    });

    // Sign out to switch to Receptionist AA
    await signOutUi(page);

    // 3. Receptionist AA approves online registration, books appointment, checks in, verifies queue
    await signInUi(page, recAAEmail, password);
    await page.goto('/patients/requests');
    await expect(page.getByText(refNum)).toBeVisible();
    await page.getByRole('link', { name: 'Review Request' }).first().click();
    await page.getByRole('button', { name: /Approve & Create New Patient/i }).click();
    await expect(page.getByText(/Permanent Patient ID: DSD-P-/i)).toBeVisible();

    const profileHref = await page
      .getByRole('link', { name: /Open Patient Profile/i })
      .getAttribute('href');
    const approvedPatientId = profileHref?.split('/').pop() ?? '';
    expect(approvedPatientId).toBeTruthy();

    // Book appointment for Selam at AA Dental
    await page.goto(`/appointments/new?patientId=${approvedPatientId}&branchId=${branchAAId}`);
    await page.getByLabel(/Reason for Appointment/i).fill('E2E initial dental exam');
    await page.getByRole('button', { name: /Save Appointment/i }).click();
    await expect(page.getByTestId('created-appointment-number')).toBeVisible();

    // Open appointment and check in arrival
    await page.getByRole('link', { name: /Open Appointment Details/i }).click();
    await page.getByRole('button', { name: /Execute Check-In Transaction/i }).click();
    await expect(page.getByTestId('appointment-checkin-visit-number')).toBeVisible();

    // Verify queue entry appears on Reception Queue
    await page.goto('/reception/queue');
    await expect(page.getByText(`Selam Tadesse_${suffix}`)).toBeVisible();
    await signOutUi(page);

    // 4. Branch Isolation: Receptionist DD cannot see AA's patient or appointment
    await signInUi(page, recDDEmail, password);
    await page.goto('/appointments');
    await expect(page.getByText(`Selam Tadesse_${suffix}`)).toHaveCount(0);
    await signOutUi(page);

    // 5. Auditor Read-Only Permissions: can view /scheduling, cannot book appointments
    await signInUi(page, auditorEmail, password);
    await page.goto('/scheduling');
    await expect(
      page.getByRole('heading', {
        name: /Department Configuration & Scheduling Hub/i,
      }),
    ).toBeVisible();
    await page.goto('/appointments/new');
    await expect(page.getByText(/Appointment Booking Restricted/i)).toBeVisible();
  });
});
