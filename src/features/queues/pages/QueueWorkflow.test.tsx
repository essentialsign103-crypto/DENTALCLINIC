import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers/AppProviders';
import type { AuthService } from '@/services/auth/authService';
import type { OrganizationService } from '@/services/organization/organizationService';
import type { QueueService } from '@/services/queue/queueService';
import type { ReceptionService } from '@/services/reception/receptionService';
import type { AuthSessionSummary, UserProfile } from '@/types/auth';
import type { PublicRuntimeConfig } from '@/types/foundation';
import type { Branch, Department, Room } from '@/types/organization';
import type {
  AuthorizedQueueDepartment,
  PublicQueueDisplayBoard,
  QueueEntry,
  QueueEntryRaw,
} from '@/types/queue';
import type { ReceptionVisit } from '@/types/reception';
import type { AuthorizationContext } from '@/types/staff';
import { DepartmentQueuesPage } from './DepartmentQueuesPage';
import { ReceptionQueuePage } from './ReceptionQueuePage';
import { WaitingRoomDisplayPage } from './WaitingRoomDisplayPage';

const testRuntimeConfig: PublicRuntimeConfig = {
  appName: 'Dr. Sadam Speciality Dental Clinic',
  appEnv: 'development',
  supabaseUrl: 'http://127.0.0.1:54421',
  hasSupabaseAnonKey: true,
  backendConfigStatus: 'configured',
  configWarnings: [],
};

const BRANCH_AA_ID = '11111111-1111-4111-8111-111111111111';
const DEPT_TRI_ID = '22222222-2222-4222-8222-222222222221';
const DEPT_DEN_ID = '22222222-2222-4222-8222-222222222222';
const ROOM_DEN_1_ID = '33333333-3333-4333-8333-333333333331';
const PATIENT_1_ID = '44444444-4444-4444-8444-444444444441';
const VISIT_1_ID = '55555555-5555-4555-8555-555555555551';
const VISIT_UNQUEUED_ID = '55555555-5555-4555-8555-555555555552';
const QUEUE_ENTRY_1_ID = '66666666-6666-4666-8666-666666666661';
const QUEUE_ENTRY_2_ID = '66666666-6666-4666-8666-666666666662';
const QUEUE_ENTRY_ARRIVED_ID = '66666666-6666-4666-8666-666666666663';
const QUEUE_ENTRY_INSVC_ID = '66666666-6666-4666-8666-666666666664';

const fullStaffPerms = [
  'queues.view',
  'queues.view_all_departments',
  'queues.create',
  'queues.call',
  'queues.recall',
  'queues.acknowledge_arrival',
  'queues.start_service',
  'queues.complete_service',
  'queues.skip',
  'queues.transfer',
  'queues.assign_room',
  'queues.change_priority',
  'queues.emergency_override',
  'queues.display.view',
  'queues.display.manage',
  'visits.view',
];

const staffProfile: UserProfile = {
  id: '00000000-0000-4000-8000-000000000002',
  email: 'staff.aa@dsd-clinic.local',
  fullName: 'Clinical Staff AA',
  accountStatus: 'active',
  isBootstrapAdmin: false,
  lastLoginAt: '2026-12-03T08:00:00Z',
  createdAt: '2026-12-02T08:00:00Z',
  updatedAt: '2026-12-02T08:00:00Z',
};

const staffSession: AuthSessionSummary = {
  userId: staffProfile.id,
  email: staffProfile.email,
  expiresAt: 1900000000,
};

