import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers/AppProviders';
import type { AuthService } from '@/services/auth/authService';
import type { OrganizationService } from '@/services/organization/organizationService';
import type { StaffService } from '@/services/staff/staffService';
import type { AuthSessionSummary, UserProfile } from '@/types/auth';
import type { PublicRuntimeConfig } from '@/types/foundation';
import type { Branch } from '@/types/organization';
import type {
  AuthorizationContext,
  Employee,
  Permission,
  Role,
  RolePermission,
} from '@/types/staff';
import { EmployeeDetailsPage } from './EmployeeDetailsPage';
import { EmployeesPage } from './EmployeesPage';
import { RoleDetailsPage } from './RoleDetailsPage';
import { RolesPage } from './RolesPage';

const runtimeConfig: PublicRuntimeConfig = {
  appName: 'Dr. Sadam Speciality Dental Clinic',
  appEnv: 'development',
  supabaseUrl: 'http://127.0.0.1:54421',
  hasSupabaseAnonKey: true,
  backendConfigStatus: 'configured',
  configWarnings: [],
};

const adminProfile: UserProfile = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'admin.dev@dsd-clinic.local',
  fullName: 'Central Super Admin',
  accountStatus: 'active',
  isBootstrapAdmin: true,
  lastLoginAt: null,
  createdAt: '2026-12-02T08:00:00Z',
  updatedAt: '2026-12-02T08:00:00Z',
};

const branchSample: Branch = {
  id: '20000000-0000-4000-8000-000000000001',
  organizationId: '10000000-0000-4000-8000-000000000001',
  code: 'B1',
  name: 'Branch One',
  city: 'City One',
  region: 'Region One',
  addressLine: null,
  phone: null,
  email: null,
  timezone: 'Africa/Addis_Ababa',
  isActive: true,
  isPlaceholderContact: true,
  createdAt: '2026-12-02T08:00:00Z',
  updatedAt: '2026-12-02T08:00:00Z',
};

const sampleEmployee: Employee = {
  id: '50000000-0000-4000-8000-000000000001',
  userId: '00000000-0000-4000-8000-000000000002',
  employeeCode: 'EMP-0002',
  fullName: 'Fictional Dentist',
  email: 'dentist@dsd-clinic.local',
  phone: null,
  jobTitle: 'Dentist',
  primaryBranchId: branchSample.id,
  isActive: true,
  hiredAt: null,
  deactivatedAt: null,
  createdBy: adminProfile.id,
  createdAt: '2026-12-02T08:00:00Z',
  updatedAt: '2026-12-02T08:00:00Z',
};

const dentistRole: Role = {
  id: '60000000-0000-4000-8000-000000000001',
  code: 'DENTIST',
  name: 'Dentist',
  description: 'Dental clinician',
  roleScope: 'branch',
  isSystem: false,
  isActive: true,
  createdAt: '2026-12-02T08:00:00Z',
  updatedAt: '2026-12-02T08:00:00Z',
};

const samplePerm: Permission = {
  id: '70000000-0000-4000-8000-000000000001',
  code: 'branches.view',
  module: 'branches',
  name: 'View branches',
  description: 'View branches within scope',
  isActive: true,
  createdAt: '2026-12-02T08:00:00Z',
  updatedAt: '2026-12-02T08:00:00Z',
};

const sampleRolePerm: RolePermission = {
  id: '80000000-0000-4000-8000-000000000001',
  roleId: dentistRole.id,
  permissionId: samplePerm.id,
  grantedBy: adminProfile.id,
  createdAt: '2026-12-02T08:00:00Z',
};

function makeAuthService(isCentralAdmin: boolean, permissions: string[]): AuthService {
  const session: AuthSessionSummary = {
    userId: adminProfile.id,
    email: adminProfile.email,
    expiresAt: 1900000000,
  };
  const authContext: AuthorizationContext = {
    isActiveUser: true,
    isCentralAdmin,
    employee: sampleEmployee,
    branches: [],
    roles: [],
    permissions,
  };

  return {
    isConfigured: () => true,
    getSession: vi.fn().mockResolvedValue(session),
    onAuthStateChange: vi.fn().mockReturnValue(() => undefined),
    fetchUserProfile: vi.fn().mockResolvedValue(adminProfile),
    fetchAuthorizationContext: vi.fn().mockResolvedValue(authContext),
    signInWithPassword: vi.fn(),
    signOut: vi.fn(),
    requestPasswordReset: vi.fn(),
    updatePassword: vi.fn(),
    updateProfileName: vi.fn(),
  };
}

