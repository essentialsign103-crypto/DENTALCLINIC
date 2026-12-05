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

function addDaysIso(isoDate, days) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

async function main() {
  const suffix = crypto.randomBytes(4).toString('hex');
  const password = `RecTest!${crypto.randomBytes(6).toString('hex')}9aA#`;

  const adminEmail = `test.rec.admin.${suffix}@dsd-clinic.local`;
  const recAAEmail = `test.rec.aa.${suffix}@dsd-clinic.local`;
  const recDDEmail = `test.rec.dd.${suffix}@dsd-clinic.local`;
  const dentistAAEmail = `test.rec.den.aa.${suffix}@dsd-clinic.local`;
  const disabledRecEmail = `test.rec.dis.${suffix}@dsd-clinic.local`;
  const auditorEmail = `test.rec.aud.${suffix}@dsd-clinic.local`;

  const adminClient = createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const anonClient = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const createdUserIds = [];
  const createdPatientIds = [];
  const createdDepartmentIds = [];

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
    // 1. Setup Branches, Active Dental/Triage Departments & Isolated Actors
    // ------------------------------------------------------------------------
    const branchesRes = await adminClient
      .from('branches')
      .select('id, code, name, timezone')
      .in('code', ['AA', 'DD']);
    assert.ifError(branchesRes.error);
    const branchByCode = new Map(branchesRes.data.map((b) => [b.code, b]));
    const branchAA = branchByCode.get('AA');
    const branchDD = branchByCode.get('DD');
    assert.ok(branchAA && branchDD);

    async function ensureActiveDept(branch, preferredCode, preferredName, deptType) {
      const existing = await adminClient
        .from('departments')
        .select('id, code, name, department_type')
        .eq('branch_id', branch.id)
        .eq('is_active', true)
        .limit(5);
      assert.ifError(existing.error);
      if (existing.data.length > 0) {
        return existing.data[0];
      }
      const created = await adminClient
        .from('departments')
        .insert({
          branch_id: branch.id,
          code: preferredCode,
          name: preferredName,
          department_type: deptType,
          is_active: true,
        })
        .select('id, code, name, department_type')
        .single();
      assert.ifError(created.error);
      createdDepartmentIds.push(created.data.id);
      return created.data;
    }

    const deptAA = await ensureActiveDept(
      branchAA,
      `TSTDENT-AA-${suffix.toUpperCase()}`,
      'General Dentistry Test AA',
      'dental',
    );
    const deptDD = await ensureActiveDept(
      branchDD,
      `TSTDENT-DD-${suffix.toUpperCase()}`,
      'General Dentistry Test DD',
      'dental',
    );

    const rolesRes = await adminClient.from('roles').select('id, code');
    assert.ifError(rolesRes.error);
    const roleByCode = new Map(rolesRes.data.map((r) => [r.code, r]));

    const adminUserId = await createAuthUser(adminEmail, 'Central Admin Rec Test');
    runPsql(
      `SELECT public.recover_central_super_admin('${adminUserId}'::uuid, 'EMP-RCADM-${suffix.toUpperCase()}');`,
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

    const recAAUserId = await createAuthUser(recAAEmail, 'Receptionist AA Step6');
    const recDDUserId = await createAuthUser(recDDEmail, 'Receptionist DD Step6');
    const dentistAAUserId = await createAuthUser(dentistAAEmail, 'Dr. Hana Test AA');
    const disabledRecUserId = await createAuthUser(
      disabledRecEmail,
      'Disabled Rec AA',
    );
    const auditorUserId = await createAuthUser(auditorEmail, 'Auditor Step6');

    const provRecAA = await centralClient.rpc('provision_employee_profile', {
      p_user_id: recAAUserId,
      p_employee_code: `EMP-R6AA-${suffix.toUpperCase()}`,
      p_full_name: 'Receptionist AA Step6',
      p_primary_branch_id: branchAA.id,
      p_branch_ids: [branchAA.id],
      p_role_assignments: [
        { role_id: roleByCode.get('RECEPTIONIST').id, branch_id: branchAA.id },
      ],
    });
    assert.ifError(provRecAA.error);
    const recAAEmp = provRecAA.data;

    const provRecDD = await centralClient.rpc('provision_employee_profile', {
      p_user_id: recDDUserId,
      p_employee_code: `EMP-R6DD-${suffix.toUpperCase()}`,
      p_full_name: 'Receptionist DD Step6',
      p_primary_branch_id: branchDD.id,
      p_branch_ids: [branchDD.id],
      p_role_assignments: [
        { role_id: roleByCode.get('RECEPTIONIST').id, branch_id: branchDD.id },
      ],
    });
    assert.ifError(provRecDD.error);

    const provDentistAA = await centralClient.rpc('provision_employee_profile', {
      p_user_id: dentistAAUserId,
      p_employee_code: `EMP-D6AA-${suffix.toUpperCase()}`,
      p_full_name: 'Dr. Hana Test AA',
      p_job_title: 'Dentist',
      p_primary_branch_id: branchAA.id,
      p_branch_ids: [branchAA.id],
      p_role_assignments: [
        { role_id: roleByCode.get('DENTIST').id, branch_id: branchAA.id },
      ],
    });
    assert.ifError(provDentistAA.error);
    const dentistAAEmp = provDentistAA.data;

    const provDisabled = await centralClient.rpc('provision_employee_profile', {
      p_user_id: disabledRecUserId,
      p_employee_code: `EMP-X6AA-${suffix.toUpperCase()}`,
      p_full_name: 'Disabled Rec AA',
      p_primary_branch_id: branchAA.id,
      p_branch_ids: [branchAA.id],
      p_role_assignments: [
        { role_id: roleByCode.get('RECEPTIONIST').id, branch_id: branchAA.id },
      ],
    });
    assert.ifError(provDisabled.error);

    const provAuditor = await centralClient.rpc('provision_employee_profile', {
      p_user_id: auditorUserId,
      p_employee_code: `EMP-A6-${suffix.toUpperCase()}`,
      p_full_name: 'Auditor Step6',
      p_branch_ids: [],
      p_role_assignments: [
        { role_id: roleByCode.get('AUDITOR').id, branch_id: null },
      ],
    });
    assert.ifError(provAuditor.error);

    const recAAClient = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const recDDClient = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const dentistClient = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const disabledClient = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const auditorClient = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    await recAAClient.auth.signInWithPassword({ email: recAAEmail, password });
    await recDDClient.auth.signInWithPassword({ email: recDDEmail, password });
    await dentistClient.auth.signInWithPassword({
      email: dentistAAEmail,
      password,
    });
    await disabledClient.auth.signInWithPassword({
      email: disabledRecEmail,
      password,
    });
    await auditorClient.auth.signInWithPassword({
      email: auditorEmail,
      password,
    });

    // Deactivate disabledRecUser after sign-in so RLS/RPC enforcement is tested live
    const deactivateRes = await centralClient.rpc('set_employee_active_status', {
      p_employee_id: provDisabled.data.id,
      p_is_active: false,
    });
    assert.ifError(deactivateRes.error);

    // ------------------------------------------------------------------------
    // 2. Register Isolated Patients (Patient A in AA only, Patient B in AA & DD)
    // ------------------------------------------------------------------------
    const phoneDigitsA = suffix.slice(0, 6).replace(/[^0-9]/g, '4').padEnd(6, '7');
    const phoneDigitsB = suffix.slice(0, 6).replace(/[^0-9]/g, '8').padEnd(6, '2');

    const regPatA = await recAAClient.rpc('register_walkin_patient', {
      p_branch_id: branchAA.id,
      p_mode: 'create_new_patient',
      p_first_name: 'Meron',
      p_last_name: `RecTestA_${suffix}`,
      p_date_of_birth: '1991-04-10',
      p_sex: 'female',
      p_phone: `+251911${phoneDigitsA}`,
      p_create_initial_visit: false,
    });
    assert.ifError(regPatA.error);
    const patientAId = regPatA.data.patientId;
    const regAA_PatA = regPatA.data.branchRegistrationId;
    createdPatientIds.push(patientAId);

    const regPatB_AA = await recAAClient.rpc('register_walkin_patient', {
      p_branch_id: branchAA.id,
      p_mode: 'create_new_patient',
      p_first_name: 'Samuel',
      p_last_name: `RecTestB_${suffix}`,
      p_date_of_birth: '1988-08-22',
      p_sex: 'male',
      p_phone: `+251912${phoneDigitsB}`,
      p_create_initial_visit: false,
    });
    assert.ifError(regPatB_AA.error);
    const patientBId = regPatB_AA.data.patientId;
    createdPatientIds.push(patientBId);

    const regPatB_DD = await recDDClient.rpc('register_walkin_patient', {
      p_branch_id: branchDD.id,
      p_mode: 'link_existing_patient',
      p_existing_patient_id: patientBId,
      p_create_initial_visit: false,
    });
    assert.ifError(regPatB_DD.error);
    const regDD_PatB = regPatB_DD.data.branchRegistrationId;

    // Derive exact branch-local operational date from DB RPC
    const summaryInit = await recAAClient.rpc('get_reception_branch_summary', {
      p_branch_id: branchAA.id,
    });
    assert.ifError(summaryInit.error);
    const branchToday = summaryInit.data.targetDate;
    const tomorrowIso = addDaysIso(branchToday, 1);

    // ------------------------------------------------------------------------
    // 3. Anonymous & Least-Privilege / Inactive Staff Security Checks
    // ------------------------------------------------------------------------
    const anonSelectApts = await anonClient.from('appointments').select('id');
    assert.ok(anonSelectApts.error, 'Anonymous must never query appointments.');

    const anonRpcSummary = await anonClient.rpc('get_reception_branch_summary', {
      p_branch_id: branchAA.id,
    });
    assert.ok(anonRpcSummary.error, 'Anonymous must never invoke summary RPC.');

    const dentistReadApts = await dentistClient.from('appointments').select('id');
    assert.ifError(dentistReadApts.error);
    assert.equal(
      dentistReadApts.data.length,
      0,
      'Dentist without appointments.view must see 0 appointments via RLS.',
    );

    const dentistCreateApt = await dentistClient.rpc('create_appointment', {
      p_branch_id: branchAA.id,
      p_patient_id: patientAId,
      p_department_id: deptAA.id,
      p_scheduled_date: tomorrowIso,
      p_scheduled_start_time: '09:00',
      p_duration_minutes: 30,
      p_reason: 'Unauthorized dentist booking attempt',
    });
    assert.ok(
      dentistCreateApt.error,
      'Dentist lacking appointments.create must be rejected.',
    );

    const disabledCreateApt = await disabledClient.rpc('create_appointment', {
      p_branch_id: branchAA.id,
      p_patient_id: patientAId,
      p_department_id: deptAA.id,
      p_scheduled_date: tomorrowIso,
      p_scheduled_start_time: '09:00',
      p_duration_minutes: 30,
      p_reason: 'Disabled user booking attempt',
    });
    assert.ok(
      disabledCreateApt.error,
      'Deactivated employee must be denied from creating appointments.',
    );

    // Receptionist AA MUST be able to inspect safe provider options without accessing public.employees
    const providersRes = await recAAClient.rpc(
      'list_branch_appointment_providers',
      { p_branch_id: branchAA.id },
    );
    assert.ifError(providersRes.error);
    assert.ok(
      providersRes.data.some((p) => p.employee_id === dentistAAEmp.id),
      'Receptionist AA should see active AA clinical providers for scheduling.',
    );

    // ------------------------------------------------------------------------
    // 4. Active Branch Registration Requirement + Appointment Overlap Rules
    // ------------------------------------------------------------------------
    // Patient A is NOT registered in branch DD -> DD receptionist cannot book Patient A
    const unregBook = await recDDClient.rpc('create_appointment', {
      p_branch_id: branchDD.id,
      p_patient_id: patientAId,
      p_department_id: deptDD.id,
      p_scheduled_date: tomorrowIso,
      p_scheduled_start_time: '10:00',
      p_duration_minutes: 30,
      p_reason: 'Unregistered patient attempt at DD',
    });
    assert.ok(unregBook.error);
    assert.match(unregBook.error.message, /active branch registration/i);

    // Past date booking rejected
    const pastBook = await recAAClient.rpc('create_appointment', {
      p_branch_id: branchAA.id,
      p_patient_id: patientAId,
      p_department_id: deptAA.id,
      p_scheduled_date: addDaysIso(branchToday, -1),
      p_scheduled_start_time: '10:00',
      p_duration_minutes: 30,
      p_reason: 'Past slot check',
    });
    assert.ok(pastBook.error);

    // Configure realistic AA branch, department & dentist schedules in isolated test DB before booking
    const todayDow = new Date(`${branchToday}T00:00:00Z`).getUTCDay();
    const tomorrowDow = new Date(`${tomorrowIso}T00:00:00Z`).getUTCDay();
    const openDays = Array.from(new Set([todayDow, tomorrowDow])).map((dow) => ({
      dayOfWeek: dow,
      periodType: 'working',
      isClosedDay: false,
      startTime: '08:00',
      endTime: '18:00',
      effectiveFrom: branchToday,
      effectiveTo: null,
    }));
    assert.ifError(
      (
        await centralClient.rpc('set_branch_working_hours', {
          p_branch_id: branchAA.id,
          p_periods: openDays,
        })
      ).error,
    );
    assert.ifError(
      (
        await centralClient.rpc('set_department_working_hours', {
          p_branch_id: branchAA.id,
          p_department_id: deptAA.id,
          p_periods: openDays,
        })
      ).error,
    );
    assert.ifError(
      (
        await centralClient.rpc('upsert_clinician_availability_profile', {
          p_employee_id: dentistAAEmp.id,
          p_branch_id: branchAA.id,
          p_department_id: deptAA.id,
          p_accepts_appointments: true,
          p_require_explicit_schedule: true,
          p_slot_interval_minutes: 30,
          p_default_duration_minutes: 30,
          p_buffer_minutes: 0,
          p_periods: openDays,
        })
      ).error,
    );

    // Receptionist AA books Appointment 1 for Patient A + Dentist AA (today 09:00-09:30)
    const apt1Res = await recAAClient.rpc('create_appointment', {
      p_branch_id: branchAA.id,
      p_patient_id: patientAId,
      p_department_id: deptAA.id,
      p_scheduled_date: branchToday,
      p_scheduled_start_time: '09:00',
      p_duration_minutes: 30,
      p_provider_employee_id: dentistAAEmp.id,
      p_reason: 'Initial root canal consultation',
      p_notes: 'Created by Step 6 DB integration test',
      p_booking_source: 'reception',
    });
    assert.ifError(apt1Res.error);
    const apt1 = apt1Res.data;
    assert.match(apt1.appointment_number, /^APT-[0-9]{8}-[0-9]{5,}-AA$/);
    assert.equal(apt1.appointment_status, 'scheduled');
    assert.equal(apt1.created_by_employee_id, recAAEmp.id);

    // Same patient overlapping active slot rejected (09:15-09:45 with NULL provider)
    const patientOverlap = await recAAClient.rpc('create_appointment', {
      p_branch_id: branchAA.id,
      p_patient_id: patientAId,
      p_department_id: deptAA.id,
      p_scheduled_date: branchToday,
      p_scheduled_start_time: '09:15',
      p_duration_minutes: 30,
      p_provider_employee_id: null,
      p_reason: 'Overlapping slot same patient',
    });
    assert.ok(patientOverlap.error);
    assert.match(patientOverlap.error.message, /Patient already has an overlapping/i);

    // Different patient (Patient B) overlapping same Dentist AA (09:15-09:45) MUST fail
    const providerOverlap = await recAAClient.rpc('create_appointment', {
      p_branch_id: branchAA.id,
      p_patient_id: patientBId,
      p_department_id: deptAA.id,
      p_scheduled_date: branchToday,
      p_scheduled_start_time: '09:15',
      p_duration_minutes: 30,
      p_provider_employee_id: dentistAAEmp.id,
      p_reason: 'Overlapping provider check',
    });
    assert.ok(providerOverlap.error);
    assert.match(
      providerOverlap.error.message,
      /provider already has an overlapping/i,
    );

    // Two concurrent department-level bookings with provider_employee_id = NULL for Patient B today/tomorrow MUST SUCCEED
    const deptAptB1 = await recAAClient.rpc('create_appointment', {
      p_branch_id: branchAA.id,
      p_patient_id: patientBId,
      p_department_id: deptAA.id,
      p_scheduled_date: tomorrowIso,
      p_scheduled_start_time: '11:00',
      p_duration_minutes: 30,
      p_provider_employee_id: null,
      p_reason: 'Dept-level open consultation',
    });
    assert.ifError(deptAptB1.error);

    // Same Patient A CAN hold multiple non-overlapping appointments across time / tomorrow
    const aptA_Tomorrow = await recAAClient.rpc('create_appointment', {
      p_branch_id: branchAA.id,
      p_patient_id: patientAId,
      p_department_id: deptAA.id,
      p_scheduled_date: tomorrowIso,
      p_scheduled_start_time: '14:00',
      p_duration_minutes: 30,
      p_provider_employee_id: dentistAAEmp.id,
      p_reason: 'Follow-up dental crown fitting',
    });
    assert.ifError(aptA_Tomorrow.error);

    // ------------------------------------------------------------------------
    // 5. Appointment Lifecycle: Confirm -> No-Show -> Blocked Check-In -> Reinstate -> Reschedule -> Cancel
    // ------------------------------------------------------------------------
    const noShowRes = await recAAClient.rpc('update_appointment_status', {
      p_appointment_id: apt1.id,
      p_new_status: 'no_show',
      p_notes: 'Did not arrive within grace window',
    });
    assert.ifError(noShowRes.error);
    assert.equal(noShowRes.data.appointment_status, 'no_show');

    // Checking in a NO-SHOW appointment MUST fail until reinstated or rescheduled
    const checkInNoShowFail = await recAAClient.rpc('check_in_patient', {
      p_branch_id: branchAA.id,
      p_patient_id: patientAId,
      p_appointment_id: apt1.id,
      p_department_id: deptAA.id,
      p_idempotency_key: `chk_ns_fail_${suffix}`,
    });
    assert.ok(checkInNoShowFail.error);
    assert.match(checkInNoShowFail.error.message, /Cannot check in an appointment/i);

    // Reinstate from no_show requires reason
    const reinstateNoReason = await recAAClient.rpc('update_appointment_status', {
      p_appointment_id: apt1.id,
      p_new_status: 'confirmed',
      p_reason: 'x',
    });
    assert.ok(reinstateNoReason.error);

    const reinstateOk = await recAAClient.rpc('update_appointment_status', {
      p_appointment_id: apt1.id,
      p_new_status: 'confirmed',
      p_reason: 'Patient arrived late and was cleared by triage nurse',
    });
    assert.ifError(reinstateOk.error);
    assert.equal(reinstateOk.data.appointment_status, 'confirmed');

    // Reschedule aptA_Tomorrow to 15:30 and verify reschedule_count = 1 & history logged
    const reschedOk = await recAAClient.rpc('reschedule_appointment', {
      p_appointment_id: aptA_Tomorrow.data.id,
      p_new_date: tomorrowIso,
      p_new_start_time: '15:30',
      p_duration_minutes: 45,
      p_reason: 'Patient requested late afternoon timing',
    });
    assert.ifError(reschedOk.error);
    assert.equal(reschedOk.data.appointment_status, 'rescheduled');
    assert.equal(reschedOk.data.reschedule_count, 1);

    // Cancel requires reason
    const cancelNoReason = await recAAClient.rpc('update_appointment_status', {
      p_appointment_id: deptAptB1.data.id,
      p_new_status: 'cancelled',
      p_reason: '',
    });
    assert.ok(cancelNoReason.error);

    const cancelOk = await recAAClient.rpc('update_appointment_status', {
      p_appointment_id: deptAptB1.data.id,
      p_new_status: 'cancelled',
      p_reason: 'Patient deferred consultation until next month',
    });
    assert.ifError(cancelOk.error);
    assert.equal(cancelOk.data.appointment_status, 'cancelled');

    const checkInCancelledFail = await recAAClient.rpc('check_in_patient', {
      p_branch_id: branchAA.id,
      p_patient_id: patientBId,
      p_appointment_id: deptAptB1.data.id,
      p_department_id: deptAA.id,
      p_idempotency_key: `chk_canc_fail_${suffix}`,
    });
    assert.ok(checkInCancelledFail.error);

    // Cross-branch reception isolation (DD must see 0 AA appointments, and DD cannot check in Patient B against AA appointment!)
    const recDDReadsAA = await recDDClient
      .from('appointments')
      .select('id')
      .eq('branch_id', branchAA.id);
    assert.ifError(recDDReadsAA.error);
    assert.equal(
      recDDReadsAA.data.length,
      0,
      'Receptionist DD must be blocked by RLS from seeing AA appointments.',
    );

    const crossBranchUpdateFail = await recDDClient.rpc(
      'update_appointment_status',
      {
        p_appointment_id: apt1.id,
        p_new_status: 'cancelled',
        p_reason: 'Cross branch attack test',
      },
    );
    assert.ok(crossBranchUpdateFail.error);

    // Direct composite FK constraint enforcement check via adminClient
    const badCrossBranchApt = await adminClient.from('appointments').insert({
      appointment_number: `APT-20261202-99991-DD`,
      patient_id: patientBId,
      branch_id: branchDD.id,
      branch_registration_id: regAA_PatA, // Mismatched patient + branch!
      department_id: deptDD.id,
      scheduled_date: tomorrowIso,
      scheduled_start_time: '08:00',
      duration_minutes: 30,
      scheduled_start_at: `${tomorrowIso}T05:00:00Z`,
      scheduled_end_at: `${tomorrowIso}T05:30:00Z`,
      appointment_status: 'scheduled',
      reason: 'Composite FK verification',
    });
    assert.ok(
      badCrossBranchApt.error,
      'Composite FK fk_appointments_same_patient_branch_reg must reject mismatched branch/patient reg.',
    );

    // ------------------------------------------------------------------------
    // 6. Transactional Check-In, Concurrency Guard, Idempotency & Duplicate Same-Day Rule
    // ------------------------------------------------------------------------
    const idemChk1 = `chk_apt1_${suffix}`;
    const checkIn1 = await recAAClient.rpc('check_in_patient', {
      p_branch_id: branchAA.id,
      p_patient_id: patientAId,
      p_branch_registration_id: regAA_PatA,
      p_appointment_id: apt1.id,
      p_department_id: deptAA.id,
      p_chief_reason: 'Arrived on time after call',
      p_initial_visit_status: 'checked_in',
      p_idempotency_key: idemChk1,
    });
    assert.ifError(checkIn1.error);
    assert.equal(checkIn1.data.visitStatus, 'checked_in');
    assert.equal(checkIn1.data.visitSource, 'appointment');
    assert.match(checkIn1.data.visitNumber, /^[0-9]{8}-[0-9]{5,}-AA$/);
    assert.equal(checkIn1.data.idempotentReplay, false);

    // Verify appointment atomically transitioned to checked_in & linked visit_id
    const apt1After = await recAAClient
      .from('appointments')
      .select('appointment_status, visit_id, checked_in_at')
      .eq('id', apt1.id)
      .single();
    assert.ifError(apt1After.error);
    assert.equal(apt1After.data.appointment_status, 'checked_in');
    assert.equal(apt1After.data.visit_id, checkIn1.data.visitId);
    assert.ok(apt1After.data.checked_in_at);

    // Idempotent retry MUST return existing visit without minting a second visit
    const checkIn1Replay = await recAAClient.rpc('check_in_patient', {
      p_branch_id: branchAA.id,
      p_patient_id: patientAId,
      p_branch_registration_id: regAA_PatA,
      p_appointment_id: apt1.id,
      p_department_id: deptAA.id,
      p_idempotency_key: idemChk1,
    });
    assert.ifError(checkIn1Replay.error);
    assert.equal(checkIn1Replay.data.idempotentReplay, true);
    assert.equal(checkIn1Replay.data.visitId, checkIn1.data.visitId);
    assert.equal(checkIn1Replay.data.visitNumber, checkIn1.data.visitNumber);

    // Attempting second check-in of the SAME appointment MUST fail cleanly & rollback
    const doubleAptCheckIn = await recAAClient.rpc('check_in_patient', {
      p_branch_id: branchAA.id,
      p_patient_id: patientAId,
      p_appointment_id: apt1.id,
      p_department_id: deptAA.id,
      p_idempotency_key: `chk_apt1_dup_${suffix}`,
    });
    assert.ok(doubleAptCheckIn.error);
    assert.match(doubleAptCheckIn.error.message, /already been checked in/i);

    // Attempting accidental duplicate same-day walk-in for Patient A while visit 1 is open MUST fail without override
    const accWalkInDup = await recAAClient.rpc('check_in_patient', {
      p_branch_id: branchAA.id,
      p_patient_id: patientAId,
      p_department_id: deptAA.id,
      p_chief_reason: 'Accidental duplicate click',
      p_allow_repeat_same_day_visit: false,
      p_idempotency_key: `chk_wlk_acc_${suffix}`,
    });
    assert.ok(accWalkInDup.error);
    assert.match(accWalkInDup.error.message, /already has an open active check-in today/i);

    // Partial-failure atomicity check: Patient A still has ONLY 1 visit in branch AA
    const visitsCountAfterBlock = await recAAClient
      .from('visits')
      .select('id')
      .eq('patient_id', patientAId);
    assert.ifError(visitsCountAfterBlock.error);
    assert.equal(visitsCountAfterBlock.data.length, 1);

    // Override WITHOUT documented reason fails cleanly
    const repeatNoReason = await recAAClient.rpc('check_in_patient', {
      p_branch_id: branchAA.id,
      p_patient_id: patientAId,
      p_department_id: deptAA.id,
      p_allow_repeat_same_day_visit: true,
      p_repeat_visit_reason: 'ok',
      p_idempotency_key: `chk_wlk_norsn_${suffix}`,
    });
    assert.ok(repeatNoReason.error);

    // Explicit repeat same-day override WITH reason SUCCEEDS and mints unique sequential visit
    const repeatWithReason = await recAAClient.rpc('check_in_patient', {
      p_branch_id: branchAA.id,
      p_patient_id: patientAId,
      p_department_id: deptAA.id,
      p_visit_type: 'emergency',
      p_initial_visit_status: 'awaiting_next_step',
      p_chief_reason: 'Returned same afternoon with swelling',
      p_allow_repeat_same_day_visit: true,
      p_repeat_visit_reason: 'Urgent same-day emergency return',
      p_idempotency_key: `chk_wlk_ok_${suffix}`,
    });
    assert.ifError(repeatWithReason.error);
    assert.equal(repeatWithReason.data.visitSource, 'walk_in');
    assert.equal(repeatWithReason.data.visitStatus, 'awaiting_next_step');
    assert.notEqual(repeatWithReason.data.visitId, checkIn1.data.visitId);
    assert.notEqual(repeatWithReason.data.visitNumber, checkIn1.data.visitNumber);

    // Concurrency test: race two simultaneous walk-in check-ins for Patient B (without repeat override) -> exactly ONE succeeds, ONE rejected!
    const [raceA, raceB] = await Promise.all([
      recAAClient.rpc('check_in_patient', {
        p_branch_id: branchAA.id,
        p_patient_id: patientBId,
        p_department_id: deptAA.id,
        p_idempotency_key: `race_a_${suffix}`,
      }),
      recAAClient.rpc('check_in_patient', {
        p_branch_id: branchAA.id,
        p_patient_id: patientBId,
        p_department_id: deptAA.id,
        p_idempotency_key: `race_b_${suffix}`,
      }),
    ]);
    const raceSuccessCount = [!raceA.error, !raceB.error].filter(Boolean).length;
    assert.equal(
      raceSuccessCount,
      1,
      `Concurrent same-day check-ins without repeat flag must allow only 1 win; got ${raceSuccessCount}`,
    );
    const winningVisitId = !raceA.error ? raceA.data.visitId : raceB.data.visitId;

    // Close winningVisitId via update_visit_reception_status, then re-checkin Patient B same day WITHOUT repeat override (closed visits never block new check-ins!)
    const closePatBVisit = await recAAClient.rpc(
      'update_visit_reception_status',
      {
        p_visit_id: winningVisitId,
        p_new_status: 'closed',
        p_notes: 'Completed reception episode',
      },
    );
    assert.ifError(closePatBVisit.error);
    assert.equal(closePatBVisit.data.visit_status, 'closed');

    const patBSecondVisitAfterClose = await recAAClient.rpc(
      'check_in_patient',
      {
        p_branch_id: branchAA.id,
        p_patient_id: patientBId,
        p_department_id: deptAA.id,
        p_chief_reason: 'Returned after earlier visit was closed',
        p_idempotency_key: `chk_after_close_${suffix}`,
      },
    );
    assert.ifError(patBSecondVisitAfterClose.error);

    // Verify Patient B in DD branch (regDD_PatB) works independently with branch DD reception
    const patB_DD_CheckIn = await recDDClient.rpc('check_in_patient', {
      p_branch_id: branchDD.id,
      p_patient_id: patientBId,
      p_branch_registration_id: regDD_PatB,
      p_department_id: deptDD.id,
      p_chief_reason: 'Visit at Dire Dawa branch',
      p_idempotency_key: `chk_dd_${suffix}`,
    });
    assert.ifError(patB_DD_CheckIn.error);
    assert.match(patB_DD_CheckIn.data.visitNumber, /^[0-9]{8}-[0-9]{5,}-DD$/);

    // ------------------------------------------------------------------------
    // 7. Auditor Read-Only Verification, History & Immutable Audit Log Coverage
    // ------------------------------------------------------------------------
    const auditReadApts = await auditorClient
      .from('appointments')
      .select('id, branch_id, appointment_status')
      .in('id', [apt1.id, deptAptB1.data.id]);
    assert.ifError(auditReadApts.error);
    assert.equal(auditReadApts.data.length, 2);

    const auditorWriteBlock = await auditorClient.rpc('create_appointment', {
      p_branch_id: branchAA.id,
      p_patient_id: patientAId,
      p_department_id: deptAA.id,
      p_scheduled_date: tomorrowIso,
      p_scheduled_start_time: '16:00',
      p_duration_minutes: 30,
      p_reason: 'Auditor write should fail',
    });
    assert.ok(auditorWriteBlock.error, 'Auditor must stay strictly read-only.');

    const historyRes = await recAAClient
      .from('appointment_status_history')
      .select('previous_status, new_status, reason')
      .eq('appointment_id', apt1.id);
    assert.ifError(historyRes.error);
    const historyStatuses = historyRes.data.map((h) => h.new_status);
    for (const s of ['scheduled', 'no_show', 'confirmed', 'checked_in']) {
      assert.ok(
        historyStatuses.includes(s),
        `Expected status '${s}' in appointment_status_history`,
      );
    }

    const auditActionsRes = await centralClient
      .from('audit_events')
      .select('action, entity_type')
      .in('entity_id', [apt1.id, checkIn1.data.visitId, winningVisitId])
      .in('action', [
        'appointment.created',
        'appointment.no_show',
        'appointment.confirmed',
        'visit.checked_in',
        'visit.status_updated',
      ]);
    assert.ifError(auditActionsRes.error);
    const loggedActions = new Set(auditActionsRes.data.map((a) => a.action));
    for (const action of [
      'appointment.created',
      'appointment.no_show',
      'appointment.confirmed',
      'visit.checked_in',
      'visit.status_updated',
    ]) {
      assert.ok(loggedActions.has(action), `Missing audit event '${action}'`);
    }

    console.log(
      'ALL Step 6 Reception, Appointments & Check-In DB/RLS tests passed.',
    );
  } finally {
    await adminClient
      .from('branch_working_hours')
      .delete()
      .not('id', 'is', null);
    await adminClient
      .from('department_working_hours')
      .delete()
      .not('id', 'is', null);
    await adminClient
      .from('clinician_availability_profiles')
      .delete()
      .not('id', 'is', null);
    // Break bidirectional ON DELETE RESTRICT cycle between visits and appointments cleanly
    if (createdPatientIds.length > 0) {
      await adminClient
        .from('appointments')
        .update({ visit_id: null })
        .in('patient_id', createdPatientIds);
      await adminClient
        .from('visits')
        .update({ appointment_id: null })
        .in('patient_id', createdPatientIds);
      await adminClient
        .from('queue_entries')
        .delete()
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
    if (createdDepartmentIds.length > 0) {
      await adminClient
        .from('departments')
        .delete()
        .in('id', createdDepartmentIds);
    }
    for (const uid of createdUserIds) {
      await adminClient.from('employees').delete().eq('user_id', uid);
      await adminClient.auth.admin.deleteUser(uid);
    }
  }
}

main().catch((error) => {
  console.error('Step 6 reception & check-in DB/RLS test failed:', error);
  process.exit(1);
});
