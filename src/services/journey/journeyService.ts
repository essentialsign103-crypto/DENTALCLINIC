import { ServiceError } from '@/services/api/client';
import {
  getSupabaseClient,
  requireSupabaseClient,
  type Database,
} from '@/services/supabase/client';
import type {
  CreateDepartmentOrderInput,
  DepartmentOrderItem,
  DepartmentOrderStatusValue,
  JourneyEventItem,
  JourneyStatusValue,
  OrderEventItem,
  OrderTypeValue,
  PatientJourneyDetail,
  PatientJourneySummary,
  RecordTriageAssessmentInput,
  TransitionDepartmentOrderInput,
  TriageAssessmentItem,
  UpsertWorkflowTransitionInput,
  WorkflowTransitionItem,
} from '@/types/journey';

export interface JourneyService {
  fetchBranchWorkflowTransitions(
    branchId: string,
  ): Promise<WorkflowTransitionItem[]>;
  upsertWorkflowTransition(
    input: UpsertWorkflowTransitionInput,
  ): Promise<WorkflowTransitionItem>;
  fetchBranchJourneys(
    branchId: string,
    includeTerminal?: boolean,
  ): Promise<PatientJourneySummary[]>;
  fetchJourneyByVisitId(visitId: string): Promise<PatientJourneyDetail | null>;
  fetchJourneyEvents(journeyId: string): Promise<JourneyEventItem[]>;
  fetchBranchDepartmentOrders(filters: {
    branchId: string;
    departmentId?: string;
    includeTerminal?: boolean;
  }): Promise<DepartmentOrderItem[]>;
  fetchOrderEvents(orderId: string): Promise<OrderEventItem[]>;
  fetchTriageAssessments(visitId: string): Promise<TriageAssessmentItem[]>;
  createDepartmentOrder(
    input: CreateDepartmentOrderInput,
  ): Promise<Database['public']['Tables']['department_orders']['Row']>;
  transitionDepartmentOrder(input: TransitionDepartmentOrderInput): Promise<{
    order: Database['public']['Tables']['department_orders']['Row'];
    returnOrder:
      | Database['public']['Tables']['department_orders']['Row']
      | null;
  }>;
  escalateJourneyPriority(input: {
    journeyId: string;
    priority: 'normal' | 'priority' | 'urgent' | 'emergency';
    reason: string;
  }): Promise<PatientJourneyDetail>;
  recordTriageAssessment(
    input: RecordTriageAssessmentInput,
  ): Promise<TriageAssessmentItem>;
  completePatientVisitJourney(input: {
    journeyId: string;
    completionNotes?: string;
    cancelRemainingOpen?: boolean;
    cancelReason?: string;
  }): Promise<PatientJourneyDetail>;
}

function mapJourneyError(error: unknown, fallback: string): ServiceError {
  if (error instanceof ServiceError) return error;
  const err = error as { code?: string; message?: string; details?: string };
  const msg = err?.message || fallback;
  const code = err?.code || 'JOURNEY_OPERATION_FAILED';
  return new ServiceError({
    code,
    message: msg,
    details: err?.details,
    retryable: false,
  });
}

function mapJourneyDetail(
  row: Database['public']['Tables']['patient_journeys']['Row'],
): PatientJourneyDetail {
  return {
    id: row.id,
    branchId: row.branch_id,
    patientId: row.patient_id,
    visitId: row.visit_id,
    workflowDefinitionId: row.workflow_definition_id,
    journeyStatus: row.journey_status as JourneyStatusValue,
    priority: row.priority,
    priorityReason: row.priority_reason,
    priorityChangedAt: row.priority_changed_at,
    currentDepartmentId: row.current_department_id,
    currentRoomId: row.current_room_id,
    currentQueueEntryId: row.current_queue_entry_id,
    currentOrderId: row.current_order_id,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    completionNotes: row.completion_notes,
    cancelledAt: row.cancelled_at,
    cancellationReason: row.cancellation_reason,
  };
}

