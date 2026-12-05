import { ServiceError } from '@/services/api/client';
import {
  getSupabaseClient,
  requireSupabaseClient,
  type Database,
} from '@/services/supabase/client';
import type {
  AuthorizedQueueDepartment,
  ChangeQueuePriorityInput,
  CreateQueueEntryInput,
  IssuedQueueDisplayToken,
  PublicQueueDisplayBoard,
  QueueCallLogEntry,
  QueueDisplayTokenMetadata,
  QueueEntry,
  QueueEntryRaw,
  QueueStatusHistoryEntry,
  TransferQueueEntryInput,
  TransferQueueEntryResult,
} from '@/types/queue';

type QueueEntryTableRow =
  Database['public']['Tables']['queue_entries']['Row'];
type QueueHistoryRow =
  Database['public']['Tables']['queue_status_history']['Row'];
type QueueCallRow = Database['public']['Tables']['queue_calls']['Row'];
type ListQueueRpcRow =
  Database['public']['Functions']['list_department_queue_entries']['Returns'][number];

export interface QueueService {
  fetchAuthorizedDepartments(
    branchId: string,
  ): Promise<AuthorizedQueueDepartment[]>;
  fetchDepartmentQueueEntries(filters: {
    branchId: string;
    departmentId?: string;
    queueDate?: string;
    includeTerminal?: boolean;
  }): Promise<QueueEntry[]>;
  fetchQueueHistory(queueEntryId: string): Promise<QueueStatusHistoryEntry[]>;
  fetchQueueCalls(queueEntryId: string): Promise<QueueCallLogEntry[]>;
  createQueueEntry(input: CreateQueueEntryInput): Promise<QueueEntryRaw>;
  callQueueEntry(input: {
    queueEntryId: string;
    roomId?: string | null;
    notes?: string;
  }): Promise<QueueEntryRaw>;
  recallQueueEntry(input: {
    queueEntryId: string;
    roomId?: string | null;
    reason?: string;
    notes?: string;
  }): Promise<QueueEntryRaw>;
  acknowledgeQueueArrival(input: {
    queueEntryId: string;
    roomId?: string | null;
    notes?: string;
  }): Promise<QueueEntryRaw>;
  startQueueService(input: {
    queueEntryId: string;
    roomId?: string | null;
    notes?: string;
  }): Promise<QueueEntryRaw>;
  completeQueueService(input: {
    queueEntryId: string;
    notes?: string;
  }): Promise<QueueEntryRaw>;
  skipQueueEntry(input: {
    queueEntryId: string;
    reason: string;
    notes?: string;
  }): Promise<QueueEntryRaw>;
  restoreQueueEntry(input: {
    queueEntryId: string;
    reason?: string;
    notes?: string;
  }): Promise<QueueEntryRaw>;
  cancelQueueEntry(input: {
    queueEntryId: string;
    reason: string;
    notes?: string;
  }): Promise<QueueEntryRaw>;
  assignQueueRoom(input: {
    queueEntryId: string;
    roomId: string;
    notes?: string;
  }): Promise<QueueEntryRaw>;
  changeQueuePriority(input: ChangeQueuePriorityInput): Promise<QueueEntryRaw>;
  transferQueueEntry(
    input: TransferQueueEntryInput,
  ): Promise<TransferQueueEntryResult>;
  listDisplayTokens(
    branchId: string,
    departmentId?: string,
  ): Promise<QueueDisplayTokenMetadata[]>;
  issueDisplayToken(input: {
    branchId: string;
    departmentId: string;
    label?: string;
    expiresInHours?: number;
  }): Promise<IssuedQueueDisplayToken>;
  revokeDisplayTokens(input: {
    branchId: string;
    departmentId: string;
    tokenId?: string;
  }): Promise<number>;
  fetchAuthenticatedDisplay(
    branchCode: string,
    departmentCode: string,
  ): Promise<PublicQueueDisplayBoard>;
  fetchPublicDisplay(
    branchCode: string,
    departmentCode: string,
    token: string,
  ): Promise<PublicQueueDisplayBoard>;
}