function makeAuthService(
  permissions: string[],
  authenticated = true,
): AuthService {
  const ctx: AuthorizationContext = {
    isActiveUser: authenticated,
    isCentralAdmin: false,
    employee: authenticated
      ? {
          id: '00000000-0000-4000-8000-000000000050',
          userId: staffProfile.id,
          employeeCode: 'EMP-AA-001',
          fullName: staffProfile.fullName,
          email: staffProfile.email,
          phone: null,
          jobTitle: 'Staff',
          primaryBranchId: BRANCH_AA_ID,
          isActive: true,
          hiredAt: null,
          deactivatedAt: null,
          createdBy: null,
          createdAt: '2026-12-02T08:00:00Z',
          updatedAt: '2026-12-02T08:00:00Z',
        }
      : null,
    branches: [],
    roles: [],
    permissions,
  };

  return {
    isConfigured: () => true,
    getSession: vi.fn().mockResolvedValue(authenticated ? staffSession : null),
    onAuthStateChange: vi.fn().mockReturnValue(() => undefined),
    fetchUserProfile: vi
      .fn()
      .mockResolvedValue(authenticated ? staffProfile : null),
    fetchAuthorizationContext: vi
      .fn()
      .mockResolvedValue(authenticated ? ctx : null),
    signInWithPassword: vi.fn(),
    signOut: vi.fn().mockResolvedValue(undefined),
    requestPasswordReset: vi.fn(),
    updatePassword: vi.fn(),
    updateProfileName: vi.fn().mockResolvedValue(staffProfile),
  };
}

const branchAA: Branch = {
  id: BRANCH_AA_ID,
  organizationId: '00000000-0000-4000-8000-000000000010',
  code: 'AA',
  name: 'Addis Ababa',
  city: 'Addis Ababa',
  region: 'Addis Ababa',
  addressLine: null,
  phone: null,
  email: null,
  timezone: 'Africa/Addis_Ababa',
  isActive: true,
  isPlaceholderContact: true,
  createdAt: '2026-12-02T08:00:00Z',
  updatedAt: '2026-12-02T08:00:00Z',
};

const deptTriage: Department = {
  id: DEPT_TRI_ID,
  branchId: BRANCH_AA_ID,
  code: 'TRIAGE',
  name: 'Triage',
  departmentType: 'triage',
  queuePrefix: 'TRI',
  description: null,
  isActive: true,
  createdAt: '2026-12-02T08:00:00Z',
  updatedAt: '2026-12-02T08:00:00Z',
};

const deptDental: Department = {
  id: DEPT_DEN_ID,
  branchId: BRANCH_AA_ID,
  code: 'DENTAL',
  name: 'Dental Clinic',
  departmentType: 'dental',
  queuePrefix: 'DEN',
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
  name: 'Dental Operatory 1',
  roomType: 'dental_operatory',
  floorLabel: 'Floor 1',
  isActive: true,
  isAvailable: true,
  createdAt: '2026-12-02T08:00:00Z',
  updatedAt: '2026-12-02T08:00:00Z',
};

function makeOrgService(): OrganizationService {
  return {
    fetchOrganizations: vi.fn().mockResolvedValue([]),
    fetchBranches: vi.fn().mockResolvedValue([branchAA]),
    fetchBranchById: vi.fn().mockResolvedValue(branchAA),
    fetchDepartmentsByBranch: vi
      .fn()
      .mockResolvedValue([deptTriage, deptDental]),
    fetchRoomsByBranch: vi.fn().mockResolvedValue([roomDen1]),
    createBranch: vi.fn(),
    updateBranch: vi.fn(),
    createDepartment: vi.fn(),
    updateDepartment: vi.fn(),
    createRoom: vi.fn(),
    updateRoom: vi.fn(),
  };
}

const authorizedDepts: AuthorizedQueueDepartment[] = [
  {
    id: DEPT_DEN_ID,
    branchId: BRANCH_AA_ID,
    code: 'DENTAL',
    name: 'Dental Clinic',
    departmentType: 'dental',
    queuePrefix: 'DEN',
    isActive: true,
  },
  {
    id: DEPT_TRI_ID,
    branchId: BRANCH_AA_ID,
    code: 'TRIAGE',
    name: 'Triage',
    departmentType: 'triage',
    queuePrefix: 'TRI',
    isActive: true,
  },
];

