import { ServiceError } from '@/services/api/client';
import {
  getSupabaseClient,
  requireSupabaseClient,
  type Database,
} from '@/services/supabase/client';
import type {
  Appointment,
  AppointmentProviderOption,
  AppointmentStatus,
  AppointmentStatusHistoryEntry,
  CheckInPatientInput,
  CheckInPatientResult,
  CreateAppointmentInput,
  ReceptionBranchSummary,
  ReceptionVisit,
  RescheduleAppointmentInput,
  UpdateAppointmentStatusInput,
  UpdateVisitReceptionStatusInput,
} from '@/types/reception';

type AppointmentRow = Database['public']['Tables']['appointments']['Row'];
type HistoryRow =
  Database['public']['Tables']['appointment_status_history']['Row'];
type VisitRow = Database['public']['Tables']['visits']['Row'];

interface AppointmentEnrichRow extends AppointmentRow {
  patients?: {
    patient_number: string;
    full_name: string;
    phone: string;
  } | null;
}

interface VisitEnrichRow extends VisitRow {
  patients?: {
    patient_number: string;
    full_name: string;
    phone: string;
  } | null;
}

export interface ReceptionService {
  fetchBranchSummary(
    branchId: string,
    targetDate?: string,
  ): Promise<ReceptionBranchSummary>;
  fetchBranchProviders(branchId: string): Promise<AppointmentProviderOption[]>;
  fetchAppointments(filters: {
    branchId?: string;
    scheduledDate?: string;
    status?: AppointmentStatus | 'all';
    departmentId?: string;
    providerEmployeeId?: string;
  }): Promise<Appointment[]>;
  fetchAppointmentById(appointmentId: string): Promise<Appointment | null>;
  fetchAppointmentHistory(
    appointmentId: string,
  ): Promise<AppointmentStatusHistoryEntry[]>;
  fetchBranchVisits(filters: {
    branchId?: string;
    visitDate?: string;
  }): Promise<ReceptionVisit[]>;
  fetchVisitById(visitId: string): Promise<ReceptionVisit | null>;
  createAppointment(input: CreateAppointmentInput): Promise<Appointment>;
  updateAppointmentStatus(
    input: UpdateAppointmentStatusInput,
  ): Promise<Appointment>;
  rescheduleAppointment(
    input: RescheduleAppointmentInput,
  ): Promise<Appointment>;
  checkInPatient(input: CheckInPatientInput): Promise<CheckInPatientResult>;
  updateVisitReceptionStatus(
    input: UpdateVisitReceptionStatusInput,
  ): Promise<ReceptionVisit>;
}

function mapAppointment(
  row: AppointmentEnrichRow,
  registrationNumberById?: Map<string, string>,
  departmentNameById?: Map<string, string>,
): Appointment {
  return {
    id: row.id,
    appointmentNumber: row.appointment_number,
    patientId: row.patient_id,
    branchId: row.branch_id,
    branchRegistrationId: row.branch_registration_id,
    departmentId: row.department_id,
    providerEmployeeId: row.provider_employee_id,
    roomId: row.room_id,
    scheduledDate: row.scheduled_date,
    scheduledStartTime: row.scheduled_start_time,
    durationMinutes: row.duration_minutes,
    branchTimezone: row.branch_timezone,
    scheduledStartAt: row.scheduled_start_at,
    scheduledEndAt: row.scheduled_end_at,
    effectiveEndAt: row.effective_end_at,
    appointmentStatus: row.appointment_status,
    bookingSource: row.booking_source,
    reason: row.reason,
    notes: row.notes,
    rescheduleCount: row.reschedule_count,
    confirmedAt: row.confirmed_at,
    cancelledAt: row.cancelled_at,
    cancellationReason: row.cancellation_reason,
    noShowAt: row.no_show_at,
    checkedInAt: row.checked_in_at,
    completedAt: row.completed_at,
    visitId: row.visit_id,
    createdByEmployeeId: row.created_by_employee_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    patientName: row.patients?.full_name,
    patientNumber: row.patients?.patient_number,
    patientPhone: row.patients?.phone,
    registrationNumber: registrationNumberById?.get(row.branch_registration_id),
    departmentName: departmentNameById?.get(row.department_id),
  };
}

