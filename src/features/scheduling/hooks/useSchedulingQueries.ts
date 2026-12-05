import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { organizationKeys } from '@/features/organization/hooks/useOrganizationQueries';
import { receptionKeys } from '@/features/reception/hooks/useReceptionQueries';
import {
  subscribeToBranchSchedulingRealtime,
  supabaseSchedulingService,
  type SchedulingService,
} from '@/services/scheduling/schedulingService';
import type {
  CreateScheduleExceptionInput,
  ExceptionScopeType,
  ReviewScheduleExceptionInput,
  SetEmployeeWorkingHoursInput,
  UpsertBranchScheduleSettingsInput,
  UpsertClinicianAvailabilityProfileInput,
  UpsertDepartmentScheduleSettingsInput,
  UpsertRoomScheduleSettingsInput,
  WorkingPeriodInput,
} from '@/types/scheduling';

export const schedulingKeys = {
  all: ['scheduling'] as const,
  branchHours: (branchId: string) =>
    [...schedulingKeys.all, 'branch-hours', branchId] as const,
  departmentHours: (branchId: string, departmentId: string) =>
    [...schedulingKeys.all, 'department-hours', branchId, departmentId] as const,
  employeeHours: (employeeId: string, branchId?: string) =>
    [...schedulingKeys.all, 'employee-hours', employeeId, branchId ?? 'all'] as const,
  clinicianProfiles: (branchId: string, employeeId?: string) =>
    [...schedulingKeys.all, 'clinician-profiles', branchId, employeeId ?? 'all'] as const,
  clinicianHours: (profileId: string) =>
    [...schedulingKeys.all, 'clinician-hours', profileId] as const,
  roomHours: (branchId: string, roomId: string) =>
    [...schedulingKeys.all, 'room-hours', branchId, roomId] as const,
  exceptions: (filters: Record<string, unknown>) =>
    [...schedulingKeys.all, 'exceptions', filters] as const,
  schedulableClinicians: (branchId: string, departmentId?: string) =>
    [...schedulingKeys.all, 'clinicians', branchId, departmentId ?? 'all'] as const,
  slots: (filters: Record<string, unknown>) =>
    [...schedulingKeys.all, 'slots', filters] as const,
  configStatus: (filters: Record<string, unknown>) =>
    [...schedulingKeys.all, 'config-status', filters] as const,
  reservations: (branchId: string, startIso: string, endIso: string) =>
    [...schedulingKeys.all, 'reservations', branchId, startIso, endIso] as const,
};

export function useSchedulingRealtimeSync(
  branchId: string | undefined,
  enabled = true,
) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!enabled || !branchId) return undefined;

    const invalidateAll = () => {
      void queryClient.invalidateQueries({ queryKey: schedulingKeys.all });
      void queryClient.invalidateQueries({ queryKey: receptionKeys.all });
    };

    const unsubscribe = subscribeToBranchSchedulingRealtime(
      branchId,
      invalidateAll,
    );
    window.addEventListener('online', invalidateAll);

    return () => {
      unsubscribe();
      window.removeEventListener('online', invalidateAll);
    };
  }, [branchId, enabled, queryClient]);
}

export function useBranchWorkingHours(
  branchId: string | undefined,
  service: SchedulingService = supabaseSchedulingService,
  enabled = true,
) {
  return useQuery({
    queryKey: schedulingKeys.branchHours(branchId ?? ''),
    queryFn: () =>
      branchId ? service.fetchBranchWorkingHours(branchId) : Promise.resolve([]),
    enabled: Boolean(branchId) && enabled,
  });
}

export function useDepartmentWorkingHours(
  branchId: string | undefined,
  departmentId: string | undefined,
  service: SchedulingService = supabaseSchedulingService,
  enabled = true,
) {
  return useQuery({
    queryKey: schedulingKeys.departmentHours(branchId ?? '', departmentId ?? ''),
    queryFn: () =>
      branchId && departmentId
        ? service.fetchDepartmentWorkingHours(branchId, departmentId)
        : Promise.resolve([]),
    enabled: Boolean(branchId && departmentId) && enabled,
  });
}