const waitingEntry: QueueEntry = {
  id: QUEUE_ENTRY_1_ID,
  queueNumber: 'AA-DEN-001',
  queueSequence: 1,
  branchId: BRANCH_AA_ID,
  visitId: VISIT_1_ID,
  visitNumber: '20261203-00001-AA',
  visitStatus: 'checked_in',
  visitSource: 'walk_in',
  patientId: PATIENT_1_ID,
  patientNumber: 'DSD-P-0000125',
  patientFullName: 'Selam Bekele',
  departmentId: DEPT_DEN_ID,
  departmentCode: 'DENTAL',
  departmentName: 'Dental Clinic',
  departmentType: 'dental',
  roomId: null,
  roomCode: null,
  roomName: null,
  queueDate: '2026-12-03',
  priority: 'normal',
  priorityWeight: 100,
  priorityReason: null,
  queueStatus: 'waiting',
  callCount: 0,
  queuedAt: '2026-12-03T08:30:00Z',
  calledAt: null,
  recalledAt: null,
  arrivedAt: null,
  serviceStartedAt: null,
  completedAt: null,
  skippedAt: null,
  cancelledAt: null,
  transferredAt: null,
  transferredFromQueueEntryId: null,
  transferredToDepartmentId: null,
  assignedEmployeeId: null,
  assignedEmployeeName: null,
  arrivalAcknowledgedByEmployeeId: null,
  arrivalAcknowledgedByName: null,
  createdByEmployeeId: null,
  createdByName: 'Receptionist AA',
  statusReason: null,
  notes: null,
  createdAt: '2026-12-03T08:30:00Z',
  updatedAt: '2026-12-03T08:30:00Z',
};

const calledEntry: QueueEntry = {
  ...waitingEntry,
  id: QUEUE_ENTRY_2_ID,
  queueNumber: 'AA-DEN-002',
  queueSequence: 2,
  patientFullName: 'Dawit Tadesse',
  patientNumber: 'DSD-P-0000126',
  queueStatus: 'called',
  calledAt: '2026-12-03T08:40:00Z',
  callCount: 1,
};

const arrivedEntry: QueueEntry = {
  ...waitingEntry,
  id: QUEUE_ENTRY_ARRIVED_ID,
  queueNumber: 'AA-DEN-003',
  queueSequence: 3,
  patientFullName: 'Hana Girma',
  patientNumber: 'DSD-P-0000127',
  queueStatus: 'arrived',
  arrivedAt: '2026-12-03T08:45:00Z',
  arrivalAcknowledgedByName: 'Receptionist AA',
};

const inServiceEntry: QueueEntry = {
  ...waitingEntry,
  id: QUEUE_ENTRY_INSVC_ID,
  queueNumber: 'AA-DEN-004',
  queueSequence: 4,
  patientFullName: 'Abebe Kebede',
  patientNumber: 'DSD-P-0000128',
  queueStatus: 'in_service',
  serviceStartedAt: '2026-12-03T08:50:00Z',
  assignedEmployeeName: 'Dr. Dentist',
};

function makeRaw(entry: QueueEntry): QueueEntryRaw {
  return {
    id: entry.id,
    queueNumber: entry.queueNumber,
    queueSequence: entry.queueSequence,
    branchId: entry.branchId,
    visitId: entry.visitId,
    patientId: entry.patientId,
    departmentId: entry.departmentId,
    roomId: entry.roomId,
    queueDate: entry.queueDate,
    priority: entry.priority,
    priorityWeight: entry.priorityWeight,
    priorityReason: entry.priorityReason,
    queueStatus: entry.queueStatus,
    callCount: entry.callCount,
    queuedAt: entry.queuedAt,
    calledAt: entry.calledAt,
    recalledAt: entry.recalledAt,
    arrivedAt: entry.arrivedAt,
    serviceStartedAt: entry.serviceStartedAt,
    completedAt: entry.completedAt,
    skippedAt: entry.skippedAt,
    cancelledAt: entry.cancelledAt,
    transferredAt: entry.transferredAt,
    transferredFromQueueEntryId: entry.transferredFromQueueEntryId,
    transferredToDepartmentId: entry.transferredToDepartmentId,
    assignedEmployeeId: entry.assignedEmployeeId,
    arrivalAcknowledgedByEmployeeId: entry.arrivalAcknowledgedByEmployeeId,
    createdByEmployeeId: entry.createdByEmployeeId,
    statusReason: entry.statusReason,
    notes: entry.notes,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
  };
}

