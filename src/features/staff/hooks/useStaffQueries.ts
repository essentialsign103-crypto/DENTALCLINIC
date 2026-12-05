import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { StaffService } from '@/services/staff/staffService';
import type {
  AssignEmployeeRoleInput,
  CreateEmployeeWithAuthInput,
  CreateRoleInput,
  LinkExistingEmployeeInput,
  RevokeEmployeeRoleInput,
  SetEmployeeBranchesInput,
  SetEmployeeDepartmentsInput,
  SetEmployeeStatusInput,
  SetRolePermissionsInput,
  UpdateEmployeeInput,
} from '@/types/staff';

export const staffKeys = {
  all: ['staff'] as const,
  employees: () => [...staffKeys.all, 'employees'] as const,
  employee: (id: string) => [...staffKeys.employees(), id] as const,
  allBranchAssignments: () =>
    [...staffKeys.all, 'branch-assignments'] as const,
  employeeBranches: (id: string) =>
    [...staffKeys.employee(id), 'branches'] as const,
  employeeDepartments: (id: string, branchId?: string) =>
    [...staffKeys.employee(id), 'departments', branchId ?? 'all'] as const,
  allUserRoles: () => [...staffKeys.all, 'user-roles'] as const,
  employeeRoles: (id: string) => [...staffKeys.employee(id), 'roles'] as const,
  roles: () => [...staffKeys.all, 'roles'] as const,
  permissions: () => [...staffKeys.all, 'permissions'] as const,
  rolePermissions: (roleId?: string) =>
    [...staffKeys.all, 'role-permissions', roleId ?? 'all'] as const,
  unlinkedUsers: () => [...staffKeys.all, 'unlinked-users'] as const,
};

export function useEmployees(service: StaffService, enabled: boolean) {
  return useQuery({
    queryKey: staffKeys.employees(),
    queryFn: () => service.fetchEmployees(),
    enabled,
  });
}

export function useEmployee(
  service: StaffService,
  employeeId: string,
  enabled: boolean,
) {
  return useQuery({
    queryKey: staffKeys.employee(employeeId),
    queryFn: () => service.fetchEmployeeById(employeeId),
    enabled: enabled && Boolean(employeeId),
  });
}

export function useAllBranchAssignments(
  service: StaffService,
  enabled: boolean,
) {
  return useQuery({
    queryKey: staffKeys.allBranchAssignments(),
    queryFn: () => service.fetchAllBranchAssignments(),
    enabled,
  });
}

export function useEmployeeBranches(
  service: StaffService,
  employeeId: string,
  enabled: boolean,
) {
  return useQuery({
    queryKey: staffKeys.employeeBranches(employeeId),
    queryFn: () => service.fetchEmployeeBranchAssignments(employeeId),
    enabled: enabled && Boolean(employeeId),
  });
}

export function useEmployeeDepartments(
  service: StaffService,
  employeeId: string,
  branchId: string | undefined,
  enabled: boolean,
) {
  return useQuery({
    queryKey: staffKeys.employeeDepartments(employeeId, branchId),
    queryFn: () =>
      service.fetchEmployeeDepartmentAssignments(employeeId, branchId),
    enabled: enabled && Boolean(employeeId),
  });
}

export function useAllUserRoles(service: StaffService, enabled: boolean) {
  return useQuery({
    queryKey: staffKeys.allUserRoles(),
    queryFn: () => service.fetchAllUserRoles(),
    enabled,
  });
}

export function useEmployeeRoles(
  service: StaffService,
  employeeId: string,
  enabled: boolean,
) {
  return useQuery({
    queryKey: staffKeys.employeeRoles(employeeId),
    queryFn: () => service.fetchEmployeeRoles(employeeId),
    enabled: enabled && Boolean(employeeId),
  });
}

export function useRoles(service: StaffService, enabled: boolean) {
  return useQuery({
    queryKey: staffKeys.roles(),
    queryFn: () => service.fetchRoles(),
    enabled,
  });
}

export function usePermissions(service: StaffService, enabled: boolean) {
  return useQuery({
    queryKey: staffKeys.permissions(),
    queryFn: () => service.fetchPermissions(),
    enabled,
  });
}

export function useRolePermissions(
  service: StaffService,
  roleId: string | undefined,
  enabled: boolean,
) {
  return useQuery({
    queryKey: staffKeys.rolePermissions(roleId),
    queryFn: () => service.fetchRolePermissions(roleId),
    enabled,
  });
}

export function useUnlinkedUsers(service: StaffService, enabled: boolean) {
  return useQuery({
    queryKey: staffKeys.unlinkedUsers(),
    queryFn: () => service.fetchUnlinkedUserProfiles(),
    enabled,
  });
}

export function useCreateEmployeeWithAuth(service: StaffService) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateEmployeeWithAuthInput) =>
      service.createEmployeeWithAuth(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: staffKeys.all });
    },
  });
}

export function useLinkExistingEmployee(service: StaffService) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: LinkExistingEmployeeInput) =>
      service.linkExistingEmployee(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: staffKeys.all });
    },
  });
}

export function useUpdateEmployee(service: StaffService, employeeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateEmployeeInput) => service.updateEmployee(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: staffKeys.employees() });
      void queryClient.invalidateQueries({
        queryKey: staffKeys.employee(employeeId),
      });
    },
  });
}

export function useSetEmployeeStatus(service: StaffService) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: SetEmployeeStatusInput) =>
      service.setEmployeeActiveStatus(input),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: staffKeys.employees() });
      void queryClient.invalidateQueries({
        queryKey: staffKeys.employee(updated.id),
      });
    },
  });
}

export function useSetEmployeeBranches(
  service: StaffService,
  employeeId: string,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: SetEmployeeBranchesInput) =>
      service.setEmployeeBranchAssignments(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: staffKeys.all });
      void queryClient.invalidateQueries({
        queryKey: staffKeys.employeeBranches(employeeId),
      });
      void queryClient.invalidateQueries({
        queryKey: staffKeys.employeeRoles(employeeId),
      });
    },
  });
}

export function useSetEmployeeDepartments(
  service: StaffService,
  employeeId: string,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: SetEmployeeDepartmentsInput) =>
      service.setEmployeeDepartmentAssignments(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: staffKeys.all });
      void queryClient.invalidateQueries({
        queryKey: staffKeys.employeeDepartments(employeeId),
      });
    },
  });
}

export function useAssignEmployeeRole(
  service: StaffService,
  employeeId: string,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: AssignEmployeeRoleInput) =>
      service.assignEmployeeRole(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: staffKeys.allUserRoles() });
      void queryClient.invalidateQueries({
        queryKey: staffKeys.employeeRoles(employeeId),
      });
    },
  });
}

export function useRevokeEmployeeRole(
  service: StaffService,
  employeeId: string,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RevokeEmployeeRoleInput) =>
      service.revokeEmployeeRole(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: staffKeys.allUserRoles() });
      void queryClient.invalidateQueries({
        queryKey: staffKeys.employeeRoles(employeeId),
      });
    },
  });
}

export function useCreateRole(service: StaffService) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateRoleInput) => service.createRole(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: staffKeys.roles() });
    },
  });
}

export function useSetRolePermissions(service: StaffService, roleId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: SetRolePermissionsInput) =>
      service.setRolePermissions(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: staffKeys.rolePermissions(roleId),
      });
      void queryClient.invalidateQueries({
        queryKey: staffKeys.rolePermissions(),
      });
    },
  });
}
