import { ServiceError } from '@/services/api/client';
import {
  getSupabaseClient,
  requireSupabaseClient,
  type Database,
} from '@/services/supabase/client';
import type { Branch, Department, Room } from '@/types/organization';
import type {
  AppointmentResourceReservation,
  AppointmentSlotOption,
  BranchWorkingHour,
  ClinicianAvailabilityHour,
  ClinicianAvailabilityProfile,
  CreateScheduleExceptionInput,
  DayOfWeek,
  DepartmentWorkingHour,
  EmployeeWorkingHour,
  ExceptionScopeType,
  ReviewScheduleExceptionInput,
  RoomWorkingHour,
  SchedulableClinician,
  ScheduleException,
  SchedulingConfigurationStatus,
  SetEmployeeWorkingHoursInput,
  UpsertBranchScheduleSettingsInput,
  UpsertClinicianAvailabilityProfileInput,
  UpsertDepartmentScheduleSettingsInput,
  UpsertRoomScheduleSettingsInput,
  WorkingPeriodInput,
} from '@/types/scheduling';

type BranchRow = Database['public']['Tables']['branches']['Row'];
type DepartmentRow = Database['public']['Tables']['departments']['Row'];
type RoomRow = Database['public']['Tables']['rooms']['Row'];
type BranchWhRow = Database['public']['Tables']['branch_working_hours']['Row'];
type DeptWhRow = Database['public']['Tables']['department_working_hours']['Row'];
type EmpWhRow = Database['public']['Tables']['employee_working_hours']['Row'];
type ClinProfileRow =
  Database['public']['Tables']['clinician_availability_profiles']['Row'];
type ClinWhRow =
  Database['public']['Tables']['clinician_availability_hours']['Row'];
type RoomWhRow = Database['public']['Tables']['room_working_hours']['Row'];
type ArrRow =
  Database['public']['Tables']['appointment_resource_reservations']['Row'];

export interface SchedulingService {
  fetchBranchWorkingHours(branchId: string): Promise<BranchWorkingHour[]>;
  upsertBranchScheduleSettings(
    input: UpsertBranchScheduleSettingsInput,
  ): Promise<Branch>;
  setBranchWorkingHours(
    branchId: string,
    periods: WorkingPeriodInput[],
  ): Promise<BranchWorkingHour[]>;

  fetchDepartmentWorkingHours(
    branchId: string,
    departmentId: string,
  ): Promise<DepartmentWorkingHour[]>;
  upsertDepartmentScheduleSettings(
    input: UpsertDepartmentScheduleSettingsInput,
  ): Promise<Department>;
  setDepartmentWorkingHours(
    branchId: string,
    departmentId: string,
    periods: WorkingPeriodInput[],
  ): Promise<DepartmentWorkingHour[]>;

  fetchEmployeeWorkingHours(
    employeeId: string,
    branchId?: string,
  ): Promise<EmployeeWorkingHour[]>;
  setEmployeeWorkingHours(
    input: SetEmployeeWorkingHoursInput,
  ): Promise<EmployeeWorkingHour[]>;

  fetchClinicianProfiles(
    branchId: string,
    employeeId?: string,
  ): Promise<ClinicianAvailabilityProfile[]>;
  fetchClinicianAvailabilityHours(
    clinicianProfileId: string,
  ): Promise<ClinicianAvailabilityHour[]>;
  upsertClinicianAvailabilityProfile(
    input: UpsertClinicianAvailabilityProfileInput,
  ): Promise<ClinicianAvailabilityProfile>;

  fetchRoomWorkingHours(
    branchId: string,
    roomId: string,
  ): Promise<RoomWorkingHour[]>;
  upsertRoomScheduleSettings(
    input: UpsertRoomScheduleSettingsInput,
  ): Promise<Room>;

  fetchScheduleExceptions(filters: {
    branchId: string;
    scopeType?: ExceptionScopeType;
    departmentId?: string;
    employeeId?: string;
    roomId?: string;
    startDate?: string;
    endDate?: string;
    includeUnapproved?: boolean;
  }): Promise<ScheduleException[]>;
  createScheduleException(
    input: CreateScheduleExceptionInput,
  ): Promise<ScheduleException>;
  reviewScheduleException(
    input: ReviewScheduleExceptionInput,
  ): Promise<ScheduleException>;

