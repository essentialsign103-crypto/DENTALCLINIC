import {
  Activity,
  Building2,
  CalendarCheck2,
  CalendarCog,
  CalendarRange,
  ClipboardList,
  GitBranch,
  KeyRound,
  LayoutDashboard,
  ListChecks,
  ListOrdered,
  LogOut,
  Search,
  ShieldCheck,
  Stethoscope,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { NavLink, Outlet } from 'react-router-dom';
import { useRuntimeConfig } from '@/app/providers/RuntimeConfigProvider';
import { ConnectionStatusBadge } from '@/components/shared/ConnectionStatusBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { useAuth } from '@/features/authentication/context/authContext';
import type { NavigationGroup } from '@/types/navigation';
import { cn } from '@/utils/cn';
import { formatEnvironmentLabel } from '@/utils/format';

function getNavIcon(id: string) {
  switch (id) {
    case 'overview':
      return LayoutDashboard;
    case 'organization':
      return Building2;
    case 'employees':
      return Users;
    case 'roles':
      return KeyRound;
    case 'patients':
      return Search;
    case 'patients-register':
      return UserPlus;
    case 'patient-requests':
      return ClipboardList;
    case 'reception-dashboard':
      return Stethoscope;
    case 'appointments':
      return CalendarCheck2;
    case 'reception-checkin':
      return UserCheck;
    case 'reception-queue':
      return ListOrdered;
    case 'department-queues':
      return ListChecks;
    case 'journeys':
      return Activity;
    case 'orders':
      return ClipboardList;
    case 'scheduling':
      return CalendarCog;
    case 'scheduling-exceptions':
      return CalendarRange;
    case 'roadmap':
      return GitBranch;
    case 'system-status':
      return Activity;
    case 'account':
      return UserCheck;
    default:
      return ShieldCheck;
  }
}

export function AppShellLayout() {
  const runtimeConfig = useRuntimeConfig();
  const { profile, session, authorization, hasPermission, signOut } = useAuth();

  const canSeeOrganization =
    hasPermission('organization.view') || hasPermission('branches.view');
  const canSeeEmployees = hasPermission('employees.view');
  const canSeeRoles =
    hasPermission('permissions.view') ||
    hasPermission('roles_permissions.manage');
  const canSeePatients =
    hasPermission('patients.view') || hasPermission('patients.search');
  const canSeeWalkIn = hasPermission('patient_registrations.create');
  const canSeeRequests = hasPermission('patient_registrations.view');
  const canSeeReceptionDashboard = hasPermission('reception.dashboard.view');
  const canSeeAppointments = hasPermission('appointments.view');
  const canSeeCheckIn = hasPermission('visits.check_in');
  const canSeeQueues = hasPermission('queues.view');
  const canSeeAllDeptQueues = hasPermission('queues.view_all_departments');
  const canSeeScheduling = hasPermission('scheduling.view');
  const canSeeJourneys = hasPermission('journeys.view');
  const canSeeOrders = hasPermission('orders.view');

  const operationsNavItems = [
    ...(canSeeReceptionDashboard
      ? [
          {
            id: 'reception-dashboard',
            label: 'Reception Dashboard',
            path: '/reception',
            enabled: true,
          },
        ]
      : []),
    ...(canSeeAppointments
      ? [
          {
            id: 'appointments',
            label: 'Appointments',
            path: '/appointments',
            enabled: true,
          },
        ]
      : []),
    ...(canSeeCheckIn
      ? [
          {
            id: 'reception-checkin',
            label: 'Walk-In Check-In',
            path: '/reception/check-in',
            enabled: true,
          },
        ]
      : []),
    ...(canSeeQueues && canSeeAllDeptQueues
      ? [
          {
            id: 'reception-queue',
            label: 'Branch Queue Board',
            path: '/reception/queue',
            enabled: true,
          },
        ]
      : []),
    ...(canSeeQueues
      ? [
          {
            id: 'department-queues',
            label: 'Department Queues',
            path: '/department-queues',
            enabled: true,
          },
        ]
      : []),
    ...(canSeeJourneys
      ? [
          {
            id: 'journeys',
            label: 'Patient Journeys',
            path: '/journeys',
            enabled: true,
          },
        ]
      : []),
    ...(canSeeOrders
      ? [
          {
            id: 'orders',
            label: 'Department Orders',
            path: '/orders',
            enabled: true,
          },
        ]
      : []),
    ...(canSeeScheduling
      ? [
          {
            id: 'scheduling',
            label: 'Schedules & Availability',
            path: '/scheduling',
            enabled: true,
          },
          {
            id: 'scheduling-exceptions',
            label: 'Holidays & Leave Calendar',
            path: '/scheduling/exceptions',
            enabled: true,
          },
        ]
      : []),
  ];

  const patientNavItems = [
    ...(canSeePatients
      ? [
          {
            id: 'patients',
            label: 'Patient Search',
            path: '/patients',
            enabled: true,
          },
        ]
      : []),
    ...(canSeeWalkIn
      ? [
          {
            id: 'patients-register',
            label: 'Walk-In Registration',
            path: '/patients/register',
            enabled: true,
          },
        ]
      : []),
    ...(canSeeRequests
      ? [
          {
            id: 'patient-requests',
            label: 'Registration Requests',
            path: '/patients/requests',
            enabled: true,
          },
        ]
      : []),
  ];

  const navGroups: NavigationGroup[] = [
    ...(operationsNavItems.length > 0
      ? [
          {
            id: 'clinic-operations',
            label: 'Phase 3 — Clinic Operations',
            items: operationsNavItems,
          },
        ]
      : []),
    ...(patientNavItems.length > 0
      ? [
          {
            id: 'patient-management',
            label: 'Phase 2 — Patient Management',
            items: patientNavItems,
          },
        ]
      : []),
    {
      id: 'foundation',
      label: 'Phase 1 — Foundation',
      items: [
        {
          id: 'overview',
          label: 'Platform Overview',
          path: '/',
          enabled: true,
        },
        ...(canSeeOrganization
          ? [
              {
                id: 'organization',
                label: 'Organization & Branches',
                path: '/organization',
                enabled: true,
              },
            ]
          : []),
        ...(canSeeEmployees
          ? [
              {
                id: 'employees',
                label: 'Staff Directory',
                path: '/staff/employees',
                enabled: true,
              },
            ]
          : []),
        ...(canSeeRoles
          ? [
              {
                id: 'roles',
                label: 'Roles & Permissions',
                path: '/staff/roles',
                enabled: true,
              },
            ]
          : []),
        {
          id: 'roadmap',
          label: 'Development Roadmap',
          path: '/roadmap',
          enabled: true,
        },
        {
          id: 'system-status',
          label: 'Runtime Diagnostics',
          path: '/system-status',
          enabled: true,
        },
        {
          id: 'account',
          label: 'Account & Security',
          path: '/account',
          enabled: true,
        },
      ],
    },
  ];

  const primaryRoleLabel = authorization?.roles[0]?.roleName ?? null;

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="sticky top-0 z-20 border-b border-border bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex size-9 items-center justify-center rounded-lg bg-primary text-sm font-semibold text-primary-foreground shadow-xs">
              DSD
            </div>
            <div>
              <p className="text-sm font-semibold leading-tight text-foreground">
                {runtimeConfig.appName}
              </p>
              <p className="text-xs text-muted-foreground">
                Multi-Branch Digital Clinic Operations Platform
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="px-2.5 py-1">
              Phase 3 — Step 9: Digital Patient Journey
            </Badge>
            <Badge variant="secondary" className="px-2.5 py-1">
              {formatEnvironmentLabel(runtimeConfig.appEnv)}
            </Badge>
            <ConnectionStatusBadge />
            <Button
              variant="outline"
              size="sm"
              onClick={() => void signOut()}
              aria-label="Sign out"
            >
              <LogOut className="size-3.5" aria-hidden="true" />
              <span>Sign Out</span>
            </Button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 lg:flex-row">
        <aside
          aria-label="Primary navigation"
          className="w-full shrink-0 lg:w-64"
        >
          <div className="rounded-xl border border-border bg-card p-3">
            <div className="mb-3 space-y-1 rounded-lg border border-border bg-muted/30 p-2.5">
              <p className="truncate text-xs font-semibold text-foreground">
                {profile?.fullName ?? 'Authenticated Staff'}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {profile?.email ?? session?.email}
              </p>
              {primaryRoleLabel ? (
                <Badge variant="secondary" className="mt-1 text-[11px]">
                  {primaryRoleLabel}
                </Badge>
              ) : null}
            </div>

            {navGroups.map((group) => (
              <div key={group.id} className="space-y-2">
                <p className="px-2.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  {group.label}
                </p>
                <nav className="flex flex-row gap-1 overflow-x-auto lg:flex-col">
                  {group.items.map((item) => {
                    const Icon = getNavIcon(item.id);
                    return (
                      <NavLink
                        key={item.id}
                        to={item.path}
                        end={item.path === '/'}
                        className={({ isActive }) =>
                          cn(
                            'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium whitespace-nowrap transition-colors',
                            isActive
                              ? 'bg-primary text-primary-foreground'
                              : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                          )
                        }
                      >
                        <Icon className="size-4 shrink-0" aria-hidden="true" />
                        <span>{item.label}</span>
                      </NavLink>
                    );
                  })}
                </nav>
              </div>
            ))}

            <Separator className="my-3" />

            <div className="rounded-lg bg-muted/50 p-2.5 text-xs text-muted-foreground">
              <p className="font-medium text-foreground">Scope Guardrail</p>
              <p className="mt-1 leading-relaxed">
                Phase 3 Step 9 (Digital Patient Journey, Configurable Workflows &amp;
                Department Orders) active. Step 10 / Phase 4 requires explicit
                approval.
              </p>
            </div>
          </div>
        </aside>

        <main className="min-w-0 flex-1">
          <Outlet />
        </main>
      </div>

      <footer className="border-t border-border bg-card/60">
        <div className="mx-auto flex max-w-7xl flex-col gap-1 px-4 py-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <span>
            {runtimeConfig.appName} — Portable PostgreSQL + React Foundation
          </span>
          <span>
            Development &amp; staging policy: Fictional test records only.
          </span>
        </div>
      </footer>
    </div>
  );
}
