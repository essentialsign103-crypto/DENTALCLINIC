import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { patientKeys } from '@/features/patients/hooks/usePatientQueries';
import {
  subscribeToBranchReceptionRealtime,
  supabaseReceptionService,
  type ReceptionService,
} from '@/services/reception/receptionService';
import type {
  AppointmentStatus,
  CheckInPatientInput,
  CreateAppointmentInput,
  RescheduleAppointmentInput,
  UpdateAppointmentStatusInput,
  UpdateVisitReceptionStatusInput,
} from '@/types/reception';

export const receptionKeys = {
  all: ['reception'] as const,
  summary: (branchId: string, date?: string) =>
    [...receptionKeys.all, 'summary', branchId, date ?? 'today'] as const,
  providers: (branchId: string) =>
    [...receptionKeys.all, 'providers', branchId] as const,
  appointments: (filters: Record<string, unknown>) =>
    [...receptionKeys.all, 'appointments', filters] as const,
  appointmentDetail: (appointmentId: string) =>
    [...receptionKeys.all, 'appointment-detail', appointmentId] as const,
  appointmentHistory: (appointmentId: string) =>
    [...receptionKeys.all, 'appointment-history', appointmentId] as const,
  visits: (filters: Record<string, unknown>) =>
    [...receptionKeys.all, 'visits', filters] as const,
  visitDetail: (visitId: string) =>
    [...receptionKeys.all, 'visit-detail', visitId] as const,
};

export function useReceptionBranchSummary(
  branchId: string | undefined,
  targetDate?: string,
  service: ReceptionService = supabaseReceptionService,
  enabled = true,
) {
  return useQuery({
    queryKey: receptionKeys.summary(branchId ?? '', targetDate),
    queryFn: () =>
      branchId
        ? service.fetchBranchSummary(branchId, targetDate)
        : Promise.reject(new Error('Branch required')),
    enabled: Boolean(branchId) && enabled,
  });
}

export function useBranchProviders(
  branchId: string | undefined,
  service: ReceptionService = supabaseReceptionService,
  enabled = true,
) {
  return useQuery({
    queryKey: receptionKeys.providers(branchId ?? ''),
    queryFn: () =>
      branchId ? service.fetchBranchProviders(branchId) : Promise.resolve([]),
    enabled: Boolean(branchId) && enabled,
  });
}

export function useAppointments(
  filters: {
    branchId?: string;
    scheduledDate?: string;
    status?: AppointmentStatus | 'all';
    departmentId?: string;
    providerEmployeeId?: string;
  },
  service: ReceptionService = supabaseReceptionService,
  enabled = true,
) {
  return useQuery({
    queryKey: receptionKeys.appointments(filters),
    queryFn: () => service.fetchAppointments(filters),
    enabled,
  });
}

export function useAppointmentDetail(
  appointmentId: string | undefined,
  service: ReceptionService = supabaseReceptionService,
  enabled = true,
) {
  return useQuery({
    queryKey: receptionKeys.appointmentDetail(appointmentId ?? ''),
    queryFn: () =>
      appointmentId
        ? service.fetchAppointmentById(appointmentId)
        : Promise.resolve(null),
    enabled: Boolean(appointmentId) && enabled,
  });
}

export function useAppointmentHistory(
  appointmentId: string | undefined,
  service: ReceptionService = supabaseReceptionService,
  enabled = true,
) {
  return useQuery({
    queryKey: receptionKeys.appointmentHistory(appointmentId ?? ''),
    queryFn: () =>
      appointmentId
        ? service.fetchAppointmentHistory(appointmentId)
        : Promise.resolve([]),
    enabled: Boolean(appointmentId) && enabled,
  });
}

export function useBranchVisits(
  filters: { branchId?: string; visitDate?: string },
  service: ReceptionService = supabaseReceptionService,
  enabled = true,
) {
  return useQuery({
    queryKey: receptionKeys.visits(filters),
    queryFn: () => service.fetchBranchVisits(filters),
    enabled,
  });
}

export function useVisitDetail(
  visitId: string | undefined,
  service: ReceptionService = supabaseReceptionService,
  enabled = true,
) {
  return useQuery({
    queryKey: receptionKeys.visitDetail(visitId ?? ''),
    queryFn: () =>
      visitId ? service.fetchVisitById(visitId) : Promise.resolve(null),
    enabled: Boolean(visitId) && enabled,
  });
}

// Alias for compatibility
export const useVisitById = useVisitDetail;

export function useReceptionRealtimeSync(
  branchId: string | undefined,
  enabled = true,
) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!enabled || !branchId) {
      return undefined;
    }

    return subscribeToBranchReceptionRealtime(branchId, () => {
      void queryClient.invalidateQueries({ queryKey: receptionKeys.all });
      void queryClient.invalidateQueries({ queryKey: patientKeys.all });
    });
  }, [branchId, enabled, queryClient]);
}

export function useCreateAppointment(
  service: ReceptionService = supabaseReceptionService,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateAppointmentInput) =>
      service.createAppointment(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: receptionKeys.all });
    },
  });
}

export function useUpdateAppointmentStatus(
  service: ReceptionService = supabaseReceptionService,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateAppointmentStatusInput) =>
      service.updateAppointmentStatus(input),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: receptionKeys.all });
      void queryClient.invalidateQueries({
        queryKey: receptionKeys.appointmentDetail(updated.id),
      });
      void queryClient.invalidateQueries({
        queryKey: receptionKeys.appointmentHistory(updated.id),
      });
    },
  });
}

export function useRescheduleAppointment(
  service: ReceptionService = supabaseReceptionService,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RescheduleAppointmentInput) =>
      service.rescheduleAppointment(input),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: receptionKeys.all });
      void queryClient.invalidateQueries({
        queryKey: receptionKeys.appointmentDetail(updated.id),
      });
      void queryClient.invalidateQueries({
        queryKey: receptionKeys.appointmentHistory(updated.id),
      });
    },
  });
}

export function useCheckInPatient(
  service: ReceptionService = supabaseReceptionService,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CheckInPatientInput) => service.checkInPatient(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: receptionKeys.all });
      void queryClient.invalidateQueries({ queryKey: patientKeys.all });
    },
  });
}

export function useUpdateVisitReceptionStatus(
  service: ReceptionService = supabaseReceptionService,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateVisitReceptionStatusInput) =>
      service.updateVisitReceptionStatus(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: receptionKeys.all });
      void queryClient.invalidateQueries({ queryKey: patientKeys.all });
    },
  });
}