  fetchSchedulableClinicians(
    branchId: string,
    departmentId?: string,
  ): Promise<SchedulableClinician[]>;
  fetchAvailableAppointmentSlots(filters: {
    branchId: string;
    departmentId: string;
    date: string;
    durationMinutes?: number;
    providerEmployeeId?: string | null;
    roomId?: string | null;
    patientId?: string | null;
    excludeAppointmentId?: string | null;
  }): Promise<AppointmentSlotOption[]>;
  fetchBranchReservations(
    branchId: string,
    startIso: string,
    endIso: string,
  ): Promise<AppointmentResourceReservation[]>;
  fetchSchedulingConfigurationStatus?(filters: {
    branchId: string;
    departmentId?: string | null;
    providerEmployeeId?: string | null;
    roomId?: string | null;
  }): Promise<SchedulingConfigurationStatus>;
}

function mapSchedulingError(
  error: { code?: string; message?: string },
  fallback: string,
): ServiceError {
  if (error.code === '42501') {
    return new ServiceError({
      code: 'FORBIDDEN',
      message:
        error.message ||
        'Insufficient branch or role permissions for scheduling configuration.',
      retryable: false,
    });
  }
  if (error.code === 'P0001' || error.code === '22023' || error.code === '23P01') {
    return new ServiceError({
      code: 'SCHEDULING_RULE_CONFLICT',
      message: error.message || fallback,
      retryable: false,
    });
  }
  if (error.code === 'P0002') {
    return new ServiceError({
      code: 'NOT_FOUND',
      message: error.message || 'Requested scheduling record was not found.',
      retryable: false,
    });
  }
  return new ServiceError({
    code: error.code || 'SCHEDULING_SERVICE_ERROR',
    message: error.message || fallback,
    retryable: true,
  });
}

