import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers/AppProviders';
import type { AuthService } from '@/services/auth/authService';
import type { OrganizationService } from '@/services/organization/organizationService';
import type { AuthSessionSummary, UserProfile } from '@/types/auth';
import type { PublicRuntimeConfig } from '@/types/foundation';
import type {
  Branch,
  Department,
  Organization,
  Room,
} from '@/types/organization';
import { BranchDetailsPage } from './BranchDetailsPage';
import { OrganizationPage } from './OrganizationPage';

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
  fullName: 'Bootstrap Central Admin',
  accountStatus: 'active',
  isBootstrapAdmin: true,
  lastLoginAt: null,
  createdAt: '2026-12-02T08:00:00Z',
  updatedAt: '2026-12-02T08:00:00Z',
};

const staffProfile: UserProfile = {
  ...adminProfile,
  id: '00000000-0000-4000-8000-000000000002',
  email: 'staff@dsd-clinic.local',
  fullName: 'Regular Staff Member',
  isBootstrapAdmin: false,
};

const sampleOrg: Organization = {
  id: '10000000-0000-4000-8000-000000000001',
  code: 'DSD',
  name: 'Dr. Sadam Speciality Dental Clinic',
  legalName: 'Dr. Sadam Speciality Dental Clinic',
  phone: null,
  email: null,
  addressLine: 'Placeholder address',
  timezone: 'Africa/Addis_Ababa',
  isActive: true,
  metadata: {},
  createdAt: '2026-12-02T08:00:00Z',
  updatedAt: '2026-12-02T08:00:00Z',
};

const sampleBranch: Branch = {
  id: '20000000-0000-4000-8000-000000000001',
  organizationId: sampleOrg.id,
  code: 'B1',
  name: 'Test Branch One',
  city: 'Test City',
  region: 'Test Region',
  addressLine: 'Placeholder address',
  phone: null,
  email: null,
  timezone: 'Africa/Addis_Ababa',
  isActive: true,
  isPlaceholderContact: true,
  createdAt: '2026-12-02T08:00:00Z',
  updatedAt: '2026-12-02T08:00:00Z',
};

const sampleDepartment: Department = {
  id: '30000000-0000-4000-8000-000000000001',
  branchId: sampleBranch.id,
  code: 'DENTAL',
  name: 'Dental Clinic',
  departmentType: 'dental',
  description: 'Consultations and care',
  isActive: true,
  createdAt: '2026-12-02T08:00:00Z',
  updatedAt: '2026-12-02T08:00:00Z',
};

const sampleRoom: Room = {
  id: '40000000-0000-4000-8000-000000000001',
  branchId: sampleBranch.id,
  departmentId: sampleDepartment.id,
  roomCode: 'DEN-01',
  name: 'Dental Room 1',
  roomType: 'dental_operatory',
  floorLabel: 'Floor 1',
  isActive: true,
  isAvailable: true,
  createdAt: '2026-12-02T08:00:00Z',
  updatedAt: '2026-12-02T08:00:00Z',
};

function makeAuthService(profile: UserProfile): AuthService {
  const session: AuthSessionSummary = {
    userId: profile.id,
    email: profile.email,
    expiresAt: 1900000000,
  };
  return {
    isConfigured: () => true,
    getSession: vi.fn().mockResolvedValue(session),
    onAuthStateChange: vi.fn().mockReturnValue(() => undefined),
    fetchUserProfile: vi.fn().mockResolvedValue(profile),
    fetchAuthorizationContext: vi.fn().mockResolvedValue({
      isActiveUser: true,
      isCentralAdmin: profile.isBootstrapAdmin,
      employee: null,
      branches: [],
      roles: [],
      permissions: profile.isBootstrapAdmin
        ? [
            'organization.view',
            'branches.view',
            'branches.manage',
            'departments.view',
            'departments.manage',
            'rooms.view',
            'rooms.manage',
          ]
        : [],
    }),
    signInWithPassword: vi.fn(),
    signOut: vi.fn(),
    requestPasswordReset: vi.fn(),
    updatePassword: vi.fn(),
    updateProfileName: vi.fn(),
  };
}

