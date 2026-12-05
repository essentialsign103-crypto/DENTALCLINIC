import type { RouteObject } from 'react-router-dom';
import { GuestOnlyRoute } from '@/features/authentication/components/GuestOnlyRoute';
import { RequireAuth } from '@/features/authentication/components/RequireAuth';
import { ForgotPasswordPage } from '@/features/authentication/pages/ForgotPasswordPage';
import { LoginPage } from '@/features/authentication/pages/LoginPage';
import { ResetPasswordPage } from '@/features/authentication/pages/ResetPasswordPage';
import { FoundationHomePage } from '@/features/foundation/pages/FoundationHomePage';
import { NotFoundPage } from '@/features/foundation/pages/NotFoundPage';
import { PublicRegistrationPage } from '@/features/patients/pages/PublicRegistrationPage';
import { AppShellLayout } from '@/layouts/AppShellLayout';
import { AuthLayout } from '@/layouts/AuthLayout';
import {
  AccountProfilePage,
  AppointmentDetailsPage,
  AppointmentsPage,
  BranchDetailsPage,
  BranchSchedulePage,
  CreateAppointmentPage,
  DepartmentOrdersPage,
  DepartmentQueuesPage,
  DepartmentSchedulePage,
  EmployeeDetailsPage,
  EmployeeSchedulePage,
  EmployeesPage,
  OrganizationPage,
  PatientJourneysPage,
  PatientProfilePage,
  PatientsPage,
  ReceptionDashboardPage,
  ReceptionQueuePage,
  RegistrationRequestDetailsPage,
  RegistrationRequestsPage,
  RoadmapPage,
  RoleDetailsPage,
  RolesPage,
  RoomSchedulePage,
  RouteSuspense,
  ScheduleExceptionsPage,
  SchedulingOverviewPage,
  SystemStatusPage,
  VisitJourneyDetailsPage,
  WaitingRoomDisplayPage,
  WalkInCheckInPage,
  WalkInRegistrationPage,
} from './lazyPages';

