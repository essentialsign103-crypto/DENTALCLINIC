import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { queueKeys } from '@/features/queues/hooks/useQueueQueries';
import {
  supabaseJourneyService,
  type JourneyService,
} from '@/services/journey/journeyService';
import type {
  CreateDepartmentOrderInput,
  RecordTriageAssessmentInput,
  TransitionDepartmentOrderInput,
  UpsertWorkflowTransitionInput,
} from '@/types/journey';

export const journeyKeys = {
  all: ['journey'] as const,
  workflowTransitions: (branchId: string) =>
    [...journeyKeys.all, 'workflow-transitions', branchId] as const,
  branchJourneys: (branchId: string, includeTerminal: boolean) =>
    [...journeyKeys.all, 'branch-journeys', branchId, includeTerminal] as const,
  visitJourney: (visitId: string) =>
    [...journeyKeys.all, 'visit-journey', visitId] as const,
  journeyEvents: (journeyId: string) =>
    [...journeyKeys.all, 'journey-events', journeyId] as const,
  branchOrders: (
    branchId: string,
    departmentId: string | undefined,
    includeTerminal: boolean,
  ) =>
    [
      ...journeyKeys.all,
      'branch-orders',
      branchId,
      departmentId ?? 'all',
      includeTerminal,
    ] as const,
  orderEvents: (orderId: string) =>
    [...journeyKeys.all, 'order-events', orderId] as const,
  triageAssessments: (visitId: string) =>
    [...journeyKeys.all, 'triage-assessments', visitId] as const,
};

export function useBranchWorkflowTransitions(
  branchId: string | undefined,
  service: JourneyService = supabaseJourneyService,
  enabled = true,
) {
  return useQuery({
    queryKey: journeyKeys.workflowTransitions(branchId ?? ''),
    queryFn: () => service.fetchBranchWorkflowTransitions(branchId!),
    enabled: Boolean(branchId) && enabled,
  });
}

export function useBranchJourneys(
  branchId: string | undefined,
  includeTerminal = false,
  service: JourneyService = supabaseJourneyService,
  enabled = true,
) {
  return useQuery({
    queryKey: journeyKeys.branchJourneys(branchId ?? '', includeTerminal),
    queryFn: () => service.fetchBranchJourneys(branchId!, includeTerminal),
    enabled: Boolean(branchId) && enabled,
  });
}

export function useVisitJourney(
  visitId: string | undefined,
  service: JourneyService = supabaseJourneyService,
  enabled = true,
) {
  return useQuery({
    queryKey: journeyKeys.visitJourney(visitId ?? ''),
    queryFn: () => service.fetchJourneyByVisitId(visitId!),
    enabled: Boolean(visitId) && enabled,
  });
}

export function useJourneyEvents(
  journeyId: string | undefined,
  service: JourneyService = supabaseJourneyService,
  enabled = true,
) {
  return useQuery({
    queryKey: journeyKeys.journeyEvents(journeyId ?? ''),
    queryFn: () => service.fetchJourneyEvents(journeyId!),
    enabled: Boolean(journeyId) && enabled,
  });
}

export function useBranchDepartmentOrders(
  filters: {
    branchId?: string;
    departmentId?: string;
    includeTerminal?: boolean;
  },
  service: JourneyService = supabaseJourneyService,
  enabled = true,
) {
  return useQuery({
    queryKey: journeyKeys.branchOrders(
      filters.branchId ?? '',
      filters.departmentId,
      Boolean(filters.includeTerminal),
    ),
    queryFn: () =>
      service.fetchBranchDepartmentOrders({
        branchId: filters.branchId!,
        departmentId: filters.departmentId,
        includeTerminal: filters.includeTerminal,
      }),
    enabled: Boolean(filters.branchId) && enabled,
  });
}

export function useTriageAssessments(
  visitId: string | undefined,
  service: JourneyService = supabaseJourneyService,
  enabled = true,
) {
  return useQuery({
    queryKey: journeyKeys.triageAssessments(visitId ?? ''),
    queryFn: () => service.fetchTriageAssessments(visitId!),
    enabled: Boolean(visitId) && enabled,
  });
}

export function useUpsertWorkflowTransition(
  service: JourneyService = supabaseJourneyService,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpsertWorkflowTransitionInput) =>
      service.upsertWorkflowTransition(input),
    onSuccess: (_data, vars) => {
      void queryClient.invalidateQueries({
        queryKey: journeyKeys.workflowTransitions(vars.branchId),
      });
    },
  });
}

export function useCreateDepartmentOrder(
  service: JourneyService = supabaseJourneyService,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateDepartmentOrderInput) =>
      service.createDepartmentOrder(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: journeyKeys.all });
      void queryClient.invalidateQueries({ queryKey: queueKeys.all });
    },
  });
}

export function useTransitionDepartmentOrder(
  service: JourneyService = supabaseJourneyService,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: TransitionDepartmentOrderInput) =>
      service.transitionDepartmentOrder(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: journeyKeys.all });
      void queryClient.invalidateQueries({ queryKey: queueKeys.all });
    },
  });
}

export function useEscalateJourneyPriority(
  service: JourneyService = supabaseJourneyService,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      journeyId: string;
      priority: 'normal' | 'priority' | 'urgent' | 'emergency';
      reason: string;
    }) => service.escalateJourneyPriority(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: journeyKeys.all });
      void queryClient.invalidateQueries({ queryKey: queueKeys.all });
    },
  });
}

export function useRecordTriageAssessment(
  service: JourneyService = supabaseJourneyService,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RecordTriageAssessmentInput) =>
      service.recordTriageAssessment(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: journeyKeys.all });
    },
  });
}

export function useCompletePatientVisitJourney(
  service: JourneyService = supabaseJourneyService,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      journeyId: string;
      completionNotes?: string;
      cancelRemainingOpen?: boolean;
      cancelReason?: string;
    }) => service.completePatientVisitJourney(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: journeyKeys.all });
      void queryClient.invalidateQueries({ queryKey: queueKeys.all });
    },
  });
}
