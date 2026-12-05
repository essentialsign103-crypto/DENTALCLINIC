import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers/AppProviders';
import type { AuthService } from '@/services/auth/authService';
import type { OrganizationService } from '@/services/organization/organizationService';
import type { SchedulingService } from '@/services/scheduling/schedulingService';
import type { StaffService } from '@/services/staff/staffService';
import type { AuthSessionSummary, UserProfile } from '@/types/auth';
import type { PublicRuntimeConfig } from '@/types/foundation';
import type { Branch, Department, Room } from '@/types/organization';
import type {
  AppointmentSlotOption,
  BranchWorkingHour,
  ClinicianAvailabilityProfile,
  DepartmentWorkingHour,
  EmployeeWorkingHour,
  SchedulableClinician,
  ScheduleException,
} from '@/types/scheduling';
import type { AuthorizationContext, Employee } from '@/types/staff';
import { BranchSchedulePage } from './BranchSchedulePage';
import { DepartmentSchedulePage } from './DepartmentSchedulePage';
import { EmployeeSchedulePage } from './EmployeeSchedulePage';
import { RoomSchedulePage } from './RoomSchedulePage';
import { ScheduleExceptionsPage } from './ScheduleExceptionsPage';
import { SchedulingOverviewPage } from './SchedulingOverviewPage';

const testRuntimeConfig: PublicRuntimeConfig = {
  appName: 'Dr. Sadam Speciality Dental Clinic',
  appEnv: 'development',
  supabaseUrl: 'http://127.0.0.1:54421',
  hasSupabaseAnonKey: true,
  backendConfigStatus: 'configured',
  configWarnings: [],
};

const BRANCH_AA_ID = '11111111-1111-4111-8111-111111111111';
const DEPT_DEN_ID = '22222222-2222-4222-8222-222222222222';
const ROOM_DEN_1_ID = '33333333-3333-4333-8333-333333333333';
const EMP_DENT_ID = '44444444-4444-4444-8444-444444444444';
const CLIN_PROFILE_ID = '55555555-5555-4555-8555-555555555555';
const EXC_PENDING_ID = '66666666-6666-4666-8666-666666666666';

const fullSchedulingPerms = [
  'scheduling.view',
  'scheduling.manage_branch',
  'scheduling.manage_department',
  'scheduling.manage_employee',
  'scheduling.manage_clinician',
  'scheduling.manage_room',
  'scheduling.manage_exceptions',
  'scheduling.approve_exceptions',
  'branches.view',
  'departments.view',
  'rooms.view',
  'employees.view',
];

const sampleProfile: UserProfile = {
  id: '00000000-0000-4000-8000-000000000003',
  email: 'mgr.aa@dsd-clinic.local',
  fullName: 'Branch Manager AA',
  accountStatus: 'active',
  isBootstrapAdmin: false,
  lastLoginAt: null,
  createdAt: '2026-12-02T08:00:00Z',
  updatedAt: '2026-12-02T08:00:00Z',
};

const sampleSession: AuthSessionSummary = {
  userId: sampleProfile.id,
  email: sampleProfile.email,
  expiresAt: 1900000000,
};

function makeAuthService(permissions: string[]): AuthService {
  const ctx: AuthorizationContext = {
    isActiveUser: true,
    isCentralAdmin: false,
    employee: {
      id: '00000000-0000-4000-8000-000000000099',
      userId: sampleProfile.id,
      employeeCode: 'EMP-MGR-AA',
      fullName: sampleProfile.fullName,
      email: sampleProfile.email,
      phone: null,
      jobTitle: 'Branch Manager',
      primaryBranchId: BRANCH_AA_ID,
      isActive: true,
      hiredAt: null,
      deactivatedAt: null,
      createdBy: null,
      createdAt: '2026-12-02T08:00:00Z',
      updatedAt: '2026-12-02T08:00:00Z',
    },
    branches: [
      {
        assignmentId: '00000000-0000-4000-8000-000000000098',
        branchId: BRANCH_AA_ID,
        code: 'AA',
        name: 'Addis Ababa',
        isPrimary: true,
        isActive: true,
      },
    ],
    roles: [
      {
        userRoleId: '00000000-0000-4000-8000-000000000097',
        roleId: '00000000-0000-4000-8000-000000000096',
        roleCode: 'BRANCH_MANAGER',
        roleName: 'Branch Manager',
        roleScope: 'branch',
        branchId: BRANCH_AA_ID,
        branchCode: 'AA',
        branchName: 'Addis Ababa',
        permissions,
      },
    ],
    permissions,
  };

  return {
    isConfigured: () => true,
    getSession: vi.fn().mockResolvedValue(sampleSession),
    onAuthStateChange: vi.fn().mockReturnValue(() => undefined),
    fetchUserProfile: vi.fn().mockResolvedValue(sampleProfile),
    fetchAuthorizationContext: vi.fn().mockResolvedValue(ctx),
    signInWithPassword: vi.fn(),
    signOut: vi.fn(),
    requestPasswordReset: vi.fn(),
    updatePassword: vi.fn(),
    updateProfileName: vi.fn(),
  };
}

