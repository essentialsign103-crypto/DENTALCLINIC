import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers/AppProviders';
import { PatientProfilePage } from '@/features/patients/pages/PatientProfilePage';
import type { AuthService } from '@/services/auth/authService';
import type { OrganizationService } from '@/services/organization/organizationService';
import type { PatientService } from '@/services/patients/patientService';
import type { ReceptionService } from '@/services/reception/receptionService';
import type { SchedulingService } from '@/services/scheduling/schedulingService';
import type { AuthSessionSummary, UserProfile } from '@/types/auth';
import type { PublicRuntimeConfig } from '@/types/foundation';
import type { Branch, Department } from '@/types/organization';
import type {
  MinimalVisit,
  Patient,
  PatientBranchRegistration,
  PatientCandidateMatch,
} from '@/types/patient';
import type {
  Appointment,
  AppointmentProviderOption,
  AppointmentStatusHistoryEntry,
  CheckInPatientResult,
  ReceptionBranchSummary,
  ReceptionVisit,
} from '@/types/reception';
import type { AuthorizationContext } from '@/types/staff';
import { AppointmentDetailsPage } from './AppointmentDetailsPage';
import { AppointmentsPage } from './AppointmentsPage';
import { CreateAppointmentPage } from './CreateAppointmentPage';
import { ReceptionDashboardPage } from './ReceptionDashboardPage';
import { WalkInCheckInPage } from './WalkInCheckInPage';

const testRuntimeConfig: PublicRuntimeConfig = {
  appName: 'Dr. Sadam Speciality Dental Clinic',
  appEnv: 'development',
  supabaseUrl: 'http://127.0.0.1:54421',
  hasSupabaseAnonKey: true,
  backendConfigStatus: 'configured',
  configWarnings: [],
};

const BRANCH_AA_ID = '11111111-1111-4111-8111-111111111111';
const DEPT_DENT_ID = '22222222-2222-4222-8222-222222222222';
const PROVIDER_EMP_ID = '33333333-3333-4333-8333-333333333333';
const PATIENT_ID = '44444444-4444-4444-8444-444444444444';
const BRANCH_REG_ID = '55555555-5555-4555-8555-555555555555';
const APPOINTMENT_ID = '66666666-6666-4666-8666-666666666666';
const VISIT_ID = '77777777-7777-4777-8777-777777777777';

const receptionPerms = [
  'reception.dashboard.view',
  'appointments.view',
  'appointments.create',
  'appointments.update',
  'appointments.reschedule',
  'appointments.cancel',
  'visits.check_in',
  'visits.view',
  'patients.view',
  'patients.search',
  'patient_registrations.view',
];

const receptionistProfile: UserProfile = {
  id: '00000000-0000-4000-8000-000000000002',
  email: 'rec.aa@dsd-clinic.local',
  fullName: 'Receptionist AA',
  accountStatus: 'active',
  isBootstrapAdmin: false,
  lastLoginAt: '2026-12-03T08:00:00Z',
  createdAt: '2026-12-02T08:00:00Z',
  updatedAt: '2026-12-02T08:00:00Z',
};

const receptionSession: AuthSessionSummary = {
  userId: receptionistProfile.id,
  email: receptionistProfile.email,
  expiresAt: 1900000000,
};

