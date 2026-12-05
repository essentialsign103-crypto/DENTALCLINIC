import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import crypto from 'node:crypto';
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
  const password = `RbacTest!${crypto.randomBytes(6).toString('hex')}9aA#`;

  const adminEmail = `test.rbac.admin.${suffix}@dsd-clinic.local`;
  const fakeBootEmail = `test.rbac.fakeboot.${suffix}@dsd-clinic.local`;
  const mgrEmail = `test.rbac.mgr.${suffix}@dsd-clinic.local`;
  const dentistEmail = `test.rbac.dentist.${suffix}@dsd-clinic.local`;
  const auditorEmail = `test.rbac.auditor.${suffix}@dsd-clinic.local`;
  const unassignedEmail = `test.rbac.none.${suffix}@dsd-clinic.local`;

  const adminClient = createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const anonClient = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const createdUserIds = [];

  async function createAuthUser(email, fullName) {
    const res = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });
    assert.ifError(res.error);
    createdUserIds.push(res.data.user.id);
    return res.data.user.id;
  }

  try {
    // ------------------------------------------------------------------------
    // 1. Verify initial roles, permissions, and least-privilege matrix
    // ------------------------------------------------------------------------
    const rolesRes = await adminClient.from('roles').select('id, code, name, role_scope');
    assert.ifError(rolesRes.error);
    const expectedRoleCodes = [
      'CENTRAL_SUPER_ADMIN',
      'BRANCH_MANAGER',
      'RECEPTIONIST',
      'DENTIST',
      'DENTAL_ASSISTANT',
      'NURSE',
      'TRIAGE_STAFF',
      'INVESTIGATION_XRAY_STAFF',
      'TREATMENT_STAFF',
      'PHARMACIST',
      'CASHIER',
      'INVENTORY_MANAGER',
      'RECORDS_REPORTING_OFFICER',
      'AUDITOR',
    ];
    for (const code of expectedRoleCodes) {
      assert.ok(
        rolesRes.data.some((r) => r.code === code),
        `Expected seeded role ${code}`,
      );
    }

    const permsRes = await adminClient.from('permissions').select('id, code');
    assert.ifError(permsRes.error);
    assert.ok(permsRes.data.length >= 19, 'Expected at least 19 permissions');

    const branchRes = await adminClient
      .from('branches')
      .select('id, code, name')
      .order('code');
    assert.ifError(branchRes.error);
    const branchAA = branchRes.data.find((b) => b.code === 'AA');
    const branchDD = branchRes.data.find((b) => b.code === 'DD');
    const branchHR = branchRes.data.find((b) => b.code === 'HR');
    assert.ok(branchAA && branchDD && branchHR, 'Expected AA, DD, HR branches');

    const roleByCode = new Map(rolesRes.data.map((r) => [r.code, r]));

    // ------------------------------------------------------------------------
    // 2. Anonymous denial across all RBAC tables & RPCs
    // ------------------------------------------------------------------------
    for (const table of [
      'employees',
      'roles',
      'permissions',
      'role_permissions',
      'employee_branch_assignments',
      'user_roles',
    ]) {
      const res = await anonClient.from(table).select('*');
      assert.ok(
        res.error || (res.data && res.data.length === 0),
        `Anon must not read ${table}`,
      );
    }

    const anonAssign = await anonClient.rpc('assign_employee_role', {
      p_employee_id: '00000000-0000-4000-8000-000000000001',
      p_role_id: roleByCode.get('DENTIST').id,
      p_branch_id: branchAA.id,
    });
    assert.ok(anonAssign.error, 'Anon must not invoke RBAC RPCs.');

    // ------------------------------------------------------------------------
    // 3. Provision test users & verify is_bootstrap_admin alone is NOT sufficient
    // ------------------------------------------------------------------------
    const adminUserId = await createAuthUser(adminEmail, 'Central Admin Test');
    runPsql(
      `SELECT public.recover_central_super_admin('${adminUserId}'::uuid, 'EMP-CA-${suffix.toUpperCase()}');`,
    );

    const fakeBootUserId = await createAuthUser(
      fakeBootEmail,
      'Bootstrap Flag Only',
    );
    await adminClient
      .from('user_profiles')
      .update({ is_bootstrap_admin: true })
      .eq('id', fakeBootUserId);

    const fakeBootClient = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    await fakeBootClient.auth.signInWithPassword({
      email: fakeBootEmail,
      password,
    });
    const fakeIsAdmin = await fakeBootClient.rpc('is_central_admin');
    assert.ifError(fakeIsAdmin.error);
    assert.equal(
      fakeIsAdmin.data,
      false,
      'is_bootstrap_admin flag alone must NOT grant is_central_admin() without CENTRAL_SUPER_ADMIN role.',
    );

    // ------------------------------------------------------------------------
    // 4. Central Admin login, provisioning Branch Manager (AA), Dentist (DD), Auditor (global)
    // ------------------------------------------------------------------------
    const centralClient = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const centralLogin = await centralClient.auth.signInWithPassword({
      email: adminEmail,
      password,
    });
    assert.ifError(centralLogin.error);

    const centralCheck = await centralClient.rpc('is_central_admin');
    assert.equal(centralCheck.data, true);

    const mgrUserId = await createAuthUser(mgrEmail, 'Branch Manager AA');
    const dentistUserId = await createAuthUser(dentistEmail, 'Dentist DD');
    const auditorUserId = await createAuthUser(auditorEmail, 'Auditor Global');
    const unassignedUserId = await createAuthUser(
      unassignedEmail,
      'Unassigned User',
    );

    const mgrEmpRes = await centralClient.rpc('provision_employee_profile', {
      p_user_id: mgrUserId,
      p_employee_code: `EMP-MGR-${suffix.toUpperCase()}`,
      p_full_name: 'Branch Manager AA',
      p_job_title: 'Branch Manager',
      p_primary_branch_id: branchAA.id,
      p_branch_ids: [branchAA.id],
      p_role_assignments: [
        { role_id: roleByCode.get('BRANCH_MANAGER').id, branch_id: branchAA.id },
      ],
    });
    assert.ifError(mgrEmpRes.error);
    const mgrEmp = mgrEmpRes.data;

    const dentistEmpRes = await centralClient.rpc('provision_employee_profile', {
      p_user_id: dentistUserId,
      p_employee_code: `EMP-DEN-${suffix.toUpperCase()}`,
      p_full_name: 'Dentist DD',
      p_job_title: 'Dentist',
      p_primary_branch_id: branchDD.id,
      p_branch_ids: [branchDD.id],
      p_role_assignments: [
        { role_id: roleByCode.get('DENTIST').id, branch_id: branchDD.id },
      ],
    });
    assert.ifError(dentistEmpRes.error);
    const dentistEmp = dentistEmpRes.data;

    const auditorEmpRes = await centralClient.rpc('provision_employee_profile', {
      p_user_id: auditorUserId,
      p_employee_code: `EMP-AUD-${suffix.toUpperCase()}`,
      p_full_name: 'Auditor Global',
      p_job_title: 'Auditor',
      p_primary_branch_id: null,
      p_branch_ids: [],
      p_role_assignments: [
        { role_id: roleByCode.get('AUDITOR').id, branch_id: null },
      ],
    });
    assert.ifError(auditorEmpRes.error);

    // ------------------------------------------------------------------------
    // 5. Branch Manager (AA) isolation & permission enforcement
    // ------------------------------------------------------------------------
    const mgrClient = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    await mgrClient.auth.signInWithPassword({ email: mgrEmail, password });

    const mgrBranches = await mgrClient.from('branches').select('id, code');
    assert.ifError(mgrBranches.error);
    assert.deepEqual(
      mgrBranches.data.map((b) => b.code),
      ['AA'],
      'Branch Manager AA must only read AA branch.',
    );

    const mgrDepts = await mgrClient.from('departments').select('branch_id');
    assert.ifError(mgrDepts.error);
    assert.ok(mgrDepts.data.length > 0);
    assert.ok(
      mgrDepts.data.every((d) => d.branch_id === branchAA.id),
      'Branch Manager AA must only read AA departments.',
    );

    // Branch Manager AA cannot create a department in DD
    const mgrCrossDept = await mgrClient.rpc('create_department', {
      p_branch_id: branchDD.id,
      p_code: `X_${suffix.toUpperCase()}`,
      p_name: 'Unauthorized Cross Dept',
      p_department_type: 'other',
    });
    assert.ok(
      mgrCrossDept.error,
      'Branch Manager AA must be blocked from creating departments in DD.',
    );

    // Branch Manager AA sees AA employee (self) and NOT DD Dentist
    const mgrEmployees = await mgrClient.from('employees').select('id');
    assert.ifError(mgrEmployees.error);
    assert.ok(
      !mgrEmployees.data.some((e) => e.id === dentistEmp.id),
      'Branch Manager AA must not see DD-only Dentist.',
    );

    // Branch Manager AA cannot assign roles, change branch assignments, or modify role permissions
    const mgrEscalateRole = await mgrClient.rpc('assign_employee_role', {
      p_employee_id: mgrEmp.id,
      p_role_id: roleByCode.get('CENTRAL_SUPER_ADMIN').id,
      p_branch_id: null,
    });
    assert.ok(
      mgrEscalateRole.error,
      'Branch Manager must not self-promote to CENTRAL_SUPER_ADMIN.',
    );

    // ------------------------------------------------------------------------
    // 6. Ordinary Staff (Dentist DD) -> Multi-Branch Expansion -> Revocation
    // ------------------------------------------------------------------------
    const dentistClient = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    await dentistClient.auth.signInWithPassword({
      email: dentistEmail,
      password,
    });

    const dentistBranches1 = await dentistClient
      .from('branches')
      .select('id, code');
    assert.ifError(dentistBranches1.error);
    assert.deepEqual(
      dentistBranches1.data.map((b) => b.code),
      ['DD'],
      'Dentist initially assigned only to DD must see only DD.',
    );

    // Ordinary staff cannot create departments, employees, roles, or self-assign branches
    const dentistCreateDept = await dentistClient.rpc('create_department', {
      p_branch_id: branchDD.id,
      p_code: `UNAUTH_${suffix.toUpperCase()}`,
      p_name: 'Unauthorized Dept',
      p_department_type: 'other',
    });
    assert.ok(dentistCreateDept.error);

    const dentistSelfBranch = await dentistClient.rpc(
      'set_employee_branch_assignments',
      {
        p_employee_id: dentistEmp.id,
        p_branch_ids: [branchDD.id, branchAA.id],
        p_primary_branch_id: branchDD.id,
      },
    );
    assert.ok(
      dentistSelfBranch.error,
      'Ordinary staff must not grant themselves additional branches.',
    );

    // Attempt to spoof p_actor_override as authenticated caller must fail
    const spoofActor = await dentistClient.rpc('provision_employee_profile', {
      p_user_id: unassignedUserId,
      p_employee_code: `EMP-SPOOF-${suffix.toUpperCase()}`,
      p_full_name: 'Spoofed Staff',
      p_actor_override: adminUserId,
    });
    assert.ok(
      spoofActor.error,
      'Authenticated caller must not bypass permission check using p_actor_override.',
    );

    // Assigning a branch role on an unassigned branch (HR) must fail trigger validation
    const unassignedRoleFail = await centralClient.rpc('assign_employee_role', {
      p_employee_id: dentistEmp.id,
      p_role_id: roleByCode.get('DENTIST').id,
      p_branch_id: branchHR.id,
    });
    assert.ok(
      unassignedRoleFail.error,
      'Must reject assigning branch role for a branch not assigned to employee.',
    );

    // Grant multi-branch access (DD + HR) and assign DENTIST role in HR
    const multiBranchRes = await centralClient.rpc(
      'set_employee_branch_assignments',
      {
        p_employee_id: dentistEmp.id,
        p_branch_ids: [branchDD.id, branchHR.id],
        p_primary_branch_id: branchDD.id,
      },
    );
    assert.ifError(multiBranchRes.error);

    const assignHrRole = await centralClient.rpc('assign_employee_role', {
      p_employee_id: dentistEmp.id,
      p_role_id: roleByCode.get('DENTIST').id,
      p_branch_id: branchHR.id,
    });
    assert.ifError(assignHrRole.error);

    const dentistBranches2 = await dentistClient
      .from('branches')
      .select('code')
      .order('code');
    assert.ifError(dentistBranches2.error);
    assert.deepEqual(
      dentistBranches2.data.map((b) => b.code),
      ['DD', 'HR'],
      'Multi-branch Dentist must see both DD and HR, but not AA.',
    );

    // Revoke HR role and confirm branch-level permission drops immediately
    const revokeHr = await centralClient.rpc('revoke_employee_role', {
      p_user_role_id: assignHrRole.data.id,
      p_reason: 'End of temporary coverage',
    });
    assert.ifError(revokeHr.error);

    const hasPermHrAfterRevoke = await dentistClient.rpc('has_permission', {
      p_permission_code: 'branches.view',
      p_branch_id: branchHR.id,
    });
    assert.equal(
      hasPermHrAfterRevoke.data,
      false,
      'Revoked role permission in HR must return false.',
    );

    // ------------------------------------------------------------------------
    // 7. Disabled Employee Denial & Last-Admin Lockout Protection
    // ------------------------------------------------------------------------
    const deactivateDentist = await centralClient.rpc(
      'set_employee_active_status',
      {
        p_employee_id: dentistEmp.id,
        p_is_active: false,
        p_reason: 'Leave of absence',
      },
    );
    assert.ifError(deactivateDentist.error);

    const disabledActiveCheck = await dentistClient.rpc('is_active_user');
    assert.equal(disabledActiveCheck.data, false);
    const disabledBranches = await dentistClient.from('branches').select('id');
    assert.equal(
      disabledBranches.data.length,
      0,
      'Disabled employee must have 0 operational branch access.',
    );

    // Deterministic last-admin lockout check (both deactivation & role revocation)
    // inside an isolated, rolled-back PostgreSQL transaction
    const ourAdminEmp = await adminClient
      .from('employees')
      .select('id')
      .eq('user_id', adminUserId)
      .single();
    assert.ifError(ourAdminEmp.error);

    const ourAdminRole = await adminClient
      .from('user_roles')
      .select('id')
      .eq('employee_id', ourAdminEmp.data.id)
      .eq('role_id', roleByCode.get('CENTRAL_SUPER_ADMIN').id)
      .eq('is_active', true)
      .is('branch_id', null)
      .single();
    assert.ifError(ourAdminRole.error);

    const lockoutVerification = runPsql(`
      BEGIN;
      UPDATE public.user_roles ur
      SET is_active = false
      FROM public.roles r
      WHERE r.id = ur.role_id
        AND upper(r.code) = 'CENTRAL_SUPER_ADMIN'
        AND ur.employee_id <> '${ourAdminEmp.data.id}'::uuid
        AND ur.is_active = true;

      SET LOCAL ROLE authenticated;
      SELECT set_config('request.jwt.claim.sub', '${adminUserId}', true);
      SELECT set_config('request.jwt.claim.role', 'authenticated', true);

      DO $$
      DECLARE
        v_deactivate_blocked boolean := false;
        v_revoke_blocked boolean := false;
      BEGIN
        BEGIN
          PERFORM public.set_employee_active_status(
            '${ourAdminEmp.data.id}'::uuid,
            false,
            'Lockout guard deactivation check'
          );
        EXCEPTION
          WHEN SQLSTATE 'P0001' THEN
            IF SQLERRM LIKE '%last remaining active Central Super Administrator%' THEN
              v_deactivate_blocked := true;
            ELSE
              RAISE;
            END IF;
        END;

        IF NOT v_deactivate_blocked THEN
          RAISE EXCEPTION 'Expected set_employee_active_status to block last Central Super Admin deactivation.';
        END IF;

        BEGIN
          PERFORM public.revoke_employee_role(
            '${ourAdminRole.data.id}'::uuid,
            'Lockout guard revocation check'
          );
        EXCEPTION
          WHEN SQLSTATE 'P0001' THEN
            IF SQLERRM LIKE '%last remaining active Central Super Administrator assignment%' THEN
              v_revoke_blocked := true;
            ELSE
              RAISE;
            END IF;
        END;

        IF NOT v_revoke_blocked THEN
          RAISE EXCEPTION 'Expected revoke_employee_role to block last Central Super Admin revocation.';
        END IF;
      END $$;
      ROLLBACK;
    `);
    assert.ok(
      lockoutVerification !== null,
      'Deterministic last-admin lockout verification transaction completed cleanly.',
    );

    // ------------------------------------------------------------------------
    // 8. Role & Permission Matrix Configuration + Audit Log Integrity
    // ------------------------------------------------------------------------
    const customRoleCode = `TEST_LEAD_${suffix.toUpperCase()}`;
    const createdRoleRes = await centralClient.rpc('create_role', {
      p_code: customRoleCode,
      p_name: `Test Lead ${suffix}`,
      p_role_scope: 'branch',
      p_description: 'Temporary RBAC verification role',
    });
    assert.ifError(createdRoleRes.error);

    const branchesViewPerm = permsRes.data.find((p) => p.code === 'branches.view');
    const setPermsRes = await centralClient.rpc('set_role_permissions', {
      p_role_id: createdRoleRes.data.id,
      p_permission_ids: [branchesViewPerm.id],
    });
    assert.ifError(setPermsRes.error);

    // Attempting to strip essential governance permissions from CENTRAL_SUPER_ADMIN must fail
    const stripAdminPerms = await centralClient.rpc('set_role_permissions', {
      p_role_id: roleByCode.get('CENTRAL_SUPER_ADMIN').id,
      p_permission_ids: [branchesViewPerm.id],
    });
    assert.ok(
      stripAdminPerms.error,
      'Must block stripping essential governance permissions from CENTRAL_SUPER_ADMIN.',
    );

    // Auditor can read administrative audit_events, while ordinary user cannot
    const auditorClient = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    await auditorClient.auth.signInWithPassword({
      email: auditorEmail,
      password,
    });
    const auditorLogs = await auditorClient
      .from('audit_events')
      .select('action')
      .in('action', [
        'employee.created',
        'role.assigned',
        'role.revoked',
        'employee.deactivated',
        'role.created',
        'role_permissions.updated',
      ]);
    assert.ifError(auditorLogs.error);
    assert.ok(
      auditorLogs.data.length >= 6,
      'Auditor must read administrative audit trail events.',
    );

    // Auditor is strictly read-only (cannot create roles or modify audit logs)
    const auditorCreateRole = await auditorClient.rpc('create_role', {
      p_code: 'AUD_FORGED',
      p_name: 'Auditor Forged',
      p_role_scope: 'branch',
    });
    assert.ok(auditorCreateRole.error, 'Auditor must be read-only.');

    const auditorDeleteLogs = await auditorClient
      .from('audit_events')
      .delete()
      .eq('action', 'role.created');
    assert.ok(auditorDeleteLogs.error, 'Audit logs must never be deletable.');

    // Cleanup temporary custom role (delete cascades role_permissions; no user_roles reference it)
    await adminClient.from('roles').delete().eq('id', createdRoleRes.data.id);

    // ------------------------------------------------------------------------
    // 9. Edge Function: admin-create-employee End-to-End Verification
    // ------------------------------------------------------------------------
    const fnUrl = `${url}/functions/v1/admin-create-employee`;

    // 9a. Unauthenticated request must return 401
    const unauthFnRes = await fetch(fnUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: anonKey,
      },
      body: JSON.stringify({}),
    });
    assert.equal(
      unauthFnRes.status,
      401,
      'Unauthenticated call to admin-create-employee must fail with 401.',
    );

    // 9b. Branch Manager without employees.create permission must receive 403
    const {
      data: { session: mgrSession },
    } = await mgrClient.auth.getSession();
    assert.ok(mgrSession?.access_token);

    const mgrFnRes = await fetch(fnUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: anonKey,
        Authorization: `Bearer ${mgrSession.access_token}`,
      },
      body: JSON.stringify({
        email: `test.edge.blocked.${suffix}@dsd-clinic.local`,
        password,
        fullName: 'Blocked Provision',
        employeeCode: `EMP-BLK-${suffix.toUpperCase()}`,
        primaryBranchId: branchAA.id,
        branchIds: [branchAA.id],
        roleAssignments: [
          { roleId: roleByCode.get('RECEPTIONIST').id, branchId: branchAA.id },
        ],
      }),
    });
    assert.equal(
      mgrFnRes.status,
      403,
      'Branch Manager lacking employees.create must fail with 403.',
    );

    // 9c. Central Super Administrator provisions new staff account + branch + role
    const {
      data: { session: centralSession },
    } = await centralClient.auth.getSession();
    assert.ok(centralSession?.access_token);

    const edgeEmail = `test.edge.staff.${suffix}@dsd-clinic.local`;
    const edgeCode = `EMP-EDG-${suffix.toUpperCase()}`;
    const createEdgeRes = await fetch(fnUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: anonKey,
        Authorization: `Bearer ${centralSession.access_token}`,
      },
      body: JSON.stringify({
        email: edgeEmail,
        password,
        fullName: 'Edge Provisioned Receptionist',
        employeeCode: edgeCode,
        jobTitle: 'Receptionist',
        primaryBranchId: branchAA.id,
        branchIds: [branchAA.id],
        roleAssignments: [
          { roleId: roleByCode.get('RECEPTIONIST').id, branchId: branchAA.id },
        ],
      }),
    });
    const createEdgeBody = await createEdgeRes.json();
    assert.equal(
      createEdgeRes.status,
      201,
      `Expected 201 from admin-create-employee, got ${createEdgeRes.status}: ${JSON.stringify(createEdgeBody)}`,
    );
    assert.ok(createEdgeBody.employee?.id);
    assert.ok(createEdgeBody.employee?.user_id);
    createdUserIds.push(createEdgeBody.employee.user_id);

    // Verify provisioned employee can authenticate and read only AA branch
    const edgeStaffClient = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const edgeLogin = await edgeStaffClient.auth.signInWithPassword({
      email: edgeEmail,
      password,
    });
    assert.ifError(edgeLogin.error);
    const edgeBranches = await edgeStaffClient.from('branches').select('code');
    assert.ifError(edgeBranches.error);
    assert.deepEqual(
      edgeBranches.data.map((b) => b.code),
      ['AA'],
    );

    // Verify audit attribution recorded Central Admin actor (not overwritten by service_role)
    const edgeAudit = await adminClient
      .from('audit_events')
      .select('actor_user_id, action, entity_id')
      .eq('entity_id', createEdgeBody.employee.id)
      .eq('action', 'employee.created')
      .single();
    assert.ifError(edgeAudit.error);
    assert.equal(edgeAudit.data.actor_user_id, adminUserId);

    // 9d. Rollback check: duplicate employee_code fails DB provisioning and deletes orphan auth user
    const dupEmail = `test.edge.dup.${suffix}@dsd-clinic.local`;
    const dupEdgeRes = await fetch(fnUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: anonKey,
        Authorization: `Bearer ${centralSession.access_token}`,
      },
      body: JSON.stringify({
        email: dupEmail,
        password,
        fullName: 'Duplicate Code Rollback',
        employeeCode: edgeCode,
        primaryBranchId: branchAA.id,
        branchIds: [branchAA.id],
        roleAssignments: [],
      }),
    });
    assert.equal(dupEdgeRes.status, 400);
    const orphanCheck = runPsql(
      `SELECT count(*) FROM auth.users WHERE email = '${dupEmail}';`,
    ).trim();
    assert.equal(
      orphanCheck,
      '0',
      'Orphan Auth user must be rolled back when provision_employee_profile fails.',
    );

    console.log('ALL Step 4 RBAC, Branch Isolation & Audit PostgreSQL checks passed.');
  } finally {
    // Delete employees first (ON DELETE RESTRICT on user_profiles), then delete auth users
    for (const uid of createdUserIds) {
      await adminClient.from('employees').delete().eq('user_id', uid);
      await adminClient.auth.admin.deleteUser(uid);
    }
  }
}

main().catch((error) => {
  console.error('Step 4 database RBAC integration test failed:', error);
  process.exit(1);
});