function makeMockReceptionService(): ReceptionService {
  const unqueuedVisit: ReceptionVisit = {
    id: VISIT_UNQUEUED_ID,
    visitNumber: '20261203-00009-AA',
    patientId: PATIENT_1_ID,
    branchId: BRANCH_AA_ID,
    branchRegistrationId: '77777777-7777-4777-8777-777777777771',
    registrationRequestId: null,
    appointmentId: null,
    departmentId: DEPT_DEN_ID,
    visitType: 'walk_in',
    visitSource: 'walk_in',
    visitStatus: 'checked_in',
    visitDate: '2026-12-03',
    registeredAt: '2026-12-03T09:00:00Z',
    checkedInAt: '2026-12-03T09:00:00Z',
    checkedInByEmployeeId: null,
    chiefReason: 'Dental exam',
    notes: null,
    cancellationReason: null,
    closedAt: null,
    createdAt: '2026-12-03T09:00:00Z',
    updatedAt: '2026-12-03T09:00:00Z',
    patientName: 'Yonas Tesfaye',
    patientNumber: 'DSD-P-0000130',
  };

  return {
    fetchBranchSummary: vi.fn(),
    fetchBranchProviders: vi.fn().mockResolvedValue([]),
    fetchAppointments: vi.fn().mockResolvedValue([]),
    fetchAppointmentById: vi.fn().mockResolvedValue(null),
    fetchAppointmentHistory: vi.fn().mockResolvedValue([]),
    fetchBranchVisits: vi.fn().mockResolvedValue([unqueuedVisit]),
    fetchVisitById: vi.fn().mockResolvedValue(null),
    createAppointment: vi.fn(),
    updateAppointmentStatus: vi.fn(),
    rescheduleAppointment: vi.fn(),
    checkInPatient: vi.fn(),
    updateVisitReceptionStatus: vi.fn(),
  };
}

