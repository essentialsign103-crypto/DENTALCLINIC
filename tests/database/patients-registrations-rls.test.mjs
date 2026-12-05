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
  const password = `PatTest!${crypto.randomBytes(6).toString('hex')}9aA#`;

  const adminEmail = `test.pat.admin.${suffix}@dsd-clinic.local`;
  const recAAEmail = `test.pat.rec.aa.${suffix}@dsd-clinic.local`;
  const recDDEmail = `test.pat.rec.dd.${suffix}@dsd-clinic.local`;
  const dentistAAEmail = `test.pat.den.aa.${suffix}@dsd-clinic.local`;
  const auditorEmail = `test.pat.aud.${suffix}@dsd-clinic.local`;

  const adminClient = createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const anonClient = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const createdUserIds = [];
  const createdPatientIds = [];
  const createdRequestIds = [];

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
    // 1. Setup Staff Actors (Central Admin, Receptionist AA, Receptionist DD, Dentist AA, Auditor)
    // ------------------------------------------------------------------------
    const branchesRes = await adminClient
      .from('branches')
      .select('id, code, name')
      .in('code', ['AA', 'DD', 'HR']);
    assert.ifError(branchesRes.error);
    const branchByCode = new Map(branchesRes.data.map((b) => [b.code, b]));
    const branchAA = branchByCode.get('AA');
    const branchDD = branchByCode.get('DD');
    const branchHR = branchByCode.get('HR');
    assert.ok(branchAA && branchDD && branchHR);

    const rolesRes = await adminClient.from('roles').select('id, code');
    assert.ifError(rolesRes.error);
    const roleByCode = new Map(rolesRes.data.map((r) => [r.code, r]));

    const adminUserId = await createAuthUser(adminEmail, 'Central Admin Test');
    runPsql(
      `SELECT public.recover_central_super_admin('${adminUserId}'::uuid, 'EMP-PATADM-${suffix.toUpperCase()}');`,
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
    const dentistAAUserId = await createAuthUser(
      dentistAAEmail,
      'Dentist AA NoPatientPerm',
    );
    const auditorUserId = await createAuthUser(auditorEmail, 'Auditor Test');

    const provRecAA = await centralClient.rpc('provision_employee_profile', {
      p_user_id: recAAUserId,
      p_employee_code: `EMP-RAA-${suffix.toUpperCase()}`,
      p_full_name: 'Receptionist AA',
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
      p_employee_code: `EMP-RDD-${suffix.toUpperCase()}`,
      p_full_name: 'Receptionist DD',
      p_primary_branch_id: branchDD.id,
      p_branch_ids: [branchDD.id],
      p_role_assignments: [
        { role_id: roleByCode.get('RECEPTIONIST').id, branch_id: branchDD.id },
      ],
    });
    assert.ifError(provRecDD.error);

    const provDentist = await centralClient.rpc('provision_employee_profile', {
      p_user_id: dentistAAUserId,
      p_employee_code: `EMP-DEN-${suffix.toUpperCase()}`,
      p_full_name: 'Dentist AA',
      p_primary_branch_id: branchAA.id,
      p_branch_ids: [branchAA.id],
      p_role_assignments: [
        { role_id: roleByCode.get('DENTIST').id, branch_id: branchAA.id },
      ],
    });
    assert.ifError(provDentist.error);

    const provAuditor = await centralClient.rpc('provision_employee_profile', {
      p_user_id: auditorUserId,
      p_employee_code: `EMP-AUD-${suffix.toUpperCase()}`,
      p_full_name: 'Auditor Global',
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
    const auditorClient = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    await recAAClient.auth.signInWithPassword({ email: recAAEmail, password });
    await recDDClient.auth.signInWithPassword({ email: recDDEmail, password });
    await dentistClient.auth.signInWithPassword({
      email: dentistAAEmail,
      password,
    });
    await auditorClient.auth.signInWithPassword({
      email: auditorEmail,
      password,
    });

    // ------------------------------------------------------------------------
    // 2. Anonymous Public Branch List, Self-Registration RPC + Edge Function, Zero Table Leakage
    // ------------------------------------------------------------------------
    const publicBranches = await anonClient.rpc('list_public_active_branches');
    assert.ifError(publicBranches.error);
    assert.ok(publicBranches.data.length >= 3);
    assert.equal(publicBranches.data[0].phone, undefined);

    const anonPatientsRead = await anonClient.from('patients').select('id');
    assert.ok(
      anonPatientsRead.error,
      'Anonymous users must never be allowed to query patients table directly.',
    );
    const anonReqsRead = await anonClient
      .from('registration_requests')
      .select('id');
    assert.ok(
      anonReqsRead.error,
      'Anonymous users must never be allowed to query registration_requests table directly.',
    );

    // Public online submission via Edge Function (tests HTTP 201, idempotency replay 200, status 200, wrong secret 404)
    const edgeUrl = `${url}/functions/v1/public-registration`;
    const publicPhoneAA = `0900${suffix.slice(0, 6).replace(/[^0-9]/g, '7')}`.padEnd(10, '5');
    const idemKeyAA = `idem_edge_${suffix}`;

    const submitEdgeRes = await fetch(edgeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: anonKey },
      body: JSON.stringify({
        action: 'submit',
        branchId: branchAA.id,
        firstName: 'Selamawit',
        middleName: 'Tesfaye',
        lastName: `Test_${suffix}`,
        dateOfBirth: '1995-03-18',
        sex: 'female',
        phone: publicPhoneAA,
        city: 'Addis Ababa',
        idempotencyKey: idemKeyAA,
      }),
    });
    const submitEdgeText = await submitEdgeRes.text();
    let submitEdgeJson = {};
    try {
      submitEdgeJson = JSON.parse(submitEdgeText);
    } catch {
      throw new Error(
        `Expected JSON from public-registration (${submitEdgeRes.status}): ${submitEdgeText}`,
      );
    }
    assert.equal(
      submitEdgeRes.status,
      201,
      `Expected 201 from public-registration Edge Function, got ${submitEdgeRes.status}: ${JSON.stringify(submitEdgeJson)}`,
    );
    const aaSubmission = submitEdgeJson.submission;
    assert.match(aaSubmission.referenceNumber, /^REG-[0-9]{8}-[0-9]{5,}-AA$/);
    assert.ok(aaSubmission.lookupCode && aaSubmission.lookupCode.length === 10);
    assert.equal(aaSubmission.requestStatus, 'submitted');
    createdRequestIds.push(aaSubmission.requestId);

    // Idempotent retry must NOT mint a second request or reference number
    const replayEdgeRes = await fetch(edgeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: anonKey },
      body: JSON.stringify({
        action: 'submit',
        branchId: branchAA.id,
        firstName: 'Selamawit',
        lastName: `Test_${suffix}`,
        phone: publicPhoneAA,
        idempotencyKey: idemKeyAA,
      }),
    });
    assert.equal(replayEdgeRes.status, 200);
    const replayJson = await replayEdgeRes.json();
    assert.equal(replayJson.submission.idempotentReplay, true);
    assert.equal(
      replayJson.submission.referenceNumber,
      aaSubmission.referenceNumber,
    );

    // Verify public status lookup returns non-PII status with valid code and rejects wrong code
    const statusOkRes = await fetch(edgeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: anonKey },
      body: JSON.stringify({
        action: 'status',
        referenceNumber: aaSubmission.referenceNumber,
        lookupCode: aaSubmission.lookupCode,
      }),
    });
    assert.equal(statusOkRes.status, 200);
    const statusOkJson = await statusOkRes.json();
    assert.equal(statusOkJson.statusResult.branchCode, 'AA');
    assert.equal(statusOkJson.statusResult.requestStatus, 'submitted');
    assert.equal(statusOkJson.statusResult.phone, undefined);
    assert.equal(statusOkJson.statusResult.fullName, undefined);

    const statusBadRes = await fetch(edgeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: anonKey },
      body: JSON.stringify({
        action: 'status',
        referenceNumber: aaSubmission.referenceNumber,
        lookupCode: 'WRONG99999',
      }),
    });
    assert.equal(statusBadRes.status, 404);

    // Verify online submission did NOT auto-create a patient or visit
    const autoCheck = await adminClient
      .from('registration_requests')
      .select('linked_patient_id, linked_branch_registration_id')
      .eq('id', aaSubmission.requestId)
      .single();
    assert.equal(autoCheck.data.linked_patient_id, null);
    assert.equal(autoCheck.data.linked_branch_registration_id, null);

    // ------------------------------------------------------------------------
    // 3. Branch-Specific Reception Isolation & Least-Privilege Role Denial
    // ------------------------------------------------------------------------
    const ddQueueRead = await recDDClient
      .from('registration_requests')
      .select('id')
      .eq('id', aaSubmission.requestId);
    assert.ifError(ddQueueRead.error);
    assert.equal(
      ddQueueRead.data.length,
      0,
      'DD receptionist must NOT see AA registration requests.',
    );

    const aaQueueRead = await recAAClient
      .from('registration_requests')
      .select('id, reference_number')
      .eq('id', aaSubmission.requestId);
    assert.ifError(aaQueueRead.error);
    assert.equal(aaQueueRead.data.length, 1);

    // Dentist without patients.view / patients.search gets 0 rows and Forbidden on search
    const dentistPatRead = await dentistClient.from('patients').select('id');
    assert.ifError(dentistPatRead.error);
    assert.equal(
      dentistPatRead.data.length,
      0,
      'Role without patients.view must read 0 patients.',
    );
    const dentistSearch = await dentistClient.rpc('search_patient_candidates', {
      p_branch_id: branchAA.id,
      p_search_term: 'Selamawit',
    });
    assert.ok(dentistSearch.error, 'Role without patients.search must be blocked.');

    // Direct write from authenticated receptionist must be blocked (must use audited RPCs)
    const directPatientInsert = await recAAClient.from('patients').insert({
      patient_seq_number: 999999,
      patient_number: 'DSD-P-0999999',
      first_name: 'Bypass',
      last_name: 'Attempt',
      full_name: 'Bypass Attempt',
      normalized_full_name: 'bypass attempt',
      phone: '+251900000001',
      normalized_phone: '251900000001',
    });
    assert.ok(
      directPatientInsert.error,
      'Direct INSERT into patients must be denied.',
    );

    // Cross-branch approval attempt by DD receptionist on AA request must fail
    const ddApproveAA = await recDDClient.rpc('approve_registration_request', {
      p_request_id: aaSubmission.requestId,
      p_resolution_mode: 'create_new_patient',
    });
    assert.ok(
      ddApproveAA.error,
      'DD receptionist must NOT approve an AA registration request.',
    );

    // ------------------------------------------------------------------------
    // 4. Intermediate Statuses, Transactional Approval, Double-Approval Guard & Profile Update
    // ------------------------------------------------------------------------
    const markReviewRes = await recAAClient.rpc(
      'update_registration_request_status',
      {
        p_request_id: aaSubmission.requestId,
        p_new_status: 'under_review',
        p_review_notes: 'Reviewing submitted phone and name.',
      },
    );
    assert.ifError(markReviewRes.error);
    assert.equal(markReviewRes.data.request_status, 'under_review');

    const aaApproveRes = await recAAClient.rpc('approve_registration_request', {
      p_request_id: aaSubmission.requestId,
      p_resolution_mode: 'create_new_patient',
    });
    assert.ifError(aaApproveRes.error);
    const approvedInfo = aaApproveRes.data;
    createdPatientIds.push(approvedInfo.patientId);

    assert.match(approvedInfo.patientNumber, /^DSD-P-[0-9]{7,}$/);
    const seqDigits = approvedInfo.patientNumber.replace('DSD-P-', '');
    assert.equal(
      approvedInfo.registrationNumber,
      `${seqDigits}-AA`,
      'Branch registration ID must mirror permanent patient sequence before branch code.',
    );
    assert.equal(approvedInfo.requestStatus, 'approved');

    // Double approval must fail
    const doubleApprove = await recAAClient.rpc('approve_registration_request', {
      p_request_id: aaSubmission.requestId,
      p_resolution_mode: 'create_new_patient',
    });
    assert.ok(doubleApprove.error, 'Approving an already approved request must fail.');

    // Public status reflects approved without exposing patient PII
    const statusAfterApprove = await anonClient.rpc(
      'get_public_registration_request_status',
      {
        p_reference_number: aaSubmission.referenceNumber,
        p_lookup_code: aaSubmission.lookupCode,
      },
    );
    assert.ifError(statusAfterApprove.error);
    assert.equal(statusAfterApprove.data.requestStatus, 'approved');

    // Update demographic detail cleanly
    const updatePatRes = await recAAClient.rpc('update_patient_details', {
      p_patient_id: approvedInfo.patientId,
      p_first_name: 'Selamawit',
      p_middle_name: 'Tesfaye',
      p_last_name: `Test_${suffix}`,
      p_date_of_birth: '1995-03-18',
      p_sex: 'female',
      p_phone: `+251${publicPhoneAA.slice(1)}`,
      p_city: 'Addis Ababa',
      p_subcity: 'Yeka',
    });
    assert.ifError(updatePatRes.error);
    assert.equal(updatePatRes.data.subcity, 'Yeka');

    // ------------------------------------------------------------------------
    // 5. Same Patient Across Branches (DD Online Request + Walk-In Link Without Duplication)
    // ------------------------------------------------------------------------
    // Same patient submits online registration for Dire Dawa with local 09 format
    const ddReqSubmit = await anonClient.rpc(
      'submit_online_registration_request',
      {
        p_branch_id: branchDD.id,
        p_first_name: 'Selamawit',
        p_middle_name: 'Tesfaye',
        p_last_name: `Test_${suffix}`,
        p_date_of_birth: '1995-03-18',
        p_sex: 'female',
        p_phone: `+251 ${publicPhoneAA.slice(1)}`,
        p_idempotency_key: `idem_dd_${suffix}`,
      },
    );
    assert.ifError(ddReqSubmit.error);
    createdRequestIds.push(ddReqSubmit.data.requestId);

    // DD Receptionist checks duplicates before approval -> detects existing global patient from AA!
    const dupCandidates = await recDDClient.rpc(
      'find_duplicate_candidates_for_request',
      { p_request_id: ddReqSubmit.data.requestId },
    );
    assert.ifError(dupCandidates.error);
    assert.ok(
      dupCandidates.data.some((c) => c.id === approvedInfo.patientId),
      'Duplicate check at DD must surface matching patient originally registered at AA.',
    );

    // Attempting to create a new global patient WITHOUT distinct confirmation must fail
    const blockedDuplicateCreate = await recDDClient.rpc(
      'approve_registration_request',
      {
        p_request_id: ddReqSubmit.data.requestId,
        p_resolution_mode: 'create_new_patient',
      },
    );
    assert.ok(
      blockedDuplicateCreate.error,
      'Must block creating duplicate global patient when strong/exact match exists without confirmation.',
    );

    // Linking existing patient creates 0000...-DD under the SAME DSD-P-* ID!
    const ddLinkApprove = await recDDClient.rpc(
      'approve_registration_request',
      {
        p_request_id: ddReqSubmit.data.requestId,
        p_resolution_mode: 'link_existing_patient',
        p_existing_patient_id: approvedInfo.patientId,
      },
    );
    assert.ifError(ddLinkApprove.error);
    assert.equal(ddLinkApprove.data.patientId, approvedInfo.patientId);
    assert.equal(ddLinkApprove.data.patientNumber, approvedInfo.patientNumber);
    assert.equal(ddLinkApprove.data.registrationNumber, `${seqDigits}-DD`);

    // ------------------------------------------------------------------------
    // 6. Rejected Online Request Behavior
    // ------------------------------------------------------------------------
    const rejectReqSubmit = await anonClient.rpc(
      'submit_online_registration_request',
      {
        p_branch_id: branchAA.id,
        p_first_name: 'Rejected',
        p_last_name: `Applicant_${suffix}`,
        p_phone: '0911887766',
        p_idempotency_key: `idem_rej_${suffix}`,
      },
    );
    assert.ifError(rejectReqSubmit.error);
    createdRequestIds.push(rejectReqSubmit.data.requestId);

    const rejectNoReason = await recAAClient.rpc(
      'update_registration_request_status',
      {
        p_request_id: rejectReqSubmit.data.requestId,
        p_new_status: 'rejected',
        p_rejection_reason: '',
      },
    );
    assert.ok(rejectNoReason.error, 'Rejecting without reason must fail.');

    const rejectOk = await recAAClient.rpc(
      'update_registration_request_status',
      {
        p_request_id: rejectReqSubmit.data.requestId,
        p_new_status: 'rejected',
        p_rejection_reason: 'Incomplete test identification details',
      },
    );
    assert.ifError(rejectOk.error);
    assert.equal(rejectOk.data.request_status, 'rejected');

    const approveRejected = await recAAClient.rpc(
      'approve_registration_request',
      {
        p_request_id: rejectReqSubmit.data.requestId,
        p_resolution_mode: 'create_new_patient',
      },
    );
    assert.ok(approveRejected.error, 'Rejected request cannot be approved.');

    // ------------------------------------------------------------------------
    // 7. Walk-In Registration, Minimal Visits, Search Normalization & Shared Family Phone
    // ------------------------------------------------------------------------
    const familyPhone = `+251922${suffix.slice(0, 6).replace(/[^0-9]/g, '3').padEnd(6, '8')}`;

    const walkInParent = await recAAClient.rpc('register_walkin_patient', {
      p_branch_id: branchAA.id,
      p_mode: 'create_new_patient',
      p_first_name: 'Dawit',
      p_last_name: `Family_${suffix}`,
      p_date_of_birth: '1980-01-15',
      p_sex: 'male',
      p_phone: familyPhone,
      p_create_initial_visit: true,
      p_visit_type: 'walk_in',
      p_visit_notes: 'Initial walk-in dental checkup',
    });
    assert.ifError(walkInParent.error);
    createdPatientIds.push(walkInParent.data.patientId);
    assert.match(walkInParent.data.patientNumber, /^DSD-P-[0-9]{7,}$/);
    assert.match(walkInParent.data.visitNumber, /^[0-9]{8}-[0-9]{5,}-AA$/);

    // Search by normalized local 09... phone, patient ID, and branch registration number
    const searchByLocalPhone = await recAAClient.rpc(
      'search_patient_candidates',
      {
        p_branch_id: branchAA.id,
        p_search_term: `0${familyPhone.slice(4)}`,
      },
    );
    assert.ifError(searchByLocalPhone.error);
    assert.ok(
      searchByLocalPhone.data.some((c) => c.id === walkInParent.data.patientId),
      'Normalized local phone search must match +251 record.',
    );

    const searchByRegNo = await recAAClient.rpc('search_patient_candidates', {
      p_branch_id: branchAA.id,
      p_search_term: walkInParent.data.registrationNumber,
    });
    assert.ifError(searchByRegNo.error);
    assert.equal(searchByRegNo.data[0].id, walkInParent.data.patientId);

    // Shared family phone: child with different first name & DOB MUST be surfaced as possible match, NOT merged, and allowed as distinct patient
    const sharedPhoneSearch = await recAAClient.rpc(
      'search_patient_candidates',
      {
        p_branch_id: branchAA.id,
        p_first_name: 'Lia',
        p_last_name: `OtherChild_${suffix}`,
        p_phone: familyPhone,
        p_date_of_birth: '2016-06-10',
      },
    );
    assert.ifError(sharedPhoneSearch.error);
    const parentCandidate = sharedPhoneSearch.data.find(
      (c) => c.id === walkInParent.data.patientId,
    );
    assert.ok(parentCandidate, 'Shared family phone match must be surfaced.');
    assert.equal(parentCandidate.match_strength, 'possible');
    assert.ok(
      parentCandidate.match_reasons.includes('shared_phone_possible'),
      'Shared phone must be clearly flagged.',
    );

    const walkInChild = await recAAClient.rpc('register_walkin_patient', {
      p_branch_id: branchAA.id,
      p_mode: 'create_new_patient',
      p_first_name: 'Lia',
      p_last_name: `OtherChild_${suffix}`,
      p_date_of_birth: '2016-06-10',
      p_sex: 'female',
      p_phone: familyPhone,
      p_confirm_distinct_despite_matches: true,
      p_duplicate_review_notes: 'Daughter sharing parent family mobile phone',
      p_create_initial_visit: false,
    });
    assert.ifError(walkInChild.error);
    createdPatientIds.push(walkInChild.data.patientId);
    assert.notEqual(walkInChild.data.patientId, walkInParent.data.patientId);
    assert.equal(walkInChild.data.visitId, null);

    // ------------------------------------------------------------------------
    // 8. Concurrent Generation Stress Test (Zero Duplicate IDs)
    // ------------------------------------------------------------------------
    const concurrentReqs = await Promise.all(
      [1, 2, 3, 4, 5].map((idx) =>
        anonClient.rpc('submit_online_registration_request', {
          p_branch_id: branchHR.id,
          p_first_name: `ConcurrentReq${idx}`,
          p_last_name: `Test_${suffix}`,
          p_phone: `+25194400${String(idx).padStart(4, '0')}`,
          p_idempotency_key: `idem_conc_${suffix}_${idx}`,
        }),
      ),
    );
    const concRefs = new Set();
    for (const r of concurrentReqs) {
      assert.ifError(r.error);
      createdRequestIds.push(r.data.requestId);
      concRefs.add(r.data.referenceNumber);
    }
    assert.equal(
      concRefs.size,
      5,
      'Concurrent online submissions must receive 5 distinct reference numbers.',
    );

    const concurrentWalkIns = await Promise.all(
      [1, 2, 3, 4].map((idx) =>
        recAAClient.rpc('register_walkin_patient', {
          p_branch_id: branchAA.id,
          p_mode: 'create_new_patient',
          p_first_name: `ConcPat${idx}`,
          p_last_name: `Test_${suffix}`,
          p_phone: `+251955${suffix.slice(0, 4).replace(/[^0-9]/g, '4')}${String(idx).padStart(2, '0')}`,
          p_create_initial_visit: true,
          p_visit_type: 'walk_in',
        }),
      ),
    );
    const concPatNums = new Set();
    const concRegNums = new Set();
    const concVisitNums = new Set();
    for (const w of concurrentWalkIns) {
      assert.ifError(w.error);
      createdPatientIds.push(w.data.patientId);
      concPatNums.add(w.data.patientNumber);
      concRegNums.add(w.data.registrationNumber);
      concVisitNums.add(w.data.visitNumber);
    }
    assert.equal(concPatNums.size, 4);
    assert.equal(concRegNums.size, 4);
    assert.equal(concVisitNums.size, 4);

    // ------------------------------------------------------------------------
    // 9. Disabled Employee Denial & Auditor + Central Admin Oversight & Audit Trail
    // ------------------------------------------------------------------------
    assert.ifError(
      (
        await centralClient.rpc('set_employee_active_status', {
          p_employee_id: recAAEmp.id,
          p_is_active: false,
          p_reason: 'Test Step 5 disabled access check',
        })
      ).error,
    );

    const disabledSearch = await recAAClient.rpc('search_patient_candidates', {
      p_branch_id: branchAA.id,
      p_search_term: 'Selamawit',
    });
    assert.ok(disabledSearch.error, 'Disabled receptionist must be denied search.');
    const disabledPatients = await recAAClient.from('patients').select('id');
    assert.equal(
      disabledPatients.data.length,
      0,
      'Disabled receptionist must see 0 patients.',
    );

    // Central Admin reads cross-branch patients
    const centralPatients = await centralClient
      .from('patients')
      .select('id')
      .in('id', createdPatientIds);
    assert.ifError(centralPatients.error);
    assert.equal(centralPatients.data.length, createdPatientIds.length);

    // Auditor reads audit events for patient actions & remains strictly read-only
    const auditCheck = await auditorClient
      .from('audit_events')
      .select('action')
      .in('action', [
        'registration_request.submitted',
        'registration_request.reviewed',
        'registration_request.approved',
        'registration_request.rejected',
        'patient.created',
        'patient.matched_existing',
        'patient_branch_registration.created',
        'patient.duplicate_decision_recorded',
        'patient.updated',
        'visit.created',
      ]);
    assert.ifError(auditCheck.error);
    const seenActions = new Set(auditCheck.data.map((a) => a.action));
    for (const expectedAction of [
      'registration_request.submitted',
      'registration_request.approved',
      'registration_request.rejected',
      'patient.created',
      'patient.matched_existing',
      'patient_branch_registration.created',
      'patient.duplicate_decision_recorded',
      'patient.updated',
      'visit.created',
    ]) {
      assert.ok(
        seenActions.has(expectedAction),
        `Missing expected audit action: ${expectedAction}`,
      );
    }

    const auditorWriteBlock = await auditorClient.rpc(
      'register_walkin_patient',
      {
        p_branch_id: branchAA.id,
        p_mode: 'create_new_patient',
        p_first_name: 'AuditorBlocked',
        p_last_name: 'Write',
        p_phone: '+251900000123',
      },
    );
    assert.ok(auditorWriteBlock.error, 'Auditor must remain strictly read-only.');

    console.log(
      'ALL Step 5 Patient Identity, Registration & RLS PostgreSQL + Edge checks passed.',
    );
  } finally {
    // Clean up only records created during this test run (preserving seeded data)
    if (createdRequestIds.length > 0) {
      await adminClient
        .from('visits')
        .delete()
        .in('registration_request_id', createdRequestIds);
      await adminClient
        .from('registration_requests')
        .delete()
        .in('id', createdRequestIds);
    }
    if (createdPatientIds.length > 0) {
      await adminClient
        .from('visits')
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
      await adminClient.from('employees').delete().eq('user_id', uid);
      await adminClient.auth.admin.deleteUser(uid);
    }
  }
}

main().catch((error) => {
  console.error('Step 5 patient & registration DB/RLS test failed:', error);
  process.exit(1);
});
