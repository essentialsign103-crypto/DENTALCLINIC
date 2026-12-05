import { ServiceError } from '@/services/api/client';
import {
  requireSupabaseClient,
  type Database,
} from '@/services/supabase/client';
import type {
  AssignEmployeeRoleInput,
  AuthorizationContext,
  CreateEmployeeWithAuthInput,
  CreateRoleInput,
  Employee,
  EmployeeBranchAssignment,
  EmployeeDepartmentAssignment,
  LinkExistingEmployeeInput,
  Permission,
  RevokeEmployeeRoleInput,
  Role,
  RolePermission,
  SetEmployeeBranchesInput,
  SetEmployeeDepartmentsInput,
  SetEmployeeStatusInput,
  SetRolePermissionsInput,
  UnlinkedUserProfile,
  UpdateEmployeeInput,
  UserRoleAssignment,
} from '@/types/staff';

type EmployeeRow = Database['public']['Tables']['employees']['Row'];
type RoleRow = Database['public']['Tables']['roles']['Row'];
type PermissionRow = Database['public']['Tables']['permissions']['Row'];
type RolePermissionRow = Database['public']['Tables']['role_permissions']['Row'];
type BranchAssignmentRow =
  Database['public']['Tables']['employee_branch_assignments']['Row'];
type DepartmentAssignmentRow =
  Database['public']['Tables']['employee_department_assignments']['Row'];
type UserRoleRow = Database['public']['Tables']['user_roles']['Row'];

export interface StaffService {
  fetchMyAuthorizationContext(): Promise<AuthorizationContext>;
  fetchEmployees(): Promise<Employee[]>;
  fetchEmployeeById(employeeId: string): Promise<Employee | null>;
  fetchAllBranchAssignments(): Promise<EmployeeBranchAssignment[]>;
  fetchEmployeeBranchAssignments(
    employeeId: string,
  ): Promise<EmployeeBranchAssignment[]>;
  fetchEmployeeDepartmentAssignments(
    employeeId: string,
    branchId?: string,
  ): Promise<EmployeeDepartmentAssignment[]>;
  fetchAllUserRoles(): Promise<UserRoleAssignment[]>;
  fetchEmployeeRoles(employeeId: string): Promise<UserRoleAssignment[]>;
  fetchRoles(): Promise<Role[]>;
  fetchPermissions(): Promise<Permission[]>;
  fetchRolePermissions(roleId?: string): Promise<RolePermission[]>;
  fetchUnlinkedUserProfiles(): Promise<UnlinkedUserProfile[]>;
  createEmployeeWithAuth(input: CreateEmployeeWithAuthInput): Promise<Employee>;
  linkExistingEmployee(input: LinkExistingEmployeeInput): Promise<Employee>;
  updateEmployee(input: UpdateEmployeeInput): Promise<Employee>;
  setEmployeeActiveStatus(input: SetEmployeeStatusInput): Promise<Employee>;
  setEmployeeBranchAssignments(
    input: SetEmployeeBranchesInput,
  ): Promise<EmployeeBranchAssignment[]>;
  setEmployeeDepartmentAssignments(
    input: SetEmployeeDepartmentsInput,
  ): Promise<EmployeeDepartmentAssignment[]>;
  assignEmployeeRole(input: AssignEmployeeRoleInput): Promise<UserRoleAssignment>;
  revokeEmployeeRole(input: RevokeEmployeeRoleInput): Promise<UserRoleAssignment>;
  createRole(input: CreateRoleInput): Promise<Role>;
  setRolePermissions(input: SetRolePermissionsInput): Promise<RolePermission[]>;
}

