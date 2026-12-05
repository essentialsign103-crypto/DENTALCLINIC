import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { getLocalSupabaseConfig } from '../../scripts/lib/localSupabase.mjs';

const { url, anonKey, serviceRoleKey, dbContainer } = getLocalSupabaseConfig({
  requireIsolatedTestTarget: true,
});

function runPsql(sql) {
  return execSync(
    `docker exec -i ${dbContainer} psql -U postgres -d postgres -v ON_ERROR_STOP=1 -At`,
    {
      input: sql,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    },
  );
}

async function main() {
  const suffix = crypto.randomBytes(4).toString('hex');
  const password = `OrgRls!${crypto.randomBytes(6).toString('hex')}9aA#`;

  const adminEmail = `test.org.admin.${suffix}@dsd-clinic.local`;
  const staffEmail = `test.org.staff.${suffix}@dsd-clinic.local`;
  const disabledAdminEmail = `test.org.disabled.${suffix}@dsd-clinic.local`;

  const adminClient = createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const anonClient = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  let adminUserId = null;
  let staffUserId = null;
  let disabledAdminUserId = null;

  try {
    // Provision fictional users for HTTP RLS checks
    const createdAdmin = await adminClient.auth.admin.createUser({
      email: adminEmail,
      password,
      email_confirm: true,
      user_metadata: { full_name: 'Fictional Central Admin' },
    });
    assert.ifError(createdAdmin.error);
    adminUserId = createdAdmin.data.user.id;

    const promoteAdmin = await adminClient
      .from('user_profiles')
      .update({ is_bootstrap_admin: true, account_status: 'active' })
      .eq('id', adminUserId);
    assert.ifError(promoteAdmin.error);

    // Transitioned Step 4 authorization uses role-based CENTRAL_SUPER_ADMIN
    runPsql(`SELECT public.recover_central_super_admin('${adminUserId}'::uuid, 'EMP-T-ORG');`);

    const createdStaff = await adminClient.auth.admin.createUser({
      email: staffEmail,
      password,
      email_confirm: true,
      user_metadata: { full_name: 'Fictional Branch Staff' },
    });
    assert.ifError(createdStaff.error);
    staffUserId = createdStaff.data.user.id;

    const createdDisabledAdmin = await adminClient.auth.admin.createUser({
      email: disabledAdminEmail,
      password,
      email_confirm: true,
      user_metadata: { full_name: 'Fictional Disabled Admin' },
    });
    assert.ifError(createdDisabledAdmin.error);
    disabledAdminUserId = createdDisabledAdmin.data.user.id;

    const disableAdmin = await adminClient
      .from('user_profiles')
      .update({ is_bootstrap_admin: true, account_status: 'disabled' })
      .eq('id', disabledAdminUserId);
    assert.ifError(disableAdmin.error);

    // ------------------------------------------------------------------------
    // 1. Anonymous user must have zero access to org, branches, depts, rooms, RPCs
    // ------------------------------------------------------------------------
    for (const table of ['organizations', 'branches', 'departments', 'rooms']) {
      const res = await anonClient.from(table).select('*');
      assert.ok(
        res.error || (res.data && res.data.length === 0),
        `Anon must not read ${table}`,
      );
    }

    const anonRpc = await anonClient.rpc('create_branch', {
      p_organization_id: '00000000-0000-4000-8000-000000000001',
      p_code: 'XX',
      p_name: 'Unauthorized',
    });
    assert.ok(anonRpc.error, 'Anon must not invoke create_branch RPC.');

    // ------------------------------------------------------------------------
    // 2. Ordinary authenticated staff (non-central-admin) must be blocked by RLS
    // ------------------------------------------------------------------------
    const staffClient = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const staffLogin = await staffClient.auth.signInWithPassword({
      email: staffEmail,
      password,
    });
    assert.ifError(staffLogin.error);

    for (const table of ['organizations', 'branches', 'departments', 'rooms']) {
      const selectRes = await staffClient.from(table).select('*');
      assert.ifError(selectRes.error);
      assert.equal(
        selectRes.data.length,
        0,
        `Non-admin staff must see 0 rows in ${table} before Step 4 assignments.`,
      );
    }

    const staffInsertBranch = await staffClient.from('branches').insert({
      organization_id: '00000000-0000-4000-8000-000000000001',
      code: 'ZZ',
      name: 'Blocked Direct Insert',
    });
    assert.ok(staffInsertBranch.error, 'Direct insert on branches must fail.');

    const staffRpcBranch = await staffClient.rpc('create_branch', {
      p_organization_id: '00000000-0000-4000-8000-000000000001',
      p_code: 'ZZ',
      p_name: 'Blocked RPC Insert',
    });
    assert.ok(
      staffRpcBranch.error,
      'Non-admin staff must be rejected by create_branch RPC.',
    );

    // ------------------------------------------------------------------------
    // 3. Disabled central admin must also be blocked
    // ------------------------------------------------------------------------
    const disabledClient = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const disabledLogin = await disabledClient.auth.signInWithPassword({
      email: disabledAdminEmail,
      password,
    });
    assert.ifError(disabledLogin.error);

    const disabledBranches = await disabledClient.from('branches').select('*');
    assert.ifError(disabledBranches.error);
    assert.equal(
      disabledBranches.data.length,
      0,
      'Disabled bootstrap admin must not read branches.',
    );

    const disabledRpc = await disabledClient.rpc('create_branch', {
      p_organization_id: '00000000-0000-4000-8000-000000000001',
      p_code: 'ZZ',
      p_name: 'Disabled Blocked',
    });
    assert.ok(disabledRpc.error, 'Disabled admin must not invoke RPCs.');

    // ------------------------------------------------------------------------
    // 4. Active Central Admin reads seeded Org, AA/DD/HR Branches, Depts, Rooms
    // ------------------------------------------------------------------------
    const centralClient = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const centralLogin = await centralClient.auth.signInWithPassword({
      email: adminEmail,
      password,
    });
    assert.ifError(centralLogin.error);

    const orgsRes = await centralClient.from('organizations').select('*');
    assert.ifError(orgsRes.error);
    const dsdOrg = orgsRes.data.find((o) => o.code === 'DSD');
    assert.ok(dsdOrg, 'Expected seeded DSD organization.');
    assert.equal(dsdOrg.name, 'Dr. Sadam Speciality Dental Clinic');

    const branchesRes = await centralClient
      .from('branches')
      .select('*')
      .eq('organization_id', dsdOrg.id)
      .order('code');
    assert.ifError(branchesRes.error);
    const branchCodes = branchesRes.data.map((b) => b.code);
    for (const expectedCode of ['AA', 'DD', 'HR']) {
      assert.ok(
        branchCodes.includes(expectedCode),
        `Expected seeded branch ${expectedCode}.`,
      );
    }

    const branchAA = branchesRes.data.find((b) => b.code === 'AA');
    const branchDD = branchesRes.data.find((b) => b.code === 'DD');
    assert.ok(branchAA && branchDD);

    const deptsAARes = await centralClient
      .from('departments')
      .select('*')
      .eq('branch_id', branchAA.id);
    assert.ifError(deptsAARes.error);
    assert.ok(deptsAARes.data.length >= 7, 'Expected seeded departments for AA.');

    const deptsDDRes = await centralClient
      .from('departments')
      .select('*')
      .eq('branch_id', branchDD.id);
    assert.ifError(deptsDDRes.error);
    assert.ok(deptsDDRes.data.length >= 7, 'Expected seeded departments for DD.');

    const roomsAARes = await centralClient
      .from('rooms')
      .select('*')
      .eq('branch_id', branchAA.id);
    assert.ifError(roomsAARes.error);
    assert.ok(roomsAARes.data.length >= 7, 'Expected seeded rooms for AA.');

    // ------------------------------------------------------------------------
    // 5. Reject duplicate branch code, invalid FKs, and cross-branch room mismatch
    // ------------------------------------------------------------------------
    const dupBranchRes = await centralClient.rpc('create_branch', {
      p_organization_id: dsdOrg.id,
      p_code: 'aa',
      p_name: 'Duplicate AA Branch',
    });
    assert.ok(dupBranchRes.error, 'Duplicate branch code AA must be rejected.');

    const badOrgBranchRes = await centralClient.rpc('create_branch', {
      p_organization_id: '00000000-0000-4000-8000-999999999999',
      p_code: 'XX',
      p_name: 'Invalid Org FK Branch',
    });
    assert.ok(
      badOrgBranchRes.error,
      'Nonexistent organization_id FK must be rejected.',
    );

    const badDeptBranchRes = await centralClient.rpc('create_department', {
      p_branch_id: '00000000-0000-4000-8000-999999999999',
      p_code: 'TESTD',
      p_name: 'Invalid Branch FK Dept',
      p_department_type: 'other',
    });
    assert.ok(
      badDeptBranchRes.error,
      'Nonexistent branch_id FK on department must be rejected.',
    );

    const ddDept = deptsDDRes.data[0];
    const crossBranchRoomRes = await centralClient.rpc('create_room', {
      p_branch_id: branchAA.id,
      p_department_id: ddDept.id,
      p_room_code: 'XBR-01',
      p_name: 'Cross-Branch Mismatch Room',
      p_room_type: 'general',
    });
    assert.ok(
      crossBranchRoomRes.error,
      'Room linking AA branch to DD department must be rejected by composite FK.',
    );

    // ------------------------------------------------------------------------
    // 6. Transactional PostgreSQL checks (Org creation, Branch/Dept/Room RPCs,
    //    audit_events.branch_id FK & audit write) inside clean ROLLBACK
    // ------------------------------------------------------------------------
    const sqlTxOutput = runPsql(`
      BEGIN;
      -- Test organization creation & duplicate rejection
      WITH new_org AS (
        INSERT INTO public.organizations (code, name)
        VALUES ('TSTORG', 'Test Expansion Organization')
        RETURNING id
      )
      SELECT id FROM new_org;

      DO $$
      BEGIN
        BEGIN
          INSERT INTO public.organizations (code, name)
          VALUES ('TSTORG', 'Duplicate Org Code');
          RAISE EXCEPTION 'Expected duplicate organization code failure';
        EXCEPTION WHEN unique_violation THEN
          NULL;
        END;

        BEGIN
          INSERT INTO public.audit_events (action, entity_type, branch_id)
          VALUES ('test.invalid_fk', 'branch', '00000000-0000-4000-8000-999999999999');
          RAISE EXCEPTION 'Expected audit_events branch FK failure';
        EXCEPTION WHEN foreign_key_violation THEN
          NULL;
        END;
      END $$;

      -- Impersonate authenticated Central Admin via JWT claims to exercise full RPC lifecycle
      SELECT set_config('request.jwt.claims', json_build_object('sub', '${adminUserId}', 'role', 'authenticated')::text, true);
      SET LOCAL ROLE authenticated;

      CREATE TEMP TABLE _tmp_branch_ref (branch_id uuid);

      DO $$
      DECLARE
        v_branch public.branches;
        v_dept public.departments;
        v_room public.rooms;
      BEGIN
        v_branch := public.create_branch('${dsdOrg.id}'::uuid, 'T9', 'Test Expansion Branch', 'Adama', 'Oromia');
        IF v_branch.code <> 'T9' THEN
          RAISE EXCEPTION 'Expected branch code T9';
        END IF;

        INSERT INTO _tmp_branch_ref (branch_id) VALUES (v_branch.id);

        v_dept := public.create_department(v_branch.id, 'ORTHO', 'Orthodontics', 'dental', 'Specialty care');
        v_room := public.create_room(v_branch.id, v_dept.id, 'ORT-01', 'Ortho Room 1', 'dental_operatory', 'Floor 2');
        v_room := public.update_room(v_room.id, NULL, NULL, NULL, true, false);
        v_branch := public.update_branch(v_branch.id, NULL, NULL, NULL, NULL, NULL, NULL, NULL, false);

        IF v_room.is_available <> false OR v_branch.is_active <> false THEN
          RAISE EXCEPTION 'Expected updated room availability and branch status';
        END IF;
      END $$;

      RESET ROLE;

      DO $$
      DECLARE
        v_branch_id uuid;
        v_audit_count integer;
      BEGIN
        SELECT branch_id INTO v_branch_id FROM _tmp_branch_ref LIMIT 1;
        SELECT count(*) INTO v_audit_count
        FROM public.audit_events
        WHERE branch_id = v_branch_id
          AND action IN ('branch.created', 'branch.updated', 'department.created', 'room.created', 'room.updated');

        IF v_audit_count <> 5 THEN
          RAISE EXCEPTION 'Expected 5 audit events for branch lifecycle, got %', v_audit_count;
        END IF;
      END $$;

      ROLLBACK;
    `);
    assert.ok(sqlTxOutput.length > 0, 'Expected transactional SQL test output.');

    // ------------------------------------------------------------------------
    // 7. Idempotent seed verification: re-running supabase/seed.sql creates 0 duplicates
    // ------------------------------------------------------------------------
    const countQuery = `
      SELECT json_build_object(
        'orgs', (SELECT count(*) FROM public.organizations),
        'branches', (SELECT count(*) FROM public.branches),
        'depts', (SELECT count(*) FROM public.departments),
        'rooms', (SELECT count(*) FROM public.rooms)
      )::text;
    `;
    const beforeCounts = JSON.parse(runPsql(countQuery).trim());
    const seedSql = fs.readFileSync(
      path.resolve(import.meta.dirname, '../../supabase/seed.sql'),
      'utf8',
    );
    runPsql(seedSql);
    const afterCounts = JSON.parse(runPsql(countQuery).trim());

    assert.deepEqual(
      afterCounts,
      beforeCounts,
      'Re-running seed.sql must be strictly idempotent without duplicate rows.',
    );

    console.log('ALL Step 3 Organization & Branches PostgreSQL + RLS checks passed.');
  } finally {
    if (adminUserId) {
      await adminClient.from('employees').delete().eq('user_id', adminUserId);
      await adminClient.auth.admin.deleteUser(adminUserId);
    }
    if (staffUserId) {
      await adminClient.from('employees').delete().eq('user_id', staffUserId);
      await adminClient.auth.admin.deleteUser(staffUserId);
    }
    if (disabledAdminUserId) {
      await adminClient.from('employees').delete().eq('user_id', disabledAdminUserId);
      await adminClient.auth.admin.deleteUser(disabledAdminUserId);
    }
  }
}

main().catch((error) => {
  console.error('Step 3 database RLS integration test failed:', error);
  process.exit(1);
});
