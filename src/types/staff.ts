export type RoleScope = 'global' | 'branch';

export interface Employee {
  id: string;
  userId: string;
  employeeCode: string;
  fullName: string;
  email: string;
  phone: string | null;
  jobTitle: string | null;
  primaryBranchId: string | null;
  isActive: boolean;
  hiredAt: string | null;
  deactivatedAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Role {
  id: string;
  code: string;
  name: string;
  description: string | null;
  roleScope: RoleScope;
  isSystem: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Permission {
  id: string;
  code: string;
  module: string;
  name: string;
  description: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RolePermission {
  id: string;
  roleId: string;
  permissionId: string;
  grantedBy: string | null;
  createdAt: string;
}

export interface EmployeeBranchAssignment {
  id: string;
  employeeId: string;
  branchId: string;
  isPrimary: boolean;
  isActive: boolean;
  assignedBy: string | null;
  assignedAt: string;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EmployeeDepartmentAssignment {
  id: string;
  employeeId: string;
  branchId: string;
  departmentId: string;
  isPrimary: boolean;
  isActive: boolean;
  assignedBy: string | null;
  assignedAt: string;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UserRoleAssignment {
  id: string;
  employeeId: string;
  userId: string;
  roleId: string;
  branchId: string | null;
  isActive: boolean;
  assignedBy: string | null;
  assignedAt: string;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuthorizedBranchSummary {
  assignmentId: string;
  branchId: string;
  code: string;
  name: string;
  isPrimary: boolean;
  isActive: boolean;
}

export interface AuthorizedRoleSummary {
  userRoleId: string;
  roleId: string;
  roleCode: string;
  roleName: string;
  roleScope: RoleScope;
  branchId: string | null;
  branchCode: string | null;
  branchName: string | null;
  permissions?: string[];
}

export interface AuthorizationContext {
  isActiveUser: boolean;
  isCentralAdmin: boolean;
  employee: Employee | null;
  branches: AuthorizedBranchSummary[];
  roles: AuthorizedRoleSummary[];
  permissions: string[];
}

export interface UnlinkedUserProfile {
  id: string;
  email: string;
  fullName: string;
  accountStatus: string;
}

export interface CreateEmployeeWithAuthInput {
  email: string;
  password: string;
  employeeCode: string;
  fullName: string;
  phone?: string;
  jobTitle?: string;
  primaryBranchId?: string | null;
  branchIds?: string[];
  roleAssignments?: Array<{
    roleId: string;
    branchId: string | null;
  }>;
}

export interface LinkExistingEmployeeInput {
  userId: string;
  employeeCode: string;
  fullName: string;
  email?: string;
  phone?: string;
  jobTitle?: string;
  primaryBranchId?: string | null;
  branchIds?: string[];
  roleAssignments?: Array<{
    roleId: string;
    branchId: string | null;
  }>;
}

export interface UpdateEmployeeInput {
  employeeId: string;
  fullName?: string;
  phone?: string | null;
  jobTitle?: string | null;
}

export interface SetEmployeeStatusInput {
  employeeId: string;
  isActive: boolean;
  reason?: string;
}

export interface SetEmployeeBranchesInput {
  employeeId: string;
  branchIds: string[];
  primaryBranchId?: string | null;
}

export interface SetEmployeeDepartmentsInput {
  employeeId: string;
  branchId: string;
  departmentIds: string[];
  primaryDepartmentId?: string | null;
}

export interface AssignEmployeeRoleInput {
  employeeId: string;
  roleId: string;
  branchId?: string | null;
}

export interface RevokeEmployeeRoleInput {
  userRoleId: string;
  reason?: string;
}

export interface CreateRoleInput {
  code: string;
  name: string;
  roleScope: RoleScope;
  description?: string;
}

export interface SetRolePermissionsInput {
  roleId: string;
  permissionIds: string[];
}
