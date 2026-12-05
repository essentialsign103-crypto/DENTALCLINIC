import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { getLocalSupabaseConfig } from '../../scripts/lib/localSupabase.mjs';

async function main() {
  const { url, anonKey, serviceRoleKey } = getLocalSupabaseConfig({
    requireIsolatedTestTarget: true,
  });
  const suffix = crypto.randomBytes(4).toString('hex');
  const emailA = `test.rls.a.${suffix}@dsd-clinic.local`;
  const emailB = `test.rls.b.${suffix}@dsd-clinic.local`;
  const password = `TestRls!${crypto.randomBytes(6).toString('hex')}9aA#`;

  const adminClient = createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const anonClient = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  let userAId = null;
  let userBId = null;

  try {
    // 1. Public staff self-signup must be blocked
    const signupResult = await anonClient.auth.signUp({
      email: `blocked.${suffix}@dsd-clinic.local`,
      password,
    });
    assert.ok(signupResult.error, 'Expected public staff signup to be disabled.');

    // 2. Anon must not access user_profiles, audit_events, or system_settings
    const anonProfiles = await anonClient.from('user_profiles').select('*');
    assert.ok(
      anonProfiles.error || (anonProfiles.data && anonProfiles.data.length === 0),
      'Anon must not read user_profiles.',
    );

    const anonSettings = await anonClient.from('system_settings').select('*');
    assert.ok(
      anonSettings.error || (anonSettings.data && anonSettings.data.length === 0),
      'Anon must not read system_settings.',
    );

    const anonAudits = await anonClient.from('audit_events').select('*');
    assert.ok(
      anonAudits.error || (anonAudits.data && anonAudits.data.length === 0),
      'Anon must not read audit_events.',
    );

    // Provision two fictional test staff users via Admin API
    const createdA = await adminClient.auth.admin.createUser({
      email: emailA,
      password,
      email_confirm: true,
      user_metadata: { full_name: 'Fictional Staff A' },
    });
    assert.ifError(createdA.error);
    userAId = createdA.data.user.id;

    const createdB = await adminClient.auth.admin.createUser({
      email: emailB,
      password,
      email_confirm: true,
      user_metadata: { full_name: 'Fictional Staff B' },
    });
    assert.ifError(createdB.error);
    userBId = createdB.data.user.id;

    // 3. User A signs in and checks profile isolation
    const clientA = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const loginA = await clientA.auth.signInWithPassword({ email: emailA, password });
    assert.ifError(loginA.error);

    const ownProfile = await clientA
      .from('user_profiles')
      .select('*')
      .eq('id', userAId)
      .single();
    assert.ifError(ownProfile.error);
    assert.equal(ownProfile.data.email, emailA);
    assert.equal(ownProfile.data.is_bootstrap_admin, false);

    const otherProfile = await clientA
      .from('user_profiles')
      .select('*')
      .eq('id', userBId);
    assert.ifError(otherProfile.error);
    assert.equal(
      otherProfile.data.length,
      0,
      'User A must not read User B profile.',
    );

    // 4. User A cannot escalate privileges or modify protected columns
    const tamperAdmin = await clientA
      .from('user_profiles')
      .update({ is_bootstrap_admin: true })
      .eq('id', userAId);
    assert.ok(tamperAdmin.error, 'User A must not modify is_bootstrap_admin.');

    const tamperStatus = await clientA
      .from('user_profiles')
      .update({ account_status: 'disabled' })
      .eq('id', userAId);
    assert.ok(tamperStatus.error, 'User A must not modify account_status.');

    // 5. User A can update own full_name
    const nameUpdate = await clientA
      .from('user_profiles')
      .update({ full_name: 'Fictional Staff A Updated' })
      .eq('id', userAId)
      .select('full_name')
      .single();
    assert.ifError(nameUpdate.error);
    assert.equal(nameUpdate.data.full_name, 'Fictional Staff A Updated');

    // 6. User A can call record_auth_event and cannot directly insert/update/delete audit_events
    const auditRpc = await clientA.rpc('record_auth_event', {
      p_action: 'auth.login_succeeded',
      p_context: { test: true },
    });
    assert.ifError(auditRpc.error);
    assert.ok(auditRpc.data, 'Expected audit event UUID from record_auth_event.');

    const forgedAuditInsert = await clientA.from('audit_events').insert({
      actor_user_id: userAId,
      action: 'forged.action',
      entity_type: 'auth',
      entity_id: userAId,
    });
    assert.ok(
      forgedAuditInsert.error,
      'Authenticated user must not insert audit_events directly.',
    );

    const auditUpdate = await adminClient
      .from('audit_events')
      .update({ action: 'tampered' })
      .eq('id', auditRpc.data);
    assert.ok(
      auditUpdate.error,
      'audit_events rows must remain immutable against updates.',
    );

    const auditDelete = await adminClient
      .from('audit_events')
      .delete()
      .eq('id', auditRpc.data);
    assert.ok(
      auditDelete.error,
      'audit_events rows must remain immutable against deletes.',
    );

    // 7. Disabled account fails is_active_user() and record_auth_event()
    const disableB = await adminClient
      .from('user_profiles')
      .update({ account_status: 'disabled' })
      .eq('id', userBId);
    assert.ifError(disableB.error);

    const clientB = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const loginB = await clientB.auth.signInWithPassword({ email: emailB, password });
    assert.ifError(loginB.error);

    const activeCheck = await clientB.rpc('is_active_user');
    assert.ifError(activeCheck.error);
    assert.equal(activeCheck.data, false);

    const blockedAudit = await clientB.rpc('record_auth_event', {
      p_action: 'auth.login_succeeded',
    });
    assert.ok(
      blockedAudit.error,
      'Disabled user must be rejected by record_auth_event.',
    );

    console.log('ALL Step 2 PostgreSQL + RLS security checks passed.');
  } finally {
    if (userAId) {
      await adminClient.auth.admin.deleteUser(userAId);
    }
    if (userBId) {
      await adminClient.auth.admin.deleteUser(userBId);
    }
  }
}

main().catch((error) => {
  console.error('Step 2 database RLS integration test failed:', error);
  process.exit(1);
});