export const appRoutes: RouteObject[] = [
  {
    path: '/register',
    element: <PublicRegistrationPage />,
  },
  {
    path: '/queue-display/:branchCode/:departmentCode',
    element: (
      <RouteSuspense>
        <WaitingRoomDisplayPage />
      </RouteSuspense>
    ),
  },
  {
    element: <GuestOnlyRoute />,
    children: [
      {
        element: <AuthLayout />,
        children: [
          {
            path: '/login',
            element: <LoginPage />,
          },
          {
            path: '/forgot-password',
            element: <ForgotPasswordPage />,
          },
        ],
      },
    ],
  },
  {
    element: <AuthLayout />,
    children: [
      {
        path: '/reset-password',
        element: <ResetPasswordPage />,
      },
    ],
  },
  {
    element: <RequireAuth />,
    children: [
      {
        path: '/',
        element: <AppShellLayout />,
        children: [
          {
            index: true,
            element: <FoundationHomePage />,
          },
          {
            path: 'reception',
            element: (
              <RouteSuspense>
                <ReceptionDashboardPage />
              </RouteSuspense>
            ),
          },
          {
            path: 'reception/check-in',
            element: (
              <RouteSuspense>
                <WalkInCheckInPage />
              </RouteSuspense>
            ),
          },
          {
            path: 'reception/queue',
            element: (
              <RouteSuspense>
                <ReceptionQueuePage />
              </RouteSuspense>
            ),
          },
          {
            path: 'department-queues',
            element: (
              <RouteSuspense>
                <DepartmentQueuesPage />
              </RouteSuspense>
            ),
          },
          {
            path: 'department-queues/:departmentId',
            element: (
              <RouteSuspense>
                <DepartmentQueuesPage />
              </RouteSuspense>
            ),
          },
          {
            path: 'journeys',
            element: (
              <RouteSuspense>
                <PatientJourneysPage />
              </RouteSuspense>
            ),
          },
          {
            path: 'journeys/:visitId',
            element: (
              <RouteSuspense>
                <VisitJourneyDetailsPage />
              </RouteSuspense>
            ),
          },
          {
            path: 'orders',
            element: (
              <RouteSuspense>
                <DepartmentOrdersPage />
              </RouteSuspense>
            ),
          },
          {
            path: 'orders/:departmentId',
            element: (
              <RouteSuspense>
                <DepartmentOrdersPage />
              </RouteSuspense>
            ),
          },
          {
            path: 'scheduling',
            element: (
              <RouteSuspense>
                <SchedulingOverviewPage />
              </RouteSuspense>
            ),
          },
          {
            path: 'scheduling/branches/:branchId',
            element: (
              <RouteSuspense>
                <BranchSchedulePage />
              </RouteSuspense>
            ),
          },
          {
            path: 'scheduling/departments/:departmentId',
            element: (
              <RouteSuspense>
                <DepartmentSchedulePage />
              </RouteSuspense>
            ),
          },
          {
            path: 'scheduling/employees/:employeeId',
            element: (
              <RouteSuspense>
                <EmployeeSchedulePage />
              </RouteSuspense>
            ),
          },
          {
            path: 'scheduling/rooms/:roomId',
            element: (
              <RouteSuspense>
                <RoomSchedulePage />
              </RouteSuspense>
            ),
          },
          {
            path: 'scheduling/exceptions',
            element: (
              <RouteSuspense>
                <ScheduleExceptionsPage />
              </RouteSuspense>
            ),
          },
          {
            path: 'appointments',
            element: (
              <RouteSuspense>
                <AppointmentsPage />
              </RouteSuspense>
            ),
          },
          {
            path: 'appointments/new',
            element: (
              <RouteSuspense>
                <CreateAppointmentPage />
              </RouteSuspense>
            ),
          },
          {
            path: 'appointments/:appointmentId',
            element: (
              <RouteSuspense>
                <AppointmentDetailsPage />
              </RouteSuspense>
            ),
          },
          {
            path: 'roadmap',
            element: (
              <RouteSuspense>
                <RoadmapPage />
              </RouteSuspense>
            ),
          },
          {
            path: 'system-status',
            element: (
              <RouteSuspense>
                <SystemStatusPage />
              </RouteSuspense>
            ),
          },
          {
            path: 'organization',
            element: (
              <RouteSuspense>
                <OrganizationPage />
              </RouteSuspense>
            ),
          },
          {
            path: 'organization/branches/:branchId',
            element: (
              <RouteSuspense>
                <BranchDetailsPage />
              </RouteSuspense>
            ),
          },
          {
            path: 'staff/employees',
            element: (
              <RouteSuspense>
                <EmployeesPage />
              </RouteSuspense>
            ),
          },
          {
            path: 'staff/employees/:employeeId',
            element: (
              <RouteSuspense>
                <EmployeeDetailsPage />
              </RouteSuspense>
            ),
          },
          {
            path: 'staff/roles',
            element: (
              <RouteSuspense>
                <RolesPage />
              </RouteSuspense>
            ),
          },
          {
            path: 'staff/roles/:roleId',
            element: (
              <RouteSuspense>
                <RoleDetailsPage />
              </RouteSuspense>
            ),
          },
          {
            path: 'patients',
            element: (
              <RouteSuspense>
                <PatientsPage />
              </RouteSuspense>
            ),
          },
          {
            path: 'patients/register',
            element: (
              <RouteSuspense>
                <WalkInRegistrationPage />
              </RouteSuspense>
            ),
          },
          {
            path: 'patients/requests',
            element: (
              <RouteSuspense>
                <RegistrationRequestsPage />
              </RouteSuspense>
            ),
          },
          {
            path: 'patients/requests/:requestId',
            element: (
              <RouteSuspense>
                <RegistrationRequestDetailsPage />
              </RouteSuspense>
            ),
          },
          {
            path: 'patients/:patientId',
            element: (
              <RouteSuspense>
                <PatientProfilePage />
              </RouteSuspense>
            ),
          },
          {
            path: 'account',
            element: (
              <RouteSuspense>
                <AccountProfilePage />
              </RouteSuspense>
            ),
          },
          {
            path: '*',
            element: <NotFoundPage />,
          },
        ],
      },
    ],
  },
];