function makeOrgService(): OrganizationService {
  return {
    fetchOrganizations: vi.fn().mockResolvedValue([]),
    fetchBranches: vi.fn().mockResolvedValue([branchSample]),
    fetchBranchById: vi.fn().mockResolvedValue(branchSample),
    fetchDepartmentsByBranch: vi.fn().mockResolvedValue([]),
    fetchRoomsByBranch: vi.fn().mockResolvedValue([]),
    createBranch: vi.fn(),
    updateBranch: vi.fn(),
    createDepartment: vi.fn(),
    updateDepartment: vi.fn(),
    createRoom: vi.fn(),
    updateRoom: vi.fn(),
  };
}

function makeStaffService(): StaffService {
  return {
    fetchMyAuthorizationContext: vi.fn(),
    fetchEmployees: vi.fn().mockResolvedValue([sampleEmployee]),
    fetchEmployeeById: vi.fn().mockResolvedValue(sampleEmployee),
    fetchAllBranchAssignments: vi.fn().mockResolvedValue([
      {
        id: '90000000-0000-4000-8000-000000000001',
        employeeId: sampleEmployee.id,
        branchId: branchSample.id,
        isPrimary: true,
        isActive: true,
        assignedBy: adminProfile.id,
        assignedAt: '2026-12-02T08:00:00Z',
        revokedAt: null,
        createdAt: '2026-12-02T08:00:00Z',
        updatedAt: '2026-12-02T08:00:00Z',
      },
    ]),
    fetchEmployeeBranchAssignments: vi.fn().mockResolvedValue([
      {
        id: '90000000-0000-4000-8000-000000000001',
        employeeId: sampleEmployee.id,
        branchId: branchSample.id,
        isPrimary: true,
        isActive: true,
        assignedBy: adminProfile.id,
        assignedAt: '2026-12-02T08:00:00Z',
        revokedAt: null,
        createdAt: '2026-12-02T08:00:00Z',
        updatedAt: '2026-12-02T08:00:00Z',
      },
    ]),
    fetchEmployeeDepartmentAssignments: vi.fn().mockResolvedValue([]),
    fetchAllUserRoles: vi.fn().mockResolvedValue([]),
    fetchEmployeeRoles: vi.fn().mockResolvedValue([]),
    fetchRoles: vi.fn().mockResolvedValue([dentistRole]),
    fetchPermissions: vi.fn().mockResolvedValue([samplePerm]),
    fetchRolePermissions: vi.fn().mockResolvedValue([sampleRolePerm]),
    fetchUnlinkedUserProfiles: vi.fn().mockResolvedValue([]),
    createEmployeeWithAuth: vi.fn().mockResolvedValue(sampleEmployee),
    linkExistingEmployee: vi.fn().mockResolvedValue(sampleEmployee),
    updateEmployee: vi.fn().mockResolvedValue(sampleEmployee),
    setEmployeeActiveStatus: vi.fn().mockResolvedValue({
      ...sampleEmployee,
      isActive: false,
    }),
    setEmployeeBranchAssignments: vi.fn().mockResolvedValue([]),
    setEmployeeDepartmentAssignments: vi.fn().mockResolvedValue([]),
    assignEmployeeRole: vi.fn().mockResolvedValue({
      id: '95000000-0000-4000-8000-000000000001',
      employeeId: sampleEmployee.id,
      userId: sampleEmployee.userId,
      roleId: dentistRole.id,
      branchId: branchSample.id,
      isActive: true,
      assignedBy: adminProfile.id,
      assignedAt: '2026-12-02T08:00:00Z',
      revokedAt: null,
      createdAt: '2026-12-02T08:00:00Z',
      updatedAt: '2026-12-02T08:00:00Z',
    }),
    revokeEmployeeRole: vi.fn(),
    createRole: vi.fn().mockResolvedValue(dentistRole),
    setRolePermissions: vi.fn().mockResolvedValue([sampleRolePerm]),
  };
}

