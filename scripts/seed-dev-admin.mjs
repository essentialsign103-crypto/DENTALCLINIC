import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { getLocalSupabaseConfig } from './lib/localSupabase.mjs';

function generateTemporaryDevPassword() {
  return `Dsd!${crypto.randomBytes(9).toString('base64url')}9aA#`;
}

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Dev bootstrap seed cannot run when NODE_ENV=production.');
  }

  const { url, serviceRoleKey } = getLocalSupabaseConfig();

  const email = (
    process.env.DEV_ADMIN_EMAIL?.trim() || 'admin.dev@dsd-clinic.local'
  ).toLowerCase();
  const fullName =
    process.env.DEV_ADMIN_NAME?.trim() || 'Dev Bootstrap Super Admin';
  const employeeCode = (
    process.env.DEV_ADMIN_EMP_CODE?.trim() || 'EMP-BOOT-001'
  ).toUpperCase();
  const providedPassword = process.env.DEV_ADMIN_PASSWORD?.trim();
  const password = providedPassword || generateTemporaryDevPassword();

  const adminClient = createClient(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  const { data: listData, error: listError } =
    await adminClient.auth.admin.listUsers({ page: 1, perPage: 200 });
  if (listError) {
    throw listError;
  }

  const existing = listData.users.find(
    (u) => (u.email || '').toLowerCase() === email,
  );

  let userId;
  let actionLabel;

  if (existing) {
    const { data: updated, error: updateError } =
      await adminClient.auth.admin.updateUserById(existing.id, {
        password,
        email_confirm: true,
        user_metadata: { full_name: fullName },
      });
    if (updateError || !updated.user) {
      throw updateError ?? new Error('Failed to update bootstrap admin user.');
    }
    userId = updated.user.id;
    actionLabel = 'auth.dev_admin_updated';
  } else {
    const { data: created, error: createError } =
      await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: fullName },
      });
    if (createError || !created.user) {
      throw createError ?? new Error('Failed to create bootstrap admin user.');
    }
    userId = created.user.id;
    actionLabel = 'auth.dev_admin_bootstrapped';
  }

  const { error: profileError } = await adminClient
    .from('user_profiles')
    .upsert(
      {
        id: userId,
        email,
        full_name: fullName,
        account_status: 'active',
        is_bootstrap_admin: true,
      },
      { onConflict: 'id' },
    );

  if (profileError) {
    throw profileError;
  }

  // Ensure RBAC employee record and global CENTRAL_SUPER_ADMIN role assignment exist
  const { data: existingEmployee, error: empLookupError } = await adminClient
    .from('employees')
    .select('id')
    .eq('user_id', userId)
    .maybeSingle();

  if (empLookupError) {
    throw empLookupError;
  }

  let employeeId = existingEmployee?.id;
  if (!employeeId) {
    const { data: createdEmp, error: empInsertError } = await adminClient
      .from('employees')
      .insert({
        user_id: userId,
        employee_code: employeeCode,
        full_name: fullName,
        email,
        job_title: 'Central Super Administrator',
        is_active: true,
        created_by: userId,
      })
      .select('id')
      .single();

    if (empInsertError) {
      throw empInsertError;
    }
    employeeId = createdEmp.id;
  } else {
    const { error: empUpdateError } = await adminClient
      .from('employees')
      .update({
        full_name: fullName,
        email,
        is_active: true,
        deactivated_at: null,
      })
      .eq('id', employeeId);

    if (empUpdateError) {
      throw empUpdateError;
    }
  }

  const { data: centralRole, error: roleLookupError } = await adminClient
    .from('roles')
    .select('id')
    .eq('code', 'CENTRAL_SUPER_ADMIN')
    .single();

  if (roleLookupError || !centralRole) {
    throw roleLookupError ?? new Error('CENTRAL_SUPER_ADMIN role not seeded.');
  }

  const { data: existingGlobalRole, error: urLookupError } = await adminClient
    .from('user_roles')
    .select('id')
    .eq('employee_id', employeeId)
    .eq('role_id', centralRole.id)
    .is('branch_id', null)
    .maybeSingle();

  if (urLookupError) {
    throw urLookupError;
  }

  if (existingGlobalRole) {
    const { error: urUpdateError } = await adminClient
      .from('user_roles')
      .update({ is_active: true, revoked_at: null })
      .eq('id', existingGlobalRole.id);
    if (urUpdateError) {
      throw urUpdateError;
    }
  } else {
    const { error: urInsertError } = await adminClient
      .from('user_roles')
      .insert({
        employee_id: employeeId,
        user_id: userId,
        role_id: centralRole.id,
        branch_id: null,
        is_active: true,
        assigned_by: userId,
      });
    if (urInsertError) {
      throw urInsertError;
    }
  }

  const { error: auditError } = await adminClient.from('audit_events').insert({
    actor_user_id: userId,
    action: actionLabel,
    entity_type: 'auth',
    entity_id: userId,
    new_value: {
      email,
      full_name: fullName,
      employee_id: employeeId,
      role_code: 'CENTRAL_SUPER_ADMIN',
      account_status: 'active',
    },
    context: {
      environment: 'local-development',
      fictional_bootstrap: true,
    },
  });

  if (auditError) {
    throw auditError;
  }

  console.log('Local development bootstrap admin ready:');
  console.log(`  Email: ${email}`);
  console.log(
    `  Password: ${providedPassword ? '[provided via DEV_ADMIN_PASSWORD]' : password}`,
  );
  console.log(`  User ID: ${userId}`);
  console.log(`  Employee ID: ${employeeId} (${employeeCode})`);
  console.log('  Role: CENTRAL_SUPER_ADMIN (global)');
  console.log('  Note: Local development fictional bootstrap user only.');
}

main().catch((error) => {
  console.error('Failed to bootstrap local dev admin:', error);
  process.exit(1);
});
