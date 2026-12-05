import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  supabasePatientService,
  type PatientService,
} from '@/services/patients/patientService';
import type {
  ApproveRegistrationInput,
  RegistrationRequestStatus,
  SearchCandidatesInput,
  SubmitOnlineRegistrationInput,
  UpdatePatientInput,
  WalkInRegistrationInput,
} from '@/types/patient';

export const patientKeys = {
  all: ['patients'] as const,
  publicBranches: () => [...patientKeys.all, 'public-branches'] as const,
  list: () => [...patientKeys.all, 'list'] as const,
  detail: (patientId: string) =>
    [...patientKeys.all, 'detail', patientId] as const,
  contacts: (patientId: string) =>
    [...patientKeys.all, 'contacts', patientId] as const,
  registrationsByPatient: (patientId: string) =>
    [...patientKeys.all, 'registrations', 'patient', patientId] as const,
  visitsByPatient: (patientId: string) =>
    [...patientKeys.all, 'visits', 'patient', patientId] as const,
  requests: (branchId?: string) =>
    [...patientKeys.all, 'requests', branchId ?? 'all'] as const,
  requestDetail: (requestId: string) =>
    [...patientKeys.all, 'request-detail', requestId] as const,
  requestDuplicates: (requestId: string) =>
    [...patientKeys.all, 'request-duplicates', requestId] as const,
  candidateSearch: (input: SearchCandidatesInput) =>
    [...patientKeys.all, 'candidate-search', input] as const,
};

export function usePublicBranches(
  service: PatientService = supabasePatientService,
  enabled = true,
) {
  return useQuery({
    queryKey: patientKeys.publicBranches(),
    queryFn: () => service.listPublicActiveBranches(),
    enabled,
  });
}

export function useSubmitOnlineRegistration(
  service: PatientService = supabasePatientService,
) {
  return useMutation({
    mutationFn: (input: SubmitOnlineRegistrationInput) =>
      service.submitOnlineRegistration(input),
  });
}

export function useCheckPublicRegistrationStatus(
  service: PatientService = supabasePatientService,
) {
  return useMutation({
    mutationFn: ({
      referenceNumber,
      lookupCode,
    }: {
      referenceNumber: string;
      lookupCode: string;
    }) => service.checkPublicRegistrationStatus(referenceNumber, lookupCode),
  });
}

export function usePatients(
  service: PatientService = supabasePatientService,
  enabled = true,
) {
  return useQuery({
    queryKey: patientKeys.list(),
    queryFn: () => service.fetchPatients(),
    enabled,
  });
}

export function usePatientProfile(
  patientId: string | undefined,
  service: PatientService = supabasePatientService,
  enabled = true,
) {
  return useQuery({
    queryKey: patientKeys.detail(patientId ?? ''),
    queryFn: () =>
      patientId ? service.fetchPatientById(patientId) : Promise.resolve(null),
    enabled: Boolean(patientId) && enabled,
  });
}

export function usePatientContacts(
  patientId: string | undefined,
  service: PatientService = supabasePatientService,
  enabled = true,
) {
  return useQuery({
    queryKey: patientKeys.contacts(patientId ?? ''),
    queryFn: () =>
      patientId ? service.fetchPatientContacts(patientId) : Promise.resolve([]),
    enabled: Boolean(patientId) && enabled,
  });
}

export function usePatientBranchRegistrations(
  patientId: string | undefined,
  service: PatientService = supabasePatientService,
  enabled = true,
) {
  return useQuery({
    queryKey: patientKeys.registrationsByPatient(patientId ?? ''),
    queryFn: () =>
      patientId
        ? service.fetchBranchRegistrationsByPatient(patientId)
        : Promise.resolve([]),
    enabled: Boolean(patientId) && enabled,
  });
}

export function usePatientVisits(
  patientId: string | undefined,
  service: PatientService = supabasePatientService,
  enabled = true,
) {
  return useQuery({
    queryKey: patientKeys.visitsByPatient(patientId ?? ''),
    queryFn: () =>
      patientId ? service.fetchVisitsByPatient(patientId) : Promise.resolve([]),
    enabled: Boolean(patientId) && enabled,
  });
}

export function useRegistrationRequests(
  branchId?: string,
  service: PatientService = supabasePatientService,
  enabled = true,
) {
  return useQuery({
    queryKey: patientKeys.requests(branchId),
    queryFn: () => service.fetchRegistrationRequests(branchId),
    enabled,
  });
}

export function useRegistrationRequestDetail(
  requestId: string | undefined,
  service: PatientService = supabasePatientService,
  enabled = true,
) {
  return useQuery({
    queryKey: patientKeys.requestDetail(requestId ?? ''),
    queryFn: () =>
      requestId
        ? service.fetchRegistrationRequestById(requestId)
        : Promise.resolve(null),
    enabled: Boolean(requestId) && enabled,
  });
}

export function useRequestDuplicateCandidates(
  requestId: string | undefined,
  service: PatientService = supabasePatientService,
  enabled = true,
) {
  return useQuery({
    queryKey: patientKeys.requestDuplicates(requestId ?? ''),
    queryFn: () =>
      requestId
        ? service.findDuplicateCandidatesForRequest(requestId)
        : Promise.resolve([]),
    enabled: Boolean(requestId) && enabled,
  });
}

export function useSearchPatientCandidates(
  service: PatientService = supabasePatientService,
) {
  return useMutation({
    mutationFn: (input: SearchCandidatesInput) =>
      service.searchPatientCandidates(input),
  });
}

export function useUpdateRegistrationRequestStatus(
  service: PatientService = supabasePatientService,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      requestId: string;
      newStatus: RegistrationRequestStatus;
      rejectionReason?: string;
      reviewNotes?: string;
      duplicateDecision?: string;
    }) => service.updateRegistrationRequestStatus(input),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: patientKeys.all });
      void queryClient.invalidateQueries({
        queryKey: patientKeys.requestDetail(updated.id),
      });
    },
  });
}

export function useApproveRegistrationRequest(
  service: PatientService = supabasePatientService,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ApproveRegistrationInput) =>
      service.approveRegistrationRequest(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: patientKeys.all });
    },
  });
}

export function useWalkInRegistration(
  service: PatientService = supabasePatientService,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: WalkInRegistrationInput) =>
      service.registerWalkInPatient(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: patientKeys.all });
    },
  });
}

export function useUpdatePatientDetails(
  service: PatientService = supabasePatientService,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdatePatientInput) =>
      service.updatePatientDetails(input),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: patientKeys.all });
      void queryClient.invalidateQueries({
        queryKey: patientKeys.detail(updated.id),
      });
    },
  });
}