function mapHistory(row: HistoryRow): AppointmentStatusHistoryEntry {
  return {
    id: row.id,
    appointmentId: row.appointment_id,
    branchId: row.branch_id,
    previousStatus: row.previous_status,
    newStatus: row.new_status,
    previousStartAt: row.previous_start_at,
    newStartAt: row.new_start_at,
    reason: row.reason,
    notes: row.notes,
    changedByEmployeeId: row.changed_by_employee_id,
    changedAt: row.changed_at,
  };
}

function mapVisit(
  row: VisitEnrichRow,
  registrationNumberById?: Map<string, string>,
  departmentNameById?: Map<string, string>,
): ReceptionVisit {
  return {
    id: row.id,
    visitNumber: row.visit_number,
    patientId: row.patient_id,
    branchId: row.branch_id,
    branchRegistrationId: row.branch_registration_id,
    registrationRequestId: row.registration_request_id,
    appointmentId: row.appointment_id,
    departmentId: row.department_id,
    visitType: row.visit_type,
    visitSource: row.visit_source,
    visitStatus: row.visit_status,
    visitDate: row.visit_date,
    registeredAt: row.registered_at,
    checkedInAt: row.checked_in_at,
    checkedInByEmployeeId: row.checked_in_by_employee_id,
    chiefReason: row.chief_reason,
    notes: row.notes,
    cancellationReason: row.cancellation_reason,
    closedAt: row.closed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    patientName: row.patients?.full_name,
    patientNumber: row.patients?.patient_number,
    patientPhone: row.patients?.phone,
    registrationNumber: registrationNumberById?.get(row.branch_registration_id),
    departmentName: row.department_id
      ? departmentNameById?.get(row.department_id)
      : undefined,
  };
}

function mapReceptionError(
  error: { code?: string; message?: string },
  fallback: string,
): ServiceError {
  if (error.code === '42501') {
    return new ServiceError({
      code: 'FORBIDDEN',
      message:
        error.message ||
        'Insufficient branch or role permissions for reception operations.',
      retryable: false,
    });
  }
  if (error.code === 'P0001' || error.code === '22023') {
    return new ServiceError({
      code: 'VALIDATION_OR_RULE_BLOCKED',
      message: error.message || fallback,
      retryable: false,
    });
  }
  if (error.code === 'P0002') {
    return new ServiceError({
      code: 'NOT_FOUND',
      message: error.message || 'Requested reception record was not found.',
      retryable: false,
    });
  }
  if (error.code === '23505') {
    return new ServiceError({
      code: 'DUPLICATE_RECORD',
      message: error.message || 'A duplicate booking or visit already exists.',
      retryable: false,
    });
  }

  return new ServiceError({
    code: error.code || 'RECEPTION_SERVICE_ERROR',
    message: error.message || fallback,
    retryable: true,
  });
}

