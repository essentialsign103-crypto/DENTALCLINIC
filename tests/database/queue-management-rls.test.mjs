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
  const password = `QueTest!${crypto.randomBytes(6).toString('hex')}9aA#`;

  const adminEmail = `test.que.admin.${suffix}@dsd-clinic.local`;
  const recAAEmail = `test.que.rec.aa.${suffix}@dsd-clinic.local`;
  const recDDEmail = `test.que.rec.dd.${suffix}@dsd-clinic.local`;
  const triageAAEmail = `test.que.tri.aa.${suffix}@dsd-clinic.local`;
  const dentistAAEmail = `test.que.den.aa.${suffix}@dsd-clinic.local`;
  const xrayAAEmail = `test.que.xray.aa.${suffix}@dsd-clinic.local`;
  const auditorEmail = `test.que.aud.${suffix}@dsd-clinic.local`;

  const adminClient = createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const anonClient = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const createdUserIds = [];
  const createdPatientIds = [];
  const createdDisplayTokenIds = [];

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
    // 1. Setup Branches, Departments, Rooms & Multi-Role Staff Actors
    // ------------------------------------------------------------------------
    const branchesRes = await adminClient
      .from('branches')
      .select('id, code, name')
      .in('code', ['AA', 'DD']);
    assert.ifError(branchesRes.error);
    const branchByCode = new Map(branchesRes.data.map((b) => [b.code, b]));
    const branchAA = branchByCode.get('AA');
    const branchDD = branchByCode.get('DD');
    assert.ok(branchAA && branchDD);

    const deptsRes = await adminClient
      .from('departments')
      .select('id, branch_id, code, name, department_type, queue_prefix')
      .in('branch_id', [branchAA.id, branchDD.id])
      .eq('is_active', true);
    assert.ifError(deptsRes.error);

    const getDept = (branchId, deptType) =>
      deptsRes.data.find(
        (d) => d.branch_id === branchId && d.department_type === deptType,
      );

    const aaTriage = getDept(branchAA.id, 'triage');
    const aaDental = getDept(branchAA.id, 'dental');
    const aaXray = getDept(branchAA.id, 'investigation');
    const aaTreatment = getDept(branchAA.id, 'treatment');
    const ddDental = getDept(branchDD.id, 'dental');
    assert.ok(aaTriage && aaDental && aaXray && aaTreatment && ddDental);

    const roomsRes = await adminClient
      .from('rooms')
      .select('id, branch_id, department_id, room_code, name')
      .in('branch_id', [branchAA.id, branchDD.id])
      .eq('is_active', true);
    assert.ifError(roomsRes.error);

    const aaDentalRoom = roomsRes.data.find(
      (r) => r.department_id === aaDental.id,
    );
    const aaXrayRoom = roomsRes.data.find((r) => r.department_id === aaXray.id);
    const ddDentalRoom = roomsRes.data.find(
      (r) => r.department_id === ddDental.id,
    );
    assert.ok(aaDentalRoom && aaXrayRoom && ddDentalRoom);

    const rolesRes = await adminClient.from('roles').select('id, code');
    assert.ifError(rolesRes.error);
    const roleByCode = new Map(rolesRes.data.map((r) => [r.code, r]));

    const adminUserId = await createAuthUser(adminEmail, 'Central Admin Queue');
    runPsql(
      `SELECT public.recover_central_super_admin('${adminUserId}'::uuid, 'EMP-QADM-${suffix.toUpperCase()}');`,
    );

    const centralClient = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    assert.ifError(
      (
        await centralClient.auth.signInWithPassword({
          email: adminEmail,
          password,
        })
      ).error,
    );

    const recAAUserId = await createAuthUser(recAAEmail, 'Receptionist AA');
    const recDDUserId = await createAuthUser(recDDEmail, 'Receptionist DD');
    const triageAAUserId = await createAuthUser(triageAAEmail, 'Triage Nurse AA');
    const dentistAAUserId = await createAuthUser(dentistAAEmail, 'Dentist AA');
    const xrayAAUserId = await createAuthUser(xrayAAEmail, 'Xray Tech AA');
    const auditorUserId = await createAuthUser(auditorEmail, 'Auditor Queue');

    async function provision(userId, code, name, primaryBranch, roleCode, branchId) {
      const r = await centralClient.rpc('provision_employee_profile', {
        p_user_id: userId,
        p_employee_code: `${code}-${suffix.toUpperCase()}`,
        p_full_name: name,
        p_primary_branch_id: primaryBranch,
        p_branch_ids: branchId ? [branchId] : [],
        p_role_assignments: [{ role_id: roleByCode.get(roleCode).id, branch_id: branchId }],
      });
      assert.ifError(r.error);
      return r.data;
    }

    await provision(recAAUserId, 'EMP-QRAA', 'Receptionist AA', branchAA.id, 'RECEPTIONIST', branchAA.id);
    await provision(recDDUserId, 'EMP-QRDD', 'Receptionist DD', branchDD.id, 'RECEPTIONIST', branchDD.id);
    await provision(triageAAUserId, 'EMP-QTAA', 'Triage Nurse AA', branchAA.id, 'TRIAGE_STAFF', branchAA.id);
    const dentistEmp = await provision(dentistAAUserId, 'EMP-QDAA', 'Dentist AA', branchAA.id, 'DENTIST', branchAA.id);
    await provision(xrayAAUserId, 'EMP-QXAA', 'Xray Tech AA', branchAA.id, 'INVESTIGATION_XRAY_STAFF', branchAA.id);
    await provision(auditorUserId, 'EMP-QAUD', 'Auditor Queue', null, 'AUDITOR', null);

    const makeAuthedClient = async (email) => {
      const c = createClient(url, anonKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      assert.ifError((await c.auth.signInWithPassword({ email, password })).error);
      return c;
    };

    const recAAClient = await makeAuthedClient(recAAEmail);
    const recDDClient = await makeAuthedClient(recDDEmail);
    const triageClient = await makeAuthedClient(triageAAEmail);
    const dentistClient = await makeAuthedClient(dentistAAEmail);
    const xrayClient = await makeAuthedClient(xrayAAEmail);
    const auditorClient = await makeAuthedClient(auditorEmail);

    // ------------------------------------------------------------------------
    // 2. Register & Check In Isolated Test Patients
    // ------------------------------------------------------------------------
    const phoneDigits = suffix.slice(0, 6).replace(/[^0-9]/g, '3').padEnd(6, '9');

    const pat1Reg = await recAAClient.rpc('register_walkin_patient', {
      p_branch_id: branchAA.id,
      p_mode: 'create_new_patient',
      p_first_name: 'Fikru',
      p_last_name: `QueuePat1_${suffix}`,
      p_date_of_birth: '1990-02-14',
      p_sex: 'male',
      p_phone: `+251911${phoneDigits}`,
      p_create_initial_visit: false,
    });
    assert.ifError(pat1Reg.error);
    const pat1Id = pat1Reg.data.patientId;
    createdPatientIds.push(pat1Id);

    const pat2Reg = await recAAClient.rpc('register_walkin_patient', {
      p_branch_id: branchAA.id,
      p_mode: 'create_new_patient',
      p_first_name: 'Tigist',
      p_last_name: `QueuePat2_${suffix}`,
      p_date_of_birth: '1993-07-05',
      p_sex: 'female',
      p_phone: `+251922${phoneDigits}`,
      p_create_initial_visit: false,
    });
    assert.ifError(pat2Reg.error);
    const pat2Id = pat2Reg.data.patientId;
    createdPatientIds.push(pat2Id);

    // Register Patient 1 at DD too so we can test cross-branch room/visit guards
    const pat1RegDD = await recDDClient.rpc('register_walkin_patient', {
      p_branch_id: branchDD.id,
      p_mode: 'link_existing_patient',
      p_existing_patient_id: pat1Id,
      p_create_initial_visit: false,
    });
    assert.ifError(pat1RegDD.error);

    // Check in Patient 1 WITHOUT initial queue entry so we test manual Reception Queue routing + unqueued check
    const chk1 = await recAAClient.rpc('check_in_patient', {
      p_branch_id: branchAA.id,
      p_patient_id: pat1Id,
      p_department_id: aaTriage.id,
      p_chief_reason: 'Molar pain check',
      p_idempotency_key: `qchk1_${suffix}`,
      p_create_queue_entry: false,
    });
    assert.ifError(chk1.error);
    assert.equal(chk1.data.queueEntryId, null);
    const visit1Id = chk1.data.visitId;

    // Check in Patient 2 WITH atomic auto queue entry (into aaTriage)
    const chk2 = await recAAClient.rpc('check_in_patient', {
      p_branch_id: branchAA.id,
      p_patient_id: pat2Id,
      p_department_id: aaTriage.id,
      p_chief_reason: 'Cleaning check-in',
      p_idempotency_key: `qchk2_${suffix}`,
      p_create_queue_entry: true,
    });
    assert.ifError(chk2.error);
    assert.ok(chk2.data.queueEntryId);
    assert.match(chk2.data.queueNumber, /^AA-TRI-[0-9]{3,}$/);

    // Check in Patient 1 at Dire Dawa so DD has its own isolated branch visit & queue
    const chkDD = await recDDClient.rpc('check_in_patient', {
      p_branch_id: branchDD.id,
      p_patient_id: pat1Id,
      p_department_id: ddDental.id,
      p_idempotency_key: `qchkdd_${suffix}`,
      p_create_queue_entry: true,
    });
    assert.ifError(chkDD.error);
    assert.match(chkDD.data.queueNumber, /^DD-DEN-[0-9]{3,}$/);

    // ------------------------------------------------------------------------
    // 3. Anonymous Block, Cross-Branch Isolation & Composite Visit/Patient FK Checks
    // ------------------------------------------------------------------------
    const anonQRead = await anonClient.from('queue_entries').select('id');
    assert.ok(anonQRead.error, 'Anonymous cannot query queue_entries.');

    const anonTokenRead = await anonClient.from('queue_display_tokens').select('id');
    assert.ok(anonTokenRead.error, 'Anonymous cannot read queue_display_tokens.');

    // Cross-branch: AA receptionist CANNOT enqueue DD visit into AA queue
    const crossBranchQueue = await recAAClient.rpc('create_queue_entry', {
      p_branch_id: branchAA.id,
      p_visit_id: chkDD.data.visitId,
      p_department_id: aaTriage.id,
    });
    assert.ok(crossBranchQueue.error, 'Visit from DD cannot enter AA queue.');

    // Composite FK check via adminClient: cannot queue Patient 2 against Patient 1's visit
    const badPatientVisitFk = await adminClient.from('queue_entries').insert({
      queue_number: `AA-TRI-999`,
      queue_sequence: 999,
      branch_id: branchAA.id,
      visit_id: visit1Id,
      patient_id: pat2Id, // WRONG patient for visit1Id!
      department_id: aaTriage.id,
      queue_date: chk1.data.visitDate,
      queue_status: 'waiting',
    });
    assert.ok(
      badPatientVisitFk.error,
      'Composite FK must forbid queuing an unrelated patient onto a visit.',
    );

    // Reception DD sees ZERO AA queue entries
    const recDDReadsAA = await recDDClient
      .from('queue_entries')
      .select('id')
      .eq('branch_id', branchAA.id);
    assert.ifError(recDDReadsAA.error);
    assert.equal(recDDReadsAA.data.length, 0);

    // ------------------------------------------------------------------------
    // 4. Hybrid Department Isolation & Permission Enforcement
    // ------------------------------------------------------------------------
    // Triage Nurse (no explicit assignment row) sees ONLY Triage by default
    const triageDepts = await triageClient.rpc('list_authorized_queue_departments', {
      p_branch_id: branchAA.id,
    });
    assert.ifError(triageDepts.error);
    assert.equal(triageDepts.data.length, 1);
    assert.equal(triageDepts.data[0].id, aaTriage.id);

    // Triage Nurse CANNOT view Dental queue entries
    const triageDentalDenied = await triageClient.rpc('list_department_queue_entries', {
      p_branch_id: branchAA.id,
      p_department_id: aaDental.id,
    });
    assert.ok(
      triageDentalDenied.error,
      'Triage nurse must be denied access to Dental department queues.',
    );

    // Dentist AA sees Dental initially, then gets explicit department override -> switches cleanly!
    const dentistInitDepts = await dentistClient.rpc('list_authorized_queue_departments', {
      p_branch_id: branchAA.id,
    });
    assert.ifError(dentistInitDepts.error);
    assert.equal(dentistInitDepts.data[0].id, aaDental.id);

    // Assign explicit department (Treatment) -> Dentist AA loses Dental fallback and sees Treatment ONLY
    const assignExp = await centralClient.rpc('set_employee_department_assignments', {
      p_employee_id: dentistEmp.id,
      p_branch_id: branchAA.id,
      p_department_ids: [aaTreatment.id],
      p_primary_department_id: aaTreatment.id,
    });
    assert.ifError(assignExp.error);

    const dentistOverriddenDepts = await dentistClient.rpc('list_authorized_queue_departments', {
      p_branch_id: branchAA.id,
    });
    assert.ifError(dentistOverriddenDepts.error);
    assert.equal(dentistOverriddenDepts.data.length, 1);
    assert.equal(dentistOverriddenDepts.data[0].id, aaTreatment.id);

    // Restore Dentist AA explicit assignment to Dental so rest of workflow tests Dental cleanly
    assert.ifError(
      (
        await centralClient.rpc('set_employee_department_assignments', {
          p_employee_id: dentistEmp.id,
          p_branch_id: branchAA.id,
          p_department_ids: [aaDental.id],
          p_primary_department_id: aaDental.id,
        })
      ).error,
    );

    // ------------------------------------------------------------------------
    // 5. Concurrent Queue Creation, Counter Isolation & Priority/Emergency Guards
    // ------------------------------------------------------------------------
    // Reception enqueues Visit 1 into Triage AND concurrent dental check-ins generate unique numbers
    const q1Res = await recAAClient.rpc('create_queue_entry', {
      p_branch_id: branchAA.id,
      p_visit_id: visit1Id,
      p_department_id: aaTriage.id,
      p_priority: 'normal',
      p_idempotency_key: `q_v1_tri_${suffix}`,
    });
    assert.ifError(q1Res.error);
    const q1 = q1Res.data;
    assert.match(q1.queue_number, /^AA-TRI-[0-9]{3,}$/);
    assert.notEqual(q1.queue_number, chk2.data.queueNumber);

    // Idempotent duplicate submit returns exact same queue entry
    const q1Replay = await recAAClient.rpc('create_queue_entry', {
      p_branch_id: branchAA.id,
      p_visit_id: visit1Id,
      p_department_id: aaTriage.id,
      p_idempotency_key: `q_v1_tri_${suffix}`,
    });
    assert.ifError(q1Replay.error);
    assert.equal(q1Replay.data.id, q1.id);

    // Duplicate active enqueue (new idempotency key) MUST fail cleanly
    const dupActiveQueue = await recAAClient.rpc('create_queue_entry', {
      p_branch_id: branchAA.id,
      p_visit_id: visit1Id,
      p_department_id: aaTriage.id,
    });
    assert.ok(dupActiveQueue.error, 'Visit cannot hold two active entries in same department.');

    // Concurrent check-in + enqueue test for 4 new temporary visits in AA Dental -> 4 distinct sequential queue numbers
    const concPatIds = [];
    for (let i = 1; i <= 4; i++) {
      const r = await recAAClient.rpc('register_walkin_patient', {
        p_branch_id: branchAA.id,
        p_mode: 'create_new_patient',
        p_first_name: `ConcQ${i}`,
        p_last_name: `Test_${suffix}`,
        p_phone: `+251933${phoneDigits.slice(0, 4)}${String(i).padStart(2, '0')}`,
        p_create_initial_visit: false,
      });
      assert.ifError(r.error);
      concPatIds.push(r.data.patientId);
      createdPatientIds.push(r.data.patientId);
    }

    const concCheckIns = await Promise.all(
      concPatIds.map((pid, idx) =>
        recAAClient.rpc('check_in_patient', {
          p_branch_id: branchAA.id,
          p_patient_id: pid,
          p_department_id: aaDental.id,
          p_idempotency_key: `conc_q_${suffix}_${idx}`,
          p_create_queue_entry: true,
        }),
      ),
    );
    const seenConcQueueNums = new Set();
    for (const res of concCheckIns) {
      assert.ifError(res.error);
      assert.match(res.data.queueNumber, /^AA-DEN-[0-9]{3,}$/);
      seenConcQueueNums.add(res.data.queueNumber);
    }
    assert.equal(seenConcQueueNums.size, 4, 'Concurrent queue creations must yield 4 unique queue numbers.');

    // Receptionist CANNOT escalate to 'emergency', but CAN set 'urgent'
    const recEmergencyDenied = await recAAClient.rpc('change_queue_priority', {
      p_queue_entry_id: q1.id,
      p_new_priority: 'emergency',
      p_reason: 'Receptionist attempting emergency escalation',
    });
    assert.ok(
      recEmergencyDenied.error,
      'Receptionist lacking queues.emergency_override must be denied emergency priority.',
    );

    const triageEmergencyOk = await triageClient.rpc('change_queue_priority', {
      p_queue_entry_id: q1.id,
      p_new_priority: 'emergency',
      p_reason: 'Triage observed active oral hemorrhage',
    });
    assert.ifError(triageEmergencyOk.error);
    assert.equal(triageEmergencyOk.data.priority, 'emergency');
    assert.equal(triageEmergencyOk.data.priority_weight, 400);

    // Date-scope counter reset verification in PostgreSQL
    const nextTomorrowSeq = runPsql(
      `SELECT public.next_queue_sequence('${branchAA.id}'::uuid, '${aaDental.id}'::uuid, CURRENT_DATE + 7);`,
    ).trim();
    assert.equal(nextTomorrowSeq, '1', 'Counter for a future date must start cleanly at 1.');
    runPsql(
      `DELETE FROM public.queue_counters WHERE branch_id = '${branchAA.id}' AND department_id = '${aaDental.id}' AND queue_date = CURRENT_DATE + 7;`,
    );

    // ------------------------------------------------------------------------
    // 6. Calling, Arrival Gate, Skip/Recall, Room Validation & Return Re-Entry Loop
    // ------------------------------------------------------------------------
    // Cannot start service BEFORE arrival acknowledgment
    const prematureStart = await triageClient.rpc('start_queue_service', {
      p_queue_entry_id: q1.id,
    });
    assert.ok(prematureStart.error, 'Waiting patient cannot jump directly to in_service.');

    // X-Ray staff CANNOT call Triage queue entry
    const xrayCallTriageDenied = await xrayClient.rpc('call_queue_entry', {
      p_queue_entry_id: q1.id,
    });
    assert.ok(xrayCallTriageDenied.error);

    // Triage calls q1 -> still NOT arrived -> premature start STILL fails!
    const callQ1 = await triageClient.rpc('call_queue_entry', {
      p_queue_entry_id: q1.id,
    });
    assert.ifError(callQ1.error);
    assert.equal(callQ1.data.queue_status, 'called');
    assert.equal(callQ1.data.arrived_at, null);

    const startWhileCalledFail = await triageClient.rpc('start_queue_service', {
      p_queue_entry_id: q1.id,
    });
    assert.ok(
      startWhileCalledFail.error,
      'Called patient must not be considered arrived automatically.',
    );

    // Skip q1 with reason -> verify in history -> Recall skipped q1 -> Acknowledge arrival -> Start -> Complete
    const skipQ1 = await triageClient.rpc('skip_queue_entry', {
      p_queue_entry_id: q1.id,
      p_reason: 'Did not answer waiting area call initially',
    });
    assert.ifError(skipQ1.error);
    assert.equal(skipQ1.data.queue_status, 'skipped');

    const recallQ1 = await triageClient.rpc('recall_queue_entry', {
      p_queue_entry_id: q1.id,
      p_reason: 'Calling skipped patient again',
    });
    assert.ifError(recallQ1.error);
    assert.equal(recallQ1.data.queue_status, 'recalled');
    assert.equal(recallQ1.data.call_count, 2);

    const ackQ1 = await triageClient.rpc('acknowledge_queue_arrival', {
      p_queue_entry_id: q1.id,
    });
    assert.ifError(ackQ1.error);
    assert.equal(ackQ1.data.queue_status, 'arrived');
    assert.ok(ackQ1.data.arrived_at);

    const startQ1 = await triageClient.rpc('start_queue_service', {
      p_queue_entry_id: q1.id,
    });
    assert.ifError(startQ1.error);
    assert.equal(startQ1.data.queue_status, 'in_service');

    const completeQ1 = await triageClient.rpc('complete_queue_service', {
      p_queue_entry_id: q1.id,
    });
    assert.ifError(completeQ1.error);
    assert.equal(completeQ1.data.queue_status, 'completed');

    // Completed entry cannot be skipped or called again
    const mutateCompletedFail = await triageClient.rpc('skip_queue_entry', {
      p_queue_entry_id: q1.id,
      p_reason: 'Illegal skip on completed',
    });
    assert.ok(mutateCompletedFail.error);

    // Multi-department & return loop on same visit1Id: Dental #1 -> Transfer to X-Ray -> Return Dental #2!
    const v1Dental1 = await recAAClient.rpc('create_queue_entry', {
      p_branch_id: branchAA.id,
      p_visit_id: visit1Id,
      p_department_id: aaDental.id,
      p_room_id: aaDentalRoom.id,
    });
    assert.ifError(v1Dental1.error);

    // Cross-department / Cross-branch Room assignment MUST FAIL
    const crossDeptRoomFail = await dentistClient.rpc('assign_queue_room', {
      p_queue_entry_id: v1Dental1.data.id,
      p_room_id: aaXrayRoom.id, // Wrong department!
    });
    assert.ok(crossDeptRoomFail.error, 'Cross-department room assignment must fail.');

    const crossBranchRoomFail = await dentistClient.rpc('assign_queue_room', {
      p_queue_entry_id: v1Dental1.data.id,
      p_room_id: ddDentalRoom.id, // Wrong branch!
    });
    assert.ok(crossBranchRoomFail.error, 'Cross-branch room assignment must fail.');

    // Complete Dental #1, then transfer/enter X-Ray, then complete X-Ray, then RETURN to Dental #2!
    assert.ifError((await dentistClient.rpc('call_queue_entry', { p_queue_entry_id: v1Dental1.data.id })).error);
    assert.ifError((await dentistClient.rpc('acknowledge_queue_arrival', { p_queue_entry_id: v1Dental1.data.id })).error);
    assert.ifError((await dentistClient.rpc('start_queue_service', { p_queue_entry_id: v1Dental1.data.id })).error);
    assert.ifError((await dentistClient.rpc('complete_queue_service', { p_queue_entry_id: v1Dental1.data.id })).error);

    const v1Xray = await recAAClient.rpc('create_queue_entry', {
      p_branch_id: branchAA.id,
      p_visit_id: visit1Id,
      p_department_id: aaXray.id,
      p_room_id: aaXrayRoom.id,
    });
    assert.ifError(v1Xray.error);

    // Transfer test: create chk2 into Triage, transfer chk2 -> X-Ray cleanly
    const transferRes = await recAAClient.rpc('transfer_queue_entry', {
      p_queue_entry_id: chk2.data.queueEntryId,
      p_target_department_id: aaXray.id,
      p_reason: 'Direct X-ray pre-assessment',
    });
    assert.ifError(transferRes.error);
    assert.equal(transferRes.data.previousEntry.queue_status, 'transferred');
    assert.equal(transferRes.data.newEntry.department_id, aaXray.id);

    // Complete v1Xray and RETURN Patient 1 to Dental (#2 entry for same visit + same dept!)
    assert.ifError((await xrayClient.rpc('call_queue_entry', { p_queue_entry_id: v1Xray.data.id })).error);
    assert.ifError((await xrayClient.rpc('acknowledge_queue_arrival', { p_queue_entry_id: v1Xray.data.id })).error);
    assert.ifError((await xrayClient.rpc('start_queue_service', { p_queue_entry_id: v1Xray.data.id })).error);
    assert.ifError((await xrayClient.rpc('complete_queue_service', { p_queue_entry_id: v1Xray.data.id })).error);

    const v1DentalReturn = await dentistClient.rpc('create_queue_entry', {
      p_branch_id: branchAA.id,
      p_visit_id: visit1Id,
      p_department_id: aaDental.id,
      p_room_id: aaDentalRoom.id,
      p_notes: 'Return from X-ray imaging',
    });
    assert.ifError(v1DentalReturn.error);
    assert.notEqual(v1DentalReturn.data.id, v1Dental1.data.id);
    assert.notEqual(v1DentalReturn.data.queue_number, v1Dental1.data.queue_number);

    // ------------------------------------------------------------------------
    // 7. Privacy-Safe Waiting Room Display Token & Edge Function Security
    // ------------------------------------------------------------------------
    const issued = await recAAClient.rpc('issue_queue_display_token', {
      p_branch_id: branchAA.id,
      p_department_id: aaDental.id,
      p_label: `Test Dental TV ${suffix}`,
      p_expires_in_hours: 12,
    });
    assert.ifError(issued.error);
    createdDisplayTokenIds.push(issued.data.tokenId);
    assert.ok(issued.data.rawToken && issued.data.rawToken.length >= 32);

    const edgeDisplayUrl = `${url}/functions/v1/queue-display`;

    // Missing or bad token MUST be rejected with HTTP 401
    const badDisplayRes = await fetch(edgeDisplayUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: anonKey },
      body: JSON.stringify({
        branchCode: 'AA',
        departmentCode: aaDental.code,
        token: 'invalid_wrong_token_00000000000000',
      }),
    });
    assert.equal(badDisplayRes.status, 401);

    // Valid token returns strict zero-PII queue board
    const goodDisplayRes = await fetch(edgeDisplayUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: anonKey },
      body: JSON.stringify({
        branchCode: 'AA',
        departmentCode: aaDental.code,
        token: issued.data.rawToken,
      }),
    });
    assert.equal(goodDisplayRes.status, 200);
    const goodDisplayJson = await goodDisplayRes.json();
    const board = goodDisplayJson.display;
    assert.equal(board.branchCode, 'AA');
    assert.equal(board.departmentCode, aaDental.code);
    assert.ok(Array.isArray(board.items) && board.items.length >= 1);

    const serializedBoard = JSON.stringify(board);
    assert.equal(
      serializedBoard.includes('Fikru') ||
        serializedBoard.includes('Tigist') ||
        serializedBoard.includes('DSD-P-') ||
        serializedBoard.includes(visit1Id) ||
        serializedBoard.includes(pat1Id),
      false,
      'Waiting-room display JSON must contain ZERO patient names, patient IDs, or visit IDs!',
    );

    // Revoking token immediately blocks further kiosk polling
    const revRes = await recAAClient.rpc('revoke_queue_display_tokens', {
      p_branch_id: branchAA.id,
      p_department_id: aaDental.id,
      p_token_id: issued.data.tokenId,
    });
    assert.ifError(revRes.error);

    const revokedRes = await fetch(edgeDisplayUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: anonKey },
      body: JSON.stringify({
        branchCode: 'AA',
        departmentCode: aaDental.code,
        token: issued.data.rawToken,
      }),
    });
    assert.equal(revokedRes.status, 401);

    // ------------------------------------------------------------------------
    // 8. Auditor Read-Only + Immutable History & Audit Trail Verification
    // ------------------------------------------------------------------------
    const audReadQueues = await auditorClient.rpc('list_department_queue_entries', {
      p_branch_id: branchAA.id,
    });
    assert.ifError(audReadQueues.error);
    assert.ok(audReadQueues.data.length >= 1);

    const audWriteFail = await auditorClient.rpc('call_queue_entry', {
      p_queue_entry_id: v1DentalReturn.data.id,
    });
    assert.ok(audWriteFail.error, 'Auditor must stay strictly read-only.');

    const histCheck = await recAAClient
      .from('queue_status_history')
      .select('event_type')
      .eq('queue_entry_id', q1.id);
    assert.ifError(histCheck.error);
    const seenEvents = new Set(histCheck.data.map((h) => h.event_type));
    for (const ev of [
      'created',
      'priority_changed',
      'called',
      'skipped',
      'recalled',
      'arrived',
      'in_service',
      'completed',
    ]) {
      assert.ok(seenEvents.has(ev), `Missing queue_status_history event '${ev}'`);
    }

    // Immutability test: queue_status_history rejects UPDATE even on direct admin/SQL attempt
    let updateHistoryBlocked = false;
    try {
      runPsql(
        `UPDATE public.queue_status_history SET reason = 'Tampered' WHERE queue_entry_id = '${q1.id}';`,
      );
    } catch {
      updateHistoryBlocked = true;
    }
    assert.ok(
      updateHistoryBlocked,
      'queue_status_history trigger must block mutations to existing history rows.',
    );

    const auditActions = await centralClient
      .from('audit_events')
      .select('action')
      .in('action', [
        'queue_entry.created',
        'queue_entry.called',
        'queue_entry.recalled',
        'queue_entry.arrival_acknowledged',
        'queue_entry.service_started',
        'queue_entry.service_completed',
        'queue_entry.skipped',
        'queue_entry.transferred',
        'queue_entry.priority_changed',
        'queue_display_token.issued',
        'queue_display_token.revoked',
      ]);
    assert.ifError(auditActions.error);
    const logged = new Set(auditActions.data.map((a) => a.action));
    for (const act of [
      'queue_entry.created',
      'queue_entry.called',
      'queue_entry.recalled',
      'queue_entry.arrival_acknowledged',
      'queue_entry.service_started',
      'queue_entry.service_completed',
      'queue_entry.skipped',
      'queue_entry.transferred',
      'queue_entry.priority_changed',
      'queue_display_token.issued',
      'queue_display_token.revoked',
    ]) {
      assert.ok(logged.has(act), `Missing audit_events action '${act}'`);
    }

    console.log(
      'ALL Step 7 Digital Queue Management, Isolation & Waiting Display DB/RLS + Edge tests passed.',
    );
  } finally {
    if (createdDisplayTokenIds.length > 0) {
      await adminClient
        .from('queue_display_tokens')
        .delete()
        .in('id', createdDisplayTokenIds);
    }
    if (createdPatientIds.length > 0) {
      await adminClient
        .from('queue_entries')
        .update({ transferred_from_queue_entry_id: null })
        .in('patient_id', createdPatientIds);
      await adminClient
        .from('queue_entries')
        .delete()
        .in('patient_id', createdPatientIds);
      await adminClient
        .from('appointments')
        .update({ visit_id: null })
        .in('patient_id', createdPatientIds);
      await adminClient
        .from('visits')
        .update({ appointment_id: null })
        .in('patient_id', createdPatientIds);
      await adminClient
        .from('visits')
        .delete()
        .in('patient_id', createdPatientIds);
      await adminClient
        .from('appointments')
        .delete()
        .in('patient_id', createdPatientIds);
      await adminClient
        .from('patient_branch_registrations')
        .delete()
        .in('patient_id', createdPatientIds);
      await adminClient
        .from('patient_contacts')
        .delete()
        .in('patient_id', createdPatientIds);
      await adminClient
        .from('patients')
        .delete()
        .in('id', createdPatientIds);
    }
    for (const uid of createdUserIds) {
      await adminClient
        .from('employee_department_assignments')
        .delete()
        .in(
          'employee_id',
          (await adminClient.from('employees').select('id').eq('user_id', uid)).data?.map(
            (e) => e.id,
          ) ?? [],
        );
      await adminClient.from('employees').delete().eq('user_id', uid);
      await adminClient.auth.admin.deleteUser(uid);
    }
  }
}

main().catch((error) => {
  console.error('Step 7 Queue Management DB/RLS test failed:', error);
  process.exit(1);
});