export function useEmployeeWorkingHours(
  employeeId: string | undefined,
  branchId?: string,
  service: SchedulingService = supabaseSchedulingService,
  enabled = true,
) {
  return useQuery({
    queryKey: schedulingKeys.employeeHours(employeeId ?? '', branchId),
    queryFn: () =>
      employeeId
        ? service.fetchEmployeeWorkingHours(employeeId, branchId)
        : Promise.resolve([]),
    enabled: Boolean(employeeId) && enabled,
  });
}

export function useClinicianProfiles(
  branchId: string | undefined,
  employeeId?: string,
  service: SchedulingService = supabaseSchedulingService,
  enabled = true,
) {
  return useQuery({
    queryKey: schedulingKeys.clinicianProfiles(branchId ?? '', employeeId),
    queryFn: () =>
      branchId
        ? service.fetchClinicianProfiles(branchId, employeeId)
        : Promise.resolve([]),
    enabled: Boolean(branchId) && enabled,
  });
}

export function useClinicianAvailabilityHours(
  profileId: string | undefined,
  service: SchedulingService = supabaseSchedulingService,
  enabled = true,
) {
  return useQuery({
    queryKey: schedulingKeys.clinicianHours(profileId ?? ''),
    queryFn: () =>
      profileId
        ? service.fetchClinicianAvailabilityHours(profileId)
        : Promise.resolve([]),
    enabled: Boolean(profileId) && enabled,
  });
}

export function useRoomWorkingHours(
  branchId: string | undefined,
  roomId: string | undefined,
  service: SchedulingService = supabaseSchedulingService,
  enabled = true,
) {
  return useQuery({
    queryKey: schedulingKeys.roomHours(branchId ?? '', roomId ?? ''),
    queryFn: () =>
      branchId && roomId
        ? service.fetchRoomWorkingHours(branchId, roomId)
        : Promise.resolve([]),
    enabled: Boolean(branchId && roomId) && enabled,
  });
}

export function useScheduleExceptions(
  filters: {
    branchId: string | undefined;
    scopeType?: ExceptionScopeType;
    departmentId?: string;
    employeeId?: string;
    roomId?: string;
    startDate?: string;
    endDate?: string;
    includeUnapproved?: boolean;
  },
  service: SchedulingService = supabaseSchedulingService,
  enabled = true,
) {
  return useQuery({
    queryKey: schedulingKeys.exceptions(filters),
    queryFn: () =>
      filters.branchId
        ? service.fetchScheduleExceptions({
            branchId: filters.branchId,
            scopeType: filters.scopeType,
            departmentId: filters.departmentId,
            employeeId: filters.employeeId,
            roomId: filters.roomId,
            startDate: filters.startDate,
            endDate: filters.endDate,
            includeUnapproved: filters.includeUnapproved,
          })
        : Promise.resolve([]),
    enabled: Boolean(filters.branchId) && enabled,
  });
}

export function useSchedulableClinicians(
  branchId: string | undefined,
  departmentId?: string,
  service: SchedulingService = supabaseSchedulingService,
  enabled = true,
) {
  return useQuery({
    queryKey: schedulingKeys.schedulableClinicians(branchId ?? '', departmentId),
    queryFn: () =>
      branchId
        ? service.fetchSchedulableClinicians(branchId, departmentId)
        : Promise.resolve([]),
    enabled: Boolean(branchId) && enabled,
  });
}

export function useAvailableAppointmentSlots(
  filters: {
    branchId: string | undefined;
    departmentId: string | undefined;
    date: string | undefined;
    durationMinutes?: number;
    providerEmployeeId?: string | null;
    roomId?: string | null;
    patientId?: string | null;
    excludeAppointmentId?: string | null;
  },
  service: SchedulingService = supabaseSchedulingService,
  enabled = true,
) {
  return useQuery({
    queryKey: schedulingKeys.slots(filters),
    queryFn: () =>
      filters.branchId && filters.departmentId && filters.date
        ? service.fetchAvailableAppointmentSlots({
            branchId: filters.branchId,
            departmentId: filters.departmentId,
            date: filters.date,
            durationMinutes: filters.durationMinutes,
            providerEmployeeId: filters.providerEmployeeId,
            roomId: filters.roomId,
            patientId: filters.patientId,
            excludeAppointmentId: filters.excludeAppointmentId,
          })
        : Promise.resolve([]),
    enabled:
      Boolean(filters.branchId && filters.departmentId && filters.date) &&
      enabled,
  });
}