const branchAA: Branch = {
  id: BRANCH_AA_ID,
  organizationId: '10000000-0000-4000-8000-000000000001',
  code: 'AA',
  name: 'Addis Ababa',
  city: 'Addis Ababa',
  region: 'Addis Ababa',
  addressLine: null,
  phone: null,
  email: null,
  timezone: 'Africa/Addis_Ababa',
  requireExplicitSchedule: false,
  defaultSlotIntervalMinutes: 30,
  isActive: true,
  isPlaceholderContact: true,
  createdAt: '2026-12-02T08:00:00Z',
  updatedAt: '2026-12-02T08:00:00Z',
};

const deptDen: Department = {
  id: DEPT_DEN_ID,
  branchId: BRANCH_AA_ID,
  code: 'DENTAL',
  name: 'Dental Clinic',
  departmentType: 'dental',
  queuePrefix: 'DEN',
  requireExplicitSchedule: false,
  roomReservationMode: 'optional',
  defaultSlotIntervalMinutes: 30,
  defaultAppointmentDurationMinutes: 30,
  bufferMinutes: 0,
  description: null,
  isActive: true,
  createdAt: '2026-12-02T08:00:00Z',
  updatedAt: '2026-12-02T08:00:00Z',
};

const roomDen1: Room = {
  id: ROOM_DEN_1_ID,
  branchId: BRANCH_AA_ID,
  departmentId: DEPT_DEN_ID,
  roomCode: 'DEN-01',
  name: 'Dental Consultation Room 1',
  roomType: 'dental_operatory',
  floorLabel: 'Floor 1',
  isActive: true,
  isAvailable: true,
  isReservable: true,
  requireExplicitSchedule: false,
  availabilityNotes: null,
  createdAt: '2026-12-02T08:00:00Z',
  updatedAt: '2026-12-02T08:00:00Z',
};

const clinicianEmp: Employee = {
  id: EMP_DENT_ID,
  userId: '00000000-0000-4000-8000-000000000088',
  employeeCode: 'EMP-DEN-01',
  fullName: 'Dr. Dawit Dentist',
  email: 'dawit@dsd-clinic.local',
  phone: null,
  jobTitle: 'Senior Dentist',
  primaryBranchId: BRANCH_AA_ID,
  isActive: true,
  hiredAt: null,
  deactivatedAt: null,
  createdBy: null,
  createdAt: '2026-12-02T08:00:00Z',
  updatedAt: '2026-12-02T08:00:00Z',
};

