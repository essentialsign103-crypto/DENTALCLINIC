import {
  CalendarDays,
  CalendarPlus,
  ChevronRight,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '@/components/shared/StateFeedback';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/features/authentication/context/authContext';
import {
  useBranchDepartments,
  useBranches,
} from '@/features/organization/hooks/useOrganizationQueries';
import { normalizeServiceError } from '@/services/api/client';
import {
  supabaseOrganizationService,
  type OrganizationService,
} from '@/services/organization/organizationService';
import {
  supabaseReceptionService,
  type ReceptionService,
} from '@/services/reception/receptionService';
import type { AppointmentStatus } from '@/types/reception';
import { AppointmentStatusBadge } from '../components/ReceptionStatusBadges';
import {
  useAppointments,
  useBranchProviders,
} from '../hooks/useReceptionQueries';

interface AppointmentsPageProps {
  receptionService?: ReceptionService;
  organizationService?: OrganizationService;
}

export function AppointmentsPage({
  receptionService = supabaseReceptionService,
  organizationService = supabaseOrganizationService,
}: AppointmentsPageProps) {
  const { hasPermission } = useAuth();
  const canViewAppointments = hasPermission('appointments.view');
  const canCreateAppointments = hasPermission('appointments.create');

  const branchesQuery = useBranches(organizationService, canViewAppointments);
  const activeBranches = useMemo(
    () => (branchesQuery.data ?? []).filter((b) => b.isActive),
    [branchesQuery.data],
  );

  const [selectedBranchId, setSelectedBranchId] = useState('');
  const activeBranchId = selectedBranchId || activeBranches[0]?.id || '';

  const [dateFilter, setDateFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<AppointmentStatus | 'all'>(
    'all',
  );
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [providerFilter, setProviderFilter] = useState('');
  const [searchTerm, setSearchTerm] = useState('');

  const departmentsQuery = useBranchDepartments(
    organizationService,
    activeBranchId,
    canViewAppointments && Boolean(activeBranchId),
  );
  const providersQuery = useBranchProviders(
    activeBranchId || undefined,
    receptionService,
    canViewAppointments && Boolean(activeBranchId),
  );
  const appointmentsQuery = useAppointments(
    {
      branchId: activeBranchId || undefined,
      scheduledDate: dateFilter || undefined,
      status: statusFilter,
      departmentId: departmentFilter || undefined,
      providerEmployeeId: providerFilter || undefined,
    },
    receptionService,
    canViewAppointments && Boolean(activeBranchId),
  );

  const providerNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of providersQuery.data ?? []) {
      map.set(p.employeeId, p.fullName);
    }
    return map;
  }, [providersQuery.data]);

  const filteredList = useMemo(() => {
    const all = appointmentsQuery.data ?? [];
    const term = searchTerm.trim().toLowerCase();
    if (!term) return all;
    return all.filter(
      (apt) =>
        apt.appointmentNumber.toLowerCase().includes(term) ||
        (apt.patientName ?? '').toLowerCase().includes(term) ||
        (apt.patientNumber ?? '').toLowerCase().includes(term) ||
        (apt.patientPhone ?? '').toLowerCase().includes(term) ||
        (apt.registrationNumber ?? '').toLowerCase().includes(term) ||
        apt.reason.toLowerCase().includes(term),
    );
  }, [appointmentsQuery.data, searchTerm]);

  if (!canViewAppointments) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">Appointments</h1>
        <Alert>
          <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
          <AlertTitle>Appointment Schedule Restricted</AlertTitle>
          <AlertDescription>
            PostgreSQL Row Level Security requires{' '}
            <code>appointments.view</code> for an authorized branch.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            Branch Appointments Schedule
          </h1>
          <p className="text-sm text-muted-foreground">
            Filter scheduled bookings by branch, date, status, department, and
            provider.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link to="/reception">Reception Dashboard</Link>
          </Button>
          {canCreateAppointments ? (
            <Button asChild>
              <Link
                to={`/appointments/new${activeBranchId ? `?branchId=${activeBranchId}` : ''}`}
              >
                <CalendarPlus className="mr-1.5 size-4" aria-hidden="true" />
                New Appointment
              </Link>
            </Button>
          ) : null}
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <CalendarDays className="size-4 text-primary" aria-hidden="true" />
            Schedule Filters
          </CardTitle>
          <CardDescription>
            Only branches within your active authorization are visible.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-3 lg:grid-cols-6">
            <div className="relative lg:col-span-2">
              <Search
                className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search APT-..., patient, phone, ID..."
                className="pl-9"
                aria-label="Search appointments"
              />
            </div>

            <select
              value={activeBranchId}
              onChange={(e) => {
                setSelectedBranchId(e.target.value);
                setDepartmentFilter('');
                setProviderFilter('');
              }}
              aria-label="Branch"
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
            >
              {activeBranches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.code})
                </option>
              ))}
            </select>

            <Input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              aria-label="Filter by date"
            />

            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as AppointmentStatus | 'all')
              }
              aria-label="Filter by status"
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
            >
              <option value="all">All Statuses</option>
              <option value="scheduled">Scheduled</option>
              <option value="confirmed">Confirmed</option>
              <option value="rescheduled">Rescheduled</option>
              <option value="checked_in">Checked In</option>
              <option value="completed">Completed</option>
              <option value="no_show">No-Show</option>
              <option value="cancelled">Cancelled</option>
            </select>

            <select
              value={departmentFilter}
              onChange={(e) => setDepartmentFilter(e.target.value)}
              aria-label="Filter by department"
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
            >
              <option value="">All Departments</option>
              {(departmentsQuery.data ?? [])
                .filter((d) => d.isActive)
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <select
              value={providerFilter}
              onChange={(e) => setProviderFilter(e.target.value)}
              aria-label="Filter by provider"
              className="flex h-9 w-full max-w-xs rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
            >
              <option value="">All Providers</option>
              {(providersQuery.data ?? []).map((p) => (
                <option key={p.employeeId} value={p.employeeId}>
                  {p.fullName}
                </option>
              ))}
            </select>

            {dateFilter ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setDateFilter('')}
              >
                Show All Dates
              </Button>
            ) : null}
          </div>

          {appointmentsQuery.isLoading ? (
            <LoadingState label="Loading branch appointments..." />
          ) : appointmentsQuery.isError ? (
            <ErrorState
              title="Unable to load appointments"
              message={normalizeServiceError(appointmentsQuery.error).message}
              onRetry={() => void appointmentsQuery.refetch()}
            />
          ) : filteredList.length === 0 ? (
            <EmptyState
              title="No matching appointments"
              description="Try clearing date/status filters or create a new booking."
            />
          ) : (
            <div className="divide-y divide-border rounded-lg border border-border">
              {filteredList.map((apt) => (
                <div
                  key={apt.id}
                  className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className="font-mono text-xs">
                        {apt.scheduledDate} {apt.scheduledStartTime.slice(0, 5)}
                      </Badge>
                      <span className="font-semibold">
                        {apt.patientName ?? apt.patientId}
                      </span>
                      <Badge variant="secondary" className="font-mono text-xs">
                        {apt.appointmentNumber}
                      </Badge>
                      <AppointmentStatusBadge status={apt.appointmentStatus} />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {apt.patientNumber ?? ''}
                      {apt.registrationNumber
                        ? ` · ${apt.registrationNumber}`
                        : ''}
                      {apt.departmentName ? ` · ${apt.departmentName}` : ''}
                      {apt.providerEmployeeId
                        ? ` · Provider: ${providerNameMap.get(apt.providerEmployeeId) ?? 'Assigned'}`
                        : ''}
                      {` · ${apt.durationMinutes} min · Reason: ${apt.reason}`}
                    </p>
                  </div>

                  <Button asChild size="sm" variant="outline">
                    <Link to={`/appointments/${apt.id}`}>
                      View &amp; Manage
                      <ChevronRight
                        className="ml-1 size-4"
                        aria-hidden="true"
                      />
                    </Link>
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