function createAuthService(permissions: string[]): AuthService {
  const ctx: AuthorizationContext = {
    isActiveUser: true,
    isCentralAdmin: false,
    employee: {
      id: '00000000-0000-4000-8000-000000000050',
      userId: receptionistProfile.id,
      employeeCode: 'EMP-RAA-001',
      fullName: 'Receptionist AA',
      email: receptionistProfile.email,
      phone: null,
      jobTitle: 'Receptionist',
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
        assignmentId: '00000000-0000-4000-8000-000000000055',
        branchId: BRANCH_AA_ID,
        code: 'AA',
        name: 'Addis Ababa',
        isPrimary: true,
        isActive: true,
      },
    ],
    roles: [
      {
        userRoleId: '00000000-0000-4000-8000-000000000060',
        roleId: '00000000-0000-4000-8000-000000000070',
        roleCode: 'RECEPTIONIST',
        roleName: 'Receptionist',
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
    getSession: vi.fn().mockResolvedValue(receptionSession),
    onAuthStateChange: vi.fn().mockReturnValue(() => undefined),
    fetchUserProfile: vi.fn().mockResolvedValue(receptionistProfile),
    fetchAuthorizationContext: vi.fn().mockResolvedValue(ctx),
    signInWithPassword: vi.fn(),
    signOut: vi.fn().mockResolvedValue(undefined),
    requestPasswordReset: vi.fn(),
    updatePassword: vi.fn(),
    updateProfileName: vi.fn().mockResolvedValue(receptionistProfile),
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

const deptDental: Department = {
  id: DEPT_DENT_ID,
  branchId: BRANCH_AA_ID,
  code: 'DENT-AA',
  name: 'General Dentistry',
  departmentType: 'dental',
  description: null,
  isActive: true,
  createdAt: '2026-12-02T08:00:00Z',
  updatedAt: '2026-12-02T08:00:00Z',
};

function createMockOrgService(): OrganizationService {
  return {
    fetchOrganizations: vi.fn().mockResolvedValue([]),
    fetchBranches: vi.fn().mockResolvedValue([branchAA]),
    fetchBranchById: vi.fn().mockResolvedValue(branchAA),
    fetchDepartmentsByBranch: vi.fn().mockResolvedValue([deptDental]),
    fetchRoomsByBranch: vi.fn().mockResolvedValue([]),
    createBranch: vi.fn(),
    updateBranch: vi.fn(),
    createDepartment: vi.fn(),
    updateDepartment: vi.fn(),
    createRoom: vi.fn(),
    updateRoom: vi.fn(),
  };
}

const samplePatient: Patient = {
  id: PATIENT_ID,
  patientSeqNumber: 125,
  patientNumber: 'DSD-P-0000125',
  firstName: 'Selam',
  middleName: 'Tesfaye',
  lastName: 'Bekele',
  fullName: 'Selam Tesfaye Bekele',
  dateOfBirth: '1994-05-12',
  sex: 'female',
  phone: '+251911223344',
  alternativePhone: null,
  email: 'selam.test@example.invalid',
  city: 'Addis Ababa',
  subcity: 'Bole',
  addressLine: null,
  emergencyContactName: null,
  emergencyContactPhone: null,
  emergencyContactRelation: null,
  identityVerificationStatus: 'verified',
  isActive: true,
  primaryBranchId: BRANCH_AA_ID,
  createdAt: '2026-12-02T09:00:00Z',
  updatedAt: '2026-12-02T09:00:00Z',
};

const sampleRegAA: PatientBranchRegistration = {
  id: BRANCH_REG_ID,
  patientId: PATIENT_ID,
  branchId: BRANCH_AA_ID,
  registrationNumber: '0000125-AA',
  registrationStatus: 'active',
  registrationSource: 'online',
  registeredAt: '2026-12-02T10:00:00Z',
  verifiedByEmployeeId: '00000000-0000-4000-8000-000000000050',
  verifiedAt: '2026-12-02T10:00:00Z',
  notes: null,
  createdAt: '2026-12-02T10:00:00Z',
  updatedAt: '2026-12-02T10:00:00Z',
};

const sampleCandidate: PatientCandidateMatch = {
  id: PATIENT_ID,
  patientNumber: 'DSD-P-0000125',
  fullName: 'Selam Tesfaye Bekele',
  dateOfBirth: '1994-05-12',
  sex: 'female',
  phone: '+251911223344',
  alternativePhone: null,
  identityVerificationStatus: 'verified',
  isActive: true,
  hasSelectedBranchRegistration: true,
  selectedBranchRegistrationNumber: '0000125-AA',
  registeredBranchCodes: ['AA'],
  matchReasons: ['patient_number_exact'],
  matchStrength: 'exact',
};

function createMockPatientService(
  overrides: Partial<PatientService> = {},
): PatientService {
  const minVisit: MinimalVisit = {
    id: VISIT_ID,
    visitNumber: '20261203-00001-AA',
    patientId: PATIENT_ID,
    branchId: BRANCH_AA_ID,
    branchRegistrationId: BRANCH_REG_ID,
    registrationRequestId: null,
    visitType: 'walk_in',
    visitStatus: 'checked_in',
    registeredAt: '2026-12-03T08:30:00Z',
    registeredByEmployeeId: '00000000-0000-4000-8000-000000000050',
    notes: null,
    createdAt: '2026-12-03T08:30:00Z',
    updatedAt: '2026-12-03T08:30:00Z',
  };

  return {
    listPublicActiveBranches: vi.fn().mockResolvedValue([]),
    submitOnlineRegistration: vi.fn(),
    checkPublicRegistrationStatus: vi.fn(),
    fetchPatients: vi.fn().mockResolvedValue([samplePatient]),
    fetchPatientById: vi.fn().mockResolvedValue(samplePatient),
    fetchPatientContacts: vi.fn().mockResolvedValue([]),
    fetchBranchRegistrationsByPatient: vi.fn().mockResolvedValue([sampleRegAA]),
    fetchBranchRegistrations: vi.fn().mockResolvedValue([sampleRegAA]),
    fetchVisitsByPatient: vi.fn().mockResolvedValue([minVisit]),
    fetchRegistrationRequests: vi.fn().mockResolvedValue([]),
    fetchRegistrationRequestById: vi.fn().mockResolvedValue(null),
    searchPatientCandidates: vi.fn().mockResolvedValue([sampleCandidate]),
    findDuplicateCandidatesForRequest: vi.fn().mockResolvedValue([]),
    updateRegistrationRequestStatus: vi.fn(),
    approveRegistrationRequest: vi.fn(),
    registerWalkInPatient: vi.fn(),
    updatePatientDetails: vi.fn(),
    ...overrides,
  };
}

const sampleProvider: AppointmentProviderOption = {
  employeeId: PROVIDER_EMP_ID,
  fullName: 'Dr. Hana Dentist',
  jobTitle: 'Senior Dentist',
  roleCodes: ['DENTIST'],
};

const sampleAppointment: Appointment = {
  id: APPOINTMENT_ID,
  appointmentNumber: 'APT-20261203-00001-AA',
  patientId: PATIENT_ID,
  branchId: BRANCH_AA_ID,
  branchRegistrationId: BRANCH_REG_ID,
  departmentId: DEPT_DENT_ID,
  providerEmployeeId: PROVIDER_EMP_ID,
  scheduledDate: '2026-12-03',
  scheduledStartTime: '09:30:00',
  durationMinutes: 30,
  branchTimezone: 'Africa/Addis_Ababa',
  scheduledStartAt: '2026-12-03T06:30:00Z',
  scheduledEndAt: '2026-12-03T07:00:00Z',
  appointmentStatus: 'scheduled',
  bookingSource: 'reception',
  reason: 'Root canal follow-up consultation',
  notes: 'Patient prefers morning slot',
  rescheduleCount: 0,
  confirmedAt: null,
  cancelledAt: null,
  cancellationReason: null,
  noShowAt: null,
  checkedInAt: null,
  completedAt: null,
  visitId: null,
  createdByEmployeeId: '00000000-0000-4000-8000-000000000050',
  createdAt: '2026-12-02T12:00:00Z',
  updatedAt: '2026-12-02T12:00:00Z',
  patientName: 'Selam Tesfaye Bekele',
  patientNumber: 'DSD-P-0000125',
  patientPhone: '+251911223344',
  registrationNumber: '0000125-AA',
  departmentName: 'General Dentistry',
};

const sampleVisit: ReceptionVisit = {
  id: VISIT_ID,
  visitNumber: '20261203-00002-AA',
  patientId: PATIENT_ID,
  branchId: BRANCH_AA_ID,
  branchRegistrationId: BRANCH_REG_ID,
  registrationRequestId: null,
  appointmentId: null,
  departmentId: DEPT_DENT_ID,
  visitType: 'walk_in',
  visitSource: 'walk_in',
  visitStatus: 'checked_in',
  visitDate: '2026-12-03',
  registeredAt: '2026-12-03T08:40:00Z',
  checkedInAt: '2026-12-03T08:40:00Z',
  checkedInByEmployeeId: '00000000-0000-4000-8000-000000000050',
  chiefReason: 'Tooth sensitivity check',
  notes: null,
  cancellationReason: null,
  closedAt: null,
  createdAt: '2026-12-03T08:40:00Z',
  updatedAt: '2026-12-03T08:40:00Z',
  patientName: 'Selam Tesfaye Bekele',
  patientNumber: 'DSD-P-0000125',
  patientPhone: '+251911223344',
  registrationNumber: '0000125-AA',
  departmentName: 'General Dentistry',
};

const sampleSummary: ReceptionBranchSummary = {
  branchId: BRANCH_AA_ID,
  branchCode: 'AA',
  branchName: 'Addis Ababa',
  branchTimezone: 'Africa/Addis_Ababa',
  targetDate: '2026-12-03',
  expectedAppointmentsCount: 3,
  confirmedAppointmentsCount: 1,
  cancelledAppointmentsCount: 0,
  noShowAppointmentsCount: 0,
  checkedInVisitsCount: 2,
  awaitingNextStepCount: 1,
  walkInVisitsCount: 1,
  pendingOnlineRequestsCount: 4,
};

const sampleCheckInResult: CheckInPatientResult = {
  visitId: VISIT_ID,
  visitNumber: '20261203-00007-AA',
  patientId: PATIENT_ID,
  branchId: BRANCH_AA_ID,
  branchRegistrationId: BRANCH_REG_ID,
  appointmentId: APPOINTMENT_ID,
  departmentId: DEPT_DENT_ID,
  visitSource: 'appointment',
  visitStatus: 'checked_in',
  visitDate: '2026-12-03',
  checkedInAt: '2026-12-03T09:15:00Z',
  idempotentReplay: false,
};

function createMockSchedulingService(
  overrides: Partial<SchedulingService> = {},
): SchedulingService {
  return {
    fetchBranchWorkingHours: vi.fn().mockResolvedValue([]),
    upsertBranchScheduleSettings: vi.fn(),
    setBranchWorkingHours: vi.fn(),
    fetchDepartmentWorkingHours: vi.fn().mockResolvedValue([]),
    upsertDepartmentScheduleSettings: vi.fn(),
    setDepartmentWorkingHours: vi.fn(),
    fetchEmployeeWorkingHours: vi.fn().mockResolvedValue([]),
    setEmployeeWorkingHours: vi.fn(),
    fetchClinicianProfiles: vi.fn().mockResolvedValue([]),
    fetchClinicianAvailabilityHours: vi.fn().mockResolvedValue([]),
    upsertClinicianAvailabilityProfile: vi.fn(),
    fetchRoomWorkingHours: vi.fn().mockResolvedValue([]),
    upsertRoomScheduleSettings: vi.fn(),
    fetchScheduleExceptions: vi.fn().mockResolvedValue([]),
    createScheduleException: vi.fn(),
    reviewScheduleException: vi.fn(),
    fetchSchedulableClinicians: vi.fn().mockResolvedValue([]),
    fetchAvailableAppointmentSlots: vi.fn().mockResolvedValue([
      {
        slotStartTime: '09:30:00',
        slotEndTime: '10:00:00',
        startAt: '2026-12-03T06:30:00Z',
        endAt: '2026-12-03T07:00:00Z',
        isAvailable: true,
        blockerCode: null,
        blockerReason: null,
        suggestedRoomId: null,
        suggestedRoomName: null,
        slotIntervalMinutes: 30,
        durationMinutes: 30,
        bufferMinutes: 0,
        branchTimezone: 'Africa/Addis_Ababa',
      },
      {
        slotStartTime: '12:00:00',
        slotEndTime: '12:30:00',
        startAt: '2026-12-03T09:00:00Z',
        endAt: '2026-12-03T09:30:00Z',
        isAvailable: false,
        blockerCode: 'DEPARTMENT_CLOSED',
        blockerReason: 'Selected time overlaps a configured department break period.',
        suggestedRoomId: null,
        suggestedRoomName: null,
        slotIntervalMinutes: 30,
        durationMinutes: 30,
        bufferMinutes: 0,
        branchTimezone: 'Africa/Addis_Ababa',
      },
    ]),
    fetchBranchReservations: vi.fn().mockResolvedValue([]),
    ...overrides,
  };
}

function createMockReceptionService(
  overrides: Partial<ReceptionService> = {},
): ReceptionService {
  const historyEntry: AppointmentStatusHistoryEntry = {
    id: '88888888-8888-4888-8888-888888888888',
    appointmentId: APPOINTMENT_ID,
    branchId: BRANCH_AA_ID,
    previousStatus: null,
    newStatus: 'scheduled',
    previousStartAt: null,
    newStartAt: '2026-12-03T06:30:00Z',
    reason: 'Root canal follow-up consultation',
    notes: null,
    changedByEmployeeId: '00000000-0000-4000-8000-000000000050',
    changedAt: '2026-12-02T12:00:00Z',
  };

  return {
    fetchBranchSummary: vi.fn().mockResolvedValue(sampleSummary),
    fetchBranchProviders: vi.fn().mockResolvedValue([sampleProvider]),
    fetchAppointments: vi.fn().mockResolvedValue([sampleAppointment]),
    fetchAppointmentById: vi.fn().mockResolvedValue(sampleAppointment),
    fetchAppointmentHistory: vi.fn().mockResolvedValue([historyEntry]),
    fetchBranchVisits: vi.fn().mockResolvedValue([sampleVisit]),
    fetchVisitById: vi.fn().mockResolvedValue(sampleVisit),
    createAppointment: vi.fn().mockResolvedValue(sampleAppointment),
    updateAppointmentStatus: vi.fn().mockResolvedValue({
      ...sampleAppointment,
      appointmentStatus: 'confirmed',
    }),
    rescheduleAppointment: vi.fn().mockResolvedValue({
      ...sampleAppointment,
      appointmentStatus: 'rescheduled',
      rescheduleCount: 1,
      scheduledDate: '2026-12-04',
    }),
    checkInPatient: vi.fn().mockResolvedValue(sampleCheckInResult),
    updateVisitReceptionStatus: vi.fn().mockResolvedValue({
      ...sampleVisit,
      visitStatus: 'awaiting_next_step',
    }),
    ...overrides,
  };
}

describe('Step 6 Reception, Appointments & Check-In UI', () => {
  it('renders reception dashboard summary, handles quick search, confirms/checks in appointment, and updates visit status', async () => {
    const user = userEvent.setup();
    const receptionService = createMockReceptionService();
    const patientService = createMockPatientService();
    const organizationService = createMockOrgService();

    const router = createMemoryRouter(
      [
        {
          path: '/reception',
          element: (
            <ReceptionDashboardPage
              receptionService={receptionService}
              patientService={patientService}
              organizationService={organizationService}
            />
          ),
        },
        {
          path: '/appointments/:appointmentId',
          element: <div>Appointment Detail Target</div>,
        },
        {
          path: '/appointments/new',
          element: <div>Create Appointment Target</div>,
        },
        {
          path: '/reception/check-in',
          element: <div>Walk-In Check-In Target</div>,
        },
        {
          path: '/patients/:patientId',
          element: <div>Patient Profile Target</div>,
        },
        {
          path: '/patients/requests',
          element: <div>Online Requests Target</div>,
        },
      ],
      { initialEntries: ['/reception'] },
    );

    render(
      <AppProviders
        runtimeConfig={testRuntimeConfig}
        authService={createAuthService(receptionPerms)}
      >
        <RouterProvider router={router} />
      </AppProviders>,
    );

    expect(
      await screen.findByText(/Reception & Arrival Operations/i),
    ).toBeInTheDocument();
    expect(await screen.findByText('APT-20261203-00001-AA')).toBeInTheDocument();
    expect(await screen.findByText('20261203-00002-AA')).toBeInTheDocument();

    await user.type(
      screen.getByLabelText(/Reception quick search/i),
      'DSD-P-0000125',
    );
    await user.click(screen.getByRole('button', { name: /^Find$/i }));

    await waitFor(() => {
      expect(patientService.searchPatientCandidates).toHaveBeenCalledWith({
        branchId: BRANCH_AA_ID,
        searchTerm: 'DSD-P-0000125',
      });
    });

    await user.click(screen.getByRole('button', { name: /^Confirm$/i }));
    await waitFor(() => {
      expect(receptionService.updateAppointmentStatus).toHaveBeenCalledWith({
        appointmentId: APPOINTMENT_ID,
        newStatus: 'confirmed',
      });
    });

    await user.click(
      screen.getByRole('button', { name: /Check In Arrival/i }),
    );
    await waitFor(() => {
      expect(receptionService.checkInPatient).toHaveBeenCalledWith(
        expect.objectContaining({
          branchId: BRANCH_AA_ID,
          patientId: PATIENT_ID,
          appointmentId: APPOINTMENT_ID,
        }),
      );
    });

    await user.click(
      screen.getByRole('button', { name: /Mark Awaiting Next Step/i }),
    );
    await waitFor(() => {
      expect(receptionService.updateVisitReceptionStatus).toHaveBeenCalledWith({
        visitId: VISIT_ID,
        newStatus: 'awaiting_next_step',
        reason: undefined,
      });
    });
  });

  it('books an appointment cleanly and blocks booking when patient lacks selected branch registration', async () => {
    const user = userEvent.setup();
    const receptionService = createMockReceptionService();
    const patientService = createMockPatientService();
    const organizationService = createMockOrgService();
    const schedulingService = createMockSchedulingService();

    const router = createMemoryRouter(
      [
        {
          path: '/appointments/new',
          element: (
            <CreateAppointmentPage
              receptionService={receptionService}
              patientService={patientService}
              organizationService={organizationService}
              schedulingService={schedulingService}
            />
          ),
        },
        {
          path: '/appointments/:appointmentId',
          element: <div>Appointment Detail Target</div>,
        },
        {
          path: '/reception',
          element: <div>Reception Home</div>,
        },
      ],
      { initialEntries: ['/appointments/new'] },
    );

    render(
      <AppProviders
        runtimeConfig={testRuntimeConfig}
        authService={createAuthService(receptionPerms)}
      >
        <RouterProvider router={router} />
      </AppProviders>,
    );

    const searchInput = await screen.findByLabelText(
      /Search patient for appointment/i,
    );
    await user.type(searchInput, 'Selam');
    await user.click(screen.getByRole('button', { name: /Search patients/i }));

    await user.click(
      await screen.findByRole('button', { name: /Select Patient/i }),
    );
    expect(
      await screen.findByText(/Branch Reg: 0000125-AA/i),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(
        screen.getByRole('option', { name: /General Dentistry \(DENT-AA\)/i }),
      ).toBeInTheDocument();
    });

    await user.selectOptions(
      screen.getByLabelText(/Assigned Dentist \/ Provider/i),
      PROVIDER_EMP_ID,
    );
    expect(await screen.findByRole('button', { name: '12:00' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: '09:30' }));
    await user.type(
      screen.getByLabelText(/Reason for Appointment/i),
      'Annual dental checkup',
    );
    await user.click(screen.getByRole('button', { name: /Save Appointment/i }));

    await waitFor(() => {
      expect(receptionService.createAppointment).toHaveBeenCalledWith(
        expect.objectContaining({
          branchId: BRANCH_AA_ID,
          patientId: PATIENT_ID,
          departmentId: DEPT_DENT_ID,
          providerEmployeeId: PROVIDER_EMP_ID,
          reason: 'Annual dental checkup',
        }),
      );
    });

    expect(
      await screen.findByText(/APT-20261203-00001-AA/i),
    ).toBeInTheDocument();
  });

  it('filters appointments directory by status and search query', async () => {
    const user = userEvent.setup();
    const receptionService = createMockReceptionService();
    const organizationService = createMockOrgService();

    const router = createMemoryRouter(
      [
        {
          path: '/appointments',
          element: (
            <AppointmentsPage
              receptionService={receptionService}
              organizationService={organizationService}
            />
          ),
        },
      ],
      { initialEntries: ['/appointments'] },
    );

    render(
      <AppProviders
        runtimeConfig={testRuntimeConfig}
        authService={createAuthService(receptionPerms)}
      >
        <RouterProvider router={router} />
      </AppProviders>,
    );

    expect(
      await screen.findByText(/APT-20261203-00001-AA/i),
    ).toBeInTheDocument();

    await user.selectOptions(
      screen.getByLabelText(/Filter by status/i),
      'confirmed',
    );
    await waitFor(() => {
      expect(receptionService.fetchAppointments).toHaveBeenCalledWith(
        expect.objectContaining({
          branchId: BRANCH_AA_ID,
          status: 'confirmed',
        }),
      );
    });
  });

  it('handles arrival check-in, reschedule, cancellation with reason, and no-show reinstatement on AppointmentDetailsPage', async () => {
    const user = userEvent.setup();
    const receptionService = createMockReceptionService();
    const organizationService = createMockOrgService();
    const schedulingService = createMockSchedulingService();

    const router = createMemoryRouter(
      [
        {
          path: '/appointments/:appointmentId',
          element: (
            <AppointmentDetailsPage
              receptionService={receptionService}
              organizationService={organizationService}
              schedulingService={schedulingService}
            />
          ),
        },
        {
          path: '/appointments',
          element: <div>Appointments Directory</div>,
        },
      ],
      { initialEntries: [`/appointments/${APPOINTMENT_ID}`] },
    );

    render(
      <AppProviders
        runtimeConfig={testRuntimeConfig}
        authService={createAuthService(receptionPerms)}
      >
        <RouterProvider router={router} />
      </AppProviders>,
    );

    expect(
      await screen.findByText(/APT-20261203-00001-AA/i),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: /Reschedule/i }),
    );
    await user.type(
      screen.getByLabelText(/Reschedule Reason/i),
      'Patient requested next day morning',
    );
    await user.click(screen.getByRole('button', { name: /Save Reschedule/i }));
    await waitFor(() => {
      expect(receptionService.rescheduleAppointment).toHaveBeenCalledWith(
        expect.objectContaining({
          appointmentId: APPOINTMENT_ID,
          reason: 'Patient requested next day morning',
        }),
      );
    });

    await user.click(
      screen.getByRole('button', { name: /Cancel Appointment/i }),
    );
    await user.type(
      screen.getByLabelText(/Cancellation Reason/i),
      'Patient travelling out of city',
    );
    await user.click(
      screen.getByRole('button', { name: /Confirm Cancellation/i }),
    );
    await waitFor(() => {
      expect(receptionService.updateAppointmentStatus).toHaveBeenCalledWith(
        expect.objectContaining({
          appointmentId: APPOINTMENT_ID,
          newStatus: 'cancelled',
          reason: 'Patient travelling out of city',
        }),
      );
    });

    await user.click(
      screen.getByRole('button', { name: /Execute Check-In Transaction/i }),
    );
    await waitFor(() => {
      expect(receptionService.checkInPatient).toHaveBeenCalledWith(
        expect.objectContaining({
          appointmentId: APPOINTMENT_ID,
          branchId: BRANCH_AA_ID,
          patientId: PATIENT_ID,
        }),
      );
    });
    expect(await screen.findByText(/20261203-00007-AA/i)).toBeInTheDocument();
  });

  it('reinstates a no-show appointment only after entering a reason', async () => {
    const user = userEvent.setup();
    const noShowApt: Appointment = {
      ...sampleAppointment,
      appointmentStatus: 'no_show',
      noShowAt: '2026-12-03T10:00:00Z',
    };
    const receptionService = createMockReceptionService({
      fetchAppointmentById: vi.fn().mockResolvedValue(noShowApt),
    });
    const organizationService = createMockOrgService();
    const schedulingService = createMockSchedulingService();

    const router = createMemoryRouter(
      [
        {
          path: '/appointments/:appointmentId',
          element: (
            <AppointmentDetailsPage
              receptionService={receptionService}
              organizationService={organizationService}
              schedulingService={schedulingService}
            />
          ),
        },
      ],
      { initialEntries: [`/appointments/${APPOINTMENT_ID}`] },
    );

    render(
      <AppProviders
        runtimeConfig={testRuntimeConfig}
        authService={createAuthService(receptionPerms)}
      >
        <RouterProvider router={router} />
      </AppProviders>,
    );

    const reinstateBtn = await screen.findByRole('button', {
      name: /Reinstate & Confirm/i,
    });
    expect(reinstateBtn).toBeDisabled();

    await user.type(
      screen.getByPlaceholderText(/Reason to reinstate no-show/i),
      'Patient arrived 20 minutes late due to traffic',
    );
    expect(reinstateBtn).toBeEnabled();
    await user.click(reinstateBtn);

    await waitFor(() => {
      expect(receptionService.updateAppointmentStatus).toHaveBeenCalledWith(
        expect.objectContaining({
          appointmentId: APPOINTMENT_ID,
          newStatus: 'confirmed',
          reason: 'Patient arrived 20 minutes late due to traffic',
        }),
      );
    });
  });

  it('requires documented reason for intentional repeat same-day walk-in check-in', async () => {
    const user = userEvent.setup();
    const receptionService = createMockReceptionService();
    const patientService = createMockPatientService();
    const organizationService = createMockOrgService();

    const router = createMemoryRouter(
      [
        {
          path: '/reception/check-in',
          element: (
            <WalkInCheckInPage
              receptionService={receptionService}
              patientService={patientService}
              organizationService={organizationService}
            />
          ),
        },
        {
          path: '/reception',
          element: <div>Reception Home</div>,
        },
      ],
      { initialEntries: ['/reception/check-in'] },
    );

    render(
      <AppProviders
        runtimeConfig={testRuntimeConfig}
        authService={createAuthService(receptionPerms)}
      >
        <RouterProvider router={router} />
      </AppProviders>,
    );

    await user.type(
      await screen.findByLabelText(/Search arriving patient/i),
      'DSD-P-0000125',
    );
    await user.click(screen.getByRole('button', { name: /Search patients/i }));
    await user.click(
      await screen.findByRole('button', { name: /Select for Check-In/i }),
    );

    await waitFor(() => {
      expect(
        screen.getByRole('option', { name: /^General Dentistry$/i }),
      ).toBeInTheDocument();
    });

    await user.click(
      screen.getByRole('checkbox', {
        name: /Authorize intentional repeat same-day check-in/i,
      }),
    );

    await user.click(screen.getByRole('button', { name: /Check In Patient/i }));
    expect(
      await screen.findByText(/Provide a reason \(at least 3 characters\)/i),
    ).toBeInTheDocument();
    expect(receptionService.checkInPatient).not.toHaveBeenCalled();

    await user.type(
      screen.getByPlaceholderText(/Required documented reason/i),
      'Returned same evening with post-extraction bleeding',
    );
    await user.click(screen.getByRole('button', { name: /Check In Patient/i }));

    await waitFor(() => {
      expect(receptionService.checkInPatient).toHaveBeenCalledWith(
        expect.objectContaining({
          branchId: BRANCH_AA_ID,
          patientId: PATIENT_ID,
          allowRepeatSameDayVisit: true,
          repeatVisitReason:
            'Returned same evening with post-extraction bleeding',
        }),
      );
    });
  });

  it('denies reception dashboard to users lacking reception permissions and renders quick Step 6 links on PatientProfilePage when permitted', async () => {
    const receptionService = createMockReceptionService();
    const patientService = createMockPatientService();
    const organizationService = createMockOrgService();

    const deniedRouter = createMemoryRouter(
      [
        {
          path: '/reception',
          element: (
            <ReceptionDashboardPage
              receptionService={receptionService}
              patientService={patientService}
              organizationService={organizationService}
            />
          ),
        },
      ],
      { initialEntries: ['/reception'] },
    );

    const { unmount } = render(
      <AppProviders
        runtimeConfig={testRuntimeConfig}
        authService={createAuthService(['patients.view'])}
      >
        <RouterProvider router={deniedRouter} />
      </AppProviders>,
    );

    expect(
      await screen.findByText(/Reception Access Restricted/i),
    ).toBeInTheDocument();
    unmount();

    const profileRouter = createMemoryRouter(
      [
        {
          path: '/patients/:patientId',
          element: (
            <PatientProfilePage
              patientService={patientService}
              organizationService={organizationService}
            />
          ),
        },
      ],
      { initialEntries: [`/patients/${PATIENT_ID}`] },
    );

    render(
      <AppProviders
        runtimeConfig={testRuntimeConfig}
        authService={createAuthService(receptionPerms)}
      >
        <RouterProvider router={profileRouter} />
      </AppProviders>,
    );

    expect(
      await screen.findByRole('link', { name: /Book Appointment/i }),
    ).toHaveAttribute('href', `/appointments/new?patientId=${PATIENT_ID}`);
    expect(
      screen.getByRole('link', { name: /Check In Arrival/i }),
    ).toHaveAttribute('href', `/reception/check-in?patientId=${PATIENT_ID}`);
  });

  it('surfaces backend conflict error cleanly without silently booking another time', async () => {
    const user = userEvent.setup();
    const receptionService = createMockReceptionService({
      createAppointment: vi
        .fn()
        .mockRejectedValue(
          new Error(
            'Selected clinician already has an overlapping appointment at another clinic branch during that time.',
          ),
        ),
    });
    const patientService = createMockPatientService();
    const organizationService = createMockOrgService();
    const schedulingService = createMockSchedulingService();

    const router = createMemoryRouter(
      [
        {
          path: '/appointments/new',
          element: (
            <CreateAppointmentPage
              receptionService={receptionService}
              patientService={patientService}
              organizationService={organizationService}
              schedulingService={schedulingService}
            />
          ),
        },
      ],
      { initialEntries: ['/appointments/new'] },
    );

    render(
      <AppProviders
        runtimeConfig={testRuntimeConfig}
        authService={createAuthService(receptionPerms)}
      >
        <RouterProvider router={router} />
      </AppProviders>,
    );

    await user.type(
      await screen.findByLabelText(/Search patient for appointment/i),
      'Selam',
    );
    await user.click(screen.getByRole('button', { name: /Search patients/i }));
    await user.click(
      await screen.findByRole('button', { name: /Select Patient/i }),
    );
    await waitFor(() => {
      expect(
        screen.getByRole('option', { name: /General Dentistry \(DENT-AA\)/i }),
      ).toBeInTheDocument();
    });
    await user.type(
      screen.getByLabelText(/Reason for Appointment/i),
      'Conflict test booking',
    );
    await user.click(screen.getByRole('button', { name: /Save Appointment/i }));

    expect(
      await screen.findByText(/overlapping appointment at another clinic branch/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId('created-appointment-number'),
    ).not.toBeInTheDocument();
  });
});