function makeOrgService(): OrganizationService {
  return {
    fetchOrganizations: vi.fn().mockResolvedValue([]),
    fetchBranches: vi.fn().mockResolvedValue([branchAA]),
    fetchBranchById: vi.fn().mockResolvedValue(branchAA),
    fetchDepartmentsByBranch: vi.fn().mockResolvedValue([deptDen]),
    fetchRoomsByBranch: vi.fn().mockResolvedValue([roomDen1]),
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
    fetchEmployees: vi.fn().mockResolvedValue([clinicianEmp]),
    fetchEmployeeById: vi.fn().mockResolvedValue(clinicianEmp),
    fetchAllBranchAssignments: vi.fn().mockResolvedValue([]),
    fetchEmployeeBranchAssignments: vi.fn().mockResolvedValue([
      {
        id: '77777777-7777-4777-8777-777777777771',
        employeeId: EMP_DENT_ID,
        branchId: BRANCH_AA_ID,
        isPrimary: true,
        isActive: true,
        assignedBy: null,
        assignedAt: '2026-12-02T08:00:00Z',
        revokedAt: null,
        createdAt: '2026-12-02T08:00:00Z',
        updatedAt: '2026-12-02T08:00:00Z',
      },
    ]),
    fetchEmployeeDepartmentAssignments: vi.fn().mockResolvedValue([
      {
        id: '77777777-7777-4777-8777-777777777772',
        employeeId: EMP_DENT_ID,
        branchId: BRANCH_AA_ID,
        departmentId: DEPT_DEN_ID,
        isPrimary: true,
        isActive: true,
        assignedBy: null,
        assignedAt: '2026-12-02T08:00:00Z',
        revokedAt: null,
        createdAt: '2026-12-02T08:00:00Z',
        updatedAt: '2026-12-02T08:00:00Z',
      },
    ]),
    fetchAllUserRoles: vi.fn().mockResolvedValue([]),
    fetchEmployeeRoles: vi.fn().mockResolvedValue([
      {
        id: '77777777-7777-4777-8777-777777777773',
        employeeId: EMP_DENT_ID,
        userId: clinicianEmp.userId,
        roleId: '77777777-7777-4777-8777-777777777774',
        branchId: BRANCH_AA_ID,
        isActive: true,
        assignedBy: null,
        assignedAt: '2026-12-02T08:00:00Z',
        revokedAt: null,
        createdAt: '2026-12-02T08:00:00Z',
        updatedAt: '2026-12-02T08:00:00Z',
      },
    ]),
    fetchRoles: vi.fn().mockResolvedValue([
      {
        id: '77777777-7777-4777-8777-777777777774',
        code: 'DENTIST',
        name: 'Dentist',
        description: null,
        roleScope: 'branch',
        isSystem: false,
        isActive: true,
        createdAt: '2026-12-02T08:00:00Z',
        updatedAt: '2026-12-02T08:00:00Z',
      },
    ]),
    fetchPermissions: vi.fn().mockResolvedValue([]),
    fetchRolePermissions: vi.fn().mockResolvedValue([]),
    fetchUnlinkedUserProfiles: vi.fn().mockResolvedValue([]),
    createEmployeeWithAuth: vi.fn(),
    linkExistingEmployee: vi.fn(),
    updateEmployee: vi.fn(),
    setEmployeeActiveStatus: vi.fn(),
    setEmployeeBranchAssignments: vi.fn(),
    setEmployeeDepartmentAssignments: vi.fn(),
    assignEmployeeRole: vi.fn(),
    revokeEmployeeRole: vi.fn(),
    createRole: vi.fn(),
    setRolePermissions: vi.fn(),
  };
}