function makeOrgService(): OrganizationService {
  return {
    fetchOrganizations: vi.fn().mockResolvedValue([sampleOrg]),
    fetchBranches: vi.fn().mockResolvedValue([sampleBranch]),
    fetchBranchById: vi.fn().mockResolvedValue(sampleBranch),
    fetchDepartmentsByBranch: vi.fn().mockResolvedValue([sampleDepartment]),
    fetchRoomsByBranch: vi.fn().mockResolvedValue([sampleRoom]),
    createBranch: vi.fn().mockResolvedValue({
      ...sampleBranch,
      id: '20000000-0000-4000-8000-000000000099',
      code: 'B2',
      name: 'Expanded Branch',
    }),
    updateBranch: vi.fn().mockResolvedValue({
      ...sampleBranch,
      isActive: false,
    }),
    createDepartment: vi.fn().mockResolvedValue(sampleDepartment),
    updateDepartment: vi.fn().mockResolvedValue(sampleDepartment),
    createRoom: vi.fn().mockResolvedValue(sampleRoom),
    updateRoom: vi.fn().mockResolvedValue(sampleRoom),
  };
}

describe('Organization and Branch UI', () => {
  it('restricts unprivileged staff with an explicit access notice', async () => {
    const orgService = makeOrgService();
    const router = createMemoryRouter(
      [{ path: '/organization', element: <OrganizationPage service={orgService} /> }],
      { initialEntries: ['/organization'] },
    );

    render(
      <AppProviders
        runtimeConfig={runtimeConfig}
        authService={makeAuthService(staffProfile)}
      >
        <RouterProvider router={router} />
      </AppProviders>,
    );

    expect(
      await screen.findByText(/No Branch or Organization Access Assigned/i),
    ).toBeInTheDocument();
    expect(orgService.fetchOrganizations).not.toHaveBeenCalled();
  });

  it('displays organization overview, branch list, and creates a new branch for central admin', async () => {
    const user = userEvent.setup();
    const orgService = makeOrgService();
    const router = createMemoryRouter(
      [{ path: '/organization', element: <OrganizationPage service={orgService} /> }],
      { initialEntries: ['/organization'] },
    );

    render(
      <AppProviders
        runtimeConfig={runtimeConfig}
        authService={makeAuthService(adminProfile)}
      >
        <RouterProvider router={router} />
      </AppProviders>,
    );

    expect(
      await screen.findByText('Dr. Sadam Speciality Dental Clinic'),
    ).toBeInTheDocument();
    expect(screen.getByText('Test Branch One')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Add Branch' }));
    await user.type(screen.getByLabelText('Branch Code'), 'b2');
    await user.type(screen.getByLabelText('Branch Name'), 'Expanded Branch');
    await user.click(screen.getByRole('button', { name: 'Create Branch' }));

    expect(orgService.createBranch).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: sampleOrg.id,
        code: 'B2',
        name: 'Expanded Branch',
      }),
    );
  });

  it('displays branch details, departments, and rooms on BranchDetailsPage', async () => {
    const orgService = makeOrgService();
    const router = createMemoryRouter(
      [
        {
          path: '/organization/branches/:branchId',
          element: <BranchDetailsPage service={orgService} />,
        },
      ],
      { initialEntries: [`/organization/branches/${sampleBranch.id}`] },
    );

    render(
      <AppProviders
        runtimeConfig={runtimeConfig}
        authService={makeAuthService(adminProfile)}
      >
        <RouterProvider router={router} />
      </AppProviders>,
    );

    expect(await screen.findByText('Test Branch One')).toBeInTheDocument();
    expect(screen.getByText('Departments (1)')).toBeInTheDocument();
    expect(screen.getByText('Rooms (1)')).toBeInTheDocument();
    expect(screen.getByText('Dental Room 1')).toBeInTheDocument();
  });
});
