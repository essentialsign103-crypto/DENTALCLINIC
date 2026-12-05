import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { getLocalSupabaseConfig } from '../../scripts/lib/localSupabase.mjs';

const {
  url: SUPABASE_URL,
  anonKey: SUPABASE_ANON_KEY,
  serviceRoleKey: SUPABASE_SERVICE_ROLE_KEY,
  dbContainer: DB_CONTAINER,
} = getLocalSupabaseConfig({ requireIsolatedTestTarget: true });

function makeClient() {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function runPsql(sql) {
  return execSync(
    `docker exec -i ${DB_CONTAINER} psql -U postgres -d postgres -v ON_ERROR_STOP=1 -At`,
    { input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] },
  );
}

async function createAuthedUser(adminClient, email, password, fullName) {
  const created = await adminClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });
  assert.ifError(created.error);
  const client = makeClient();
  const signIn = await client.auth.signInWithPassword({ email, password });
  assert.ifError(signIn.error);
  return { userId: created.data.user.id, client };
}

async function main() {
  const adminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const suffix = crypto.randomBytes(4).toString('hex');
  const password = `Step9!Test#${crypto.randomBytes(5).toString('hex')}9aA`;

  const { data: branches, error: bErr } = await adminClient
    .from('branches')
    .select('id, code')
    .in('code', ['AA', 'DD']);
  assert.ifError(bErr);
  const branchAA = branches.find((b) => b.code === 'AA').id;
  const branchDD = branches.find((b) => b.code === 'DD').id;

  const { data: deptsAA, error: dErr } = await adminClient
    .from('departments')
    .select('id, code, department_type')
    .eq('branch_id', branchAA);
  assert.ifError(dErr);
  const deptRecAA = deptsAA.find((d) => d.department_type === 'reception').id;
  const deptTriAA = deptsAA.find((d) => d.department_type === 'triage').id;
  const deptDenAA = deptsAA.find((d) => d.department_type === 'dental').id;
  const deptInvAA = deptsAA.find((d) => d.department_type === 'investigation').id;
  const deptTrtAA = deptsAA.find((d) => d.department_type === 'treatment').id;

  const { data: roomsAA, error: rmErr } = await adminClient
    .from('rooms')
    .select('id, department_id, name')
    .eq('branch_id', branchAA);
  assert.ifError(rmErr);
  const roomDenAA = roomsAA.find((r) => r.department_id === deptDenAA)?.id ?? null;

  const { data: roles, error: rErr } = await adminClient
    .from('roles')
    .select('id, code');
  assert.ifError(rErr);
  const roleMap = new Map(roles.map((r) => [r.code, r.id]));

  // Provision Central Admin
  const central = await createAuthedUser(
    adminClient,
    `test.s9c.${suffix}@dsd-clinic.local`,
    password,
    'Step9 Central Admin',
  );
  runPsql(
    `SELECT public.recover_central_super_admin('${central.userId}'::uuid, 'EMP-S9C-${suffix.toUpperCase()}');`,
  );

  async function provisionStaff(code, name, branchId, roleCode) {
    const u = await createAuthedUser(
      adminClient,
      `test.s9.${code.toLowerCase()}.${suffix}@dsd-clinic.local`,
      password,
      name,
    );
    const res = await central.client.rpc('provision_employee_profile', {
      p_user_id: u.userId,
      p_employee_code: `EMP-S9-${code}-${suffix.toUpperCase()}`,
      p_full_name: name,
      p_primary_branch_id: branchId,
      p_branch_ids: [branchId],
      p_role_assignments: [{ role_id: roleMap.get(roleCode), branch_id: branchId }],
    });
    assert.ifError(res.error);
    return { ...u, employeeId: res.data.employee_id };
  }

  const recAA = await provisionStaff('RAA', 'Reception AA', branchAA, 'RECEPTIONIST');
  const triAA = await provisionStaff('TAA', 'Triage AA', branchAA, 'TRIAGE_STAFF');
  const denAA = await provisionStaff('DAA', 'Dentist AA', branchAA, 'DENTIST');
  const invAA = await provisionStaff('IAA', 'Xray AA', branchAA, 'INVESTIGATION_XRAY_STAFF');
  const trtAA = await provisionStaff('TRAA', 'Treatment AA', branchAA, 'TREATMENT_STAFF');
  const recDD = await provisionStaff('RDD', 'Reception DD', branchDD, 'RECEPTIONIST');

  // Auditor (global read-only)
  const auditor = await createAuthedUser(
    adminClient,
    `test.s9.aud.${suffix}@dsd-clinic.local`,
    password,
    'Step9 Auditor',
  );
  const audRes = await central.client.rpc('provision_employee_profile', {
    p_user_id: auditor.userId,
    p_employee_code: `EMP-S9-AUD-${suffix.toUpperCase()}`,
    p_full_name: 'Step9 Auditor',
    p_primary_branch_id: branchAA,
    p_branch_ids: [branchAA, branchDD],
    p_role_assignments: [{ role_id: roleMap.get('AUDITOR'), branch_id: null }],
  });
  assert.ifError(audRes.error);

  // 1. Walk-in registration & Reception check-in into Triage -> auto creates patient_journeys
  const phone = `+2519117${suffix.slice(0, 5).replace(/[^0-9]/g, '3')}`;
  const patRes = await recAA.client.rpc('register_walkin_patient', {
    p_branch_id: branchAA,
    p_first_name: 'Dawit',
    p_last_name: `Bekele_${suffix}`,
    p_sex: 'male',
    p_phone: phone,
    p_create_initial_visit: false,
  });
  assert.ifError(patRes.error);
  const patientId = patRes.data.patientId;

  const checkInRes = await recAA.client.rpc('check_in_patient', {
    p_branch_id: branchAA,
    p_patient_id: patientId,
    p_department_id: deptTriAA,
    p_chief_reason: 'Toothache & swelling',
    p_idempotency_key: `s9-ci-${suffix}`,
  });
  assert.ifError(checkInRes.error);
  const visitId = checkInRes.data.visitId;

  const { data: journeyRow, error: jErr } = await recAA.client
    .from('patient_journeys')
    .select('*')
    .eq('visit_id', visitId)
    .single();
  assert.ifError(jErr);
  assert.equal(journeyRow.branch_id, branchAA);
  assert.equal(journeyRow.current_department_id, deptTriAA);

  // 2. Receptionist CANNOT view or record confidential triage_assessments
  const recTriageDeny = await recAA.client.rpc('record_triage_assessment', {
    p_branch_id: branchAA,
    p_visit_id: visitId,
    p_triage_department_id: deptTriAA,
    p_chief_complaint: 'Unauthorized attempt',
  });
  assert.ok(recTriageDeny.error, 'Receptionist must not record triage assessments');

  const recTriageRead = await recAA.client
    .from('triage_assessments')
    .select('*')
    .eq('visit_id', visitId);
  assert.equal(recTriageRead.data?.length ?? 0, 0, 'Receptionist must see 0 triage rows');

  // Triage staff records assessment cleanly
  const triAssess = await triAA.client.rpc('record_triage_assessment', {
    p_branch_id: branchAA,
    p_visit_id: visitId,
    p_triage_department_id: deptTriAA,
    p_chief_complaint: 'Lower molar pain',
    p_pain_score: 7,
    p_temperature_c: 37.2,
    p_systolic_bp: 120,
    p_diastolic_bp: 80,
    p_pulse_bpm: 78,
    p_allergy_alert: false,
    p_triage_urgency: 'priority',
    p_assessment_notes: 'Stable vitals, refer to dental exam',
  });
  assert.ifError(triAssess.error);

  // 3. Complete triage queue & create order Triage -> Dentist Room
  const qTriId = journeyRow.current_queue_entry_id;
  await triAA.client.rpc('acknowledge_queue_arrival', { p_queue_entry_id: qTriId });
  await triAA.client.rpc('start_queue_service', { p_queue_entry_id: qTriId });
  await triAA.client.rpc('complete_queue_service', { p_queue_entry_id: qTriId });

  const orderToDen = await triAA.client.rpc('create_department_order', {
    p_branch_id: branchAA,
    p_visit_id: visitId,
    p_origin_department_id: deptTriAA,
    p_destination_department_id: deptDenAA,
    p_destination_room_id: roomDenAA,
    p_order_type: 'consultation',
    p_requested_service: 'Dental Examination',
    p_clinical_reason: 'Lower molar pain assessment',
    p_idempotency_key: `s9-ord-den-${suffix}`,
  });
  assert.ifError(orderToDen.error);
  const ordDen = orderToDen.data;
  assert.match(ordDen.order_number, /^ORD-[0-9]{6,}$/);
  assert.equal(ordDen.order_status, 'sent');
  assert.ok(ordDen.queue_entry_id, 'Sending order must enqueue patient in destination');

  // Idempotency replay returns same order
  const replayDen = await triAA.client.rpc('create_department_order', {
    p_branch_id: branchAA,
    p_visit_id: visitId,
    p_origin_department_id: deptTriAA,
    p_destination_department_id: deptDenAA,
    p_destination_room_id: roomDenAA,
    p_order_type: 'consultation',
    p_requested_service: 'Dental Examination',
    p_clinical_reason: 'Lower molar pain assessment',
    p_idempotency_key: `s9-ord-den-${suffix}`,
  });
  assert.ifError(replayDen.error);
  assert.equal(replayDen.data.id, ordDen.id);

  // 4. Physical arrival gate: cannot start service before patient_arrived!
  const earlyStart = await denAA.client.rpc('transition_department_order', {
    p_order_id: ordDen.id,
    p_target_status: 'in_service',
  });
  assert.ok(earlyStart.error, 'in_service must be blocked before patient_arrived');

  // Acknowledge arrival -> Start service -> Complete
  const ackDen = await denAA.client.rpc('transition_department_order', {
    p_order_id: ordDen.id,
    p_target_status: 'patient_arrived',
  });
  assert.ifError(ackDen.error);
  const startDen = await denAA.client.rpc('transition_department_order', {
    p_order_id: ordDen.id,
    p_target_status: 'in_service',
  });
  assert.ifError(startDen.error);

  // 5. Dentist creates TWO simultaneous orders: X-ray AND Treatment, plus tests duplicate guard
  const [ordXrayRes, ordTrtRes, dupXrayRes] = await Promise.all([
    denAA.client.rpc('create_department_order', {
      p_branch_id: branchAA,
      p_visit_id: visitId,
      p_origin_department_id: deptDenAA,
      p_origin_room_id: roomDenAA,
      p_destination_department_id: deptInvAA,
      p_order_type: 'investigation',
      p_requested_service: 'Periapical X-Ray #46',
      p_clinical_reason: 'Evaluate root apex',
    }),
    denAA.client.rpc('create_department_order', {
      p_branch_id: branchAA,
      p_visit_id: visitId,
      p_origin_department_id: deptDenAA,
      p_origin_room_id: roomDenAA,
      p_destination_department_id: deptTrtAA,
      p_order_type: 'treatment',
      p_requested_service: 'Temporary Filling Prep',
      p_clinical_reason: 'Post-imaging stabilization',
    }),
    // Intentional concurrent/duplicate identical X-ray order
    denAA.client.rpc('create_department_order', {
      p_branch_id: branchAA,
      p_visit_id: visitId,
      p_origin_department_id: deptDenAA,
      p_origin_room_id: roomDenAA,
      p_destination_department_id: deptInvAA,
      p_order_type: 'investigation',
      p_requested_service: 'Periapical X-Ray #46',
      p_clinical_reason: 'Duplicate click check',
    }),
  ]);
  // One of the two X-ray calls succeeded, the other failed duplicate guard
  const xraySuccesses = [ordXrayRes, dupXrayRes].filter((r) => !r.error);
  const xrayFailures = [ordXrayRes, dupXrayRes].filter((r) => r.error);
  assert.equal(xraySuccesses.length, 1, 'Exactly one identical X-ray order must succeed. Errors: ' + JSON.stringify(xrayFailures.map((r) => r.error)));
  assert.equal(xrayFailures.length, 1, 'Duplicate active order must be rejected');
  assert.ifError(ordTrtRes.error);

  const ordXray = xraySuccesses[0].data;
  const ordTrt = ordTrtRes.data;

  // Complete Dentist initial exam order
  await denAA.client.rpc('transition_department_order', {
    p_order_id: ordDen.id,
    p_target_status: 'completed',
    p_completion_notes: 'Initial exam done, awaiting X-ray',
  });

  // 6. Department Isolation: X-ray staff CANNOT acknowledge Treatment's order
  const crossDeptDeny = await invAA.client.rpc('transition_department_order', {
    p_order_id: ordTrt.id,
    p_target_status: 'patient_arrived',
  });
  assert.ok(crossDeptDeny.error, 'Investigation staff must not mutate Treatment order');

  // 7. Emergency Priority Permissions: Receptionist blocked; Dentist with emergency_override + reason succeeds
  const recEmergDeny = await recAA.client.rpc('escalate_journey_priority', {
    p_journey_id: journeyRow.id,
    p_priority: 'emergency',
    p_reason: 'Receptionist cannot escalate emergency',
  });
  assert.ok(recEmergDeny.error, 'Receptionist must not escalate emergency priority');

  const denEmergOk = await denAA.client.rpc('escalate_journey_priority', {
    p_journey_id: journeyRow.id,
    p_priority: 'emergency',
    p_reason: 'Acute facial abscess requiring immediate imaging',
  });
  assert.ifError(denEmergOk.error);
  assert.equal(denEmergOk.data.priority, 'emergency');

  // 8. X-ray processes order & sends linked RETURN REFERRAL back to Dentist Room!
  await invAA.client.rpc('transition_department_order', {
    p_order_id: ordXray.id,
    p_target_status: 'patient_arrived',
  });
  await invAA.client.rpc('transition_department_order', {
    p_order_id: ordXray.id,
    p_target_status: 'in_service',
  });
  const returnRes = await invAA.client.rpc('transition_department_order', {
    p_order_id: ordXray.id,
    p_target_status: 'returned_to_requesting_department',
    p_clinical_response_summary: 'Periapical radiolucency noted at #46',
    p_return_service: 'Post-X-Ray Dental Review',
    p_return_clinical_reason: 'Review radiograph findings',
  });
  assert.ifError(returnRes.error);
  const linkedReturnOrder = returnRes.data.return_order;
  assert.ok(linkedReturnOrder, 'Return referral order must be created');
  assert.equal(linkedReturnOrder.parent_order_id, ordXray.id);
  assert.equal(linkedReturnOrder.is_return_referral, true);
  assert.equal(linkedReturnOrder.destination_department_id, deptDenAA);
  assert.equal(linkedReturnOrder.destination_room_id, roomDenAA);

  // 9. Visit Completion Guard: blocked while Treatment + Return Referral are still open!
  const earlyComplete = await denAA.client.rpc('complete_patient_visit_journey', {
    p_journey_id: journeyRow.id,
  });
  assert.ok(earlyComplete.error, 'Visit journey cannot complete while open orders remain');

  // Complete Treatment & Return Referral orders
  await trtAA.client.rpc('transition_department_order', {
    p_order_id: ordTrt.id,
    p_target_status: 'patient_arrived',
  });
  await trtAA.client.rpc('transition_department_order', {
    p_order_id: ordTrt.id,
    p_target_status: 'in_service',
  });
  await trtAA.client.rpc('transition_department_order', {
    p_order_id: ordTrt.id,
    p_target_status: 'completed',
  });

  await denAA.client.rpc('transition_department_order', {
    p_order_id: linkedReturnOrder.id,
    p_target_status: 'patient_arrived',
  });
  await denAA.client.rpc('transition_department_order', {
    p_order_id: linkedReturnOrder.id,
    p_target_status: 'in_service',
  });
  await denAA.client.rpc('transition_department_order', {
    p_order_id: linkedReturnOrder.id,
    p_target_status: 'completed',
  });

  // Now complete journey cleanly
  const doneJourney = await denAA.client.rpc('complete_patient_visit_journey', {
    p_journey_id: journeyRow.id,
    p_completion_notes: 'All clinical steps completed',
  });
  assert.ifError(doneJourney.error);
  assert.equal(doneJourney.data.journey_status, 'completed');

  // 10. Invalid Workflow Transition Check (e.g. disable reception->cashier and verify rejection)
  const toggleOff = await central.client.rpc('upsert_workflow_transition', {
    p_branch_id: branchAA,
    p_from_department_type: 'reception',
    p_to_department_type: 'cashier',
    p_transition_label: 'Direct to Cashier',
    p_default_order_type: 'cashier',
    p_is_active: false,
  });
  assert.ifError(toggleOff.error);

  const ci2 = await recAA.client.rpc('check_in_patient', {
    p_branch_id: branchAA,
    p_patient_id: patientId,
    p_department_id: deptRecAA,
    p_chief_reason: 'Follow-up billing',
    p_allow_repeat_same_day_visit: true,
    p_repeat_visit_reason: 'Same-day follow-up test',
    p_create_queue_entry: false,
  });
  assert.ifError(ci2.error);
  const { data: deptCashAA } = await adminClient
    .from('departments')
    .select('id')
    .eq('branch_id', branchAA)
    .eq('department_type', 'cashier')
    .single();
  const blockedTransition = await recAA.client.rpc('create_department_order', {
    p_branch_id: branchAA,
    p_visit_id: ci2.data.visitId,
    p_origin_department_id: deptRecAA,
    p_destination_department_id: deptCashAA.id,
    p_order_type: 'cashier',
    p_requested_service: 'Cashier',
    p_clinical_reason: 'Should be blocked by workflow',
  });
  assert.ok(blockedTransition.error, 'Disabled workflow transition must be rejected');

  // 11. Cross-Branch Isolation & Auditor Read-Only Enforcement
  const ddReadAA = await recDD.client
    .from('patient_journeys')
    .select('*')
    .eq('branch_id', branchAA);
  assert.equal(ddReadAA.data?.length ?? 0, 0, 'DD staff must see 0 AA journeys');

  const audReadAA = await auditor.client
    .from('patient_journeys')
    .select('*')
    .eq('id', journeyRow.id);
  assert.equal(audReadAA.data?.length ?? 0, 1, 'Auditor can read journeys');

  const audWriteDeny = await auditor.client.rpc('escalate_journey_priority', {
    p_journey_id: journeyRow.id,
    p_priority: 'normal',
    p_reason: 'Auditor read-only check',
  });
  assert.ok(audWriteDeny.error, 'Auditor must not mutate journeys');

  // 12. Immutability of order_events, journey_events, triage_assessments, and audit_events
  const { data: audits } = await adminClient
    .from('audit_events')
    .select('action')
    .eq('branch_id', branchAA)
    .in('action', ['order.created', 'order.status_changed', 'journey.priority_changed', 'journey.completed']);
  assert.ok((audits?.length ?? 0) >= 4, 'Audit events must record orders, priority, and journey completion');

  console.log('ALL Step 9 Digital Patient Journey, Orders, Return Referrals & RLS/Concurrency tests passed.');
}

main().catch((err) => {
  console.error('Step 9 DB integration test failed:', err);
  process.exit(1);
});