function makeMockQueueService(
  overrides: Partial<QueueService> = {},
): QueueService {
  const displayBoard: PublicQueueDisplayBoard = {
    branchId: BRANCH_AA_ID,
    branchCode: 'AA',
    branchName: 'Addis Ababa',
    branchTimezone: 'Africa/Addis_Ababa',
    departmentId: DEPT_DEN_ID,
    departmentCode: 'DENTAL',
    departmentName: 'Dental Clinic',
    queueDate: '2026-12-03',
    items: [
      {
        queueNumber: 'AA-DEN-002',
        queueStatus: 'called',
        priority: 'urgent',
        roomCode: 'DEN-01',
        roomName: 'Dental Operatory 1',
        calledAt: '2026-12-03T08:40:00Z',
        recalledAt: null,
        callCount: 1,
        updatedAt: '2026-12-03T08:40:00Z',
      },
      {
        queueNumber: 'AA-DEN-001',
        queueStatus: 'waiting',
        priority: 'normal',
        roomCode: null,
        roomName: null,
        calledAt: null,
        recalledAt: null,
        callCount: 0,
        updatedAt: '2026-12-03T08:30:00Z',
      },
    ],
    refreshedAt: '2026-12-03T08:45:00Z',
    realtimeTopic: 'queue-display-board-test',
  };

  return {
    fetchAuthorizedDepartments: vi.fn().mockResolvedValue(authorizedDepts),
    fetchDepartmentQueueEntries: vi
      .fn()
      .mockResolvedValue([
        waitingEntry,
        calledEntry,
        arrivedEntry,
        inServiceEntry,
      ]),
    fetchQueueHistory: vi.fn().mockResolvedValue([]),
    fetchQueueCalls: vi.fn().mockResolvedValue([]),
    createQueueEntry: vi.fn().mockResolvedValue({
      ...makeRaw(waitingEntry),
      queueNumber: 'AA-DEN-005',
    }),
    callQueueEntry: vi.fn().mockResolvedValue({
      ...makeRaw(waitingEntry),
      queueStatus: 'called',
    }),
    recallQueueEntry: vi.fn().mockResolvedValue({
      ...makeRaw(calledEntry),
      queueStatus: 'recalled',
    }),
    acknowledgeQueueArrival: vi.fn().mockResolvedValue({
      ...makeRaw(calledEntry),
      queueStatus: 'arrived',
    }),
    startQueueService: vi.fn().mockResolvedValue({
      ...makeRaw(arrivedEntry),
      queueStatus: 'in_service',
    }),
    completeQueueService: vi.fn().mockResolvedValue({
      ...makeRaw(inServiceEntry),
      queueStatus: 'completed',
    }),
    skipQueueEntry: vi.fn().mockResolvedValue({
      ...makeRaw(waitingEntry),
      queueStatus: 'skipped',
    }),
    restoreQueueEntry: vi.fn().mockResolvedValue({
      ...makeRaw(waitingEntry),
      queueStatus: 'waiting',
    }),
    cancelQueueEntry: vi.fn().mockResolvedValue({
      ...makeRaw(waitingEntry),
      queueStatus: 'cancelled',
    }),
    assignQueueRoom: vi.fn().mockResolvedValue({
      ...makeRaw(waitingEntry),
      roomId: ROOM_DEN_1_ID,
    }),
    changeQueuePriority: vi.fn().mockResolvedValue({
      ...makeRaw(waitingEntry),
      priority: 'urgent',
    }),
    transferQueueEntry: vi.fn().mockResolvedValue({
      previousEntry: { ...makeRaw(waitingEntry), queueStatus: 'transferred' },
      newEntry: {
        ...makeRaw(waitingEntry),
        id: '99999999-9999-4999-8999-999999999999',
        departmentId: DEPT_TRI_ID,
        queueNumber: 'AA-TRI-001',
      },
    }),
    listDisplayTokens: vi.fn().mockResolvedValue([]),
    issueDisplayToken: vi.fn(),
    revokeDisplayTokens: vi.fn().mockResolvedValue(1),
    fetchAuthenticatedDisplay: vi.fn().mockResolvedValue(displayBoard),
    fetchPublicDisplay: vi.fn().mockResolvedValue(displayBoard),
    ...overrides,
  };
}

