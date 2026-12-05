export type PatientSex = 'male' | 'female' | 'other' | 'unknown';

export type PatientIdentityVerificationStatus =
  | 'unverified'
  | 'verified'
  | 'needs_review';

export type BranchRegistrationStatus = 'active' | 'inactive' | 'suspended';

export type BranchRegistrationSource =
  | 'online'
  | 'walk_in'
  | 'transfer'
  | 'referral';

export type RegistrationRequestStatus =
  | 'submitted'
  | 'under_review'
  | 'awaiting_patient_information'
  | 'duplicate_suspected'
  | 'approved'
  | 'rejected'
  | 'cancelled';

export type RegistrationVerificationStatus =
  | 'pending'
  | 'in_progress'
  | 'verified'
  | 'rejected'
  | 'cancelled';

export type DuplicateReviewDecision =
  | 'none_checked'
  | 'no_match_create_new'
  | 'matched_existing_patient'
  | 'distinct_person_confirmed'
  | 'rejected_as_duplicate';

export type MinimalVisitType =
  | 'walk_in'
  | 'scheduled'
  | 'follow_up'
  | 'emergency';

export type MinimalVisitStatus =
  | 'registered'
  | 'checked_in'
  | 'awaiting_next_step'
  | 'in_progress'
  | 'completed'
  | 'closed'
  | 'cancelled';

export interface PublicBranchOption {
  id: string;
  code: string;
  name: string;
  city: string | null;
  region: string | null;
}

export interface Patient {
  id: string;
  patientSeqNumber: number;
  patientNumber: string;
  firstName: string;
  middleName: string | null;
  lastName: string;
  fullName: string;
  dateOfBirth: string | null;
  sex: PatientSex;
  phone: string;
  alternativePhone: string | null;
  email: string | null;
  city: string | null;
  subcity: string | null;
  addressLine: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  emergencyContactRelation: string | null;
  identityVerificationStatus: PatientIdentityVerificationStatus;
  isActive: boolean;
  primaryBranchId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PatientContact {
  id: string;
  patientId: string;
  contactType: 'primary' | 'secondary' | 'emergency' | 'guardian';
  contactName: string | null;
  relationship: string | null;
  phone: string;
  email: string | null;
  isPrimary: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PatientBranchRegistration {
  id: string;
  patientId: string;
  branchId: string;
  registrationNumber: string;
  registrationStatus: BranchRegistrationStatus;
  registrationSource: BranchRegistrationSource;
  registeredAt: string;
  verifiedByEmployeeId: string | null;
  verifiedAt: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RegistrationRequest {
  id: string;
  referenceNumber: string;
  branchId: string;
  firstName: string;
  middleName: string | null;
  lastName: string;
  fullName: string;
  dateOfBirth: string | null;
  sex: PatientSex;
  phone: string;
  alternativePhone: string | null;
  email: string | null;
  city: string | null;
  subcity: string | null;
  addressLine: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  emergencyContactRelation: string | null;
  preferredVisitNotes: string | null;
  requestStatus: RegistrationRequestStatus;
  verificationStatus: RegistrationVerificationStatus;
  submissionChannel: 'online_public' | 'staff_intake';
  submittedAt: string;
  reviewedByEmployeeId: string | null;
  reviewedAt: string | null;
  rejectionReason: string | null;
  reviewNotes: string | null;
  duplicateReviewDecision: DuplicateReviewDecision;
  duplicateReviewNotes: string | null;
  linkedPatientId: string | null;
  linkedBranchRegistrationId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MinimalVisit {
  id: string;
  visitNumber: string;
  patientId: string;
  branchId: string;
  branchRegistrationId: string;
  registrationRequestId: string | null;
  visitType: MinimalVisitType;
  visitStatus: MinimalVisitStatus;
  registeredAt: string;
  registeredByEmployeeId: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PatientCandidateMatch {
  id: string;
  patientNumber: string;
  fullName: string;
  dateOfBirth: string | null;
  sex: PatientSex;
  phone: string;
  alternativePhone: string | null;
  identityVerificationStatus: PatientIdentityVerificationStatus;
  isActive: boolean;
  hasSelectedBranchRegistration: boolean;
  selectedBranchRegistrationNumber: string | null;
  registeredBranchCodes: string[];
  matchReasons: string[];
  matchStrength: 'exact' | 'strong' | 'possible';
}

export interface OnlineRegistrationSubmissionResult {
  requestId: string;
  referenceNumber: string;
  lookupCode: string | null;
  branchId: string;
  branchCode: string;
  branchName: string;
  requestStatus: RegistrationRequestStatus;
  verificationStatus: RegistrationVerificationStatus;
  submittedAt: string;
  idempotentReplay: boolean;
}

export interface PublicRequestStatusResult {
  referenceNumber: string;
  branchCode: string;
  branchName: string;
  requestStatus: RegistrationRequestStatus;
  verificationStatus: RegistrationVerificationStatus;
  submittedAt: string;
  updatedAt: string;
}

export interface ApproveRegistrationResult {
  requestId: string;
  referenceNumber: string;
  requestStatus: RegistrationRequestStatus;
  patientId: string;
  patientNumber: string;
  branchRegistrationId: string;
  registrationNumber: string;
  duplicateReviewDecision: DuplicateReviewDecision;
}

export interface WalkInRegistrationResult {
  patientId: string;
  patientNumber: string;
  branchRegistrationId: string;
  registrationNumber: string;
  registrationCreatedNew: boolean;
  visitId: string | null;
  visitNumber: string | null;
  duplicateReviewDecision: DuplicateReviewDecision;
}

export interface SubmitOnlineRegistrationInput {
  branchId: string;
  firstName: string;
  middleName?: string;
  lastName: string;
  dateOfBirth?: string;
  sex: PatientSex;
  phone: string;
  alternativePhone?: string;
  email?: string;
  city?: string;
  subcity?: string;
  addressLine?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  emergencyContactRelation?: string;
  preferredVisitNotes?: string;
  idempotencyKey?: string;
}

export interface UpdatePatientInput {
  patientId: string;
  firstName: string;
  middleName?: string;
  lastName: string;
  dateOfBirth?: string;
  sex: PatientSex;
  phone: string;
  alternativePhone?: string;
  email?: string;
  city?: string;
  subcity?: string;
  addressLine?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  emergencyContactRelation?: string;
}

export interface SearchCandidatesInput {
  branchId?: string | null;
  searchTerm?: string;
  firstName?: string;
  middleName?: string;
  lastName?: string;
  phone?: string;
  alternativePhone?: string;
  dateOfBirth?: string;
  limit?: number;
}

export interface ApproveRegistrationInput {
  requestId: string;
  resolutionMode: 'create_new_patient' | 'link_existing_patient';
  existingPatientId?: string | null;
  confirmDistinctDespiteMatches?: boolean;
  duplicateReviewNotes?: string;
  reviewNotes?: string;
}

export interface WalkInRegistrationInput {
  branchId: string;
  mode: 'create_new_patient' | 'link_existing_patient';
  existingPatientId?: string | null;
  firstName?: string;
  middleName?: string;
  lastName?: string;
  dateOfBirth?: string;
  sex?: PatientSex;
  phone?: string;
  alternativePhone?: string;
  email?: string;
  city?: string;
  subcity?: string;
  addressLine?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  emergencyContactRelation?: string;
  registrationNotes?: string;
  confirmDistinctDespiteMatches?: boolean;
  duplicateReviewNotes?: string;
  createInitialVisit?: boolean;
  visitType?: MinimalVisitType;
  visitNotes?: string;
}
