import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers/AppProviders';
import { ServiceError } from '@/services/api/client';
import type { AuthService } from '@/services/auth/authService';
import type { OrganizationService } from '@/services/organization/organizationService';
import type { PatientService } from '@/services/patients/patientService';
import type { AuthSessionSummary, UserProfile } from '@/types/auth';
import type { PublicRuntimeConfig } from '@/types/foundation';
import type { Branch } from '@/types/organization';
import type {
  MinimalVisit,
  Patient,
  PatientBranchRegistration,
  PatientCandidateMatch,
  PublicBranchOption,
  RegistrationRequest,
} from '@/types/patient';
import type { AuthorizationContext } from '@/types/staff';
import { PatientProfilePage } from './PatientProfilePage';
import { PatientsPage } from './PatientsPage';
import { PublicRegistrationPage } from './PublicRegistrationPage';
import { RegistrationRequestDetailsPage } from './RegistrationRequestDetailsPage';
import { RegistrationRequestsPage } from './RegistrationRequestsPage';
import { WalkInRegistrationPage } from './WalkInRegistrationPage';

const testRuntimeConfig: PublicRuntimeConfig = {
  appName: 'Dr. Sadam Speciality Dental Clinic',
  appEnv: 'development',
  supabaseUrl: 'http://127.0.0.1:54321',
  hasSupabaseAnonKey: true,
  backendConfigStatus: 'configured',
  configWarnings: [],
};

const BRANCH_AA_ID = '11111111-1111-4111-8111-111111111111';
const BRANCH_DD_ID = '22222222-2222-4222-8222-222222222222';
const REQ_ID = '33333333-3333-4333-8333-333333333333';
const PATIENT_ID = '44444444-4444-4444-8444-444444444444';

const publicBranches: PublicBranchOption[] = [
  {
    id: BRANCH_AA_ID,
    code: 'AA',
    name: 'Addis Ababa',
    city: 'Addis Ababa',
    region: 'Addis Ababa',
  },
  {
    id: BRANCH_DD_ID,
    code: 'DD',
    name: 'Dire Dawa',
    city: 'Dire Dawa',
    region: 'Dire Dawa',
  },
];

const orgBranches: Branch[] = publicBranches.map((b) => ({
  id: b.id,
  organizationId: '00000000-0000-4000-8000-000000000010',
  code: b.code,
  name: b.name,
  city: b.city,
  region: b.region,
  addressLine: null,
  phone: null,
  email: null,
  timezone: 'Africa/Addis_Ababa',
  isActive: true,
  isPlaceholderContact: true,
  createdAt: '2026-12-02T08:00:00Z',
  updatedAt: '2026-12-02T08:00:00Z',
}));

const receptionistProfile: UserProfile = {
  id: '00000000-0000-4000-8000-000000000002',
  email: 'rec.aa@dsd-clinic.local',
  fullName: 'Receptionist AA',
  accountStatus: 'active',
  isBootstrapAdmin: false,
  lastLoginAt: '2026-12-02T09:00:00Z',
  createdAt: '2026-12-02T08:00:00Z',
  updatedAt: '2026-12-02T09:00:00Z',
};

const receptionSession: AuthSessionSummary = {
  userId: receptionistProfile.id,
  email: receptionistProfile.email,
  expiresAt: 1900000000,
};