describe('Step 7 Digital Queue Management UI', () => {
  it('routes unqueued checked-in visits into department queues from ReceptionQueuePage', async () => {
    const user = userEvent.setup();
    const queueService = makeMockQueueService();
    const receptionService = makeMockReceptionService();
    const orgService = makeOrgService();

    const router = createMemoryRouter(
      [
        {
          path: '/reception/queue',
          element: (
            <ReceptionQueuePage
              queueService={queueService}
              receptionService={receptionService}
              organizationService={orgService}
            />
          ),
        },
        { path: '/reception', element: <div>Reception Home</div> },
        { path: '/department-queues', element: <div>Dept Queues</div> },
      ],
      { initialEntries: ['/reception/queue'] },
    );

    render(
      <AppProviders
        runtimeConfig={testRuntimeConfig}
        authService={makeAuthService(fullStaffPerms)}
      >
        <RouterProvider router={router} />
      </AppProviders>,
    );

    expect(
      await screen.findByText(/Reception & Branch Queue Board/i),
    ).toBeInTheDocument();
    expect(await screen.findByText(/20261203-00009-AA/i)).toBeInTheDocument();
    expect(screen.getByText('AA-DEN-001')).toBeInTheDocument();

    await user.selectOptions(
      screen.getByLabelText(/Department \*/i),
      DEPT_DEN_ID,
    );
    await user.click(
      screen.getByRole('button', { name: /Assign Queue Number/i }),
    );

    await waitFor(() => {
      expect(queueService.createQueueEntry).toHaveBeenCalledWith(
        expect.objectContaining({
          branchId: BRANCH_AA_ID,
          visitId: VISIT_UNQUEUED_ID,
          departmentId: DEPT_DEN_ID,
          priority: 'normal',
        }),
      );
    });
    expect(
      await screen.findByText(/Assigned queue number AA-DEN-005/i),
    ).toBeInTheDocument();
  });

  it('executes Call Next, Recall, Acknowledge Arrival, Start Service, Complete Service, Room Assignment, and Priority Update on DepartmentQueuesPage', async () => {
    const user = userEvent.setup();
    const queueService = makeMockQueueService();
    const orgService = makeOrgService();

    const router = createMemoryRouter(
      [
        {
          path: '/department-queues',
          element: (
            <DepartmentQueuesPage
              queueService={queueService}
              organizationService={orgService}
            />
          ),
        },
        {
          path: '/department-queues/:departmentId',
          element: (
            <DepartmentQueuesPage
              queueService={queueService}
              organizationService={orgService}
            />
          ),
        },
      ],
      { initialEntries: ['/department-queues'] },
    );

    render(
      <AppProviders
        runtimeConfig={testRuntimeConfig}
        authService={makeAuthService(fullStaffPerms)}
      >
        <RouterProvider router={router} />
      </AppProviders>,
    );

    expect(
      (await screen.findAllByText('AA-DEN-001')).length,
    ).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('AA-DEN-002')).toBeInTheDocument();
    expect(screen.getByText('AA-DEN-003')).toBeInTheDocument();
    expect(screen.getByText('AA-DEN-004')).toBeInTheDocument();

    // Call Next (picks AA-DEN-001)
    await user.click(
      screen.getByRole('button', { name: /Call Next Patient/i }),
    );
    await waitFor(() => {
      expect(queueService.callQueueEntry).toHaveBeenCalledWith({
        queueEntryId: QUEUE_ENTRY_1_ID,
        roomId: null,
      });
    });

    // Recall called entry (AA-DEN-002)
    await user.click(screen.getByRole('button', { name: /^Recall$/i }));
    await waitFor(() => {
      expect(queueService.recallQueueEntry).toHaveBeenCalledWith({
        queueEntryId: QUEUE_ENTRY_2_ID,
      });
    });

    // Acknowledge physical arrival
    const ackButtons = screen.getAllByRole('button', {
      name: /Acknowledge Arrival/i,
    });
    await user.click(ackButtons[0]);
    await waitFor(() => {
      expect(queueService.acknowledgeQueueArrival).toHaveBeenCalled();
    });

    // Start Service (only available on 'arrived' AA-DEN-003)
    await user.click(screen.getByRole('button', { name: /Start Service/i }));
    await waitFor(() => {
      expect(queueService.startQueueService).toHaveBeenCalledWith({
        queueEntryId: QUEUE_ENTRY_ARRIVED_ID,
      });
    });

    // Complete Service (only available on 'in_service' AA-DEN-004)
    await user.click(screen.getByRole('button', { name: /Complete Service/i }));
    await waitFor(() => {
      expect(queueService.completeQueueService).toHaveBeenCalledWith({
        queueEntryId: QUEUE_ENTRY_INSVC_ID,
      });
    });

    // Room Assignment on first active entry
    const roomBtns = screen.getAllByRole('button', { name: /^Room$/i });
    await user.click(roomBtns[0]);
    await user.selectOptions(
      await screen.findByLabelText(/Target Room \(Same Branch/i),
      ROOM_DEN_1_ID,
    );
    await user.click(
      screen.getByRole('button', { name: /Save Room Assignment/i }),
    );
    await waitFor(() => {
      expect(queueService.assignQueueRoom).toHaveBeenCalledWith({
        queueEntryId: QUEUE_ENTRY_1_ID,
        roomId: ROOM_DEN_1_ID,
      });
    });

    // Priority change with documented reason
    const prioBtns = screen.getAllByRole('button', { name: /^Priority$/i });
    await user.click(prioBtns[0]);
    await user.selectOptions(
      await screen.findByLabelText(/New Priority Level/i),
      'urgent',
    );
    await user.type(
      screen.getByLabelText(/Audited Reason/i),
      'Patient pain escalating',
    );
    await user.click(
      screen.getByRole('button', { name: /Apply Priority Update/i }),
    );
    await waitFor(() => {
      expect(queueService.changeQueuePriority).toHaveBeenCalledWith(
        expect.objectContaining({
          queueEntryId: QUEUE_ENTRY_1_ID,
          newPriority: 'urgent',
          reason: 'Patient pain escalating',
        }),
      );
    });
  });

  it('enforces authorization on DepartmentQueuesPage and renders privacy-safe WaitingRoomDisplayPage with zero PII', async () => {
    const queueService = makeMockQueueService();
    const orgService = makeOrgService();

    // 1. User lacking queues.view sees restricted screen
    const deniedRouter = createMemoryRouter(
      [
        {
          path: '/department-queues',
          element: (
            <DepartmentQueuesPage
              queueService={queueService}
              organizationService={orgService}
            />
          ),
        },
      ],
      { initialEntries: ['/department-queues'] },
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
      await screen.findByText(/Department Queue Access Restricted/i),
    ).toBeInTheDocument();
    unmount();

    // 2. Unauthenticated public display without token refuses and leaks zero data
    const unauthTvRouter = createMemoryRouter(
      [
        {
          path: '/queue-display/:branchCode/:departmentCode',
          element: <WaitingRoomDisplayPage queueService={queueService} />,
        },
      ],
      { initialEntries: ['/queue-display/AA/DENTAL'] },
    );

    const tv1 = render(
      <AppProviders
        runtimeConfig={testRuntimeConfig}
        authService={makeAuthService([], false)}
      >
        <RouterProvider router={unauthTvRouter} />
      </AppProviders>,
    );
    expect(
      await screen.findByText(/Waiting-Room Display Authorization Required/i),
    ).toBeInTheDocument();
    expect(queueService.fetchPublicDisplay).not.toHaveBeenCalled();
    tv1.unmount();

    // 3. Valid Kiosk Token displays queue numbers + rooms ONLY with zero PII
    const kioskRouter = createMemoryRouter(
      [
        {
          path: '/queue-display/:branchCode/:departmentCode',
          element: <WaitingRoomDisplayPage queueService={queueService} />,
        },
      ],
      {
        initialEntries: [
          '/queue-display/AA/DENTAL?token=kiosk_valid_token_99887766',
        ],
      },
    );

    render(
      <AppProviders
        runtimeConfig={testRuntimeConfig}
        authService={makeAuthService([], false)}
      >
        <RouterProvider router={kioskRouter} />
      </AppProviders>,
    );

    expect(await screen.findByText('AA-DEN-002')).toBeInTheDocument();
    expect(screen.getByText('AA-DEN-001')).toBeInTheDocument();
    expect(
      screen.getByText(/Dental Operatory 1 \(DEN-01\)/i),
    ).toBeInTheDocument();

    // Strict Zero-PII assertion
    expect(screen.queryByText(/Selam Bekele/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Dawit Tadesse/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/DSD-P-/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/20261203-00001-AA/i)).not.toBeInTheDocument();
  });
});