function makeSchedulingService(
  overrides: Partial<SchedulingService> = {},
): SchedulingService {
  const sampleSlot: AppointmentSlotOption = {
    slotStartTime: '09:00:00',
    slotEndTime: '09:30:00',
    startAt: '2026-12-10T06:00:00Z',
    endAt: '2026-12-10T06:30:00Z',
    isAvailable: true,
    blockerCode: null,
    blockerReason: null,
    suggestedRoomId: ROOM_DEN_1_ID,
    suggestedRoomName: 'DEN-01 — Dental Consultation Room 1',
    slotIntervalMinutes: 30,
    durationMinutes: 30,
    bufferMinutes: 0,
    branchTimezone: 'Africa/Addis_Ababa',
  };

  const blockedSlot: AppointmentSlotOption = {
    ...sampleSlot,
    slotStartTime: '12:00:00',
    slotEndTime: '12:30:00',
    startAt: '2026-12-10T09:00:00Z',
    endAt: '2026-12-10T09:30:00Z',
    isAvailable: false,
    blockerCode: 'CLINICIAN_EXCEPTION',
    blockerReason:
      'Selected clinician is unavailable due to an approved schedule exception (Staff Unavailable).',
    suggestedRoomId: null,
    suggestedRoomName: null,
  };

  const clinicianOption: SchedulableClinician = {
    employeeId: EMP_DENT_ID,
    fullName: clinicianEmp.fullName,
    jobTitle: clinicianEmp.jobTitle,
    roleCodes: ['DENTIST'],
    assignedDepartmentIds: [DEPT_DEN_ID],
    acceptsAppointments: true,
    requireExplicitSchedule: false,
    slotIntervalMinutes: 30,
    defaultDurationMinutes: 30,
    bufferMinutes: 0,
  };

  const pendingException: ScheduleException = {
    id: EXC_PENDING_ID,
    scopeType: 'employee',
    exceptionType: 'employee_leave',
    branchId: BRANCH_AA_ID,
    departmentId: null,
    employeeId: EMP_DENT_ID,
    employeeName: clinicianEmp.fullName,
    roomId: null,
    roomName: null,
    isFullDay: true,
    startDate: '2026-12-15',
    endDate: '2026-12-15',
    startAt: '2026-12-14T21:00:00Z',
    endAt: '2026-12-15T21:00:00Z',
    specialOpenTime: null,
    specialCloseTime: null,
    isOpenOverride: false,
    title: 'Annual Leave Request',
    publicLabel: 'Staff Unavailable',
    privateReason: 'Family ceremony',
    approvalStatus: 'pending',
    isActive: true,
    reviewedAt: null,
    reviewNotes: null,
    createdAt: '2026-12-02T09:00:00Z',
    updatedAt: '2026-12-02T09:00:00Z',
  };

  const branchWh: BranchWorkingHour = {
    id: '88888888-8888-4888-8888-888888888881',
    branchId: BRANCH_AA_ID,
    dayOfWeek: 1,
    periodType: 'working',
    isClosedDay: false,
    startTime: '08:00:00',
    endTime: '17:00:00',
    effectiveFrom: '2026-12-01',
    effectiveTo: null,
    notes: null,
    isActive: true,
    createdAt: '2026-12-02T09:00:00Z',
    updatedAt: '2026-12-02T09:00:00Z',
  };

  const deptWh: DepartmentWorkingHour = {
    ...branchWh,
    departmentId: DEPT_DEN_ID,
  };

  const empWh: EmployeeWorkingHour = {
    ...branchWh,
    employeeId: EMP_DENT_ID,
    departmentId: null,
    shiftLabel: 'Morning Shift',
    scheduleStatus: 'active',
  };

  const clinProfile: ClinicianAvailabilityProfile = {
    id: CLIN_PROFILE_ID,
    employeeId: EMP_DENT_ID,
    branchId: BRANCH_AA_ID,
    departmentId: DEPT_DEN_ID,
    acceptsAppointments: true,
    requireExplicitSchedule: false,
    slotIntervalMinutes: 30,
    defaultDurationMinutes: 30,
    bufferMinutes: 0,
    notes: null,
    isActive: true,
    createdAt: '2026-12-02T09:00:00Z',
    updatedAt: '2026-12-02T09:00:00Z',
  };

  return {
    fetchBranchWorkingHours: vi.fn().mockResolvedValue([branchWh]),
    upsertBranchScheduleSettings: vi.fn().mockResolvedValue({
      ...branchAA,
      requireExplicitSchedule: true,
    }),
    setBranchWorkingHours: vi.fn().mockResolvedValue([branchWh]),
    fetchDepartmentWorkingHours: vi.fn().mockResolvedValue([deptWh]),
    upsertDepartmentScheduleSettings: vi.fn().mockResolvedValue({
      ...deptDen,
      roomReservationMode: 'required',
      bufferMinutes: 10,
    }),
    setDepartmentWorkingHours: vi.fn().mockResolvedValue([deptWh]),
    fetchEmployeeWorkingHours: vi.fn().mockResolvedValue([empWh]),
    setEmployeeWorkingHours: vi.fn().mockResolvedValue([empWh]),
    fetchClinicianProfiles: vi.fn().mockResolvedValue([clinProfile]),
    fetchClinicianAvailabilityHours: vi.fn().mockResolvedValue([]),
    upsertClinicianAvailabilityProfile: vi.fn().mockResolvedValue(clinProfile),
    fetchRoomWorkingHours: vi.fn().mockResolvedValue([]),
    upsertRoomScheduleSettings: vi.fn().mockResolvedValue(roomDen1),
    fetchScheduleExceptions: vi.fn().mockResolvedValue([pendingException]),
    createScheduleException: vi.fn().mockResolvedValue({
      ...pendingException,
      id: '66666666-6666-4666-8666-666666666667',
      title: 'Public Holiday',
      approvalStatus: 'approved',
    }),
    reviewScheduleException: vi.fn().mockResolvedValue({
      ...pendingException,
      approvalStatus: 'approved',
    }),
    fetchSchedulableClinicians: vi.fn().mockResolvedValue([clinicianOption]),
    fetchAvailableAppointmentSlots: vi
      .fn()
      .mockResolvedValue([sampleSlot, blockedSlot]),
    fetchBranchReservations: vi.fn().mockResolvedValue([]),
    ...overrides,
  };
}