function mapTriageAssessment(
  row: Database['public']['Tables']['triage_assessments']['Row'],
): TriageAssessmentItem {
  return {
    id: row.id,
    branchId: row.branch_id,
    patientId: row.patient_id,
    visitId: row.visit_id,
    journeyId: row.journey_id,
    orderId: row.order_id,
    triageDepartmentId: row.triage_department_id,
    chiefComplaint: row.chief_complaint,
    painScore: row.pain_score,
    temperatureC: row.temperature_c,
    systolicBp: row.systolic_bp,
    diastolicBp: row.diastolic_bp,
    pulseBpm: row.pulse_bpm,
    allergyAlert: row.allergy_alert,
    allergySummary: row.allergy_summary,
    triageUrgency: row.triage_urgency,
    assessmentNotes: row.assessment_notes,
    recordedAt: row.recorded_at,
  };
}

export function subscribeToBranchJourneyRealtime(
  branchId: string | undefined,
  onSync: () => void,
): () => void {
  const client = getSupabaseClient();
  if (!client || !branchId) {
    return () => undefined;
  }

  const channel = client
    .channel(`journey-branch-${branchId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'patient_journeys',
        filter: `branch_id=eq.${branchId}`,
      },
      onSync,
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'department_orders',
        filter: `branch_id=eq.${branchId}`,
      },
      onSync,
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'journey_events',
        filter: `branch_id=eq.${branchId}`,
      },
      onSync,
    )
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}

export const supabaseJourneyService: JourneyService = {
  async fetchBranchWorkflowTransitions(branchId) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc(
      'list_branch_workflow_transitions',
      { p_branch_id: branchId },
    );
    if (error) {
      throw mapJourneyError(
        error,
        'Unable to load configurable workflow transitions.',
      );
    }
    return (data ?? []).map((row) => ({
      transitionId: row.transition_id,
      workflowDefinitionId: row.workflow_definition_id,
      workflowName: row.workflow_name,
      fromDepartmentType: row.from_department_type,
      toDepartmentType: row.to_department_type,
      transitionLabel: row.transition_label,
      defaultOrderType: row.default_order_type as OrderTypeValue,
      requiresClinicalReason: row.requires_clinical_reason,
      isReturnTransition: row.is_return_transition,
      isActive: row.is_active,
      sortOrder: row.sort_order,
    }));
  },

  async upsertWorkflowTransition(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('upsert_workflow_transition', {
      p_branch_id: input.branchId,
      p_from_department_type: input.fromDepartmentType,
      p_to_department_type: input.toDepartmentType,
      p_transition_label: input.transitionLabel.trim(),
      p_default_order_type: input.defaultOrderType,
      p_requires_clinical_reason: input.requiresClinicalReason ?? true,
      p_is_return_transition: input.isReturnTransition ?? false,
      p_is_active: input.isActive ?? true,
      p_sort_order: input.sortOrder ?? 100,
    });
    if (error || !data) {
      throw mapJourneyError(
        error ?? {},
        'Unable to save workflow transition configuration.',
      );
    }
    return {
      transitionId: data.id,
      workflowDefinitionId: data.workflow_definition_id,
      workflowName: 'Active Workflow',
      fromDepartmentType: data.from_department_type,
      toDepartmentType: data.to_department_type,
      transitionLabel: data.transition_label,
      defaultOrderType: data.default_order_type as OrderTypeValue,
      requiresClinicalReason: data.requires_clinical_reason,
      isReturnTransition: data.is_return_transition,
      isActive: data.is_active,
      sortOrder: data.sort_order,
    };
  },

  async fetchBranchJourneys(branchId, includeTerminal = false) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('list_branch_patient_journeys', {
      p_branch_id: branchId,
      p_include_terminal: includeTerminal,
    });
    if (error) {
      throw mapJourneyError(error, 'Unable to load branch patient journeys.');
    }
    return (data ?? []).map((row) => ({
      journeyId: row.journey_id,
      visitId: row.visit_id,
      visitNumber: row.visit_number,
      visitStatus: row.visit_status,
      patientId: row.patient_id,
      patientNumber: row.patient_number,
      patientName: row.patient_name,
      journeyStatus: row.journey_status as JourneyStatusValue,
      priority: row.priority,
      priorityReason: row.priority_reason,
      currentDepartmentId: row.current_department_id,
      currentDepartmentName: row.current_department_name,
      currentDepartmentType: row.current_department_type,
      currentRoomId: row.current_room_id,
      currentRoomName: row.current_room_name,
      currentQueueNumber: row.current_queue_number,
      currentQueueStatus: row.current_queue_status,
      openOrdersCount: Number(row.open_orders_count ?? 0),
      completedOrdersCount: Number(row.completed_orders_count ?? 0),
      startedAt: row.started_at,
      completedAt: row.completed_at,
    }));
  },

  async fetchJourneyByVisitId(visitId) {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('patient_journeys')
      .select('*')
      .eq('visit_id', visitId)
      .maybeSingle();
    if (error) {
      throw mapJourneyError(error, 'Unable to load visit journey.');
    }
    return data ? mapJourneyDetail(data) : null;
  },

  async fetchJourneyEvents(journeyId) {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('journey_events')
      .select('*')
      .eq('journey_id', journeyId)
      .order('occurred_at', { ascending: false });
    if (error) {
      throw mapJourneyError(error, 'Unable to load journey timeline events.');
    }
    return (data ?? []).map((row) => ({
      id: row.id,
      journeyId: row.journey_id,
      branchId: row.branch_id,
      visitId: row.visit_id,
      departmentId: row.department_id,
      roomId: row.room_id,
      orderId: row.order_id,
      queueEntryId: row.queue_entry_id,
      eventType: row.event_type,
      summary: row.summary,
      metadata: row.metadata ?? {},
      occurredAt: row.occurred_at,
    }));
  },

  async fetchBranchDepartmentOrders(filters) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc(
      'list_branch_department_orders',
      {
        p_branch_id: filters.branchId,
        p_department_id: filters.departmentId || null,
        p_include_terminal: Boolean(filters.includeTerminal),
      },
    );
    if (error) {
      throw mapJourneyError(
        error,
        'Unable to load digital department orders.',
      );
    }
    return (data ?? []).map((row) => ({
      orderId: row.order_id,
      orderNumber: row.order_number,
      visitId: row.visit_id,
      visitNumber: row.visit_number,
      journeyId: row.journey_id,
      patientId: row.patient_id,
      patientNumber: row.patient_number,
      patientName: row.patient_name,
      originDepartmentId: row.origin_department_id,
      originDepartmentName: row.origin_department_name,
      originRoomId: row.origin_room_id,
      originRoomName: row.origin_room_name,
      destinationDepartmentId: row.destination_department_id,
      destinationDepartmentName: row.destination_department_name,
      destinationDepartmentType: row.destination_department_type,
      destinationRoomId: row.destination_room_id,
      destinationRoomName: row.destination_room_name,
      orderingEmployeeId: row.ordering_employee_id,
      orderingEmployeeName: row.ordering_employee_name,
      queueEntryId: row.queue_entry_id,
      queueNumber: row.queue_number,
      queueStatus: row.queue_status,
      parentOrderId: row.parent_order_id,
      isReturnReferral: row.is_return_referral,
      orderType: row.order_type as OrderTypeValue,
      requestedService: row.requested_service,
      clinicalReason: row.clinical_reason,
      instructions: row.instructions,
      priority: row.priority,
      priorityReason: row.priority_reason,
      orderStatus: row.order_status as DepartmentOrderStatusValue,
      completionNotes: row.completion_notes,
      clinicalResponseSummary: row.clinical_response_summary,
      rejectionReason: row.rejection_reason,
      cancellationReason: row.cancellation_reason,
      createdAt: row.created_at,
      sentAt: row.sent_at,
      acknowledgedAt: row.acknowledged_at,
      patientArrivedAt: row.patient_arrived_at,
      serviceStartedAt: row.service_started_at,
      completedAt: row.completed_at,
    }));
  },

  async fetchOrderEvents(orderId) {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('order_events')
      .select('*')
      .eq('order_id', orderId)
      .order('occurred_at', { ascending: false });
    if (error) {
      throw mapJourneyError(error, 'Unable to load order audit events.');
    }
    return (data ?? []).map((row) => ({
      id: row.id,
      orderId: row.order_id,
      previousStatus: row.previous_status,
      newStatus: row.new_status,
      eventType: row.event_type,
      reason: row.reason,
      notes: row.notes,
      occurredAt: row.occurred_at,
    }));
  },

  async fetchTriageAssessments(visitId) {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('triage_assessments')
      .select('*')
      .eq('visit_id', visitId)
      .order('recorded_at', { ascending: false });
    if (error) {
      throw mapJourneyError(error, 'Unable to load triage assessments.');
    }
    return (data ?? []).map(mapTriageAssessment);
  },

  async createDepartmentOrder(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('create_department_order', {
      p_branch_id: input.branchId,
      p_visit_id: input.visitId,
      p_origin_department_id: input.originDepartmentId,
      p_destination_department_id: input.destinationDepartmentId,
      p_order_type: input.orderType,
      p_requested_service: input.requestedService.trim(),
      p_clinical_reason: input.clinicalReason.trim(),
      p_origin_room_id: input.originRoomId || null,
      p_destination_room_id: input.destinationRoomId || null,
      p_assigned_employee_id: input.assignedEmployeeId || null,
      p_instructions: input.instructions?.trim() || null,
      p_priority: input.priority ?? 'normal',
      p_priority_reason: input.priorityReason?.trim() || null,
      p_send_immediately: input.sendImmediately ?? true,
      p_enqueue_destination: input.enqueueDestination ?? true,
      p_parent_order_id: input.parentOrderId || null,
      p_is_return_referral: input.isReturnReferral ?? false,
      p_return_to_department_id: input.returnToDepartmentId || null,
      p_return_to_room_id: input.returnToRoomId || null,
      p_allow_duplicate: input.allowDuplicate ?? false,
      p_idempotency_key: input.idempotencyKey?.trim() || null,
    });
    if (error || !data) {
      throw mapJourneyError(error ?? {}, 'Unable to create department order.');
    }
    return data;
  },

  async transitionDepartmentOrder(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('transition_department_order', {
      p_order_id: input.orderId,
      p_target_status: input.targetStatus,
      p_room_id: input.roomId || null,
      p_reason: input.reason?.trim() || null,
      p_completion_notes: input.completionNotes?.trim() || null,
      p_clinical_response_summary:
        input.clinicalResponseSummary?.trim() || null,
      p_create_return_referral: input.createReturnReferral ?? false,
      p_return_service: input.returnService?.trim() || null,
      p_return_clinical_reason: input.returnClinicalReason?.trim() || null,
    });
    if (error || !data) {
      throw mapJourneyError(
        error ?? {},
        'Unable to update department order status.',
      );
    }
    const payload = data as {
      order: Database['public']['Tables']['department_orders']['Row'];
      return_order: Database['public']['Tables']['department_orders']['Row'] | null;
    };
    return {
      order: payload.order,
      returnOrder: payload.return_order ?? null,
    };
  },

  async escalateJourneyPriority(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('escalate_journey_priority', {
      p_journey_id: input.journeyId,
      p_priority: input.priority,
      p_reason: input.reason.trim(),
    });
    if (error || !data) {
      throw mapJourneyError(error ?? {}, 'Unable to update journey priority.');
    }
    return mapJourneyDetail(data);
  },

  async recordTriageAssessment(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('record_triage_assessment', {
      p_branch_id: input.branchId,
      p_visit_id: input.visitId,
      p_triage_department_id: input.triageDepartmentId,
      p_chief_complaint: input.chiefComplaint.trim(),
      p_pain_score: input.painScore ?? null,
      p_temperature_c: input.temperatureC ?? null,
      p_systolic_bp: input.systolicBp ?? null,
      p_diastolic_bp: input.diastolicBp ?? null,
      p_pulse_bpm: input.pulseBpm ?? null,
      p_allergy_alert: input.allergyAlert ?? false,
      p_allergy_summary: input.allergySummary?.trim() || null,
      p_triage_urgency: input.triageUrgency ?? 'normal',
      p_assessment_notes: input.assessmentNotes?.trim() || null,
      p_order_id: input.orderId || null,
    });
    if (error || !data) {
      throw mapJourneyError(
        error ?? {},
        'Unable to save triage assessment.',
      );
    }
    return mapTriageAssessment(data);
  },

  async completePatientVisitJourney(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc(
      'complete_patient_visit_journey',
      {
        p_journey_id: input.journeyId,
        p_completion_notes: input.completionNotes?.trim() || null,
        p_cancel_remaining_open: input.cancelRemainingOpen ?? false,
        p_cancel_reason: input.cancelReason?.trim() || null,
      },
    );
    if (error || !data) {
      throw mapJourneyError(
        error ?? {},
        'Unable to complete patient visit journey.',
      );
    }
    return mapJourneyDetail(data);
  },
};