export function useSchedulingConfigurationStatus(
  filters: {
    branchId: string | undefined;
    departmentId?: string | null;
    providerEmployeeId?: string | null;
    roomId?: string | null;
  },
  service: SchedulingService = supabaseSchedulingService,
  enabled = true,
) {
  return useQuery({
    queryKey: schedulingKeys.configStatus(filters),
    queryFn: () =>
      filters.branchId && service.fetchSchedulingConfigurationStatus
        ? service.fetchSchedulingConfigurationStatus({
            branchId: filters.branchId,
            departmentId: filters.departmentId,
            providerEmployeeId: filters.providerEmployeeId,
            roomId: filters.roomId,
          })
        : Promise.resolve(null),
    enabled:
      Boolean(filters.branchId && service.fetchSchedulingConfigurationStatus) &&
      enabled,
  });
}

function useInvalidateScheduling() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: schedulingKeys.all });
    void queryClient.invalidateQueries({ queryKey: organizationKeys.all });
    void queryClient.invalidateQueries({ queryKey: receptionKeys.all });
  };
}

export function useUpsertBranchScheduleSettings(
  service: SchedulingService = supabaseSchedulingService,
) {
  const invalidate = useInvalidateScheduling();
  return useMutation({
    mutationFn: (input: UpsertBranchScheduleSettingsInput) =>
      service.upsertBranchScheduleSettings(input),
    onSuccess: invalidate,
  });
}

export function useSetBranchWorkingHours(
  service: SchedulingService = supabaseSchedulingService,
) {
  const invalidate = useInvalidateScheduling();
  return useMutation({
    mutationFn: (input: { branchId: string; periods: WorkingPeriodInput[] }) =>
      service.setBranchWorkingHours(input.branchId, input.periods),
    onSuccess: invalidate,
  });
}

export function useUpsertDepartmentScheduleSettings(
  service: SchedulingService = supabaseSchedulingService,
) {
  const invalidate = useInvalidateScheduling();
  return useMutation({
    mutationFn: (input: UpsertDepartmentScheduleSettingsInput) =>
      service.upsertDepartmentScheduleSettings(input),
    onSuccess: invalidate,
  });
}

export function useSetDepartmentWorkingHours(
  service: SchedulingService = supabaseSchedulingService,
) {
  const invalidate = useInvalidateScheduling();
  return useMutation({
    mutationFn: (input: {
      branchId: string;
      departmentId: string;
      periods: WorkingPeriodInput[];
    }) =>
      service.setDepartmentWorkingHours(
        input.branchId,
        input.departmentId,
        input.periods,
      ),
    onSuccess: invalidate,
  });
}

export function useSetEmployeeWorkingHours(
  service: SchedulingService = supabaseSchedulingService,
) {
  const invalidate = useInvalidateScheduling();
  return useMutation({
    mutationFn: (input: SetEmployeeWorkingHoursInput) =>
      service.setEmployeeWorkingHours(input),
    onSuccess: invalidate,
  });
}

export function useUpsertClinicianAvailabilityProfile(
  service: SchedulingService = supabaseSchedulingService,
) {
  const invalidate = useInvalidateScheduling();
  return useMutation({
    mutationFn: (input: UpsertClinicianAvailabilityProfileInput) =>
      service.upsertClinicianAvailabilityProfile(input),
    onSuccess: invalidate,
  });
}

export function useUpsertRoomScheduleSettings(
  service: SchedulingService = supabaseSchedulingService,
) {
  const invalidate = useInvalidateScheduling();
  return useMutation({
    mutationFn: (input: UpsertRoomScheduleSettingsInput) =>
      service.upsertRoomScheduleSettings(input),
    onSuccess: invalidate,
  });
}

export function useCreateScheduleException(
  service: SchedulingService = supabaseSchedulingService,
) {
  const invalidate = useInvalidateScheduling();
  return useMutation({
    mutationFn: (input: CreateScheduleExceptionInput) =>
      service.createScheduleException(input),
    onSuccess: invalidate,
  });
}

export function useReviewScheduleException(
  service: SchedulingService = supabaseSchedulingService,
) {
  const invalidate = useInvalidateScheduling();
  return useMutation({
    mutationFn: (input: ReviewScheduleExceptionInput) =>
      service.reviewScheduleException(input),
    onSuccess: invalidate,
  });
}
