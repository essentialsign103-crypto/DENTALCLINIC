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

function dayOfWeekOfIso(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

async function main() {
  const suffix = crypto.randomBytes(4).toString('hex');
  const password = `SchTest!${crypto.randomBytes(6).toString('hex')}9aA#`;

  const adminEmail = `test.sch.admin.${suffix}@dsd-clinic.local`;
  const mgrAAEmail = `test.sch.mgraa.${suffix}@dsd-clinic.local`;
  const mgrDDEmail = `test.sch.mgrdd.${suffix}@dsd-clinic.local`;
  const recAAEmail = `test.sch.recaa.${suffix}@dsd-clinic.local`;
  const recDDEmail = `test.sch.recdd.${suffix}@dsd-clinic.local`;
  const multiDentEmail = `test.sch.den.${suffix}@dsd-clinic.local`;
  const disabledEmail = `test.sch.dis.${suffix}@dsd-clinic.local`;
  const auditorEmail = `test.sch.aud.${suffix}@dsd-clinic.local`;

  const adminClient = createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const anonClient = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const createdUserIds = [];
  const createdPatientIds = [];
  const createdBranchIds = [];
  const createdRoomIds = [];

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

  let branchAA;
  let branchDD;

  try {
    // ------------------------------------------------------------------------
    // 1. Setup Branches, Departments, Rooms & Staff Actors
    // ------------------------------------------------------------------------
    const branchesRes = await adminClient
      .from('branches')
      .select('*')
      .in('code', ['AA', 'DD']);
    assert.ifError(branchesRes.error);
    const branchByCode = new Map(branchesRes.data.map((b) => [b.code, b]));
    branchAA = branchByCode.get('AA');
    branchDD = branchByCode.get('DD');
    assert.ok(branchAA && branchDD);

    const orgRes = await adminClient
      .from('organizations')
      .select('id')
      .limit(1)
      .single();
    assert.ifError(orgRes.error);

    const deptsRes = await adminClient
      .from('departments')
      .select('*')
      .in('branch_id', [branchAA.id, branchDD.id])
      .eq('is_active', true);
    assert.ifError(deptsRes.error);

    const getDept = (branchId, type) =>
      deptsRes.data.find(
        (d) => d.branch_id === branchId && d.department_type === type,
      );
    const aaDental = getDept(branchAA.id, 'dental');
    const ddDental = getDept(branchDD.id, 'dental');
    assert.ok(aaDental && ddDental);

    const roomsRes = await adminClient
      .from('rooms')
      .select('*')
      .in('branch_id', [branchAA.id, branchDD.id])
      .eq('is_active', true);
    assert.ifError(roomsRes.error);
    const aaDentalRoom1 = roomsRes.data.find((r) => r.department_id === aaDental.id);
    const ddDentalRoom1 = roomsRes.data.find((r) => r.department_id === ddDental.id);
    assert.ok(aaDentalRoom1 && ddDentalRoom1);

    const rolesRes = await adminClient.from('roles').select('id, code');
    assert.ifError(rolesRes.error);
    const roleByCode = new Map(rolesRes.data.map((r) => [r.code, r]));

    const adminUid = await createAuthUser(adminEmail, 'Central Admin Sched');
    runPsql(
      `SELECT public.recover_central_super_admin('${adminUid}'::uuid, 'EMP-SADM-${suffix.toUpperCase()}');`,
    );

    const makeAuthedClient = async (email) => {
      const c = createClient(url, anonKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      assert.ifError((await c.auth.signInWithPassword({ email, password })).error);
      return c;
    };

    const centralClient = await makeAuthedClient(adminEmail);

    async function provision(email, code, name, primaryBranch, branchIds, roleAssignments) {
      const uid = await createAuthUser(email, name);
      const res = await centralClient.rpc('provision_employee_profile', {
        p_user_id: uid,
        p_employee_code: `${code}-${suffix.toUpperCase()}`,
        p_full_name: name,
        p_primary_branch_id: primaryBranch,
        p_branch_ids: branchIds,
        p_role_assignments: roleAssignments,
      });
      assert.ifError(res.error);
      return res.data;
    }

    await provision(
      mgrAAEmail,
      'EMP-SMAA',
      'Branch Mgr AA',
      branchAA.id,
      [branchAA.id],
      [{ role_id: roleByCode.get('BRANCH_MANAGER').id, branch_id: branchAA.id }],
    );
    await provision(
      mgrDDEmail,
      'EMP-SMDD',
      'Branch Mgr DD',
      branchDD.id,
      [branchDD.id],
      [{ role_id: roleByCode.get('BRANCH_MANAGER').id, branch_id: branchDD.id }],
    );
    await provision(
      recAAEmail,
      'EMP-SRAA',
      'Receptionist AA',
      branchAA.id,
      [branchAA.id],
      [{ role_id: roleByCode.get('RECEPTIONIST').id, branch_id: branchAA.id }],
    );
    await provision(
      recDDEmail,
      'EMP-SRDD',
      'Receptionist DD',
      branchDD.id,
      [branchDD.id],
      [{ role_id: roleByCode.get('RECEPTIONIST').id, branch_id: branchDD.id }],
    );
    const multiDentistEmp = await provision(
      multiDentEmail,
      'EMP-SDEN',
      'Dr. Saba MultiBranch',
      branchAA.id,
      [branchAA.id, branchDD.id],
      [
        { role_id: roleByCode.get('DENTIST').id, branch_id: branchAA.id },
        { role_id: roleByCode.get('DENTIST').id, branch_id: branchDD.id },
      ],
    );
    const disabledMgrEmp = await provision(
      disabledEmail,
      'EMP-SDIS',
      'Disabled Mgr AA',
      branchAA.id,
      [branchAA.id],
      [{ role_id: roleByCode.get('BRANCH_MANAGER').id, branch_id: branchAA.id }],
    );
    await provision(
      auditorEmail,
      'EMP-SAUD',
      'Auditor Sched',
      null,
      [],
      [{ role_id: roleByCode.get('AUDITOR').id, branch_id: null }],
    );

    const mgrAAClient = await makeAuthedClient(mgrAAEmail);
    const mgrDDClient = await makeAuthedClient(mgrDDEmail);
    const recAAClient = await makeAuthedClient(recAAEmail);
    const recDDClient = await makeAuthedClient(recDDEmail);
    const dentistClient = await makeAuthedClient(multiDentEmail);
    const disabledClient = await makeAuthedClient(disabledEmail);
    const auditorClient = await makeAuthedClient(auditorEmail);

    // Disable disabledMgrEmp AFTER sign-in to test active-employee gate
    assert.ifError(
      (
        await centralClient.rpc('set_employee_active_status', {
          p_employee_id: disabledMgrEmp.id,
          p_is_active: false,
        })
      ).error,
    );

    // Register Test Patients (Pat1 in AA & DD; Pat2 and Pat3 in AA & DD)
    const phoneBase = suffix.slice(0, 6).replace(/[^0-9]/g, '5').padEnd(6, '1');
    const regPat1 = await recAAClient.rpc('register_walkin_patient', {
      p_branch_id: branchAA.id,
      p_mode: 'create_new_patient',
      p_first_name: 'Hanna',
      p_last_name: `Sched1_${suffix}`,
      p_phone: `+251944${phoneBase}`,
      p_create_initial_visit: false,
    });
    assert.ifError(regPat1.error);
    const pat1Id = regPat1.data.patientId;
    createdPatientIds.push(pat1Id);

    assert.ifError(
      (
        await recDDClient.rpc('register_walkin_patient', {
          p_branch_id: branchDD.id,
          p_mode: 'link_existing_patient',
          p_existing_patient_id: pat1Id,
          p_create_initial_visit: false,
        })
      ).error,
    );

    const regPat2 = await recAAClient.rpc('register_walkin_patient', {
      p_branch_id: branchAA.id,
      p_mode: 'create_new_patient',
      p_first_name: 'Yohannes',
      p_last_name: `Sched2_${suffix}`,
      p_phone: `+251955${phoneBase}`,
      p_create_initial_visit: false,
    });
    assert.ifError(regPat2.error);
    const pat2Id = regPat2.data.patientId;
    createdPatientIds.push(pat2Id);

    assert.ifError(
      (
        await recDDClient.rpc('register_walkin_patient', {
          p_branch_id: branchDD.id,
          p_mode: 'link_existing_patient',
          p_existing_patient_id: pat2Id,
          p_create_initial_visit: false,
        })
      ).error,
    );

    const summary = await recAAClient.rpc('get_reception_branch_summary', {
      p_branch_id: branchAA.id,
    });
    assert.ifError(summary.error);
    const branchToday = summary.data.targetDate;
    const testDate = addDaysIso(branchToday, 4);
    const closedDate = addDaysIso(branchToday, 5);
    const testDow = dayOfWeekOfIso(testDate);
    const closedDow = dayOfWeekOfIso(closedDate);

    // ------------------------------------------------------------------------
    // 2. Anonymous, Inactive Staff, Permission & Cross-Branch Schedule Guards
    // ------------------------------------------------------------------------
    const anonWh = await anonClient.from('branch_working_hours').select('id');
    assert.ok(anonWh.error, 'Anonymous cannot query schedules.');

    const disabledSave = await disabledClient.rpc('set_branch_working_hours', {
      p_branch_id: branchAA.id,
      p_periods: [],
    });
    assert.ok(disabledSave.error, 'Disabled employee cannot manage schedules.');

    const recManageFail = await recAAClient.rpc('set_department_working_hours', {
      p_branch_id: branchAA.id,
      p_department_id: aaDental.id,
      p_periods: [],
    });
    assert.ok(recManageFail.error, 'Receptionist cannot alter department schedules.');

    const dentistManageFail = await dentistClient.rpc(
      'upsert_clinician_availability_profile',
      {
        p_employee_id: multiDentistEmp.id,
        p_branch_id: branchAA.id,
        p_department_id: aaDental.id,
      },
    );
    assert.ok(
      dentistManageFail.error,
      'Dentist lacking scheduling.manage_clinician cannot alter clinician schedule.',
    );

    const ddMgrAAFail = await mgrDDClient.rpc('set_branch_working_hours', {
      p_branch_id: branchAA.id,
      p_periods: [],
    });
    assert.ok(ddMgrAAFail.error, 'DD Manager cannot modify AA branch hours.');

    const crossBranchDeptSchedule = await mgrAAClient.rpc(
      'set_department_working_hours',
      {
        p_branch_id: branchAA.id,
        p_department_id: ddDental.id,
        p_periods: [],
      },
    );
    assert.ok(
      crossBranchDeptSchedule.error,
      'Department schedule must belong to selected branch.',
    );

    // Invalid period rejections
    const badTimePeriod = await mgrAAClient.rpc('set_branch_working_hours', {
      p_branch_id: branchAA.id,
      p_periods: [
        {
          dayOfWeek: testDow,
          periodType: 'working',
          isClosedDay: false,
          startTime: '17:00',
          endTime: '08:00',
          effectiveFrom: branchToday,
          effectiveTo: null,
        },
      ],
    });
    assert.ok(badTimePeriod.error, 'endTime <= startTime must be rejected.');

    const overlappingSessions = await mgrAAClient.rpc(
      'set_branch_working_hours',
      {
        p_branch_id: branchAA.id,
        p_periods: [
          {
            dayOfWeek: testDow,
            periodType: 'working',
            isClosedDay: false,
            startTime: '08:00',
            endTime: '12:00',
            effectiveFrom: branchToday,
            effectiveTo: null,
          },
          {
            dayOfWeek: testDow,
            periodType: 'working',
            isClosedDay: false,
            startTime: '11:00',
            endTime: '15:00',
            effectiveFrom: branchToday,
            effectiveTo: null,
          },
        ],
      },
    );
    assert.ok(
      overlappingSessions.error,
      'Overlapping working sessions on same day must be rejected.',
    );

    // ------------------------------------------------------------------------
    // 2B. Strict Unconfigured Schedule Gate + Audited Administrative Override
    // ------------------------------------------------------------------------
    const unconfiguredSlots = await recAAClient.rpc(
      'get_available_appointment_slots',
      {
        p_branch_id: branchAA.id,
        p_department_id: aaDental.id,
        p_date: testDate,
      },
    );
    assert.ifError(unconfiguredSlots.error);
    assert.equal(
      unconfiguredSlots.data.length,
      0,
      'Unconfigured branch/department must return 0 slots (no 07:00-20:00 fallback).',
    );

    const unconfiguredCfg = await recAAClient.rpc(
      'get_scheduling_configuration_status',
      {
        p_branch_id: branchAA.id,
        p_department_id: aaDental.id,
      },
    );
    assert.ifError(unconfiguredCfg.error);
    assert.equal(unconfiguredCfg.data.branchConfigured, false);
    assert.equal(unconfiguredCfg.data.departmentConfigured, false);

    // Prepare temporary patient for override & booking checks
    const ovPatRes = await recAAClient.rpc('register_walkin_patient', {
      p_branch_id: branchAA.id,
      p_mode: 'create_new_patient',
      p_first_name: 'Override',
      p_last_name: `Check_${suffix}`,
      p_sex: 'female',
      p_phone: `+2519116${suffix.slice(0, 5).replace(/[^0-9]/g, '7')}`,
      p_create_initial_visit: false,
    });
    assert.ifError(ovPatRes.error);
    const ovPatId = ovPatRes.data.patientId;
    createdPatientIds.push(ovPatId);

    const unconfiguredOrdinaryFail = await recAAClient.rpc('create_appointment', {
      p_branch_id: branchAA.id,
      p_patient_id: ovPatId,
      p_department_id: aaDental.id,
      p_scheduled_date: testDate,
      p_scheduled_start_time: '09:00',
      p_duration_minutes: 30,
      p_reason: 'Should fail when unconfigured',
    });
    assert.ok(unconfiguredOrdinaryFail.error);
    assert.match(unconfiguredOrdinaryFail.error.message, /not configured yet/i);

    const unauthOverrideFail = await recAAClient.rpc('create_appointment', {
      p_branch_id: branchAA.id,
      p_patient_id: ovPatId,
      p_department_id: aaDental.id,
      p_scheduled_date: testDate,
      p_scheduled_start_time: '09:00',
      p_duration_minutes: 30,
      p_reason: 'Unauthorized override check',
      p_override_unconfigured_schedule: true,
      p_override_reason: 'Receptionist cannot override',
    });
    assert.ok(unauthOverrideFail.error);

    const missingReasonOverrideFail = await mgrAAClient.rpc('create_appointment', {
      p_branch_id: branchAA.id,
      p_patient_id: ovPatId,
      p_department_id: aaDental.id,
      p_scheduled_date: testDate,
      p_scheduled_start_time: '09:00',
      p_duration_minutes: 30,
      p_reason: 'Missing override reason',
      p_override_unconfigured_schedule: true,
      p_override_reason: 'no',
    });
    assert.ok(missingReasonOverrideFail.error);

    const validOverrideApt = await mgrAAClient.rpc('create_appointment', {
      p_branch_id: branchAA.id,
      p_patient_id: ovPatId,
      p_department_id: aaDental.id,
      p_scheduled_date: testDate,
      p_scheduled_start_time: '09:00',
      p_duration_minutes: 30,
      p_reason: 'Urgent initial booking before schedule entry',
      p_override_unconfigured_schedule: true,
      p_override_reason: 'Branch Manager authorized initial schedule setup exception',
    });
    assert.ifError(validOverrideApt.error);

    // Override must NEVER bypass patient double-booking protection
    const overrideOverlapFail = await mgrAAClient.rpc('create_appointment', {
      p_branch_id: branchAA.id,
      p_patient_id: ovPatId,
      p_department_id: aaDental.id,
      p_scheduled_date: testDate,
      p_scheduled_start_time: '09:15',
      p_duration_minutes: 30,
      p_reason: 'Double booking with override must fail',
      p_override_unconfigured_schedule: true,
      p_override_reason: 'Attempting conflict bypass',
    });
    assert.ok(overrideOverlapFail.error);
    assert.match(overrideOverlapFail.error.message, /overlapping/i);

    const ovAuditRes = await adminClient
      .from('audit_events')
      .select('action')
      .eq('entity_id', validOverrideApt.data.id)
      .eq('action', 'appointment.unconfigured_schedule_overridden');
    assert.ifError(ovAuditRes.error);
    assert.equal(ovAuditRes.data.length, 1);

    // Cancel temporary override booking before normal schedule tests
    assert.ifError(
      (
        await mgrAAClient.rpc('update_appointment_status', {
          p_appointment_id: validOverrideApt.data.id,
          p_new_status: 'cancelled',
          p_reason: 'Completed unconfigured-override verification',
        })
      ).error,
    );

    // ------------------------------------------------------------------------
    // 3. Configure Multi-Session Hours, Breaks, Closed Days, Clinician Buffer & Room Mode
    // ------------------------------------------------------------------------
    assert.ifError(
      (
        await mgrAAClient.rpc('upsert_branch_schedule_settings', {
          p_branch_id: branchAA.id,
          p_require_explicit_schedule: true,
          p_default_slot_interval_minutes: 30,
        })
      ).error,
    );

    // AA Open 08:00-12:00 and 13:00-17:00 on testDow; Closed on closedDow!
    assert.ifError(
      (
        await mgrAAClient.rpc('set_branch_working_hours', {
          p_branch_id: branchAA.id,
          p_periods: [
            {
              dayOfWeek: testDow,
              periodType: 'working',
              isClosedDay: false,
              startTime: '08:00',
              endTime: '12:00',
              effectiveFrom: branchToday,
              effectiveTo: null,
            },
            {
              dayOfWeek: testDow,
              periodType: 'working',
              isClosedDay: false,
              startTime: '13:00',
              endTime: '17:00',
              effectiveFrom: branchToday,
              effectiveTo: null,
            },
            {
              dayOfWeek: closedDow,
              periodType: 'working',
              isClosedDay: true,
              startTime: null,
              endTime: null,
              effectiveFrom: branchToday,
              effectiveTo: null,
            },
          ],
        })
      ).error,
    );

    // AA Dental hours 08:30-16:30 + break 11:30-12:00, room_reservation_mode='required', buffer=15
    assert.ifError(
      (
        await mgrAAClient.rpc('upsert_department_schedule_settings', {
          p_department_id: aaDental.id,
          p_room_reservation_mode: 'required',
          p_require_explicit_schedule: true,
          p_slot_interval_minutes: 30,
          p_default_duration_minutes: 30,
          p_buffer_minutes: 15,
        })
      ).error,
    );
    assert.ifError(
      (
        await mgrAAClient.rpc('set_department_working_hours', {
          p_branch_id: branchAA.id,
          p_department_id: aaDental.id,
          p_periods: [
            {
              dayOfWeek: testDow,
              periodType: 'working',
              isClosedDay: false,
              startTime: '08:30',
              endTime: '16:30',
              effectiveFrom: branchToday,
              effectiveTo: null,
            },
            {
              dayOfWeek: testDow,
              periodType: 'break',
              isClosedDay: false,
              startTime: '11:30',
              endTime: '12:00',
              effectiveFrom: branchToday,
              effectiveTo: null,
            },
          ],
        })
      ).error,
    );

    // Configure multiDentistEmp at AA (09:00-16:00, break 12:00-13:00, buffer 15m)
    assert.ifError(
      (
        await mgrAAClient.rpc('set_employee_working_hours', {
          p_employee_id: multiDentistEmp.id,
          p_branch_id: branchAA.id,
          p_periods: [
            {
              dayOfWeek: testDow,
              periodType: 'working',
              isClosedDay: false,
              startTime: '09:00',
              endTime: '16:30',
              shiftLabel: 'Clinician Duty',
              effectiveFrom: branchToday,
              effectiveTo: null,
            },
          ],
        })
      ).error,
    );
    assert.ifError(
      (
        await mgrAAClient.rpc('upsert_clinician_availability_profile', {
          p_employee_id: multiDentistEmp.id,
          p_branch_id: branchAA.id,
          p_department_id: aaDental.id,
          p_accepts_appointments: true,
          p_require_explicit_schedule: true,
          p_slot_interval_minutes: 30,
          p_default_duration_minutes: 30,
          p_buffer_minutes: 15,
          p_periods: [
            {
              dayOfWeek: testDow,
              periodType: 'working',
              isClosedDay: false,
              startTime: '09:00',
              endTime: '16:00',
              effectiveFrom: branchToday,
              effectiveTo: null,
            },
          ],
        })
      ).error,
    );

    // Configure aaDentalRoom1 schedule 08:30-16:30
    assert.ifError(
      (
        await mgrAAClient.rpc('upsert_room_schedule_settings', {
          p_room_id: aaDentalRoom1.id,
          p_is_available: true,
          p_is_reservable: true,
          p_require_explicit_schedule: true,
          p_periods: [
            {
              dayOfWeek: testDow,
              periodType: 'working',
              isClosedDay: false,
              startTime: '08:30',
              endTime: '16:30',
              effectiveFrom: branchToday,
              effectiveTo: null,
            },
          ],
        })
      ).error,
    );

    // Verify rejected slots: closed day, outside branch hours, break window
    const closedDayBook = await recAAClient.rpc('create_appointment', {
      p_branch_id: branchAA.id,
      p_patient_id: pat1Id,
      p_department_id: aaDental.id,
      p_scheduled_date: closedDate,
      p_scheduled_start_time: '09:30',
      p_duration_minutes: 30,
      p_provider_employee_id: multiDentistEmp.id,
      p_reason: 'Should fail on closed weekday',
    });
    assert.ok(closedDayBook.error);

    const breakBook = await recAAClient.rpc('create_appointment', {
      p_branch_id: branchAA.id,
      p_patient_id: pat1Id,
      p_department_id: aaDental.id,
      p_scheduled_date: testDate,
      p_scheduled_start_time: '11:30',
      p_duration_minutes: 30,
      p_provider_employee_id: multiDentistEmp.id,
      p_reason: 'Should fail on department break',
    });
    assert.ok(breakBook.error);

    const earlyClinicianBook = await recAAClient.rpc('create_appointment', {
      p_branch_id: branchAA.id,
      p_patient_id: pat1Id,
      p_department_id: aaDental.id,
      p_scheduled_date: testDate,
      p_scheduled_start_time: '08:30',
      p_duration_minutes: 30,
      p_provider_employee_id: multiDentistEmp.id,
      p_reason: 'Before clinician availability window',
    });
    assert.ok(earlyClinicianBook.error);

    // Verify slot finder shows 09:00 open and 11:30 blocked
    const slotsRes = await recAAClient.rpc('get_available_appointment_slots', {
      p_branch_id: branchAA.id,
      p_department_id: aaDental.id,
      p_date: testDate,
      p_duration_minutes: 30,
      p_provider_employee_id: multiDentistEmp.id,
      p_patient_id: pat1Id,
    });
    assert.ifError(slotsRes.error);
    const slot0900 = slotsRes.data.find((s) => s.slot_start_time.startsWith('09:00'));
    const slot1130 = slotsRes.data.find((s) => s.slot_start_time.startsWith('11:30'));
    assert.equal(slot0900?.is_available, true);
    assert.equal(slot1130?.is_available, false);

    // ------------------------------------------------------------------------
    // 4. Exceptions: Special Hours, Maintenance, Leave Approval & Masked Privacy
    // ------------------------------------------------------------------------
    // Approved special_hours on closedDate allows Saturday special shift (room/dept open too for that check on DD or branch)
    const specExc = await mgrAAClient.rpc('create_schedule_exception', {
      p_branch_id: branchAA.id,
      p_scope_type: 'branch',
      p_exception_type: 'special_hours',
      p_start_date: closedDate,
      p_end_date: closedDate,
      p_is_full_day: false,
      p_start_time: '09:00',
      p_end_time: '12:00',
      p_title: 'Special Saturday Clinic Hours',
      p_auto_approve: true,
    });
    assert.ifError(specExc.error);
    assert.equal(specExc.data.approval_status, 'approved');

    // Pending leave with sensitive private_reason -> approving blocks both AA & DD AND stays masked from Receptionist AA!
    const leaveExc = await mgrAAClient.rpc('create_schedule_exception', {
      p_branch_id: branchAA.id,
      p_scope_type: 'employee',
      p_exception_type: 'employee_leave',
      p_employee_id: multiDentistEmp.id,
      p_start_date: testDate,
      p_end_date: testDate,
      p_is_full_day: false,
      p_start_time: '14:00',
      p_end_time: '15:00',
      p_title: 'Medical Outpatient Visit',
      p_public_label: 'Staff Unavailable',
      p_private_reason: 'Private dental surgery recovery note',
      p_auto_approve: false,
    });
    assert.ifError(leaveExc.error);
    assert.equal(leaveExc.data.approval_status, 'pending');

    // Pending leave does NOT block yet -> review approve -> blocks immediately!
    const approveLeave = await mgrAAClient.rpc('review_schedule_exception', {
      p_exception_id: leaveExc.data.id,
      p_decision: 'approved',
    });
    assert.ifError(approveLeave.error);

    const leaveBlockedAA = await recAAClient.rpc('create_appointment', {
      p_branch_id: branchAA.id,
      p_patient_id: pat1Id,
      p_department_id: aaDental.id,
      p_scheduled_date: testDate,
      p_scheduled_start_time: '14:00',
      p_duration_minutes: 30,
      p_provider_employee_id: multiDentistEmp.id,
      p_reason: 'Blocked by approved clinician leave',
    });
    assert.ok(leaveBlockedAA.error);
    assert.equal(
      leaveBlockedAA.error.message.includes('Private dental surgery recovery note'),
      false,
      'Confidential leave reason must never leak in booking error.',
    );

    const leaveBlockedDD = await recDDClient.rpc('create_appointment', {
      p_branch_id: branchDD.id,
      p_patient_id: pat2Id,
      p_department_id: ddDental.id,
      p_scheduled_date: testDate,
      p_scheduled_start_time: '14:00',
      p_duration_minutes: 30,
      p_provider_employee_id: multiDentistEmp.id,
      p_reason: 'Leave must block clinician at DD branch too',
    });
    assert.ok(leaveBlockedDD.error);

    // Receptionist calling list_schedule_exceptions sees MASKED title & NULL private_reason
    const recListExc = await recAAClient.rpc('list_schedule_exceptions', {
      p_branch_id: branchAA.id,
    });
    assert.ifError(recListExc.error);
    const seenLeaveByRec = recListExc.data.find((e) => e.id === leaveExc.data.id);
    assert.ok(seenLeaveByRec);
    assert.equal(seenLeaveByRec.private_reason, null);
    assert.equal(seenLeaveByRec.title, 'Staff Unavailable');

    // Direct column privilege test: Receptionist selecting private_reason from table FAILS
    const directLeakAttempt = await recAAClient
      .from('schedule_exceptions')
      .select('id, private_reason');
    assert.ok(
      directLeakAttempt.error,
      'Direct SELECT on schedule_exceptions.private_reason must be denied by column grants.',
    );

    // Room maintenance exception blocks aaDentalRoom1 (and since required mode has 1 room, blocks dept booking)
    const maintExc = await mgrAAClient.rpc('create_schedule_exception', {
      p_branch_id: branchAA.id,
      p_scope_type: 'room',
      p_exception_type: 'room_maintenance',
      p_department_id: aaDental.id,
      p_room_id: aaDentalRoom1.id,
      p_start_date: testDate,
      p_end_date: testDate,
      p_is_full_day: false,
      p_start_time: '15:00',
      p_end_time: '16:00',
      p_title: 'Autoclave Servicing',
      p_auto_approve: true,
    });
    assert.ifError(maintExc.error);

    const maintBlocked = await recAAClient.rpc('create_appointment', {
      p_branch_id: branchAA.id,
      p_patient_id: pat1Id,
      p_department_id: aaDental.id,
      p_scheduled_date: testDate,
      p_scheduled_start_time: '15:00',
      p_duration_minutes: 30,
      p_provider_employee_id: multiDentistEmp.id,
      p_room_id: aaDentalRoom1.id,
      p_reason: 'Blocked by room maintenance',
    });
    assert.ok(maintBlocked.error);

    // ------------------------------------------------------------------------
    // 5. Cross-Branch Patient & Clinician Conflicts, Buffer, Concurrent Race, Reschedule & Cancel
    // ------------------------------------------------------------------------
    // Book Pat1 with multiDentistEmp at AA 09:00-09:30 (+15m buffer = 09:45 effective_end_at)
    const aptAA1 = await recAAClient.rpc('create_appointment', {
      p_branch_id: branchAA.id,
      p_patient_id: pat1Id,
      p_department_id: aaDental.id,
      p_scheduled_date: testDate,
      p_scheduled_start_time: '09:00',
      p_duration_minutes: 30,
      p_provider_employee_id: multiDentistEmp.id,
      p_reason: 'Morning crown prep AA',
    });
    assert.ifError(aptAA1.error);
    assert.equal(aptAA1.data.room_id, aaDentalRoom1.id);

    // Buffer check: 09:30-10:00 hits 15m buffer -> rejected!
    const bufferHit = await recAAClient.rpc('create_appointment', {
      p_branch_id: branchAA.id,
      p_patient_id: pat2Id,
      p_department_id: aaDental.id,
      p_scheduled_date: testDate,
      p_scheduled_start_time: '09:30',
      p_duration_minutes: 30,
      p_provider_employee_id: multiDentistEmp.id,
      p_reason: 'Should fail within 15m turnaround buffer',
    });
    assert.ok(bufferHit.error);

    // Sequential check AFTER buffer: 09:45-10:15 SUCCEEDS!
    const validAfterBuffer = await recAAClient.rpc('create_appointment', {
      p_branch_id: branchAA.id,
      p_patient_id: pat2Id,
      p_department_id: aaDental.id,
      p_scheduled_date: testDate,
      p_scheduled_start_time: '09:45',
      p_duration_minutes: 30,
      p_provider_employee_id: multiDentistEmp.id,
      p_reason: 'Valid post-buffer sequential patient',
    });
    assert.ifError(validAfterBuffer.error);

    // Configure DD branch & dental hours for cross-branch conflict tests under strict mode
    assert.ifError(
      (
        await mgrDDClient.rpc('set_branch_working_hours', {
          p_branch_id: branchDD.id,
          p_periods: [
            {
              dayOfWeek: testDow,
              periodType: 'working',
              isClosedDay: false,
              startTime: '08:00',
              endTime: '18:00',
              effectiveFrom: branchToday,
              effectiveTo: null,
            },
          ],
        })
      ).error,
    );
    assert.ifError(
      (
        await mgrDDClient.rpc('set_department_working_hours', {
          p_branch_id: branchDD.id,
          p_department_id: ddDental.id,
          p_periods: [
            {
              dayOfWeek: testDow,
              periodType: 'working',
              isClosedDay: false,
              startTime: '08:00',
              endTime: '18:00',
              effectiveFrom: branchToday,
              effectiveTo: null,
            },
          ],
        })
      ).error,
    );
    assert.ifError(
      (
        await mgrDDClient.rpc('upsert_clinician_availability_profile', {
          p_employee_id: multiDentistEmp.id,
          p_branch_id: branchDD.id,
          p_department_id: ddDental.id,
          p_accepts_appointments: true,
          p_require_explicit_schedule: true,
          p_slot_interval_minutes: 30,
          p_default_duration_minutes: 30,
          p_buffer_minutes: 0,
          p_periods: [
            {
              dayOfWeek: testDow,
              periodType: 'working',
              isClosedDay: false,
              startTime: '08:00',
              endTime: '18:00',
              effectiveFrom: branchToday,
              effectiveTo: null,
            },
          ],
        })
      ).error,
    );

    // Cross-branch PATIENT overlap: Pat1 already booked 09:00-09:30 at AA -> DD booking at 09:15 MUST FAIL
    const crossBranchPatient = await recDDClient.rpc('create_appointment', {
      p_branch_id: branchDD.id,
      p_patient_id: pat1Id,
      p_department_id: ddDental.id,
      p_scheduled_date: testDate,
      p_scheduled_start_time: '09:15',
      p_duration_minutes: 30,
      p_provider_employee_id: null,
      p_reason: 'Same patient simultaneous booking at DD',
    });
    assert.ok(crossBranchPatient.error);
    assert.match(crossBranchPatient.error.message, /another clinic branch/i);

    // Cross-branch CLINICIAN overlap: multiDentistEmp booked at AA 09:00-09:30 -> DD booking with multiDentistEmp for Pat2? Use 09:15 Pat2 at DD -> MUST FAIL
    const crossBranchClinician = await recDDClient.rpc('create_appointment', {
      p_branch_id: branchDD.id,
      p_patient_id: pat2Id,
      p_department_id: ddDental.id,
      p_scheduled_date: testDate,
      p_scheduled_start_time: '09:15',
      p_duration_minutes: 30,
      p_provider_employee_id: multiDentistEmp.id,
      p_reason: 'Same clinician simultaneous booking at DD',
    });
    assert.ok(crossBranchClinician.error);
    assert.match(crossBranchClinician.error.message, /another clinic branch/i);

    // Concurrent race across branches for Pat1 at 10:30: AA and DD race simultaneously -> ONLY 1 wins!
    const [raceAA, raceDD] = await Promise.all([
      recAAClient.rpc('create_appointment', {
        p_branch_id: branchAA.id,
        p_patient_id: pat1Id,
        p_department_id: aaDental.id,
        p_scheduled_date: testDate,
        p_scheduled_start_time: '10:30',
        p_duration_minutes: 30,
        p_provider_employee_id: multiDentistEmp.id,
        p_reason: 'Concurrent race AA',
      }),
      recDDClient.rpc('create_appointment', {
        p_branch_id: branchDD.id,
        p_patient_id: pat1Id,
        p_department_id: ddDental.id,
        p_scheduled_date: testDate,
        p_scheduled_start_time: '10:30',
        p_duration_minutes: 30,
        p_provider_employee_id: null,
        p_reason: 'Concurrent race DD',
      }),
    ]);
    const raceWins = [!raceAA.error, !raceDD.error].filter(Boolean).length;
    assert.equal(raceWins, 1, 'Cross-branch concurrent booking race must allow only 1 win.');

    // Reschedule aptAA1 from 09:00 to 13:00 -> releases 09:00 cleanly so another patient can book 09:00!
    assert.ifError(
      (
        await recAAClient.rpc('reschedule_appointment', {
          p_appointment_id: aptAA1.data.id,
          p_new_date: testDate,
          p_new_start_time: '13:00',
          p_duration_minutes: 30,
          p_reason: 'Moved to afternoon slot',
        })
      ).error,
    );

    const freedSlotBook = await recAAClient.rpc('create_appointment', {
      p_branch_id: branchAA.id,
      p_patient_id: pat2Id,
      p_department_id: aaDental.id,
      p_scheduled_date: testDate,
      p_scheduled_start_time: '09:00',
      p_duration_minutes: 30,
      p_provider_employee_id: multiDentistEmp.id,
      p_reason: 'Using slot freed by reschedule',
    });
    assert.ifError(freedSlotBook.error);

    // Cancel aptAA1 -> verify 13:00 slot becomes immediately free and reservations marked 'released'!
    assert.ifError(
      (
        await recAAClient.rpc('update_appointment_status', {
          p_appointment_id: aptAA1.data.id,
          p_new_status: 'cancelled',
          p_reason: 'Patient deferred afternoon slot',
        })
      ).error,
    );

    const releasedCheck = await adminClient
      .from('appointment_resource_reservations')
      .select('reservation_status')
      .eq('appointment_id', aptAA1.data.id);
    assert.ifError(releasedCheck.error);
    assert.ok(
      releasedCheck.data.every((r) => r.reservation_status === 'released'),
      'Cancelled appointment must release all active reservations.',
    );

    // ------------------------------------------------------------------------
    // 6. Branch IANA Timezone Check (Non-Ethiopia Branch) + Auditor Read-Only + Audit Trail
    // ------------------------------------------------------------------------
    const tzBranch = await centralClient.rpc('create_branch', {
      p_organization_id: orgRes.data.id,
      p_code: `NY${suffix.slice(0, 2).toUpperCase()}`,
      p_name: `Timezone Test Branch ${suffix}`,
      p_timezone: 'America/New_York',
    });
    assert.ifError(tzBranch.error);
    createdBranchIds.push(tzBranch.data.id);

    const tzDept = await centralClient.rpc('create_department', {
      p_branch_id: tzBranch.data.id,
      p_code: 'DENTTZ',
      p_name: 'TZ Dental',
      p_department_type: 'dental',
    });
    assert.ifError(tzDept.error);

    assert.ifError(
      (
        await centralClient.rpc('set_branch_working_hours', {
          p_branch_id: tzBranch.data.id,
          p_periods: [
            {
              dayOfWeek: dayOfWeekOfIso('2026-12-15'),
              periodType: 'working',
              isClosedDay: false,
              startTime: '08:00',
              endTime: '17:00',
              effectiveFrom: '2026-12-01',
              effectiveTo: null,
            },
          ],
        })
      ).error,
    );
    assert.ifError(
      (
        await centralClient.rpc('set_department_working_hours', {
          p_branch_id: tzBranch.data.id,
          p_department_id: tzDept.data.id,
          p_periods: [
            {
              dayOfWeek: dayOfWeekOfIso('2026-12-15'),
              periodType: 'working',
              isClosedDay: false,
              startTime: '08:00',
              endTime: '17:00',
              effectiveFrom: '2026-12-01',
              effectiveTo: null,
            },
          ],
        })
      ).error,
    );

    const evalNy = await centralClient.rpc('evaluate_booking_constraints', {
      p_branch_id: tzBranch.data.id,
      p_department_id: tzDept.data.id,
      p_date: '2026-12-15',
      p_start_time: '09:00',
      p_duration_minutes: 30,
    });
    assert.ifError(evalNy.error);
    assert.equal(evalNy.data[0].branch_timezone, 'America/New_York');
    // Verify 09:00 America/New_York in winter maps to 14:00:00+00 (EST = UTC-5) cleanly!
    const nyUtcHour = new Date(evalNy.data[0].start_at).getUTCHours();
    assert.equal(nyUtcHour, 14);

    // Auditor read-only check across branches
    const audReadWh = await auditorClient
      .from('branch_working_hours')
      .select('id')
      .eq('branch_id', branchAA.id);
    assert.ifError(audReadWh.error);
    assert.ok(audReadWh.data.length >= 1);

    const audWriteFail = await auditorClient.rpc('set_branch_working_hours', {
      p_branch_id: branchAA.id,
      p_periods: [],
    });
    assert.ok(audWriteFail.error, 'Auditor must stay strictly read-only.');

    const auditActions = await centralClient
      .from('audit_events')
      .select('action')
      .in('action', [
        'schedule.branch_settings_updated',
        'schedule.branch_hours_updated',
        'schedule.department_settings_updated',
        'schedule.department_hours_updated',
        'schedule.employee_hours_updated',
        'schedule.clinician_availability_updated',
        'schedule.room_updated',
        'schedule.exception_created',
        'schedule.exception_approved',
        'appointment.created',
        'appointment.rescheduled',
        'appointment.cancelled',
      ]);
    assert.ifError(auditActions.error);
    const logged = new Set(auditActions.data.map((a) => a.action));
    for (const act of [
      'schedule.branch_settings_updated',
      'schedule.branch_hours_updated',
      'schedule.department_settings_updated',
      'schedule.department_hours_updated',
      'schedule.employee_hours_updated',
      'schedule.clinician_availability_updated',
      'schedule.room_updated',
      'schedule.exception_created',
      'schedule.exception_approved',
      'appointment.created',
      'appointment.rescheduled',
      'appointment.cancelled',
    ]) {
      assert.ok(logged.has(act), `Missing audit event '${act}'`);
    }

    console.log(
      'ALL Step 8 Department Config, Schedules, Exceptions & Cross-Branch Resource DB/RLS tests passed.',
    );
  } finally {
    // Restore seeded AA branch/dept/room settings cleanly so local workspace stays in neutral default state!
    if (branchAA) {
      await adminClient
        .from('branches')
        .update({ require_explicit_schedule: false, default_slot_interval_minutes: 30 })
        .eq('id', branchAA.id);
      await adminClient.from('branch_working_hours').delete().eq('branch_id', branchAA.id);
      await adminClient
        .from('departments')
        .update({
          require_explicit_schedule: false,
          room_reservation_mode: 'optional',
          default_slot_interval_minutes: 30,
          default_appointment_duration_minutes: 30,
          buffer_minutes: 0,
        })
        .eq('branch_id', branchAA.id);
      await adminClient.from('department_working_hours').delete().eq('branch_id', branchAA.id);
      await adminClient
        .from('rooms')
        .update({ require_explicit_schedule: false, is_reservable: true, is_available: true })
        .eq('branch_id', branchAA.id);
      await adminClient.from('room_working_hours').delete().eq('branch_id', branchAA.id);
      await adminClient.from('schedule_exceptions').delete().eq('branch_id', branchAA.id);
    }
    if (createdPatientIds.length > 0) {
      await adminClient
        .from('appointments')
        .update({ visit_id: null })
        .in('patient_id', createdPatientIds);
      await adminClient
        .from('visits')
        .update({ appointment_id: null })
        .in('patient_id', createdPatientIds);
      await adminClient.from('queue_entries').delete().in('patient_id', createdPatientIds);
      await adminClient.from('visits').delete().in('patient_id', createdPatientIds);
      await adminClient.from('appointments').delete().in('patient_id', createdPatientIds);
      await adminClient
        .from('patient_branch_registrations')
        .delete()
        .in('patient_id', createdPatientIds);
      await adminClient.from('patient_contacts').delete().in('patient_id', createdPatientIds);
      await adminClient.from('patients').delete().in('id', createdPatientIds);
    }
    for (const rId of createdRoomIds) {
      await adminClient.from('rooms').delete().eq('id', rId);
    }
    for (const bId of createdBranchIds) {
      await adminClient.from('departments').delete().eq('branch_id', bId);
      await adminClient.from('branches').delete().eq('id', bId);
    }
    for (const uid of createdUserIds) {
      await adminClient.from('employees').delete().eq('user_id', uid);
      await adminClient.auth.admin.deleteUser(uid);
    }
  }
}

main().catch((error) => {
  console.error('Step 8 Scheduling & Availability DB/RLS test failed:', error);
  process.exit(1);
});