function createAuthContext(
  permissions: string[],
): AuthorizationContext {
  return {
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
}

function createAuthService(permissions: string[]): AuthService {
  const ctx = createAuthContext(permissions);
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

function createOrgService(): OrganizationService {
  return {
    fetchOrganizations: vi.fn().mockResolvedValue([]),
    fetchBranches: vi.fn().mockResolvedValue([orgBranches[0]]),
    fetchBranchById: vi.fn().mockResolvedValue(orgBranches[0]),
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

const sampleRequest: RegistrationRequest = {
  id: REQ_ID,
  referenceNumber: 'REG-20261202-00001-AA',
  branchId: BRANCH_AA_ID,
  firstName: 'Selam',
  middleName: 'Tesfaye',
  lastName: 'Bekele',
  fullName: 'Selam Tesfaye Bekele',
  dateOfBirth: '1994-05-12',
  sex: 'female',
  phone: '0911223344',
  alternativePhone: null,
  email: null,
  city: 'Addis Ababa',
  subcity: null,
  addressLine: null,
  emergencyContactName: null,
  emergencyContactPhone: null,
  emergencyContactRelation: null,
  preferredVisitNotes: 'Morning checkup',
  requestStatus: 'submitted',
  verificationStatus: 'pending',
  submissionChannel: 'online_public',
  submittedAt: '2026-12-02T10:00:00Z',
  reviewedByEmployeeId: null,
  reviewedAt: null,
  rejectionReason: null,
  reviewNotes: null,
  duplicateReviewDecision: 'none_checked',
  duplicateReviewNotes: null,
  linkedPatientId: null,
  linkedBranchRegistrationId: null,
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
  hasSelectedBranchRegistration: false,
  selectedBranchRegistrationNumber: null,
  registeredBranchCodes: ['DD'],
  matchReasons: ['name_exact', 'phone_exact'],
  matchStrength: 'exact',
};

function createMockPatientService(
  overrides: Partial<PatientService> = {},
): PatientService {
  const sampleReg: PatientBranchRegistration = {
    id: '55555555-5555-4555-8555-555555555555',
    patientId: PATIENT_ID,
    branchId: BRANCH_AA_ID,
    registrationNumber: '0000125-AA',
    registrationStatus: 'active',
    registrationSource: 'online',
    registeredAt: '2026-12-02T10:15:00Z',
    verifiedByEmployeeId: '00000000-0000-4000-8000-000000000050',
    verifiedAt: '2026-12-02T10:15:00Z',
    notes: null,
    createdAt: '2026-12-02T10:15:00Z',
    updatedAt: '2026-12-02T10:15:00Z',
  };
  const sampleVisit: MinimalVisit = {
    id: '66666666-6666-4666-8666-666666666666',
    visitNumber: '20261202-00001-AA',
    patientId: PATIENT_ID,
    branchId: BRANCH_AA_ID,
    branchRegistrationId: sampleReg.id,
    registrationRequestId: null,
    visitType: 'walk_in',
    visitStatus: 'registered',
    registeredAt: '2026-12-02T10:20:00Z',
    registeredByEmployeeId: '00000000-0000-4000-8000-000000000050',
    notes: null,
    createdAt: '2026-12-02T10:20:00Z',
    updatedAt: '2026-12-02T10:20:00Z',
  };

  return {
    listPublicActiveBranches: vi.fn().mockResolvedValue(publicBranches),
    submitOnlineRegistration: vi.fn().mockResolvedValue({
      requestId: REQ_ID,
      referenceNumber: 'REG-20261202-00001-AA',
      lookupCode: 'K7M3P9W2R4',
      branchId: BRANCH_AA_ID,
      branchCode: 'AA',
      branchName: 'Addis Ababa',
      requestStatus: 'submitted',
      verificationStatus: 'pending',
      submittedAt: '2026-12-02T10:00:00Z',
      idempotentReplay: false,
    }),
    checkPublicRegistrationStatus: vi.fn().mockResolvedValue({
      referenceNumber: 'REG-20261202-00001-AA',
      branchCode: 'AA',
      branchName: 'Addis Ababa',
      requestStatus: 'submitted',
      verificationStatus: 'pending',
      submittedAt: '2026-12-02T10:00:00Z',
      updatedAt: '2026-12-02T10:00:00Z',
    }),
    fetchPatients: vi.fn().mockResolvedValue([samplePatient]),
    fetchPatientById: vi.fn().mockResolvedValue(samplePatient),
    fetchPatientContacts: vi.fn().mockResolvedValue([]),
    fetchBranchRegistrationsByPatient: vi.fn().mockResolvedValue([sampleReg]),
    fetchBranchRegistrations: vi.fn().mockResolvedValue([sampleReg]),
    fetchVisitsByPatient: vi.fn().mockResolvedValue([sampleVisit]),
    fetchRegistrationRequests: vi.fn().mockResolvedValue([sampleRequest]),
    fetchRegistrationRequestById: vi.fn().mockResolvedValue(sampleRequest),
    searchPatientCandidates: vi.fn().mockResolvedValue([sampleCandidate]),
    findDuplicateCandidatesForRequest: vi
      .fn()
      .mockResolvedValue([sampleCandidate]),
    updateRegistrationRequestStatus: vi.fn().mockResolvedValue({
      ...sampleRequest,
      requestStatus: 'rejected',
      rejectionReason: 'Duplicate verified',
    }),
    approveRegistrationRequest: vi.fn().mockResolvedValue({
      requestId: REQ_ID,
      referenceNumber: 'REG-20261202-00001-AA',
      requestStatus: 'approved',
      patientId: PATIENT_ID,
      patientNumber: 'DSD-P-0000125',
      branchRegistrationId: sampleReg.id,
      registrationNumber: '0000125-AA',
      duplicateReviewDecision: 'matched_existing_patient',
    }),
    registerWalkInPatient: vi.fn().mockResolvedValue({
      patientId: PATIENT_ID,
      patientNumber: 'DSD-P-0000125',
      branchRegistrationId: sampleReg.id,
      registrationNumber: '0000125-AA',
      registrationCreatedNew: true,
      visitId: sampleVisit.id,
      visitNumber: '20261202-00001-AA',
      duplicateReviewDecision: 'matched_existing_patient',
    }),
    updatePatientDetails: vi.fn().mockResolvedValue({
      ...samplePatient,
      subcity: 'Yeka',
    }),
    ...overrides,
  };
}

describe('Step 5 Patient Registration & Reception UI', () => {
  it('completes public online self-registration with review step, reference number, and non-PII status lookup', async () => {
    const user = userEvent.setup();
    const patientService = createMockPatientService();
    const router = createMemoryRouter(
      [
        {
          path: '/register',
          element: <PublicRegistrationPage patientService={patientService} />,
        },
      ],
      { initialEntries: ['/register'] },
    );

    render(
      <AppProviders
        runtimeConfig={testRuntimeConfig}
        authService={createAuthService([])}
      >
        <RouterProvider router={router} />
      </AppProviders>,
    );

    const branchSelect = await screen.findByLabelText(
      /Preferred Clinic Branch/i,
    );
    await waitFor(() =>
      expect(
        screen.getByRole('option', { name: /Addis Ababa \(AA\)/i }),
      ).toBeInTheDocument(),
    );

    await user.selectOptions(branchSelect, BRANCH_AA_ID);
    await user.type(screen.getByLabelText(/First Name/i), 'Selam');
    await user.type(screen.getByLabelText(/Last Name/i), 'Bekele');
    await user.type(screen.getByLabelText(/Primary Phone/i), '+251911223344');

    await user.click(
      screen.getByRole('button', { name: /Review Registration Details/i }),
    );
    expect(
      await screen.findByText(/Review Your Information/i),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: /Confirm & Submit Request/i }),
    );

    expect(
      await screen.findByTestId('submission-reference-number'),
    ).toHaveTextContent('REG-20261202-00001-AA');
    expect(screen.getByTestId('submission-lookup-code')).toHaveTextContent(
      'K7M3P9W2R4',
    );
    expect(
      screen.getByText(/Not Yet Verified or Checked In/i),
    ).toBeInTheDocument();

    // Check Request Status tab
    await user.click(
      screen.getAllByRole('button', { name: /Check Request Status/i })[0],
    );
    await user.type(
      screen.getByLabelText(/Reference Number/i),
      'REG-20261202-00001-AA',
    );
    await user.type(screen.getByLabelText(/Verification Code/i), 'K7M3P9W2R4');
    await user.click(screen.getByRole('button', { name: /^Check Status$/i }));

    expect(
      await screen.findByText(/queued for review by reception/i),
    ).toBeInTheDocument();
  });

  it('surfaces duplicate candidates on request review and approves by linking existing patient without duplication', async () => {
    const user = userEvent.setup();
    const patientService = createMockPatientService();
    const orgService = createOrgService();
    const perms = [
      'patient_registrations.view',
      'patient_registrations.verify',
      'patient_registrations.reject',
      'patients.search',
      'patients.create',
    ];

    const router = createMemoryRouter(
      [
        {
          path: '/patients/requests',
          element: (
            <RegistrationRequestsPage
              patientService={patientService}
              organizationService={orgService}
            />
          ),
        },
        {
          path: '/patients/requests/:requestId',
          element: (
            <RegistrationRequestDetailsPage
              patientService={patientService}
              organizationService={orgService}
            />
          ),
        },
      ],
      { initialEntries: [`/patients/requests/${REQ_ID}`] },
    );

    render(
      <AppProviders
        runtimeConfig={testRuntimeConfig}
        authService={createAuthService(perms)}
      >
        <RouterProvider router={router} />
      </AppProviders>,
    );

    expect(
      await screen.findByText('Addis Ababa (AA)'),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(/1 Possible Existing Patient Match\(es\) Found/i),
    ).toBeInTheDocument();
    expect(screen.getByText('DSD-P-0000125')).toBeInTheDocument();

    // Select matching existing patient -> Approve & Link button appears
    await user.click(
      screen.getByRole('button', { name: /Link This Patient/i }),
    );
    await user.click(
      screen.getByRole('button', {
        name: /Approve & Link Selected Patient/i,
      }),
    );

    await waitFor(() =>
      expect(patientService.approveRegistrationRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          requestId: REQ_ID,
          resolutionMode: 'link_existing_patient',
          existingPatientId: PATIENT_ID,
        }),
      ),
    );
    expect(
      await screen.findByText(/Branch Registration: 0000125-AA/i),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(patientService.fetchRegistrationRequestById).toHaveBeenCalledTimes(
        2,
      ),
    );
  });

  it('enforces rejection reason validation on request rejection and handles errors cleanly', async () => {
    const user = userEvent.setup();
    const patientService = createMockPatientService({
      findDuplicateCandidatesForRequest: vi.fn().mockResolvedValue([]),
      updateRegistrationRequestStatus: vi
        .fn()
        .mockRejectedValue(
          new ServiceError({
            code: 'VALIDATION_OR_RULE_BLOCKED',
            message: 'Simulated backend rejection error',
            retryable: false,
          }),
        ),
    });
    const orgService = createOrgService();
    const perms = [
      'patient_registrations.view',
      'patient_registrations.verify',
      'patient_registrations.reject',
      'patients.search',
    ];

    const router = createMemoryRouter(
      [
        {
          path: '/patients/requests/:requestId',
          element: (
            <RegistrationRequestDetailsPage
              patientService={patientService}
              organizationService={orgService}
            />
          ),
        },
      ],
      { initialEntries: [`/patients/requests/${REQ_ID}`] },
    );

    render(
      <AppProviders
        runtimeConfig={testRuntimeConfig}
        authService={createAuthService(perms)}
      >
        <RouterProvider router={router} />
      </AppProviders>,
    );

    await user.click(
      await screen.findByRole('button', { name: /Reject Request/i }),
    );
    await user.type(
      screen.getByLabelText(/Rejection Reason/i),
      'Duplicate applicant entry',
    );
    await user.click(
      screen.getByRole('button', { name: /Confirm Rejection/i }),
    );

    expect(
      await screen.findByText(/Simulated backend rejection error/i),
    ).toBeInTheDocument();
  });

  it('supports patient search, walk-in registration with minimal visit, and permission-gated profile editing', async () => {
    const user = userEvent.setup();
    const patientService = createMockPatientService();
    const orgService = createOrgService();
    const perms = [
      'patients.view',
      'patients.search',
      'patients.create',
      'patients.update',
      'patient_registrations.view',
      'patient_registrations.create',
      'visits.view',
      'visits.create',
    ];

    const router = createMemoryRouter(
      [
        {
          path: '/patients',
          element: (
            <PatientsPage
              patientService={patientService}
              organizationService={orgService}
            />
          ),
        },
        {
          path: '/patients/register',
          element: (
            <WalkInRegistrationPage
              patientService={patientService}
              organizationService={orgService}
            />
          ),
        },
        {
          path: '/patients/:patientId',
          element: (
            <PatientProfilePage
              patientService={patientService}
              organizationService={orgService}
            />
          ),
        },
      ],
      { initialEntries: ['/patients/register'] },
    );

    render(
      <AppProviders
        runtimeConfig={testRuntimeConfig}
        authService={createAuthService(perms)}
      >
        <RouterProvider router={router} />
      </AppProviders>,
    );

    // Search and link existing walk-in patient with initial minimal visit
    await user.click(
      await screen.findByRole('button', { name: /Link Existing Patient/i }),
    );
    await user.type(
      screen.getByLabelText(/Search existing patients for walk-in/i),
      'DSD-P-0000125',
    );
    await user.click(screen.getByRole('button', { name: /Find Patient/i }));

    await user.click(
      await screen.findByRole('button', { name: /Select Existing Patient/i }),
    );
    await user.click(
      screen.getByRole('button', {
        name: /Confirm Walk-In Branch Registration/i,
      }),
    );

    expect(
      await screen.findByTestId('walkin-patient-number'),
    ).toHaveTextContent('DSD-P-0000125');
    expect(screen.getByTestId('walkin-registration-number')).toHaveTextContent(
      '0000125-AA',
    );
    expect(screen.getByTestId('walkin-visit-number')).toHaveTextContent(
      '20261202-00001-AA',
    );

    // Navigate to Patient Profile Page and verify branch registration + visit appear
    await user.click(
      screen.getByRole('link', { name: /Open Patient Profile/i }),
    );
    expect(await screen.findByText('0000125-AA')).toBeInTheDocument();
    expect(screen.getByText('20261202-00001-AA')).toBeInTheDocument();

    // Update demographic info
    await user.click(screen.getByRole('button', { name: /Edit Demographics/i }));
    const subcityInput = screen.getByLabelText(/Sub-City/i);
    await user.clear(subcityInput);
    await user.type(subcityInput, 'Yeka');
    await user.click(
      screen.getByRole('button', { name: /Save Patient Details/i }),
    );

    await waitFor(() =>
      expect(patientService.updatePatientDetails).toHaveBeenCalled(),
    );
  });

  it('denies patient screens cleanly when staff lacks patient permissions', async () => {
    const patientService = createMockPatientService();
    const orgService = createOrgService();
    const router = createMemoryRouter(
      [
        {
          path: '/patients',
          element: (
            <PatientsPage
              patientService={patientService}
              organizationService={orgService}
            />
          ),
        },
      ],
      { initialEntries: ['/patients'] },
    );

    render(
      <AppProviders
        runtimeConfig={testRuntimeConfig}
        authService={createAuthService(['branches.view'])}
      >
        <RouterProvider router={router} />
      </AppProviders>,
    );

    expect(
      await screen.findByText(/Patient Records Access Restricted/i),
    ).toBeInTheDocument();
  });
});
