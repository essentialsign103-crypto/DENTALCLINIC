import { ServiceError } from '@/services/api/client';
import {
  requireSupabaseClient,
  type Database,
} from '@/services/supabase/client';
import type {
  ApproveRegistrationInput,
  ApproveRegistrationResult,
  MinimalVisit,
  OnlineRegistrationSubmissionResult,
  Patient,
  PatientBranchRegistration,
  PatientCandidateMatch,
  PatientContact,
  PublicBranchOption,
  PublicRequestStatusResult,
  RegistrationRequest,
  RegistrationRequestStatus,
  SearchCandidatesInput,
  SubmitOnlineRegistrationInput,
  UpdatePatientInput,
  WalkInRegistrationInput,
  WalkInRegistrationResult,
} from '@/types/patient';

type PatientRow = Database['public']['Tables']['patients']['Row'];
type ContactRow = Database['public']['Tables']['patient_contacts']['Row'];
type BranchRegRow =
  Database['public']['Tables']['patient_branch_registrations']['Row'];
type ReqRow = Database['public']['Tables']['registration_requests']['Row'];
type VisitRow = Database['public']['Tables']['visits']['Row'];
type CandidateRow =
  Database['public']['Functions']['search_patient_candidates']['Returns'][number];

export interface PatientService {
  listPublicActiveBranches(): Promise<PublicBranchOption[]>;
  submitOnlineRegistration(
    input: SubmitOnlineRegistrationInput,
  ): Promise<OnlineRegistrationSubmissionResult>;
  checkPublicRegistrationStatus(
    referenceNumber: string,
    lookupCode: string,
  ): Promise<PublicRequestStatusResult>;

  fetchPatients(): Promise<Patient[]>;
  fetchPatientById(patientId: string): Promise<Patient | null>;
  fetchPatientContacts(patientId: string): Promise<PatientContact[]>;
  fetchBranchRegistrationsByPatient(
    patientId: string,
  ): Promise<PatientBranchRegistration[]>;
  fetchBranchRegistrations(
    branchId?: string,
  ): Promise<PatientBranchRegistration[]>;
  fetchVisitsByPatient(patientId: string): Promise<MinimalVisit[]>;

  fetchRegistrationRequests(branchId?: string): Promise<RegistrationRequest[]>;
  fetchRegistrationRequestById(
    requestId: string,
  ): Promise<RegistrationRequest | null>;

  searchPatientCandidates(
    input: SearchCandidatesInput,
  ): Promise<PatientCandidateMatch[]>;
  findDuplicateCandidatesForRequest(
    requestId: string,
  ): Promise<PatientCandidateMatch[]>;

  updateRegistrationRequestStatus(input: {
    requestId: string;
    newStatus: RegistrationRequestStatus;
    rejectionReason?: string;
    reviewNotes?: string;
    duplicateDecision?: string;
  }): Promise<RegistrationRequest>;

  approveRegistrationRequest(
    input: ApproveRegistrationInput,
  ): Promise<ApproveRegistrationResult>;

  registerWalkInPatient(
    input: WalkInRegistrationInput,
  ): Promise<WalkInRegistrationResult>;

  updatePatientDetails(input: UpdatePatientInput): Promise<Patient>;
}