function mapBranchRow(row: BranchRow): Branch {
  return {
    id: row.id,
    organizationId: row.organization_id,
    code: row.code,
    name: row.name,
    city: row.city,
    region: row.region,
    addressLine: row.address_line,
    phone: row.phone,
    email: row.email,
    timezone: row.timezone,
    requireExplicitSchedule: row.require_explicit_schedule,
    defaultSlotIntervalMinutes: row.default_slot_interval_minutes,
    isActive: row.is_active,
    isPlaceholderContact: row.is_placeholder_contact,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapDepartmentRow(row: DepartmentRow): Department {
  return {
    id: row.id,
    branchId: row.branch_id,
    code: row.code,
    name: row.name,
    departmentType: row.department_type,
    queuePrefix: row.queue_prefix,
    requireExplicitSchedule: row.require_explicit_schedule,
    roomReservationMode: row.room_reservation_mode,
    defaultSlotIntervalMinutes: row.default_slot_interval_minutes,
    defaultAppointmentDurationMinutes: row.default_appointment_duration_minutes,
    bufferMinutes: row.buffer_minutes,
    description: row.description,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapRoomRow(row: RoomRow): Room {
  return {
    id: row.id,
    branchId: row.branch_id,
    departmentId: row.department_id,
    roomCode: row.room_code,
    name: row.name,
    roomType: row.room_type,
    floorLabel: row.floor_label,
    isActive: row.is_active,
    isAvailable: row.is_available,
    isReservable: row.is_reservable,
    requireExplicitSchedule: row.require_explicit_schedule,
    availabilityNotes: row.availability_notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapBranchWh(row: BranchWhRow): BranchWorkingHour {
  return {
    id: row.id,
    branchId: row.branch_id,
    dayOfWeek: row.day_of_week as DayOfWeek,
    periodType: row.period_type,
    isClosedDay: row.is_closed_day,
    startTime: row.start_time,
    endTime: row.end_time,
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to,
    notes: row.notes,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapDeptWh(row: DeptWhRow): DepartmentWorkingHour {
  return {
    id: row.id,
    branchId: row.branch_id,
    departmentId: row.department_id,
    dayOfWeek: row.day_of_week as DayOfWeek,
    periodType: row.period_type,
    isClosedDay: row.is_closed_day,
    startTime: row.start_time,
    endTime: row.end_time,
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to,
    notes: row.notes,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapEmpWh(row: EmpWhRow): EmployeeWorkingHour {
  return {
    id: row.id,
    employeeId: row.employee_id,
    branchId: row.branch_id,
    departmentId: row.department_id,
    dayOfWeek: row.day_of_week as DayOfWeek,
    periodType: row.period_type,
    isClosedDay: row.is_closed_day,
    startTime: row.start_time,
    endTime: row.end_time,
    shiftLabel: row.shift_label,
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to,
    scheduleStatus: row.schedule_status,
    notes: row.notes,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapClinProfile(row: ClinProfileRow): ClinicianAvailabilityProfile {
  return {
    id: row.id,
    employeeId: row.employee_id,
    branchId: row.branch_id,
    departmentId: row.department_id,
    acceptsAppointments: row.accepts_appointments,
    requireExplicitSchedule: row.require_explicit_schedule,
    slotIntervalMinutes: row.slot_interval_minutes,
    defaultDurationMinutes: row.default_duration_minutes,
    bufferMinutes: row.buffer_minutes,
    notes: row.notes,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapClinWh(row: ClinWhRow): ClinicianAvailabilityHour {
  return {
    id: row.id,
    clinicianProfileId: row.clinician_profile_id,
    dayOfWeek: row.day_of_week as DayOfWeek,
    periodType: row.period_type,
    isClosedDay: row.is_closed_day,
    startTime: row.start_time,
    endTime: row.end_time,
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to,
    notes: row.notes,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapRoomWh(row: RoomWhRow): RoomWorkingHour {
  return {
    id: row.id,
    branchId: row.branch_id,
    departmentId: row.department_id,
    roomId: row.room_id,
    dayOfWeek: row.day_of_week as DayOfWeek,
    periodType: row.period_type,
    isClosedDay: row.is_closed_day,
    startTime: row.start_time,
    endTime: row.end_time,
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to,
    notes: row.notes,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapExceptionRow(
  row: Omit<
    Database['public']['Tables']['schedule_exceptions']['Row'],
    'created_by_employee_id' | 'reviewed_by_employee_id'
  > & {
    created_by_employee_id?: string | null;
    reviewed_by_employee_id?: string | null;
    employee_name?: string | null;
    room_name?: string | null;
  },
): ScheduleException {
  return {
    id: row.id,
    scopeType: row.scope_type,
    exceptionType: row.exception_type,
    branchId: row.branch_id,
    departmentId: row.department_id,
    employeeId: row.employee_id,
    employeeName: row.employee_name ?? null,
    roomId: row.room_id,
    roomName: row.room_name ?? null,
    isFullDay: row.is_full_day,
    startDate: row.start_date,
    endDate: row.end_date,
    startAt: row.start_at,
    endAt: row.end_at,
    specialOpenTime: row.special_open_time,
    specialCloseTime: row.special_close_time,
    isOpenOverride: row.is_open_override,
    title: row.title,
    publicLabel: row.public_label,
    privateReason: row.private_reason ?? null,
    approvalStatus: row.approval_status,
    isActive: row.is_active,
    reviewedAt: row.reviewed_at,
    reviewNotes: row.review_notes ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapReservation(row: ArrRow): AppointmentResourceReservation {
  return {
    id: row.id,
    appointmentId: row.appointment_id,
    branchId: row.branch_id,
    resourceType: row.resource_type,
    resourceId: row.resource_id,
    reservedStartAt: row.reserved_start_at,
    reservedEndAt: row.reserved_end_at,
    reservationStatus: row.reservation_status,
    releasedAt: row.released_at,
    releasedReason: row.released_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function subscribeToBranchSchedulingRealtime(
  branchId: string | undefined,
  onSync: () => void,
): () => void {
  const client = getSupabaseClient();
  if (!client || !branchId) {
    return () => undefined;
  }

  const filter = `branch_id=eq.${branchId}`;
  const channel = client
    .channel(`scheduling-branch-${branchId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'branch_working_hours', filter },
      onSync,
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'department_working_hours',
        filter,
      },
      onSync,
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'clinician_availability_profiles',
        filter,
      },
      onSync,
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'room_working_hours', filter },
      onSync,
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'schedule_exceptions', filter },
      onSync,
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'appointment_resource_reservations',
        filter,
      },
      onSync,
    )
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}

export const supabaseSchedulingService: SchedulingService = {
  async fetchBranchWorkingHours(branchId) {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('branch_working_hours')
      .select('*')
      .eq('branch_id', branchId)
      .eq('is_active', true)
      .order('day_of_week', { ascending: true })
      .order('period_type', { ascending: false })
      .order('start_time', { ascending: true });
    if (error) {
      throw mapSchedulingError(error, 'Unable to load branch working hours.');
    }
    return (data ?? []).map(mapBranchWh);
  },

  async upsertBranchScheduleSettings(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc(
      'upsert_branch_schedule_settings',
      {
        p_branch_id: input.branchId,
        p_timezone: input.timezone ?? null,
        p_require_explicit_schedule: input.requireExplicitSchedule ?? null,
        p_default_slot_interval_minutes:
          input.defaultSlotIntervalMinutes ?? null,
      },
    );
    if (error || !data) {
      throw mapSchedulingError(
        error ?? {},
        'Unable to update branch scheduling settings.',
      );
    }
    return mapBranchRow(data);
  },

  async setBranchWorkingHours(branchId, periods) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('set_branch_working_hours', {
      p_branch_id: branchId,
      p_periods: periods,
    });
    if (error) {
      throw mapSchedulingError(error, 'Unable to save branch working hours.');
    }
    return (data ?? []).map(mapBranchWh);
  },

  async fetchDepartmentWorkingHours(branchId, departmentId) {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('department_working_hours')
      .select('*')
      .eq('branch_id', branchId)
      .eq('department_id', departmentId)
      .eq('is_active', true)
      .order('day_of_week', { ascending: true })
      .order('period_type', { ascending: false })
      .order('start_time', { ascending: true });
    if (error) {
      throw mapSchedulingError(
        error,
        'Unable to load department working hours.',
      );
    }
    return (data ?? []).map(mapDeptWh);
  },

  async upsertDepartmentScheduleSettings(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc(
      'upsert_department_schedule_settings',
      {
        p_department_id: input.departmentId,
        p_room_reservation_mode: input.roomReservationMode ?? null,
        p_require_explicit_schedule: input.requireExplicitSchedule ?? null,
        p_slot_interval_minutes: input.slotIntervalMinutes ?? null,
        p_default_duration_minutes: input.defaultDurationMinutes ?? null,
        p_buffer_minutes: input.bufferMinutes ?? null,
      },
    );
    if (error || !data) {
      throw mapSchedulingError(
        error ?? {},
        'Unable to update department schedule settings.',
      );
    }
    return mapDepartmentRow(data);
  },

  async setDepartmentWorkingHours(branchId, departmentId, periods) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('set_department_working_hours', {
      p_branch_id: branchId,
      p_department_id: departmentId,
      p_periods: periods,
    });
    if (error) {
      throw mapSchedulingError(
        error,
        'Unable to save department working hours.',
      );
    }
    return (data ?? []).map(mapDeptWh);
  },

  async fetchEmployeeWorkingHours(employeeId, branchId) {
    const client = requireSupabaseClient();
    let query = client
      .from('employee_working_hours')
      .select('*')
      .eq('employee_id', employeeId)
      .eq('is_active', true)
      .order('day_of_week', { ascending: true })
      .order('period_type', { ascending: false })
      .order('start_time', { ascending: true });
    if (branchId) {
      query = query.eq('branch_id', branchId);
    }
    const { data, error } = await query;
    if (error) {
      throw mapSchedulingError(error, 'Unable to load employee working shifts.');
    }
    return (data ?? []).map(mapEmpWh);
  },

  async setEmployeeWorkingHours(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('set_employee_working_hours', {
      p_employee_id: input.employeeId,
      p_branch_id: input.branchId,
      p_department_id: input.departmentId ?? null,
      p_periods: input.periods,
    });
    if (error) {
      throw mapSchedulingError(
        error,
        'Unable to save employee working schedule.',
      );
    }
    return (data ?? []).map(mapEmpWh);
  },

  async fetchClinicianProfiles(branchId, employeeId) {
    const client = requireSupabaseClient();
    let query = client
      .from('clinician_availability_profiles')
      .select('*')
      .eq('branch_id', branchId)
      .eq('is_active', true);
    if (employeeId) {
      query = query.eq('employee_id', employeeId);
    }
    const { data, error } = await query;
    if (error) {
      throw mapSchedulingError(
        error,
        'Unable to load clinician availability profiles.',
      );
    }
    return (data ?? []).map(mapClinProfile);
  },

  async fetchClinicianAvailabilityHours(clinicianProfileId) {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('clinician_availability_hours')
      .select('*')
      .eq('clinician_profile_id', clinicianProfileId)
      .eq('is_active', true)
      .order('day_of_week', { ascending: true })
      .order('period_type', { ascending: false })
      .order('start_time', { ascending: true });
    if (error) {
      throw mapSchedulingError(
        error,
        'Unable to load clinician availability windows.',
      );
    }
    return (data ?? []).map(mapClinWh);
  },

  async upsertClinicianAvailabilityProfile(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc(
      'upsert_clinician_availability_profile',
      {
        p_employee_id: input.employeeId,
        p_branch_id: input.branchId,
        p_department_id: input.departmentId,
        p_accepts_appointments: input.acceptsAppointments,
        p_require_explicit_schedule: input.requireExplicitSchedule,
        p_slot_interval_minutes: input.slotIntervalMinutes,
        p_default_duration_minutes: input.defaultDurationMinutes,
        p_buffer_minutes: input.bufferMinutes,
        p_periods: input.periods,
        p_notes: input.notes?.trim() || null,
      },
    );
    if (error || !data) {
      throw mapSchedulingError(
        error ?? {},
        'Unable to save clinician availability.',
      );
    }
    return mapClinProfile(data);
  },

  async fetchRoomWorkingHours(branchId, roomId) {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('room_working_hours')
      .select('*')
      .eq('branch_id', branchId)
      .eq('room_id', roomId)
      .eq('is_active', true)
      .order('day_of_week', { ascending: true })
      .order('period_type', { ascending: false })
      .order('start_time', { ascending: true });
    if (error) {
      throw mapSchedulingError(error, 'Unable to load room operating schedule.');
    }
    return (data ?? []).map(mapRoomWh);
  },

  async upsertRoomScheduleSettings(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('upsert_room_schedule_settings', {
      p_room_id: input.roomId,
      p_is_available: input.isAvailable ?? null,
      p_is_reservable: input.isReservable ?? null,
      p_require_explicit_schedule: input.requireExplicitSchedule ?? null,
      p_availability_notes: input.availabilityNotes ?? null,
      p_periods: input.periods ?? null,
    });
    if (error || !data) {
      throw mapSchedulingError(
        error ?? {},
        'Unable to save room availability settings.',
      );
    }
    return mapRoomRow(data);
  },

  async fetchScheduleExceptions(filters) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('list_schedule_exceptions', {
      p_branch_id: filters.branchId,
      p_scope_type: filters.scopeType ?? null,
      p_department_id: filters.departmentId ?? null,
      p_employee_id: filters.employeeId ?? null,
      p_room_id: filters.roomId ?? null,
      p_start_date: filters.startDate ?? null,
      p_end_date: filters.endDate ?? null,
      p_include_unapproved: filters.includeUnapproved ?? true,
    });
    if (error) {
      throw mapSchedulingError(error, 'Unable to load schedule exceptions.');
    }
    return (data ?? []).map((row) => mapExceptionRow(row));
  },

  async createScheduleException(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('create_schedule_exception', {
      p_branch_id: input.branchId,
      p_scope_type: input.scopeType,
      p_exception_type: input.exceptionType,
      p_start_date: input.startDate,
      p_end_date: input.endDate ?? input.startDate,
      p_is_full_day: input.isFullDay,
      p_start_time: input.startTime || null,
      p_end_time: input.endTime || null,
      p_department_id: input.departmentId || null,
      p_employee_id: input.employeeId || null,
      p_room_id: input.roomId || null,
      p_title: input.title.trim(),
      p_public_label: input.publicLabel?.trim() || null,
      p_private_reason: input.privateReason?.trim() || null,
      p_auto_approve: input.autoApprove ?? true,
    });
    if (error || !data) {
      throw mapSchedulingError(
        error ?? {},
        'Unable to create schedule exception.',
      );
    }
    return mapExceptionRow(data);
  },

  async reviewScheduleException(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('review_schedule_exception', {
      p_exception_id: input.exceptionId,
      p_decision: input.decision,
      p_review_notes: input.reviewNotes?.trim() || null,
    });
    if (error || !data) {
      throw mapSchedulingError(
        error ?? {},
        'Unable to update schedule exception status.',
      );
    }
    return mapExceptionRow(data);
  },

  async fetchSchedulableClinicians(branchId, departmentId) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('list_schedulable_clinicians', {
      p_branch_id: branchId,
      p_department_id: departmentId ?? null,
    });
    if (error) {
      throw mapSchedulingError(error, 'Unable to load schedulable clinicians.');
    }
    return (data ?? []).map((row) => ({
      employeeId: row.employee_id,
      fullName: row.full_name,
      jobTitle: row.job_title,
      roleCodes: row.role_codes ?? [],
      assignedDepartmentIds: row.assigned_department_ids ?? [],
      acceptsAppointments: row.accepts_appointments,
      requireExplicitSchedule: row.require_explicit_schedule,
      slotIntervalMinutes: row.slot_interval_minutes,
      defaultDurationMinutes: row.default_duration_minutes,
      bufferMinutes: row.buffer_minutes,
    }));
  },

  async fetchAvailableAppointmentSlots(filters) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc(
      'get_available_appointment_slots',
      {
        p_branch_id: filters.branchId,
        p_department_id: filters.departmentId,
        p_date: filters.date,
        p_duration_minutes: filters.durationMinutes ?? null,
        p_provider_employee_id: filters.providerEmployeeId || null,
        p_room_id: filters.roomId || null,
        p_patient_id: filters.patientId || null,
        p_exclude_appointment_id: filters.excludeAppointmentId || null,
      },
    );
    if (error) {
      throw mapSchedulingError(
        error,
        'Unable to compute available appointment slots.',
      );
    }
    return (data ?? []).map((row) => ({
      slotStartTime: row.slot_start_time,
      slotEndTime: row.slot_end_time,
      startAt: row.start_at,
      endAt: row.end_at,
      isAvailable: row.is_available,
      blockerCode: row.blocker_code,
      blockerReason: row.blocker_reason,
      suggestedRoomId: row.suggested_room_id,
      suggestedRoomName: row.suggested_room_name,
      slotIntervalMinutes: row.slot_interval_minutes,
      durationMinutes: row.duration_minutes,
      bufferMinutes: row.buffer_minutes,
      branchTimezone: row.branch_timezone,
    }));
  },

  async fetchBranchReservations(branchId, startIso, endIso) {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('appointment_resource_reservations')
      .select('*')
      .eq('branch_id', branchId)
      .eq('reservation_status', 'active')
      .lt('reserved_start_at', endIso)
      .gt('reserved_end_at', startIso)
      .order('reserved_start_at', { ascending: true })
      .limit(200);
    if (error) {
      throw mapSchedulingError(error, 'Unable to load active reservations.');
    }
    return (data ?? []).map(mapReservation);
  },

  async fetchSchedulingConfigurationStatus(filters) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc(
      'get_scheduling_configuration_status',
      {
        p_branch_id: filters.branchId,
        p_department_id: filters.departmentId || null,
        p_provider_employee_id: filters.providerEmployeeId || null,
        p_room_id: filters.roomId || null,
      },
    );
    if (error || !data) {
      throw mapSchedulingError(
        error ?? {},
        'Unable to verify scheduling configuration status.',
      );
    }
    return data as SchedulingConfigurationStatus;
  },
};
