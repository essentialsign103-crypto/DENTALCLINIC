import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { OrganizationService } from '@/services/organization/organizationService';
import type {
  CreateBranchInput,
  CreateDepartmentInput,
  CreateRoomInput,
  UpdateBranchInput,
  UpdateDepartmentInput,
  UpdateOrganizationInput,
  UpdateRoomInput,
} from '@/types/organization';

export const organizationKeys = {
  all: ['organization'] as const,
  organizations: () => [...organizationKeys.all, 'organizations'] as const,
  branches: () => [...organizationKeys.all, 'branches'] as const,
  branch: (branchId: string) =>
    [...organizationKeys.branches(), branchId] as const,
  departments: (branchId: string) =>
    [...organizationKeys.branch(branchId), 'departments'] as const,
  rooms: (branchId: string) =>
    [...organizationKeys.branch(branchId), 'rooms'] as const,
};

export function useOrganizations(
  service: OrganizationService,
  enabled: boolean,
) {
  return useQuery({
    queryKey: organizationKeys.organizations(),
    queryFn: () => service.fetchOrganizations(),
    enabled,
  });
}

export function useBranches(service: OrganizationService, enabled: boolean) {
  return useQuery({
    queryKey: organizationKeys.branches(),
    queryFn: () => service.fetchBranches(),
    enabled,
  });
}

export function useBranch(
  service: OrganizationService,
  branchId: string,
  enabled: boolean,
) {
  return useQuery({
    queryKey: organizationKeys.branch(branchId),
    queryFn: () => service.fetchBranchById(branchId),
    enabled: enabled && Boolean(branchId),
  });
}

export function useBranchDepartments(
  service: OrganizationService,
  branchId: string,
  enabled: boolean,
) {
  return useQuery({
    queryKey: organizationKeys.departments(branchId),
    queryFn: () => service.fetchDepartmentsByBranch(branchId),
    enabled: enabled && Boolean(branchId),
  });
}

export function useBranchRooms(
  service: OrganizationService,
  branchId: string,
  enabled: boolean,
) {
  return useQuery({
    queryKey: organizationKeys.rooms(branchId),
    queryFn: () => service.fetchRoomsByBranch(branchId),
    enabled: enabled && Boolean(branchId),
  });
}

export function useUpdateOrganization(service: OrganizationService) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateOrganizationInput) => {
      if (!service.updateOrganization) {
        throw new Error('Organization editing is not supported by this service.');
      }
      return service.updateOrganization(input);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: organizationKeys.organizations(),
      });
    },
  });
}

export function useCreateBranch(service: OrganizationService) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateBranchInput) => service.createBranch(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: organizationKeys.branches(),
      });
    },
  });
}

export function useUpdateBranch(service: OrganizationService) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateBranchInput) => service.updateBranch(input),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({
        queryKey: organizationKeys.branches(),
      });
      void queryClient.invalidateQueries({
        queryKey: organizationKeys.branch(updated.id),
      });
    },
  });
}

export function useCreateDepartment(service: OrganizationService) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateDepartmentInput) =>
      service.createDepartment(input),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({
        queryKey: organizationKeys.departments(created.branchId),
      });
    },
  });
}

export function useUpdateDepartment(
  service: OrganizationService,
  branchId: string,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateDepartmentInput) =>
      service.updateDepartment(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: organizationKeys.departments(branchId),
      });
    },
  });
}

export function useCreateRoom(service: OrganizationService) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateRoomInput) => service.createRoom(input),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({
        queryKey: organizationKeys.rooms(created.branchId),
      });
    },
  });
}

export function useUpdateRoom(service: OrganizationService, branchId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateRoomInput) => service.updateRoom(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: organizationKeys.rooms(branchId),
      });
    },
  });
}
