import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { receptionKeys } from '@/features/reception/hooks/useReceptionQueries';
import {
  subscribeToDisplayBoardSignal,
  subscribeToQueueRealtime,
  supabaseQueueService,
  type QueueService,
} from '@/services/queue/queueService';
import type {
  ChangeQueuePriorityInput,
  CreateQueueEntryInput,
  TransferQueueEntryInput,
} from '@/types/queue';

export const queueKeys = {
  all: ['queues'] as const,
  departments: (branchId: string) =>
    [...queueKeys.all, 'departments', branchId] as const,
  entries: (filters: Record<string, unknown>) =>
    [...queueKeys.all, 'entries', filters] as const,
  history: (queueEntryId: string) =>
    [...queueKeys.all, 'history', queueEntryId] as const,
  calls: (queueEntryId: string) =>
    [...queueKeys.all, 'calls', queueEntryId] as const,
  displayTokens: (branchId: string, departmentId?: string) =>
    [...queueKeys.all, 'display-tokens', branchId, departmentId ?? 'all'] as const,
  displayBoard: (branchCode: string, deptCode: string, mode: string) =>
    [...queueKeys.all, 'display-board', branchCode, deptCode, mode] as const,
};

export function useAuthorizedQueueDepartments(
  branchId: string | undefined,
  service: QueueService = supabaseQueueService,
  enabled = true,
) {
  return useQuery({
    queryKey: queueKeys.departments(branchId ?? ''),
    queryFn: () =>
      branchId
        ? service.fetchAuthorizedDepartments(branchId)
        : Promise.resolve([]),
    enabled: Boolean(branchId) && enabled,
  });
}

export function useDepartmentQueueEntries(
  filters: {
    branchId: string | undefined;
    departmentId?: string;
    queueDate?: string;
    includeTerminal?: boolean;
  },
  service: QueueService = supabaseQueueService,
  enabled = true,
) {
  return useQuery({
    queryKey: queueKeys.entries(filters),
    queryFn: () =>
      filters.branchId
        ? service.fetchDepartmentQueueEntries({
            branchId: filters.branchId,
            departmentId: filters.departmentId,
            queueDate: filters.queueDate,
            includeTerminal: filters.includeTerminal,
          })
        : Promise.resolve([]),
    enabled: Boolean(filters.branchId) && enabled,
  });
}

export function useQueueHistory(
  queueEntryId: string | undefined,
  service: QueueService = supabaseQueueService,
  enabled = true,
) {
  return useQuery({
    queryKey: queueKeys.history(queueEntryId ?? ''),
    queryFn: () =>
      queueEntryId
        ? service.fetchQueueHistory(queueEntryId)
        : Promise.resolve([]),
    enabled: Boolean(queueEntryId) && enabled,
  });
}

export function useQueueCalls(
  queueEntryId: string | undefined,
  service: QueueService = supabaseQueueService,
  enabled = true,
) {
  return useQuery({
    queryKey: queueKeys.calls(queueEntryId ?? ''),
    queryFn: () =>
      queueEntryId ? service.fetchQueueCalls(queueEntryId) : Promise.resolve([]),
    enabled: Boolean(queueEntryId) && enabled,
  });
}

export function useQueueDisplayTokens(
  branchId: string | undefined,
  departmentId: string | undefined,
  service: QueueService = supabaseQueueService,
  enabled = true,
) {
  return useQuery({
    queryKey: queueKeys.displayTokens(branchId ?? '', departmentId),
    queryFn: () =>
      branchId
        ? service.listDisplayTokens(branchId, departmentId)
        : Promise.resolve([]),
    enabled: Boolean(branchId) && enabled,
  });
}

export function useQueueRealtimeSync(
  branchId: string | undefined,
  departmentId: string | undefined,
  enabled = true,
) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!enabled || !branchId) return undefined;

    const invalidateAll = () => {
      void queryClient.invalidateQueries({ queryKey: queueKeys.all });
      void queryClient.invalidateQueries({ queryKey: receptionKeys.all });
    };

    const unsubscribe = subscribeToQueueRealtime(
      branchId,
      departmentId,
      invalidateAll,
    );

    // Authoritative database reconciliation on reconnect or window refocus
    const onFocusOrOnline = () => invalidateAll();
    window.addEventListener('online', onFocusOrOnline);
    window.addEventListener('focus', onFocusOrOnline);

    return () => {
      unsubscribe();
      window.removeEventListener('online', onFocusOrOnline);
      window.removeEventListener('focus', onFocusOrOnline);
    };
  }, [branchId, departmentId, enabled, queryClient]);
}

export function useDisplayBoardRealtimeSync(
  branchId: string | undefined,
  departmentId: string | undefined,
  realtimeTopic: string | undefined,
  usePostgresChanges: boolean,
  onRefresh: () => void,
) {
  useEffect(() => {
    const cleanups: Array<() => void> = [];

    if (usePostgresChanges && branchId && departmentId) {
      cleanups.push(
        subscribeToQueueRealtime(branchId, departmentId, onRefresh),
      );
    }

    if (realtimeTopic) {
      cleanups.push(subscribeToDisplayBoardSignal(realtimeTopic, onRefresh));
    }

    const onReconnect = () => onRefresh();
    window.addEventListener('online', onReconnect);

    return () => {
      window.removeEventListener('online', onReconnect);
      for (const cleanup of cleanups) cleanup();
    };
  }, [branchId, departmentId, realtimeTopic, usePostgresChanges, onRefresh]);
}