describe('Step 8 Department Configuration, Schedules & Availability UI', () => {
  it('enforces permission guard and renders SchedulingOverviewPage live slots & policies', async () => {
    const schedulingService = makeSchedulingService();
    const orgService = makeOrgService();

    const deniedRouter = createMemoryRouter(
      [
        {
          path: '/scheduling',
          element: (
            <SchedulingOverviewPage
              schedulingService={schedulingService}
              organizationService={orgService}
            />
          ),
        },
      ],
      { initialEntries: ['/scheduling'] },
    );

    const { unmount } = render(
      <AppProviders
        runtimeConfig={testRuntimeConfig}
        authService={makeAuthService(['branches.view'])}
      >
        <RouterProvider router={deniedRouter} />
      </AppProviders>,
    );

    expect(
      await screen.findByText(/Scheduling Access Restricted/i),
    ).toBeInTheDocument();
    unmount();

    const okRouter = createMemoryRouter(
      [
        {
          path: '/scheduling',
          element: (
            <SchedulingOverviewPage
              schedulingService={schedulingService}
              organizationService={orgService}
            />
          ),
        },
      ],
      { initialEntries: ['/scheduling'] },
    );

    render(
      <AppProviders
        runtimeConfig={testRuntimeConfig}
        authService={makeAuthService(fullSchedulingPerms)}
      >
        <RouterProvider router={okRouter} />
      </AppProviders>,
    );

    expect(
      await screen.findByRole('heading', {
        name: /Department Configuration & Scheduling Hub/i,
      }),
    ).toBeInTheDocument();
    expect(await screen.findByText(/09:00–09:30/i)).toBeInTheDocument();
    expect(
      screen.getAllByText(/Dr\. Dawit Dentist/i).length,
    ).toBeGreaterThanOrEqual(1);
  });

  it('configures branch timezone/hours, department room mode, employee shifts, clinician profile, and room availability', async () => {
    const user = userEvent.setup();
    const schedulingService = makeSchedulingService();
    const orgService = makeOrgService();
    const staffService = makeStaffService();

    const router = createMemoryRouter(
      [
        {
          path: '/scheduling/branches/:branchId',
          element: (
            <BranchSchedulePage
              schedulingService={schedulingService}
              organizationService={orgService}
            />
          ),
        },
        {
          path: '/scheduling/departments/:departmentId',
          element: (
            <DepartmentSchedulePage
              schedulingService={schedulingService}
              organizationService={orgService}
            />
          ),
        },
        {
          path: '/scheduling/employees/:employeeId',
          element: (
            <EmployeeSchedulePage
              schedulingService={schedulingService}
              organizationService={orgService}
              staffService={staffService}
            />
          ),
        },
        {
          path: '/scheduling/rooms/:roomId',
          element: (
            <RoomSchedulePage
              schedulingService={schedulingService}
              organizationService={orgService}
            />
          ),
        },
      ],
      { initialEntries: [`/scheduling/branches/${BRANCH_AA_ID}`] },
    );

    render(
      <AppProviders
        runtimeConfig={testRuntimeConfig}
        authService={makeAuthService(fullSchedulingPerms)}
      >
        <RouterProvider router={router} />
      </AppProviders>,
    );

    // 1. Branch Schedule Save Policy + Save Weekly Schedule
    await user.click(await screen.findByRole('button', { name: /Save Policy/i }));
    await waitFor(() => {
      expect(schedulingService.upsertBranchScheduleSettings).toHaveBeenCalled();
    });

    await user.click(
      screen.getByRole('button', { name: /Save Weekly Schedule/i }),
    );
    await waitFor(() => {
      expect(schedulingService.setBranchWorkingHours).toHaveBeenCalled();
    });

    // 2. Navigate to Department Schedule -> set roomReservationMode='required'
    await act(async () => {
      await router.navigate(`/scheduling/departments/${DEPT_DEN_ID}`);
    });
    await user.selectOptions(
      await screen.findByLabelText(/Room Reservation Mode/i),
      'required',
    );
    await user.click(
      screen.getByRole('button', { name: /Save Department Rules/i }),
    );
    await waitFor(() => {
      expect(
        schedulingService.upsertDepartmentScheduleSettings,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          departmentId: DEPT_DEN_ID,
          roomReservationMode: 'required',
        }),
      );
    });

    // 3. Navigate to Employee Schedule -> save employee shifts + clinician booking profile
    await act(async () => {
      await router.navigate(`/scheduling/employees/${EMP_DENT_ID}`);
    });
    const weeklySaveBtns = await screen.findAllByRole('button', {
      name: /Save Weekly Schedule/i,
    });
    await user.click(weeklySaveBtns[0]);
    await waitFor(() => {
      expect(schedulingService.setEmployeeWorkingHours).toHaveBeenCalledWith(
        expect.objectContaining({
          employeeId: EMP_DENT_ID,
          branchId: BRANCH_AA_ID,
        }),
      );
    });
    await user.click(
      screen.getByRole('button', { name: /Save Booking Settings/i }),
    );
    await waitFor(() => {
      expect(
        schedulingService.upsertClinicianAvailabilityProfile,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          employeeId: EMP_DENT_ID,
          branchId: BRANCH_AA_ID,
          departmentId: DEPT_DEN_ID,
        }),
      );
    });

    // 4. Navigate to Room Schedule -> save room availability + create maintenance block
    await act(async () => {
      await router.navigate(`/scheduling/rooms/${ROOM_DEN_1_ID}`);
    });
    await user.click(
      await screen.findByRole('button', { name: /Save Room Policy/i }),
    );
    await waitFor(() => {
      expect(schedulingService.upsertRoomScheduleSettings).toHaveBeenCalled();
    });

    await user.type(
      screen.getByPlaceholderText(/Block title/i),
      'Dental chair maintenance',
    );
    await user.click(screen.getByRole('button', { name: /Block Room/i }));
    await waitFor(() => {
      expect(schedulingService.createScheduleException).toHaveBeenCalledWith(
        expect.objectContaining({
          scopeType: 'room',
          roomId: ROOM_DEN_1_ID,
          title: 'Dental chair maintenance',
        }),
      );
    });
  });

  it('approves pending exceptions and masks private leave reasons for ordinary booking staff', async () => {
    const user = userEvent.setup();
    const schedulingService = makeSchedulingService();
    const orgService = makeOrgService();
    const staffService = makeStaffService();

    // First verify approver sees Approve button and full details
    const mgrRouter = createMemoryRouter(
      [
        {
          path: '/scheduling/exceptions',
          element: (
            <ScheduleExceptionsPage
              schedulingService={schedulingService}
              organizationService={orgService}
              staffService={staffService}
            />
          ),
        },
      ],
      { initialEntries: ['/scheduling/exceptions'] },
    );

    const { unmount } = render(
      <AppProviders
        runtimeConfig={testRuntimeConfig}
        authService={makeAuthService(fullSchedulingPerms)}
      >
        <RouterProvider router={mgrRouter} />
      </AppProviders>,
    );

    expect(
      await screen.findByText(/Annual Leave Request/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/Family ceremony/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Approve$/i }));
    await waitFor(() => {
      expect(schedulingService.reviewScheduleException).toHaveBeenCalledWith({
        exceptionId: EXC_PENDING_ID,
        decision: 'approved',
      });
    });
    unmount();

    // Verify receptionist holding only scheduling.view sees sanitized view and zero edit/approve controls
    const maskedService = makeSchedulingService({
      fetchScheduleExceptions: vi.fn().mockResolvedValue([
        {
          id: EXC_PENDING_ID,
          scopeType: 'employee',
          exceptionType: 'employee_leave',
          branchId: BRANCH_AA_ID,
          departmentId: null,
          employeeId: EMP_DENT_ID,
          employeeName: clinicianEmp.fullName,
          roomId: null,
          roomName: null,
          isFullDay: true,
          startDate: '2026-12-15',
          endDate: '2026-12-15',
          startAt: '2026-12-14T21:00:00Z',
          endAt: '2026-12-15T21:00:00Z',
          specialOpenTime: null,
          specialCloseTime: null,
          isOpenOverride: false,
          title: 'Staff Unavailable',
          publicLabel: 'Staff Unavailable',
          privateReason: null,
          approvalStatus: 'approved',
          isActive: true,
          reviewedAt: null,
          reviewNotes: null,
          createdAt: '2026-12-02T09:00:00Z',
          updatedAt: '2026-12-02T09:00:00Z',
        },
      ]),
    });

    const recRouter = createMemoryRouter(
      [
        {
          path: '/scheduling/exceptions',
          element: (
            <ScheduleExceptionsPage
              schedulingService={maskedService}
              organizationService={orgService}
              staffService={staffService}
            />
          ),
        },
      ],
      { initialEntries: ['/scheduling/exceptions'] },
    );

    render(
      <AppProviders
        runtimeConfig={testRuntimeConfig}
        authService={makeAuthService(['scheduling.view', 'branches.view'])}
      >
        <RouterProvider router={recRouter} />
      </AppProviders>,
    );

    expect(await screen.findByText(/Staff Unavailable/i)).toBeInTheDocument();
    expect(screen.queryByText(/Family ceremony/i)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Save Exception/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^Approve$/i }),
    ).not.toBeInTheDocument();
  });
});