function mapPatient(row: PatientRow): Patient {
  return {
    id: row.id,
    patientSeqNumber: row.patient_seq_number,
    patientNumber: row.patient_number,
    firstName: row.first_name,
    middleName: row.middle_name,
    lastName: row.last_name,
    fullName: row.full_name,
    dateOfBirth: row.date_of_birth,
    sex: row.sex,
    phone: row.phone,
    alternativePhone: row.alternative_phone,
    email: row.email,
    city: row.city,
    subcity: row.subcity,
    addressLine: row.address_line,
    emergencyContactName: row.emergency_contact_name,
    emergencyContactPhone: row.emergency_contact_phone,
    emergencyContactRelation: row.emergency_contact_relation,
    identityVerificationStatus: row.identity_verification_status,
    isActive: row.is_active,
    primaryBranchId: row.primary_branch_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapContact(row: ContactRow): PatientContact {
  return {
    id: row.id,
    patientId: row.patient_id,
    contactType: row.contact_type,
    contactName: row.contact_name,
    relationship: row.relationship,
    phone: row.phone,
    email: row.email,
    isPrimary: row.is_primary,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapBranchRegistration(
  row: BranchRegRow,
): PatientBranchRegistration {
  return {
    id: row.id,
    patientId: row.patient_id,
    branchId: row.branch_id,
    registrationNumber: row.registration_number,
    registrationStatus: row.registration_status,
    registrationSource: row.registration_source,
    registeredAt: row.registered_at,
    verifiedByEmployeeId: row.verified_by_employee_id,
    verifiedAt: row.verified_at,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapRegistrationRequest(row: ReqRow): RegistrationRequest {
  return {
    id: row.id,
    referenceNumber: row.reference_number,
    branchId: row.branch_id,
    firstName: row.first_name,
    middleName: row.middle_name,
    lastName: row.last_name,
    fullName: row.full_name,
    dateOfBirth: row.date_of_birth,
    sex: row.sex,
    phone: row.phone,
    alternativePhone: row.alternative_phone,
    email: row.email,
    city: row.city,
    subcity: row.subcity,
    addressLine: row.address_line,
    emergencyContactName: row.emergency_contact_name,
    emergencyContactPhone: row.emergency_contact_phone,
    emergencyContactRelation: row.emergency_contact_relation,
    preferredVisitNotes: row.preferred_visit_notes,
    requestStatus: row.request_status,
    verificationStatus: row.verification_status,
    submissionChannel: row.submission_channel,
    submittedAt: row.submitted_at,
    reviewedByEmployeeId: row.reviewed_by_employee_id,
    reviewedAt: row.reviewed_at,
    rejectionReason: row.rejection_reason,
    reviewNotes: row.review_notes,
    duplicateReviewDecision: row.duplicate_review_decision,
    duplicateReviewNotes: row.duplicate_review_notes,
    linkedPatientId: row.linked_patient_id,
    linkedBranchRegistrationId: row.linked_branch_registration_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapVisit(row: VisitRow): MinimalVisit {
  return {
    id: row.id,
    visitNumber: row.visit_number,
    patientId: row.patient_id,
    branchId: row.branch_id,
    branchRegistrationId: row.branch_registration_id,
    registrationRequestId: row.registration_request_id,
    visitType: row.visit_type,
    visitStatus: row.visit_status,
    registeredAt: row.registered_at,
    registeredByEmployeeId: row.registered_by_employee_id,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapCandidate(row: CandidateRow): PatientCandidateMatch {
  return {
    id: row.id,
    patientNumber: row.patient_number,
    fullName: row.full_name,
    dateOfBirth: row.date_of_birth,
    sex: row.sex,
    phone: row.phone,
    alternativePhone: row.alternative_phone,
    identityVerificationStatus: row.identity_verification_status,
    isActive: row.is_active,
    hasSelectedBranchRegistration: row.has_selected_branch_registration,
    selectedBranchRegistrationNumber: row.selected_branch_registration_number,
    registeredBranchCodes: row.registered_branch_codes ?? [],
    matchReasons: row.match_reasons ?? [],
    matchStrength: row.match_strength,
  };
}

function mapPatientError(
  error: { code?: string; message?: string },
  fallbackMessage: string,
): ServiceError {
  if (error.code === '42501') {
    return new ServiceError({
      code: 'FORBIDDEN',
      message:
        error.message ||
        'Insufficient branch or role authorization for patient operations.',
      retryable: false,
    });
  }
  if (error.code === 'P0001' || error.code === '22023') {
    return new ServiceError({
      code: 'VALIDATION_OR_RULE_BLOCKED',
      message: error.message || fallbackMessage,
      retryable: false,
    });
  }
  if (error.code === 'P0002') {
    return new ServiceError({
      code: 'NOT_FOUND',
      message: error.message || 'Requested record was not found.',
      retryable: false,
    });
  }
  if (error.code === '23505') {
    return new ServiceError({
      code: 'DUPLICATE_RECORD',
      message: error.message || 'A duplicate record already exists.',
      retryable: false,
    });
  }

  return new ServiceError({
    code: error.code || 'PATIENT_SERVICE_ERROR',
    message: error.message || fallbackMessage,
    retryable: true,
  });
}

async function extractEdgeFunctionError(
  invokeError: unknown,
  fallbackMessage: string,
): Promise<ServiceError> {
  if (
    typeof invokeError === 'object' &&
    invokeError !== null &&
    'context' in invokeError
  ) {
    const context = (invokeError as { context?: Response }).context;
    if (context && typeof context.json === 'function') {
      try {
        const parsed = (await context.clone().json()) as { error?: string };
        if (parsed?.error) {
          return new ServiceError({
            code:
              context.status === 429
                ? 'RATE_LIMITED'
                : context.status === 404
                  ? 'NOT_FOUND'
                  : 'PUBLIC_REGISTRATION_ERROR',
            message: parsed.error,
            retryable: context.status >= 500,
          });
        }
      } catch {
        // Ignore non-JSON body
      }
    }
  }

  const message =
    invokeError instanceof Error ? invokeError.message : fallbackMessage;
  return new ServiceError({
    code: 'PUBLIC_REGISTRATION_ERROR',
    message: message || fallbackMessage,
    retryable: true,
  });
}

export const supabasePatientService: PatientService = {
  async listPublicActiveBranches() {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('list_public_active_branches');
    if (error) {
      throw mapPatientError(error, 'Unable to load available clinic branches.');
    }
    return data ?? [];
  },

  async submitOnlineRegistration(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.functions.invoke(
      'public-registration',
      {
        body: {
          action: 'submit',
          ...input,
        },
      },
    );

    if (error) {
      throw await extractEdgeFunctionError(
        error,
        'Unable to submit registration request.',
      );
    }

    const payload = data as {
      submission?: OnlineRegistrationSubmissionResult;
      error?: string;
    } | null;

    if (!payload?.submission) {
      throw new ServiceError({
        code: 'PUBLIC_REGISTRATION_ERROR',
        message:
          payload?.error || 'Unable to confirm registration submission.',
        retryable: true,
      });
    }

    return payload.submission;
  },

  async checkPublicRegistrationStatus(referenceNumber, lookupCode) {
    const client = requireSupabaseClient();
    const { data, error } = await client.functions.invoke(
      'public-registration',
      {
        body: {
          action: 'status',
          referenceNumber,
          lookupCode,
        },
      },
    );

    if (error) {
      throw await extractEdgeFunctionError(
        error,
        'Unable to verify registration status.',
      );
    }

    const payload = data as {
      statusResult?: PublicRequestStatusResult;
      error?: string;
    } | null;

    if (!payload?.statusResult) {
      throw new ServiceError({
        code: 'NOT_FOUND',
        message:
          payload?.error ||
          'Registration request not found or verification code is invalid.',
        retryable: false,
      });
    }

    return payload.statusResult;
  },

  async fetchPatients() {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('patients')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      throw mapPatientError(error, 'Unable to load patients.');
    }
    return (data ?? []).map(mapPatient);
  },

  async fetchPatientById(patientId) {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('patients')
      .select('*')
      .eq('id', patientId)
      .maybeSingle();

    if (error) {
      throw mapPatientError(error, 'Unable to load patient profile.');
    }
    return data ? mapPatient(data) : null;
  },

  async fetchPatientContacts(patientId) {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('patient_contacts')
      .select('*')
      .eq('patient_id', patientId)
      .order('created_at', { ascending: true });

    if (error) {
      throw mapPatientError(error, 'Unable to load patient contacts.');
    }
    return (data ?? []).map(mapContact);
  },

  async fetchBranchRegistrationsByPatient(patientId) {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('patient_branch_registrations')
      .select('*')
      .eq('patient_id', patientId)
      .order('registered_at', { ascending: false });

    if (error) {
      throw mapPatientError(error, 'Unable to load branch registrations.');
    }
    return (data ?? []).map(mapBranchRegistration);
  },

  async fetchBranchRegistrations(branchId) {
    const client = requireSupabaseClient();
    let query = client
      .from('patient_branch_registrations')
      .select('*')
      .order('registered_at', { ascending: false })
      .limit(100);

    if (branchId) {
      query = query.eq('branch_id', branchId);
    }

    const { data, error } = await query;
    if (error) {
      throw mapPatientError(error, 'Unable to load branch registrations.');
    }
    return (data ?? []).map(mapBranchRegistration);
  },

  async fetchVisitsByPatient(patientId) {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('visits')
      .select('*')
      .eq('patient_id', patientId)
      .order('registered_at', { ascending: false });

    if (error) {
      throw mapPatientError(error, 'Unable to load patient visits.');
    }
    return (data ?? []).map(mapVisit);
  },

  async fetchRegistrationRequests(branchId) {
    const client = requireSupabaseClient();
    let query = client
      .from('registration_requests')
      .select('*')
      .order('submitted_at', { ascending: false })
      .limit(100);

    if (branchId) {
      query = query.eq('branch_id', branchId);
    }

    const { data, error } = await query;
    if (error) {
      throw mapPatientError(error, 'Unable to load registration requests.');
    }
    return (data ?? []).map(mapRegistrationRequest);
  },

  async fetchRegistrationRequestById(requestId) {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('registration_requests')
      .select('*')
      .eq('id', requestId)
      .maybeSingle();

    if (error) {
      throw mapPatientError(error, 'Unable to load registration request.');
    }
    return data ? mapRegistrationRequest(data) : null;
  },

  async searchPatientCandidates(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('search_patient_candidates', {
      p_branch_id: input.branchId || null,
      p_search_term: input.searchTerm?.trim() || null,
      p_first_name: input.firstName?.trim() || null,
      p_middle_name: input.middleName?.trim() || null,
      p_last_name: input.lastName?.trim() || null,
      p_phone: input.phone?.trim() || null,
      p_alternative_phone: input.alternativePhone?.trim() || null,
      p_date_of_birth: input.dateOfBirth || null,
      p_limit: input.limit ?? 25,
    });

    if (error) {
      throw mapPatientError(error, 'Unable to search existing patients.');
    }
    return (data ?? []).map(mapCandidate);
  },

  async findDuplicateCandidatesForRequest(requestId) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc(
      'find_duplicate_candidates_for_request',
      {
        p_request_id: requestId,
      },
    );

    if (error) {
      throw mapPatientError(
        error,
        'Unable to evaluate potential duplicate patients.',
      );
    }
    return (data ?? []).map(mapCandidate);
  },

  async updateRegistrationRequestStatus(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc(
      'update_registration_request_status',
      {
        p_request_id: input.requestId,
        p_new_status: input.newStatus,
        p_rejection_reason: input.rejectionReason?.trim() || null,
        p_review_notes: input.reviewNotes?.trim() || null,
        p_duplicate_decision: input.duplicateDecision || null,
      },
    );

    if (error) {
      throw mapPatientError(
        error,
        'Unable to update registration request status.',
      );
    }
    return mapRegistrationRequest(data);
  },

  async approveRegistrationRequest(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('approve_registration_request', {
      p_request_id: input.requestId,
      p_resolution_mode: input.resolutionMode,
      p_existing_patient_id: input.existingPatientId || null,
      p_confirm_distinct_despite_matches: Boolean(
        input.confirmDistinctDespiteMatches,
      ),
      p_duplicate_review_notes: input.duplicateReviewNotes?.trim() || null,
      p_review_notes: input.reviewNotes?.trim() || null,
    });

    if (error) {
      throw mapPatientError(error, 'Unable to approve registration request.');
    }
    return data as ApproveRegistrationResult;
  },

  async registerWalkInPatient(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('register_walkin_patient', {
      p_branch_id: input.branchId,
      p_mode: input.mode,
      p_existing_patient_id: input.existingPatientId || null,
      p_first_name: input.firstName?.trim() || null,
      p_middle_name: input.middleName?.trim() || null,
      p_last_name: input.lastName?.trim() || null,
      p_date_of_birth: input.dateOfBirth || null,
      p_sex: input.sex || 'unknown',
      p_phone: input.phone?.trim() || null,
      p_alternative_phone: input.alternativePhone?.trim() || null,
      p_email: input.email?.trim() || null,
      p_city: input.city?.trim() || null,
      p_subcity: input.subcity?.trim() || null,
      p_address_line: input.addressLine?.trim() || null,
      p_emergency_contact_name: input.emergencyContactName?.trim() || null,
      p_emergency_contact_phone: input.emergencyContactPhone?.trim() || null,
      p_emergency_contact_relation:
        input.emergencyContactRelation?.trim() || null,
      p_registration_notes: input.registrationNotes?.trim() || null,
      p_confirm_distinct_despite_matches: Boolean(
        input.confirmDistinctDespiteMatches,
      ),
      p_duplicate_review_notes: input.duplicateReviewNotes?.trim() || null,
      p_create_initial_visit: Boolean(input.createInitialVisit),
      p_visit_type: input.visitType || 'walk_in',
      p_visit_notes: input.visitNotes?.trim() || null,
    });

    if (error) {
      throw mapPatientError(error, 'Unable to complete walk-in registration.');
    }
    return data as WalkInRegistrationResult;
  },

  async updatePatientDetails(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('update_patient_details', {
      p_patient_id: input.patientId,
      p_first_name: input.firstName.trim(),
      p_middle_name: input.middleName?.trim() || null,
      p_last_name: input.lastName.trim(),
      p_date_of_birth: input.dateOfBirth || null,
      p_sex: input.sex,
      p_phone: input.phone.trim(),
      p_alternative_phone: input.alternativePhone?.trim() || null,
      p_email: input.email?.trim() || null,
      p_city: input.city?.trim() || null,
      p_subcity: input.subcity?.trim() || null,
      p_address_line: input.addressLine?.trim() || null,
      p_emergency_contact_name: input.emergencyContactName?.trim() || null,
      p_emergency_contact_phone: input.emergencyContactPhone?.trim() || null,
      p_emergency_contact_relation:
        input.emergencyContactRelation?.trim() || null,
    });

    if (error) {
      throw mapPatientError(error, 'Unable to update patient details.');
    }
    return mapPatient(data);
  },
};