function mapEmployee(row: EmployeeRow): Employee {
  return {
    id: row.id,
    userId: row.user_id,
    employeeCode: row.employee_code,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    jobTitle: row.job_title,
    primaryBranchId: row.primary_branch_id,
    isActive: row.is_active,
    hiredAt: row.hired_at,
    deactivatedAt: row.deactivated_at,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapRole(row: RoleRow): Role {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    description: row.description,
    roleScope: row.role_scope,
    isSystem: row.is_system,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapPermission(row: PermissionRow): Permission {
  return {
    id: row.id,
    code: row.code,
    module: row.module,
    name: row.name,
    description: row.description,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapRolePermission(row: RolePermissionRow): RolePermission {
  return {
    id: row.id,
    roleId: row.role_id,
    permissionId: row.permission_id,
    grantedBy: row.granted_by,
    createdAt: row.created_at,
  };
}

function mapBranchAssignment(
  row: BranchAssignmentRow,
): EmployeeBranchAssignment {
  return {
    id: row.id,
    employeeId: row.employee_id,
    branchId: row.branch_id,
    isPrimary: row.is_primary,
    isActive: row.is_active,
    assignedBy: row.assigned_by,
    assignedAt: row.assigned_at,
    revokedAt: row.revoked_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapDepartmentAssignment(
  row: DepartmentAssignmentRow,
): EmployeeDepartmentAssignment {
  return {
    id: row.id,
    employeeId: row.employee_id,
    branchId: row.branch_id,
    departmentId: row.department_id,
    isPrimary: row.is_primary,
    isActive: row.is_active,
    assignedBy: row.assigned_by,
    assignedAt: row.assigned_at,
    revokedAt: row.revoked_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapUserRole(row: UserRoleRow): UserRoleAssignment {
  return {
    id: row.id,
    employeeId: row.employee_id,
    userId: row.user_id,
    roleId: row.role_id,
    branchId: row.branch_id,
    isActive: row.is_active,
    assignedBy: row.assigned_by,
    assignedAt: row.assigned_at,
    revokedAt: row.revoked_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapStaffRpcError(
  error: { code?: string; message?: string },
  fallback: string,
): ServiceError {
  if (error.code === '23505') {
    return new ServiceError({
      code: 'DUPLICATE_RECORD',
      message:
        'A duplicate employee code, role code, or assignment already exists.',
      retryable: false,
    });
  }

  if (error.code === '42501') {
    return new ServiceError({
      code: 'FORBIDDEN',
      message:
        error.message || 'You do not have permission to perform this action.',
      retryable: false,
    });
  }

  return new ServiceError({
    code: error.code || 'STAFF_SERVICE_ERROR',
    message: error.message || fallback,
    retryable: false,
  });
}

export function mapAuthorizationContextPayload(
  raw: unknown,
): AuthorizationContext {
  const obj = (raw ?? {}) as Record<string, unknown>;
  const empRaw = obj.employee as EmployeeRow | null | undefined;
  const branchesRaw = Array.isArray(obj.branches)
    ? (obj.branches as Array<Record<string, unknown>>)
    : [];
  const rolesRaw = Array.isArray(obj.roles)
    ? (obj.roles as Array<Record<string, unknown>>)
    : [];
  const permissionsRaw = Array.isArray(obj.permissions)
    ? (obj.permissions as string[])
    : [];

  return {
    isActiveUser: Boolean(obj.is_active_user),
    isCentralAdmin: Boolean(obj.is_central_admin),
    employee: empRaw ? mapEmployee(empRaw) : null,
    branches: branchesRaw.map((b) => ({
      assignmentId: String(b.assignment_id ?? ''),
      branchId: String(b.branch_id ?? ''),
      code: String(b.code ?? ''),
      name: String(b.name ?? ''),
      isPrimary: Boolean(b.is_primary),
      isActive: Boolean(b.is_active),
    })),
    roles: rolesRaw.map((r) => ({
      userRoleId: String(r.user_role_id ?? ''),
      roleId: String(r.role_id ?? ''),
      roleCode: String(r.role_code ?? ''),
      roleName: String(r.role_name ?? ''),
      roleScope: r.role_scope === 'global' ? 'global' : 'branch',
      branchId: r.branch_id ? String(r.branch_id) : null,
      branchCode: r.branch_code ? String(r.branch_code) : null,
      branchName: r.branch_name ? String(r.branch_name) : null,
      permissions: Array.isArray(r.permissions)
        ? (r.permissions as string[])
        : undefined,
    })),
    permissions: permissionsRaw,
  };
}

export const supabaseStaffService: StaffService = {
  async fetchMyAuthorizationContext() {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('get_my_authorization_context');
    if (error) {
      throw mapStaffRpcError(error, 'Unable to load authorization context.');
    }
    return mapAuthorizationContextPayload(data);
  },

  async fetchEmployees() {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('employees')
      .select('*')
      .order('full_name', { ascending: true });
    if (error) {
      throw mapStaffRpcError(error, 'Unable to load employees.');
    }
    return (data ?? []).map(mapEmployee);
  },

  async fetchEmployeeById(employeeId) {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('employees')
      .select('*')
      .eq('id', employeeId)
      .maybeSingle();
    if (error) {
      throw mapStaffRpcError(error, 'Unable to load employee details.');
    }
    return data ? mapEmployee(data) : null;
  },

  async fetchAllBranchAssignments() {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('employee_branch_assignments')
      .select('*')
      .eq('is_active', true)
      .order('is_primary', { ascending: false });
    if (error) {
      throw mapStaffRpcError(error, 'Unable to load branch assignments.');
    }
    return (data ?? []).map(mapBranchAssignment);
  },

  async fetchEmployeeBranchAssignments(employeeId) {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('employee_branch_assignments')
      .select('*')
      .eq('employee_id', employeeId)
      .order('is_primary', { ascending: false });
    if (error) {
      throw mapStaffRpcError(error, 'Unable to load employee branches.');
    }
    return (data ?? []).map(mapBranchAssignment);
  },

  async fetchEmployeeDepartmentAssignments(employeeId, branchId) {
    const client = requireSupabaseClient();
    let query = client
      .from('employee_department_assignments')
      .select('*')
      .eq('employee_id', employeeId)
      .eq('is_active', true);
    if (branchId) {
      query = query.eq('branch_id', branchId);
    }
    const { data, error } = await query.order('is_primary', {
      ascending: false,
    });
    if (error) {
      throw mapStaffRpcError(
        error,
        'Unable to load employee department assignments.',
      );
    }
    return (data ?? []).map(mapDepartmentAssignment);
  },

  async fetchAllUserRoles() {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('user_roles')
      .select('*')
      .eq('is_active', true);
    if (error) {
      throw mapStaffRpcError(error, 'Unable to load role assignments.');
    }
    return (data ?? []).map(mapUserRole);
  },

  async fetchEmployeeRoles(employeeId) {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('user_roles')
      .select('*')
      .eq('employee_id', employeeId)
      .order('assigned_at', { ascending: false });
    if (error) {
      throw mapStaffRpcError(error, 'Unable to load employee roles.');
    }
    return (data ?? []).map(mapUserRole);
  },

  async fetchRoles() {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('roles')
      .select('*')
      .order('name', { ascending: true });
    if (error) {
      throw mapStaffRpcError(error, 'Unable to load roles.');
    }
    return (data ?? []).map(mapRole);
  },

  async fetchPermissions() {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('permissions')
      .select('*')
      .order('module', { ascending: true })
      .order('code', { ascending: true });
    if (error) {
      throw mapStaffRpcError(error, 'Unable to load permissions.');
    }
    return (data ?? []).map(mapPermission);
  },

  async fetchRolePermissions(roleId) {
    const client = requireSupabaseClient();
    let query = client.from('role_permissions').select('*');
    if (roleId) {
      query = query.eq('role_id', roleId);
    }
    const { data, error } = await query;
    if (error) {
      throw mapStaffRpcError(error, 'Unable to load role permissions.');
    }
    return (data ?? []).map(mapRolePermission);
  },

  async fetchUnlinkedUserProfiles() {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('list_unlinked_user_profiles');
    if (error) {
      throw mapStaffRpcError(error, 'Unable to load unlinked accounts.');
    }
    return (data ?? []).map((row) => ({
      id: row.id,
      email: row.email,
      fullName: row.full_name,
      accountStatus: row.account_status,
    }));
  },

  async createEmployeeWithAuth(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.functions.invoke<{
      employee?: EmployeeRow;
      error?: string;
    }>('admin-create-employee', {
      body: input,
    });

    if (error) {
      const errMessage =
        error.message ||
        'Edge Function unavailable. Ensure `supabase functions serve` is running locally or use Link Existing Account.';
      throw new ServiceError({
        code: 'EDGE_FUNCTION_FAILED',
        message: errMessage,
        retryable: true,
      });
    }

    if (data?.error || !data?.employee) {
      throw new ServiceError({
        code: 'EMPLOYEE_CREATE_FAILED',
        message: data?.error || 'Failed to provision new employee account.',
        retryable: false,
      });
    }

    return mapEmployee(data.employee);
  },

  async linkExistingEmployee(input) {
    const client = requireSupabaseClient();
    const assignments = (input.roleAssignments ?? []).map((item) => ({
      role_id: item.roleId,
      branch_id: item.branchId ?? null,
    }));

    const { data, error } = await client.rpc('provision_employee_profile', {
      p_user_id: input.userId,
      p_employee_code: input.employeeCode,
      p_full_name: input.fullName,
      p_email: input.email ?? null,
      p_phone: input.phone ?? null,
      p_job_title: input.jobTitle ?? null,
      p_primary_branch_id: input.primaryBranchId ?? null,
      p_branch_ids: input.branchIds ?? [],
      p_role_assignments: assignments,
    });

    if (error || !data) {
      throw mapStaffRpcError(error ?? {}, 'Failed to create employee record.');
    }
    return mapEmployee(data);
  },

  async updateEmployee(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('update_employee', {
      p_employee_id: input.employeeId,
      p_full_name: input.fullName ?? null,
      p_phone: input.phone ?? null,
      p_job_title: input.jobTitle ?? null,
    });

    if (error || !data) {
      throw mapStaffRpcError(error ?? {}, 'Failed to update employee.');
    }
    return mapEmployee(data);
  },

  async setEmployeeActiveStatus(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('set_employee_active_status', {
      p_employee_id: input.employeeId,
      p_is_active: input.isActive,
      p_reason: input.reason ?? null,
    });

    if (error || !data) {
      throw mapStaffRpcError(
        error ?? {},
        'Failed to update employee activation status.',
      );
    }
    return mapEmployee(data);
  },

  async setEmployeeBranchAssignments(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc(
      'set_employee_branch_assignments',
      {
        p_employee_id: input.employeeId,
        p_branch_ids: input.branchIds,
        p_primary_branch_id: input.primaryBranchId ?? null,
      },
    );

    if (error) {
      throw mapStaffRpcError(error, 'Failed to update branch assignments.');
    }
    return (data ?? []).map(mapBranchAssignment);
  },

  async setEmployeeDepartmentAssignments(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc(
      'set_employee_department_assignments',
      {
        p_employee_id: input.employeeId,
        p_branch_id: input.branchId,
        p_department_ids: input.departmentIds,
        p_primary_department_id: input.primaryDepartmentId ?? null,
      },
    );

    if (error) {
      throw mapStaffRpcError(
        error,
        'Failed to update department assignments.',
      );
    }
    return (data ?? []).map(mapDepartmentAssignment);
  },

  async assignEmployeeRole(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('assign_employee_role', {
      p_employee_id: input.employeeId,
      p_role_id: input.roleId,
      p_branch_id: input.branchId ?? null,
    });

    if (error || !data) {
      throw mapStaffRpcError(error ?? {}, 'Failed to assign role.');
    }
    return mapUserRole(data);
  },

  async revokeEmployeeRole(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('revoke_employee_role', {
      p_user_role_id: input.userRoleId,
      p_reason: input.reason ?? null,
    });

    if (error || !data) {
      throw mapStaffRpcError(error ?? {}, 'Failed to revoke role.');
    }
    return mapUserRole(data);
  },

  async createRole(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('create_role', {
      p_code: input.code,
      p_name: input.name,
      p_role_scope: input.roleScope,
      p_description: input.description ?? null,
    });

    if (error || !data) {
      throw mapStaffRpcError(error ?? {}, 'Failed to create role.');
    }
    return mapRole(data);
  },

  async setRolePermissions(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('set_role_permissions', {
      p_role_id: input.roleId,
      p_permission_ids: input.permissionIds,
    });

    if (error) {
      throw mapStaffRpcError(error, 'Failed to update role permissions.');
    }
    return (data ?? []).map(mapRolePermission);
  },
};