function useInvalidateQueuesOnSuccess() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: queueKeys.all });
    void queryClient.invalidateQueries({ queryKey: receptionKeys.all });
  };
}

export function useCreateQueueEntry(
  service: QueueService = supabaseQueueService,
) {
  const invalidate = useInvalidateQueuesOnSuccess();
  return useMutation({
    mutationFn: (input: CreateQueueEntryInput) => service.createQueueEntry(input),
    onSuccess: invalidate,
  });
}

export function useCallQueueEntry(
  service: QueueService = supabaseQueueService,
) {
  const invalidate = useInvalidateQueuesOnSuccess();
  return useMutation({
    mutationFn: (input: { queueEntryId: string; roomId?: string | null; notes?: string }) =>
      service.callQueueEntry(input),
    onSuccess: invalidate,
  });
}

export function useRecallQueueEntry(
  service: QueueService = supabaseQueueService,
) {
  const invalidate = useInvalidateQueuesOnSuccess();
  return useMutation({
    mutationFn: (input: { queueEntryId: string; roomId?: string | null; reason?: string; notes?: string }) =>
      service.recallQueueEntry(input),
    onSuccess: invalidate,
  });
}

export function useAcknowledgeQueueArrival(
  service: QueueService = supabaseQueueService,
) {
  const invalidate = useInvalidateQueuesOnSuccess();
  return useMutation({
    mutationFn: (input: { queueEntryId: string; roomId?: string | null; notes?: string }) =>
      service.acknowledgeQueueArrival(input),
    onSuccess: invalidate,
  });
}

export function useStartQueueService(
  service: QueueService = supabaseQueueService,
) {
  const invalidate = useInvalidateQueuesOnSuccess();
  return useMutation({
    mutationFn: (input: { queueEntryId: string; roomId?: string | null; notes?: string }) =>
      service.startQueueService(input),
    onSuccess: invalidate,
  });
}

export function useCompleteQueueService(
  service: QueueService = supabaseQueueService,
) {
  const invalidate = useInvalidateQueuesOnSuccess();
  return useMutation({
    mutationFn: (input: { queueEntryId: string; notes?: string }) =>
      service.completeQueueService(input),
    onSuccess: invalidate,
  });
}

export function useSkipQueueEntry(
  service: QueueService = supabaseQueueService,
) {
  const invalidate = useInvalidateQueuesOnSuccess();
  return useMutation({
    mutationFn: (input: { queueEntryId: string; reason: string; notes?: string }) =>
      service.skipQueueEntry(input),
    onSuccess: invalidate,
  });
}

export function useRestoreQueueEntry(
  service: QueueService = supabaseQueueService,
) {
  const invalidate = useInvalidateQueuesOnSuccess();
  return useMutation({
    mutationFn: (input: { queueEntryId: string; reason?: string; notes?: string }) =>
      service.restoreQueueEntry(input),
    onSuccess: invalidate,
  });
}

export function useCancelQueueEntry(
  service: QueueService = supabaseQueueService,
) {
  const invalidate = useInvalidateQueuesOnSuccess();
  return useMutation({
    mutationFn: (input: { queueEntryId: string; reason: string; notes?: string }) =>
      service.cancelQueueEntry(input),
    onSuccess: invalidate,
  });
}

export function useAssignQueueRoom(
  service: QueueService = supabaseQueueService,
) {
  const invalidate = useInvalidateQueuesOnSuccess();
  return useMutation({
    mutationFn: (input: { queueEntryId: string; roomId: string; notes?: string }) =>
      service.assignQueueRoom(input),
    onSuccess: invalidate,
  });
}

export function useChangeQueuePriority(
  service: QueueService = supabaseQueueService,
) {
  const invalidate = useInvalidateQueuesOnSuccess();
  return useMutation({
    mutationFn: (input: ChangeQueuePriorityInput) =>
      service.changeQueuePriority(input),
    onSuccess: invalidate,
  });
}

export function useTransferQueueEntry(
  service: QueueService = supabaseQueueService,
) {
  const invalidate = useInvalidateQueuesOnSuccess();
  return useMutation({
    mutationFn: (input: TransferQueueEntryInput) =>
      service.transferQueueEntry(input),
    onSuccess: invalidate,
  });
}

export function useIssueDisplayToken(
  service: QueueService = supabaseQueueService,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      branchId: string;
      departmentId: string;
      label?: string;
      expiresInHours?: number;
    }) => service.issueDisplayToken(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queueKeys.all });
    },
  });
}

export function useRevokeDisplayTokens(
  service: QueueService = supabaseQueueService,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      branchId: string;
      departmentId: string;
      tokenId?: string;
    }) => service.revokeDisplayTokens(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queueKeys.all });
    },
  });
}