function mapQueueError(
  error: { code?: string; message?: string },
  fallback: string,
): ServiceError {
  if (error.code === '42501') {
    return new ServiceError({
      code: 'FORBIDDEN',
      message:
        error.message ||
        'Insufficient branch, department, or queue role permissions.',
      retryable: false,
    });
  }
  if (error.code === 'P0001' || error.code === '22023') {
    return new ServiceError({
      code: 'QUEUE_RULE_VIOLATION',
      message: error.message || fallback,
      retryable: false,
    });
  }
  if (error.code === 'P0002') {
    return new ServiceError({
      code: 'NOT_FOUND',
      message: error.message || 'Requested queue record was not found.',
      retryable: false,
    });
  }
  if (error.code === '23505') {
    return new ServiceError({
      code: 'DUPLICATE_QUEUE_ENTRY',
      message:
        error.message ||
        'An active queue entry already exists for this visit in that department.',
      retryable: false,
    });
  }

  return new ServiceError({
    code: error.code || 'QUEUE_SERVICE_ERROR',
    message: error.message || fallback,
    retryable: true,
  });
}

function mapQueueEntryRaw(row: QueueEntryTableRow): QueueEntryRaw {
  return {
    id: row.id,
    queueNumber: row.queue_number,
    queueSequence: row.queue_sequence,
    branchId: row.branch_id,
    visitId: row.visit_id,
    patientId: row.patient_id,
    departmentId: row.department_id,
    roomId: row.room_id,
    queueDate: row.queue_date,
    priority: row.priority,
    priorityWeight: row.priority_weight,
    priorityReason: row.priority_reason,
    queueStatus: row.queue_status,
    callCount: row.call_count,
    queuedAt: row.queued_at,
    calledAt: row.called_at,
    recalledAt: row.recalled_at,
    arrivedAt: row.arrived_at,
    serviceStartedAt: row.service_started_at,
    completedAt: row.completed_at,
    skippedAt: row.skipped_at,
    cancelledAt: row.cancelled_at,
    transferredAt: row.transferred_at,
    transferredFromQueueEntryId: row.transferred_from_queue_entry_id,
    transferredToDepartmentId: row.transferred_to_department_id,
    assignedEmployeeId: row.assigned_employee_id,
    arrivalAcknowledgedByEmployeeId: row.arrival_acknowledged_by_employee_id,
    createdByEmployeeId: row.created_by_employee_id,
    statusReason: row.status_reason,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapListQueueRow(row: ListQueueRpcRow): QueueEntry {
  return {
    id: row.id,
    queueNumber: row.queue_number,
    queueSequence: row.queue_sequence,
    branchId: row.branch_id,
    visitId: row.visit_id,
    visitNumber: row.visit_number,
    visitStatus: row.visit_status,
    visitSource: row.visit_source,
    patientId: row.patient_id,
    patientNumber: row.patient_number,
    patientFullName: row.patient_full_name,
    departmentId: row.department_id,
    departmentCode: row.department_code,
    departmentName: row.department_name,
    departmentType: row.department_type,
    roomId: row.room_id,
    roomCode: row.room_code,
    roomName: row.room_name,
    queueDate: row.queue_date,
    priority: row.priority,
    priorityWeight: row.priority_weight,
    priorityReason: row.priority_reason,
    queueStatus: row.queue_status,
    callCount: row.call_count,
    queuedAt: row.queued_at,
    calledAt: row.called_at,
    recalledAt: row.recalled_at,
    arrivedAt: row.arrived_at,
    serviceStartedAt: row.service_started_at,
    completedAt: row.completed_at,
    skippedAt: row.skipped_at,
    cancelledAt: row.cancelled_at,
    transferredAt: row.transferred_at,
    transferredFromQueueEntryId: row.transferred_from_queue_entry_id,
    transferredToDepartmentId: row.transferred_to_department_id,
    assignedEmployeeId: row.assigned_employee_id,
    assignedEmployeeName: row.assigned_employee_name,
    arrivalAcknowledgedByEmployeeId: row.arrival_acknowledged_by_employee_id,
    arrivalAcknowledgedByName: row.arrival_acknowledged_by_name,
    createdByEmployeeId: row.created_by_employee_id,
    createdByName: row.created_by_name,
    statusReason: row.status_reason,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapHistoryRow(row: QueueHistoryRow): QueueStatusHistoryEntry {
  return {
    id: row.id,
    queueEntryId: row.queue_entry_id,
    branchId: row.branch_id,
    departmentId: row.department_id,
    eventType: row.event_type,
    previousStatus: row.previous_status,
    newStatus: row.new_status,
    previousPriority: row.previous_priority,
    newPriority: row.new_priority,
    previousRoomId: row.previous_room_id,
    newRoomId: row.new_room_id,
    reason: row.reason,
    notes: row.notes,
    changedByEmployeeId: row.changed_by_employee_id,
    changedAt: row.changed_at,
  };
}

function mapCallRow(row: QueueCallRow): QueueCallLogEntry {
  return {
    id: row.id,
    queueEntryId: row.queue_entry_id,
    branchId: row.branch_id,
    departmentId: row.department_id,
    roomId: row.room_id,
    callNumber: row.call_number,
    callType: row.call_type,
    calledByEmployeeId: row.called_by_employee_id,
    calledAt: row.called_at,
    responseStatus: row.response_status,
    respondedAt: row.responded_at,
    notes: row.notes,
  };
}

/**
 * Emits a payload-free Realtime wake-up ping to kiosk display boards for the
 * given department so open TV screens immediately re-query the token-protected
 * Edge Function without waiting for periodic polling. Zero PII or queue
 * numbers are included in the broadcast payload.
 */
async function notifyQueueBoardSignal(departmentId: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client || !departmentId) return;
  try {
    const channel = client.channel(`queue-display-board-${departmentId}`);
    await channel.send({
      type: 'broadcast',
      event: 'queue_updated',
      payload: { refresh: true },
    });
    void client.removeChannel(channel);
  } catch {
    // Best-effort live signal; TV displays reconcile automatically
  }
}

export function subscribeToQueueRealtime(
  branchId: string | undefined,
  departmentId: string | undefined,
  onSync: () => void,
): () => void {
  const client = getSupabaseClient();
  if (!client || !branchId) {
    return () => undefined;
  }

  const filter = departmentId
    ? `department_id=eq.${departmentId}`
    : `branch_id=eq.${branchId}`;

  const channel = client
    .channel(`queues-live-${branchId}-${departmentId ?? 'all'}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'queue_entries',
        filter,
      },
      onSync,
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'queue_calls',
        filter,
      },
      onSync,
    )
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}

export function subscribeToDisplayBoardSignal(
  realtimeTopic: string | undefined,
  onRefresh: () => void,
): () => void {
  const client = getSupabaseClient();
  if (!client || !realtimeTopic) {
    return () => undefined;
  }

  const channel = client
    .channel(realtimeTopic)
    .on('broadcast', { event: 'queue_updated' }, onRefresh)
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}

export const supabaseQueueService: QueueService = {
  async fetchAuthorizedDepartments(branchId) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc(
      'list_authorized_queue_departments',
      { p_branch_id: branchId },
    );
    if (error) {
      throw mapQueueError(
        error,
        'Unable to load authorized queue departments.',
      );
    }
    return (data ?? []).map((row) => ({
      id: row.id,
      branchId: row.branch_id,
      code: row.code,
      name: row.name,
      departmentType: row.department_type,
      queuePrefix: row.queue_prefix,
      isActive: row.is_active,
    }));
  },

  async fetchDepartmentQueueEntries(filters) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc(
      'list_department_queue_entries',
      {
        p_branch_id: filters.branchId,
        p_department_id: filters.departmentId ?? null,
        p_queue_date: filters.queueDate ?? null,
        p_include_terminal: filters.includeTerminal ?? true,
      },
    );
    if (error) {
      throw mapQueueError(error, 'Unable to load queue entries.');
    }
    return (data ?? []).map(mapListQueueRow);
  },

  async fetchQueueHistory(queueEntryId) {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('queue_status_history')
      .select('*')
      .eq('queue_entry_id', queueEntryId)
      .order('changed_at', { ascending: false });
    if (error) {
      throw mapQueueError(error, 'Unable to load queue history.');
    }
    return (data ?? []).map(mapHistoryRow);
  },

  async fetchQueueCalls(queueEntryId) {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('queue_calls')
      .select('*')
      .eq('queue_entry_id', queueEntryId)
      .order('call_number', { ascending: false });
    if (error) {
      throw mapQueueError(error, 'Unable to load queue call log.');
    }
    return (data ?? []).map(mapCallRow);
  },

  async createQueueEntry(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('create_queue_entry', {
      p_branch_id: input.branchId,
      p_visit_id: input.visitId,
      p_department_id: input.departmentId,
      p_priority: input.priority ?? 'normal',
      p_room_id: input.roomId || null,
      p_notes: input.notes?.trim() || null,
      p_priority_reason: input.priorityReason?.trim() || null,
      p_idempotency_key: input.idempotencyKey?.trim() || null,
    });
    if (error || !data) {
      throw mapQueueError(error ?? {}, 'Unable to create queue entry.');
    }
    const mapped = mapQueueEntryRaw(data);
    void notifyQueueBoardSignal(mapped.departmentId);
    return mapped;
  },

  async callQueueEntry(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('call_queue_entry', {
      p_queue_entry_id: input.queueEntryId,
      p_room_id: input.roomId || null,
      p_notes: input.notes?.trim() || null,
    });
    if (error || !data) {
      throw mapQueueError(error ?? {}, 'Unable to call patient.');
    }
    const mapped = mapQueueEntryRaw(data);
    void notifyQueueBoardSignal(mapped.departmentId);
    return mapped;
  },

  async recallQueueEntry(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('recall_queue_entry', {
      p_queue_entry_id: input.queueEntryId,
      p_room_id: input.roomId || null,
      p_reason: input.reason?.trim() || null,
      p_notes: input.notes?.trim() || null,
    });
    if (error || !data) {
      throw mapQueueError(error ?? {}, 'Unable to recall patient.');
    }
    const mapped = mapQueueEntryRaw(data);
    void notifyQueueBoardSignal(mapped.departmentId);
    return mapped;
  },

  async acknowledgeQueueArrival(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('acknowledge_queue_arrival', {
      p_queue_entry_id: input.queueEntryId,
      p_room_id: input.roomId || null,
      p_notes: input.notes?.trim() || null,
    });
    if (error || !data) {
      throw mapQueueError(error ?? {}, 'Unable to acknowledge physical arrival.');
    }
    const mapped = mapQueueEntryRaw(data);
    void notifyQueueBoardSignal(mapped.departmentId);
    return mapped;
  },

  async startQueueService(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('start_queue_service', {
      p_queue_entry_id: input.queueEntryId,
      p_room_id: input.roomId || null,
      p_notes: input.notes?.trim() || null,
    });
    if (error || !data) {
      throw mapQueueError(error ?? {}, 'Unable to start queue service.');
    }
    const mapped = mapQueueEntryRaw(data);
    void notifyQueueBoardSignal(mapped.departmentId);
    return mapped;
  },

  async completeQueueService(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('complete_queue_service', {
      p_queue_entry_id: input.queueEntryId,
      p_notes: input.notes?.trim() || null,
    });
    if (error || !data) {
      throw mapQueueError(error ?? {}, 'Unable to complete queue service.');
    }
    const mapped = mapQueueEntryRaw(data);
    void notifyQueueBoardSignal(mapped.departmentId);
    return mapped;
  },

  async skipQueueEntry(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('skip_queue_entry', {
      p_queue_entry_id: input.queueEntryId,
      p_reason: input.reason.trim(),
      p_notes: input.notes?.trim() || null,
    });
    if (error || !data) {
      throw mapQueueError(error ?? {}, 'Unable to skip queue entry.');
    }
    const mapped = mapQueueEntryRaw(data);
    void notifyQueueBoardSignal(mapped.departmentId);
    return mapped;
  },

  async restoreQueueEntry(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('restore_queue_entry', {
      p_queue_entry_id: input.queueEntryId,
      p_reason: input.reason?.trim() || null,
      p_notes: input.notes?.trim() || null,
    });
    if (error || !data) {
      throw mapQueueError(error ?? {}, 'Unable to restore queue entry.');
    }
    const mapped = mapQueueEntryRaw(data);
    void notifyQueueBoardSignal(mapped.departmentId);
    return mapped;
  },

  async cancelQueueEntry(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('cancel_queue_entry', {
      p_queue_entry_id: input.queueEntryId,
      p_reason: input.reason.trim(),
      p_notes: input.notes?.trim() || null,
    });
    if (error || !data) {
      throw mapQueueError(error ?? {}, 'Unable to cancel queue entry.');
    }
    const mapped = mapQueueEntryRaw(data);
    void notifyQueueBoardSignal(mapped.departmentId);
    return mapped;
  },

  async assignQueueRoom(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('assign_queue_room', {
      p_queue_entry_id: input.queueEntryId,
      p_room_id: input.roomId,
      p_notes: input.notes?.trim() || null,
    });
    if (error || !data) {
      throw mapQueueError(error ?? {}, 'Unable to assign department room.');
    }
    const mapped = mapQueueEntryRaw(data);
    void notifyQueueBoardSignal(mapped.departmentId);
    return mapped;
  },

  async changeQueuePriority(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('change_queue_priority', {
      p_queue_entry_id: input.queueEntryId,
      p_new_priority: input.newPriority,
      p_reason: input.reason.trim(),
      p_notes: input.notes?.trim() || null,
    });
    if (error || !data) {
      throw mapQueueError(error ?? {}, 'Unable to change queue priority.');
    }
    const mapped = mapQueueEntryRaw(data);
    void notifyQueueBoardSignal(mapped.departmentId);
    return mapped;
  },

  async transferQueueEntry(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('transfer_queue_entry', {
      p_queue_entry_id: input.queueEntryId,
      p_target_department_id: input.targetDepartmentId,
      p_target_room_id: input.targetRoomId || null,
      p_reason: input.reason?.trim() || null,
      p_notes: input.notes?.trim() || null,
      p_priority: input.priority ?? null,
    });
    if (error || !data) {
      throw mapQueueError(error ?? {}, 'Unable to transfer queue entry.');
    }
    const payload = data as {
      previousEntry: QueueEntryTableRow;
      newEntry: QueueEntryTableRow;
    };
    const previousEntry = mapQueueEntryRaw(payload.previousEntry);
    const newEntry = mapQueueEntryRaw(payload.newEntry);
    void notifyQueueBoardSignal(previousEntry.departmentId);
    void notifyQueueBoardSignal(newEntry.departmentId);
    return { previousEntry, newEntry };
  },

  async listDisplayTokens(branchId, departmentId) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('list_queue_display_tokens', {
      p_branch_id: branchId,
      p_department_id: departmentId ?? null,
    });
    if (error) {
      throw mapQueueError(error, 'Unable to load waiting-room display tokens.');
    }
    return (data ?? []).map((row) => ({
      id: row.id,
      branchId: row.branch_id,
      departmentId: row.department_id,
      label: row.label,
      isActive: row.is_active,
      expiresAt: row.expires_at,
      lastUsedAt: row.last_used_at,
      createdAt: row.created_at,
    }));
  },

  async issueDisplayToken(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('issue_queue_display_token', {
      p_branch_id: input.branchId,
      p_department_id: input.departmentId,
      p_label: input.label?.trim() || null,
      p_expires_in_hours: input.expiresInHours ?? 24,
    });
    if (error || !data) {
      throw mapQueueError(
        error ?? {},
        'Unable to issue waiting-room display token.',
      );
    }
    return data as IssuedQueueDisplayToken;
  },

  async revokeDisplayTokens(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('revoke_queue_display_tokens', {
      p_branch_id: input.branchId,
      p_department_id: input.departmentId,
      p_token_id: input.tokenId ?? null,
    });
    if (error) {
      throw mapQueueError(
        error,
        'Unable to revoke waiting-room display tokens.',
      );
    }
    return data ?? 0;
  },

  async fetchAuthenticatedDisplay(branchCode, departmentCode) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc(
      'get_authenticated_queue_display',
      {
        p_branch_code: branchCode,
        p_department_code: departmentCode,
      },
    );
    if (error || !data) {
      throw mapQueueError(
        error ?? {},
        'Unable to load clinic waiting-room display.',
      );
    }
    return data as PublicQueueDisplayBoard;
  },

  async fetchPublicDisplay(branchCode, departmentCode, token) {
    const client = requireSupabaseClient();
    const { data, error } = await client.functions.invoke<{
      display?: PublicQueueDisplayBoard;
      error?: string;
    }>('queue-display', {
      body: { branchCode, departmentCode, token },
    });

    if (error) {
      throw new ServiceError({
        code: 'DISPLAY_AUTH_ERROR',
        message:
          error.message ||
          'Unable to verify waiting-room display kiosk token.',
        retryable: true,
      });
    }

    if (data?.error || !data?.display) {
      throw new ServiceError({
        code: 'DISPLAY_UNAVAILABLE',
        message:
          data?.error || 'Waiting-room display token is invalid or expired.',
        retryable: false,
      });
    }

    return data.display;
  },
};