describe('Staff, Roles, and Permissions UI', () => {
  it('denies employee directory access when employees.view permission is missing', async () => {
    const staffService = makeStaffService();
    const router = createMemoryRouter(
      [
        {
          path: '/staff/employees',
          element: (
            <EmployeesPage
              staffService={staffService}
              organizationService={makeOrgService()}
            />
          ),
        },
      ],
      { initialEntries: ['/staff/employees'] },
    );

    render(
      <AppProviders
        runtimeConfig={runtimeConfig}
        authService={makeAuthService(false, ['branches.view'])}
      >
        <RouterProvider router={router} />
      </AppProviders>,
    );

    expect(
      await screen.findByText('Staff Directory Access Restricted'),
    ).toBeInTheDocument();
    expect(staffService.fetchEmployees).not.toHaveBeenCalled();
  });

  it('lists employees and creates a new staff account for Central Admin', async () => {
    const user = userEvent.setup();
    const staffService = makeStaffService();
    const router = createMemoryRouter(
      [
        {
          path: '/staff/employees',
          element: (
            <EmployeesPage
              staffService={staffService}
              organizationService={makeOrgService()}
            />
          ),
        },
      ],
      { initialEntries: ['/staff/employees'] },
    );

    render(
      <AppProviders
        runtimeConfig={runtimeConfig}
        authService={makeAuthService(true, [])}
      >
        <RouterProvider router={router} />
      </AppProviders>,
    );

    expect(await screen.findByText('Fictional Dentist')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Create Employee' }));
    await user.type(screen.getByLabelText('Employee Code'), 'emp-005');
    await user.type(screen.getByLabelText('Full Name'), 'Fictional Nurse');
    await user.type(
      screen.getByLabelText('Work Email'),
      'nurse@dsd-clinic.local',
    );
    await user.type(
      screen.getByLabelText('Initial Strong Password'),
      'StrongPassword!1',
    );
    await user.click(
      screen.getByRole('button', { name: /Create Staff Account & Employee/i }),
    );

    expect(staffService.createEmployeeWithAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        employeeCode: 'EMP-005',
        fullName: 'Fictional Nurse',
        email: 'nurse@dsd-clinic.local',
      }),
    );
  });

  it('assigns branch-scoped role to employee on EmployeeDetailsPage', async () => {
    const user = userEvent.setup();
    const staffService = makeStaffService();
    const router = createMemoryRouter(
      [
        {
          path: '/staff/employees/:employeeId',
          element: (
            <EmployeeDetailsPage
              staffService={staffService}
              organizationService={makeOrgService()}
            />
          ),
        },
      ],
      { initialEntries: [`/staff/employees/${sampleEmployee.id}`] },
    );

    render(
      <AppProviders
        runtimeConfig={runtimeConfig}
        authService={makeAuthService(true, [])}
      >
        <RouterProvider router={router} />
      </AppProviders>,
    );

    expect(await screen.findByText('Fictional Dentist')).toBeInTheDocument();

    await user.selectOptions(
      screen.getByLabelText('Role'),
      dentistRole.id,
    );
    await user.selectOptions(
      screen.getByLabelText('Branch Scope'),
      branchSample.id,
    );
    await user.click(screen.getByRole('button', { name: 'Assign Role' }));

    expect(staffService.assignEmployeeRole).toHaveBeenCalledWith({
      employeeId: sampleEmployee.id,
      roleId: dentistRole.id,
      branchId: branchSample.id,
    });
  });

  it('displays role directory and updates role permissions matrix', async () => {
    const user = userEvent.setup();
    const staffService = makeStaffService();
    const router = createMemoryRouter(
      [
        {
          path: '/staff/roles',
          element: <RolesPage staffService={staffService} />,
        },
        {
          path: '/staff/roles/:roleId',
          element: <RoleDetailsPage staffService={staffService} />,
        },
      ],
      { initialEntries: ['/staff/roles'] },
    );

    render(
      <AppProviders
        runtimeConfig={runtimeConfig}
        authService={makeAuthService(true, [])}
      >
        <RouterProvider router={router} />
      </AppProviders>,
    );

    expect(await screen.findByText('Dentist')).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: /Permissions/i }));

    expect(await screen.findByText('View branches')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save Permissions' }));

    expect(staffService.setRolePermissions).toHaveBeenCalledWith({
      roleId: dentistRole.id,
      permissionIds: [samplePerm.id],
    });
  });
});