async function resolveLookups(
  registrationIds: string[],
  departmentIds: string[],
): Promise<{
  regMap: Map<string, string>;
  deptMap: Map<string, string>;
}> {
  const client = requireSupabaseClient();
  const regMap = new Map<string, string>();
  const deptMap = new Map<string, string>();

  const uniqueRegIds = Array.from(new Set(registrationIds.filter(Boolean)));
  const uniqueDeptIds = Array.from(new Set(departmentIds.filter(Boolean)));

  const [regsRes, deptsRes] = await Promise.all([
    uniqueRegIds.length > 0
      ? client
          .from('patient_branch_registrations')
          .select('id, registration_number')
          .in('id', uniqueRegIds)
      : Promise.resolve({ data: [], error: null }),
    uniqueDeptIds.length > 0
      ? client.from('departments').select('id, name').in('id', uniqueDeptIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  for (const r of regsRes.data ?? []) {
    regMap.set(r.id, r.registration_number);
  }
  for (const d of deptsRes.data ?? []) {
    deptMap.set(d.id, d.name);
  }

  return { regMap, deptMap };
}

export function subscribeToBranchReceptionRealtime(
  branchId: string | undefined,
  onSync: () => void,
): () => void {
  const client = getSupabaseClient();
  if (!client || !branchId) {
    return () => undefined;
  }

  const channel = client
    .channel(`reception-branch-${branchId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'appointments',
        filter: `branch_id=eq.${branchId}`,
      },
      onSync,
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'visits',
        filter: `branch_id=eq.${branchId}`,
      },
      onSync,
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'registration_requests',
        filter: `branch_id=eq.${branchId}`,
      },
      onSync,
    )
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}

export const supabaseReceptionService: ReceptionService = {
  async fetchBranchSummary(branchId, targetDate) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('get_reception_branch_summary', {
      p_branch_id: branchId,
      p_date: targetDate ?? null,
    });
    if (error || !data) {
      throw mapReceptionError(
        error ?? {},
        'Unable to load reception branch summary.',
      );
    }
    return data as ReceptionBranchSummary;
  },

  async fetchBranchProviders(branchId) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc(
      'list_branch_appointment_providers',
      { p_branch_id: branchId },
    );
    if (error) {
      throw mapReceptionError(
        error,
        'Unable to load schedulable providers for this branch.',
      );
    }
    return (data ?? []).map((row) => ({
      employeeId: row.employee_id,
      fullName: row.full_name,
      jobTitle: row.job_title,
      roleCodes: row.role_codes ?? [],
    }));
  },

  async fetchAppointments(filters) {
    const client = requireSupabaseClient();
    let query = client
      .from('appointments')
      .select('*, patients(patient_number, full_name, phone)')
      .order('scheduled_start_at', { ascending: true })
      .limit(200);

    if (filters.branchId) {
      query = query.eq('branch_id', filters.branchId);
    }
    if (filters.scheduledDate) {
      query = query.eq('scheduled_date', filters.scheduledDate);
    }
    if (filters.status && filters.status !== 'all') {
      query = query.eq('appointment_status', filters.status);
    }
    if (filters.departmentId) {
      query = query.eq('department_id', filters.departmentId);
    }
    if (filters.providerEmployeeId) {
      query = query.eq('provider_employee_id', filters.providerEmployeeId);
    }

    const { data, error } = await query;
    if (error) {
      throw mapReceptionError(error, 'Unable to load appointments.');
    }

    const rows = (data ?? []) as unknown as AppointmentEnrichRow[];
    const { regMap, deptMap } = await resolveLookups(
      rows.map((r) => r.branch_registration_id),
      rows.map((r) => r.department_id),
    );
    return rows.map((row) => mapAppointment(row, regMap, deptMap));
  },

  async fetchAppointmentById(appointmentId) {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('appointments')
      .select('*, patients(patient_number, full_name, phone)')
      .eq('id', appointmentId)
      .maybeSingle();

    if (error) {
      throw mapReceptionError(error, 'Unable to load appointment details.');
    }
    if (!data) return null;

    const row = data as unknown as AppointmentEnrichRow;
    const { regMap, deptMap } = await resolveLookups(
      [row.branch_registration_id],
      [row.department_id],
    );
    return mapAppointment(row, regMap, deptMap);
  },

  async fetchAppointmentHistory(appointmentId) {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('appointment_status_history')
      .select('*')
      .eq('appointment_id', appointmentId)
      .order('changed_at', { ascending: false });

    if (error) {
      throw mapReceptionError(error, 'Unable to load appointment history.');
    }
    return (data ?? []).map(mapHistory);
  },

  async fetchBranchVisits(filters) {
    const client = requireSupabaseClient();
    let query = client
      .from('visits')
      .select('*, patients(patient_number, full_name, phone)')
      .order('registered_at', { ascending: false })
      .limit(150);

    if (filters.branchId) {
      query = query.eq('branch_id', filters.branchId);
    }
    if (filters.visitDate) {
      query = query.eq('visit_date', filters.visitDate);
    }

    const { data, error } = await query;
    if (error) {
      throw mapReceptionError(error, 'Unable to load branch visits.');
    }

    const rows = (data ?? []) as unknown as VisitEnrichRow[];
    const { regMap, deptMap } = await resolveLookups(
      rows.map((r) => r.branch_registration_id),
      rows.map((r) => r.department_id ?? ''),
    );
    return rows.map((row) => mapVisit(row, regMap, deptMap));
  },

  async fetchVisitById(visitId) {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('visits')
      .select('*, patients(patient_number, full_name, phone)')
      .eq('id', visitId)
      .maybeSingle();

    if (error) {
      throw mapReceptionError(error, 'Unable to load visit details.');
    }
    if (!data) return null;

    const row = data as unknown as VisitEnrichRow;
    const { regMap, deptMap } = await resolveLookups(
      [row.branch_registration_id],
      row.department_id ? [row.department_id] : [],
    );
    return mapVisit(row, regMap, deptMap);
  },

  async createAppointment(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('create_appointment', {
      p_branch_id: input.branchId,
      p_patient_id: input.patientId,
      p_department_id: input.departmentId,
      p_scheduled_date: input.scheduledDate,
      p_scheduled_start_time: input.scheduledStartTime,
      p_duration_minutes: input.durationMinutes,
      p_provider_employee_id: input.providerEmployeeId || null,
      p_reason: input.reason.trim(),
      p_notes: input.notes?.trim() || null,
      p_booking_source: input.bookingSource ?? 'reception',
      p_room_id: input.roomId || null,
      p_override_unconfigured_schedule: Boolean(input.overrideUnconfiguredSchedule),
      p_override_reason: input.overrideReason?.trim() || null,
    });

    if (error || !data) {
      throw mapReceptionError(error ?? {}, 'Unable to create appointment.');
    }
    return mapAppointment(data);
  },

  async updateAppointmentStatus(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('update_appointment_status', {
      p_appointment_id: input.appointmentId,
      p_new_status: input.newStatus,
      p_reason: input.reason?.trim() || null,
      p_notes: input.notes?.trim() || null,
    });

    if (error || !data) {
      throw mapReceptionError(
        error ?? {},
        'Unable to update appointment status.',
      );
    }
    return mapAppointment(data);
  },

  async rescheduleAppointment(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('reschedule_appointment', {
      p_appointment_id: input.appointmentId,
      p_new_date: input.newDate,
      p_new_start_time: input.newStartTime,
      p_duration_minutes: input.durationMinutes ?? null,
      p_new_department_id: input.newDepartmentId || null,
      p_new_provider_employee_id: input.newProviderEmployeeId || null,
      p_reason: input.reason.trim(),
      p_notes: input.notes?.trim() || null,
      p_new_room_id: input.newRoomId || null,
      p_clear_room: Boolean(input.clearRoom),
      p_override_unconfigured_schedule: Boolean(input.overrideUnconfiguredSchedule),
      p_override_reason: input.overrideReason?.trim() || null,
    });

    if (error || !data) {
      throw mapReceptionError(
        error ?? {},
        'Unable to reschedule appointment.',
      );
    }
    return mapAppointment(data);
  },

  async checkInPatient(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('check_in_patient', {
      p_branch_id: input.branchId,
      p_patient_id: input.patientId,
      p_branch_registration_id: input.branchRegistrationId || null,
      p_appointment_id: input.appointmentId || null,
      p_department_id: input.departmentId || null,
      p_chief_reason: input.chiefReason?.trim() || null,
      p_notes: input.notes?.trim() || null,
      p_initial_visit_status: input.initialVisitStatus ?? 'checked_in',
      p_visit_type: input.visitType || null,
      p_allow_repeat_same_day_visit: Boolean(input.allowRepeatSameDayVisit),
      p_repeat_visit_reason: input.repeatVisitReason?.trim() || null,
      p_idempotency_key: input.idempotencyKey?.trim() || null,
      p_create_queue_entry: input.createQueueEntry ?? true,
      p_queue_priority: input.queuePriority ?? 'normal',
    });

    if (error || !data) {
      throw mapReceptionError(error ?? {}, 'Unable to complete patient check-in.');
    }
    return data as CheckInPatientResult;
  },

  async updateVisitReceptionStatus(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('update_visit_reception_status', {
      p_visit_id: input.visitId,
      p_new_status: input.newStatus,
      p_reason: input.reason?.trim() || null,
      p_notes: input.notes?.trim() || null,
    });

    if (error || !data) {
      throw mapReceptionError(
        error ?? {},
        'Unable to update visit reception status.',
      );
    }
    return mapVisit(data);
  },
};
