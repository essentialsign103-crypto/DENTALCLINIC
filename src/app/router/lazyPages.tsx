import { lazy, Suspense, type ReactNode } from 'react';
import { LoadingState } from '@/components/shared/StateFeedback';

export const AccountProfilePage = lazy(() =>
  import('@/features/authentication/pages/AccountProfilePage').then((m) => ({
    default: m.AccountProfilePage,
  })),
);
export const RoadmapPage = lazy(() =>
  import('@/features/foundation/pages/RoadmapPage').then((m) => ({
    default: m.RoadmapPage,
  })),
);
export const SystemStatusPage = lazy(() =>
  import('@/features/foundation/pages/SystemStatusPage').then((m) => ({
    default: m.SystemStatusPage,
  })),
);
export const OrganizationPage = lazy(() =>
  import('@/features/organization/pages/OrganizationPage').then((m) => ({
    default: m.OrganizationPage,
  })),
);
export const BranchDetailsPage = lazy(() =>
  import('@/features/organization/pages/BranchDetailsPage').then((m) => ({
    default: m.BranchDetailsPage,
  })),
);
export const EmployeesPage = lazy(() =>
  import('@/features/staff/pages/EmployeesPage').then((m) => ({
    default: m.EmployeesPage,
  })),
);
export const EmployeeDetailsPage = lazy(() =>
  import('@/features/staff/pages/EmployeeDetailsPage').then((m) => ({
    default: m.EmployeeDetailsPage,
  })),
);
export const RolesPage = lazy(() =>
  import('@/features/staff/pages/RolesPage').then((m) => ({
    default: m.RolesPage,
  })),
);
export const RoleDetailsPage = lazy(() =>
  import('@/features/staff/pages/RoleDetailsPage').then((m) => ({
    default: m.RoleDetailsPage,
  })),
);
export const PatientsPage = lazy(() =>
  import('@/features/patients/pages/PatientsPage').then((m) => ({
    default: m.PatientsPage,
  })),
);
export const WalkInRegistrationPage = lazy(() =>
  import('@/features/patients/pages/WalkInRegistrationPage').then((m) => ({
    default: m.WalkInRegistrationPage,
  })),
);
export const RegistrationRequestsPage = lazy(() =>
  import('@/features/patients/pages/RegistrationRequestsPage').then((m) => ({
    default: m.RegistrationRequestsPage,
  })),
);
export const RegistrationRequestDetailsPage = lazy(() =>
  import('@/features/patients/pages/RegistrationRequestDetailsPage').then(
    (m) => ({
      default: m.RegistrationRequestDetailsPage,
    }),
  ),
);
export const PatientProfilePage = lazy(() =>
  import('@/features/patients/pages/PatientProfilePage').then((m) => ({
    default: m.PatientProfilePage,
  })),
);
export const ReceptionDashboardPage = lazy(() =>
  import('@/features/reception/pages/ReceptionDashboardPage').then((m) => ({
    default: m.ReceptionDashboardPage,
  })),
);
export const AppointmentsPage = lazy(() =>
  import('@/features/reception/pages/AppointmentsPage').then((m) => ({
    default: m.AppointmentsPage,
  })),
);
export const CreateAppointmentPage = lazy(() =>
  import('@/features/reception/pages/CreateAppointmentPage').then((m) => ({
    default: m.CreateAppointmentPage,
  })),
);
export const AppointmentDetailsPage = lazy(() =>
  import('@/features/reception/pages/AppointmentDetailsPage').then((m) => ({
    default: m.AppointmentDetailsPage,
  })),
);
export const WalkInCheckInPage = lazy(() =>
  import('@/features/reception/pages/WalkInCheckInPage').then((m) => ({
    default: m.WalkInCheckInPage,
  })),
);
export const ReceptionQueuePage = lazy(() =>
  import('@/features/queues/pages/ReceptionQueuePage').then((m) => ({
    default: m.ReceptionQueuePage,
  })),
);
export const DepartmentQueuesPage = lazy(() =>
  import('@/features/queues/pages/DepartmentQueuesPage').then((m) => ({
    default: m.DepartmentQueuesPage,
  })),
);
export const WaitingRoomDisplayPage = lazy(() =>
  import('@/features/queues/pages/WaitingRoomDisplayPage').then((m) => ({
    default: m.WaitingRoomDisplayPage,
  })),
);
export const SchedulingOverviewPage = lazy(() =>
  import('@/features/scheduling/pages/SchedulingOverviewPage').then((m) => ({
    default: m.SchedulingOverviewPage,
  })),
);
export const BranchSchedulePage = lazy(() =>
  import('@/features/scheduling/pages/BranchSchedulePage').then((m) => ({
    default: m.BranchSchedulePage,
  })),
);
export const DepartmentSchedulePage = lazy(() =>
  import('@/features/scheduling/pages/DepartmentSchedulePage').then((m) => ({
    default: m.DepartmentSchedulePage,
  })),
);
export const EmployeeSchedulePage = lazy(() =>
  import('@/features/scheduling/pages/EmployeeSchedulePage').then((m) => ({
    default: m.EmployeeSchedulePage,
  })),
);
export const RoomSchedulePage = lazy(() =>
  import('@/features/scheduling/pages/RoomSchedulePage').then((m) => ({
    default: m.RoomSchedulePage,
  })),
);
export const ScheduleExceptionsPage = lazy(() =>
  import('@/features/scheduling/pages/ScheduleExceptionsPage').then((m) => ({
    default: m.ScheduleExceptionsPage,
  })),
);
export const PatientJourneysPage = lazy(() =>
  import('@/features/journey/pages/PatientJourneysPage').then((m) => ({
    default: m.PatientJourneysPage,
  })),
);
export const VisitJourneyDetailsPage = lazy(() =>
  import('@/features/journey/pages/VisitJourneyDetailsPage').then((m) => ({
    default: m.VisitJourneyDetailsPage,
  })),
);
export const DepartmentOrdersPage = lazy(() =>
  import('@/features/journey/pages/DepartmentOrdersPage').then((m) => ({
    default: m.DepartmentOrdersPage,
  })),
);

export function RouteSuspense({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<LoadingState label="Loading clinic module..." />}>
      {children}
    </Suspense>
  );
}
