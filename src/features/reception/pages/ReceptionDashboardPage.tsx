import {
  AlertCircle,
  CalendarCheck2,
  CalendarPlus,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Loader2,
  Search,
  ShieldAlert,
  UserCheck,
  UserPlus,
  XCircle,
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
import { useBranches } from '@/features/organization/hooks/useOrganizationQueries';
import { useSearchPatientCandidates } from '@/features/patients/hooks/usePatientQueries';
import { normalizeServiceError } from '@/services/api/client';
import {
  supabaseOrganizationService,
  type OrganizationService,
} from '@/services/organization/organizationService';
import {
  supabasePatientService,
  type PatientService,
} from '@/services/patients/patientService';
import {
  supabaseReceptionService,
  type ReceptionService,
} from '@/services/reception/receptionService';
import type { PatientCandidateMatch } from '@/types/patient';
import { getTodayInTimezone } from '@/utils/format';
import { generateIdempotencyKey } from '@/utils/idempotency';
import {
  AppointmentStatusBadge,
  VisitStatusBadge,
} from '../components/ReceptionStatusBadges';
import {
  useAppointments,
  useBranchProviders,
  useBranchVisits,
  useCheckInPatient,
  useReceptionBranchSummary,
  useReceptionRealtimeSync,
  useUpdateAppointmentStatus,
  useUpdateVisitReceptionStatus,
} from '../hooks/useReceptionQueries';

interface ReceptionDashboardPageProps {
  receptionService?: ReceptionService;
  patientService?: PatientService;
  organizationService?: OrganizationService;
}

export function ReceptionDashboardPage({
  receptionService = supabaseReceptionService,
  patientService = supabasePatientService,
  organizationService = supabaseOrganizationService,
}: ReceptionDashboardPageProps) {
  const { hasPermission } = useAuth();
  const canViewDashboard = hasPermission('reception.dashboard.view');
  const canViewAppointments = hasPermission('appointments.view');
  const canCreateAppointments = hasPermission('appointments.create');
  const canUpdateAppointments = hasPermission('appointments.update');
  const canCheckIn = hasPermission('visits.check_in');
  const canViewVisits = hasPermission('visits.view');
  const canSearchPatients = hasPermission('patients.search');
  const canViewRequests = hasPermission('patient_registrations.view');

  const [selectedBranchId, setSelectedBranchId] = useState<string>('');
  const [selectedDateOverride, setSelectedDateOverride] = useState<string>('');
  const [searchInput, setSearchInput] = useState('');
  const [patientMatches, setPatientMatches] = useState<
    PatientCandidateMatch[] | null
  >(null);
  const [actionFeedback, setActionFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [confirmCancelVisitId, setConfirmCancelVisitId] = useState<
    string | null
  >(null);
  const [cancelVisitReason, setCancelVisitReason] = useState('');

  const branchesQuery = useBranches(
    organizationService,
    canViewDashboard || canViewAppointments || canViewVisits,
  );
  const activeBranches = useMemo(
    () => (branchesQuery.data ?? []).filter((b) => b.isActive),
    [branchesQuery.data],
  );
  const activeBranch =
    activeBranches.find((b) => b.id === selectedBranchId) ?? activeBranches[0];
  const activeBranchId = activeBranch?.id ?? '';

  const summaryQuery = useReceptionBranchSummary(
    activeBranchId || undefined,
    selectedDateOverride || undefined,
    receptionService,
    canViewDashboard && Boolean(activeBranchId),
  );
  const targetDate =
    selectedDateOverride ||
    summaryQuery.data?.targetDate ||
    getTodayInTimezone(activeBranch?.timezone);

  useReceptionRealtimeSync(
    activeBranchId || undefined,
    Boolean(
      activeBranchId &&
        canViewDashboard &&
        receptionService === supabaseReceptionService,
    ),
  );

  const providersQuery = useBranchProviders(
    activeBranchId || undefined,
    receptionService,
    canViewAppointments && Boolean(activeBranchId),
  );
  const appointmentsQuery = useAppointments(
    {
      branchId: activeBranchId || undefined,
      scheduledDate: targetDate,
    },
    receptionService,
    canViewAppointments && Boolean(activeBranchId),
  );
  const visitsQuery = useBranchVisits(
    {
      branchId: activeBranchId || undefined,
      visitDate: targetDate,
    },
    receptionService,
    canViewVisits && Boolean(activeBranchId),
  );

  const patientSearchMutation = useSearchPatientCandidates(patientService);
  const updateAptStatusMutation = useUpdateAppointmentStatus(receptionService);
  const checkInMutation = useCheckInPatient(receptionService);
  const updateVisitStatusMutation =
    useUpdateVisitReceptionStatus(receptionService);

  const providerNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of providersQuery.data ?? []) {
      map.set(p.employeeId, p.fullName);
    }
    return map;
  }, [providersQuery.data]);

  const filteredAppointments = useMemo(() => {
    const list = appointmentsQuery.data ?? [];
    const term = searchInput.trim().toLowerCase();
    if (!term) return list;
    return list.filter(
      (a) =>
        a.appointmentNumber.toLowerCase().includes(term) ||
        (a.patientName ?? '').toLowerCase().includes(term) ||
        (a.patientNumber ?? '').toLowerCase().includes(term) ||
        (a.patientPhone ?? '').toLowerCase().includes(term) ||
        (a.registrationNumber ?? '').toLowerCase().includes(term) ||
        a.reason.toLowerCase().includes(term),
    );
  }, [appointmentsQuery.data, searchInput]);

  const filteredVisits = useMemo(() => {
    const list = visitsQuery.data ?? [];
    const term = searchInput.trim().toLowerCase();
    if (!term) return list;
    return list.filter(
      (v) =>
        v.visitNumber.toLowerCase().includes(term) ||
        (v.patientName ?? '').toLowerCase().includes(term) ||
        (v.patientNumber ?? '').toLowerCase().includes(term) ||
        (v.registrationNumber ?? '').toLowerCase().includes(term),
    );
  }, [visitsQuery.data, searchInput]);

  if (!canViewDashboard && !canViewAppointments && !canCheckIn) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">
          Reception Dashboard
        </h1>
        <Alert>
          <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
          <AlertTitle>Reception Access Restricted</AlertTitle>
          <AlertDescription>
            Requires an active branch role with{' '}
            <code>reception.dashboard.view</code> or{' '}
            <code>appointments.view</code>.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  const handleGlobalSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionFeedback(null);
    const trimmed = searchInput.trim();
    if (!trimmed) {
      setPatientMatches(null);
      return;
    }
    if (!canSearchPatients || !activeBranchId) return;

    try {
      const results = await patientSearchMutation.mutateAsync({
        branchId: activeBranchId,
        searchTerm: trimmed,
      });
      setPatientMatches(results);
    } catch (error) {
      setActionFeedback({
        type: 'error',
        message: normalizeServiceError(error).message,
      });
    }
  };

  const handleQuickCheckInAppointment = async (appointment: {
    id: string;
    patientId: string;
    branchId: string;
    branchRegistrationId: string;
    departmentId: string;
    reason: string;
  }) => {
    setActionFeedback(null);
    try {
      const result = await checkInMutation.mutateAsync({
        branchId: appointment.branchId,
        patientId: appointment.patientId,
        branchRegistrationId: appointment.branchRegistrationId,
        appointmentId: appointment.id,
        departmentId: appointment.departmentId,
        chiefReason: appointment.reason,
        initialVisitStatus: 'checked_in',
        visitType: 'scheduled',
        idempotencyKey: generateIdempotencyKey('chk'),
      });
      setActionFeedback({
        type: 'success',
        message: result.queueNumber
          ? `Checked in successfully. Visit ID: ${result.visitNumber} · Queue: ${result.queueNumber}`
          : `Checked in successfully. Visit ID: ${result.visitNumber}`,
      });
    } catch (error) {
      setActionFeedback({
        type: 'error',
        message: normalizeServiceError(error).message,
      });
    }
  };

  const handleQuickAppointmentStatus = async (
    appointmentId: string,
    newStatus: 'confirmed' | 'no_show',
  ) => {
    setActionFeedback(null);
    try {
      const updated = await updateAptStatusMutation.mutateAsync({
        appointmentId,
        newStatus,
      });
      setActionFeedback({
        type: 'success',
        message: `Appointment ${updated.appointmentNumber} marked as ${newStatus.replace('_', '-')}.`,
      });
    } catch (error) {
      setActionFeedback({
        type: 'error',
        message: normalizeServiceError(error).message,
      });
    }
  };

  const handleVisitStatusChange = async (
    visitId: string,
    newStatus: 'checked_in' | 'awaiting_next_step' | 'closed' | 'cancelled',
    reason?: string,
  ) => {
    setActionFeedback(null);
    try {
      const updated = await updateVisitStatusMutation.mutateAsync({
        visitId,
        newStatus,
        reason,
      });
      setConfirmCancelVisitId(null);
      setCancelVisitReason('');
      setActionFeedback({
        type: 'success',
        message: `Visit ${updated.visitNumber} updated to ${updated.visitStatus.replace(/_/g, ' ')}.`,
      });
    } catch (error) {
      setActionFeedback({
        type: 'error',
        message: normalizeServiceError(error).message,
      });
    }
  };

  const summary = summaryQuery.data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            Reception &amp; Arrival Operations
          </h1>
          <p className="text-sm text-muted-foreground">
            Manage daily branch appointments, verify arrivals, and execute
            transactional patient check-in.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {canViewRequests ? (
            <Button asChild variant="outline">
              <Link to="/patients/requests">
                Registration Queue
                {summary?.pendingOnlineRequestsCount ? (
                  <Badge variant="secondary" className="ml-2">
                    {summary.pendingOnlineRequestsCount}
                  </Badge>
                ) : null}
              </Link>
            </Button>
          ) : null}
          {canCreateAppointments ? (
            <Button asChild variant="outline">
              <Link
                to={`/appointments/new${activeBranchId ? `?branchId=${activeBranchId}` : ''}`}
              >
                <CalendarPlus className="mr-1.5 size-4" aria-hidden="true" />
                Book Appointment
              </Link>
            </Button>
          ) : null}
          {canCheckIn ? (
            <Button asChild>
              <Link
                to={`/reception/check-in${activeBranchId ? `?branchId=${activeBranchId}` : ''}`}
              >
                <UserCheck className="mr-1.5 size-4" aria-hidden="true" />
                Walk-In Check-In
              </Link>
            </Button>
          ) : null}
          {hasPermission('queues.view') ? (
            <Button asChild variant="outline">
              <Link to="/reception/queue">Queue Board</Link>
            </Button>
          ) : null}
        </div>
      </div>

      {/* Branch & Date Scope Controls */}
      <Card>
        <CardContent className="grid gap-3 pt-5 md:grid-cols-4 md:items-end">
          <div className="space-y-1">
            <label
              htmlFor="reception-branch-select"
              className="text-xs font-medium text-muted-foreground"
            >
              Active Branch Scope
            </label>
            <select
              id="reception-branch-select"
              value={activeBranchId}
              onChange={(e) => {
                setSelectedBranchId(e.target.value);
                setPatientMatches(null);
              }}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
            >
              {activeBranches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.code})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="reception-date-input"
              className="text-xs font-medium text-muted-foreground"
            >
              Operational Date ({summary?.branchTimezone ?? 'Branch Timezone'})
            </label>
            <Input
              id="reception-date-input"
              type="date"
              value={targetDate}
              onChange={(e) => setSelectedDateOverride(e.target.value)}
            />
          </div>

          <form
            onSubmit={(e) => void handleGlobalSearch(e)}
            className="flex gap-2 md:col-span-2"
          >
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search name, phone, DSD-P-..., 0000125-AA, or APT-..."
                className="pl-9"
                aria-label="Reception quick search"
              />
            </div>
            <Button type="submit" disabled={patientSearchMutation.isPending}>
              {patientSearchMutation.isPending ? (
                <Loader2
                  className="mr-1.5 size-4 animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <Search className="mr-1.5 size-4" aria-hidden="true" />
              )}
              Find
            </Button>
          </form>
        </CardContent>
      </Card>

      {actionFeedback ? (
        <Alert
          variant={
            actionFeedback.type === 'error' ? 'destructive' : 'default'
          }
        >
          {actionFeedback.type === 'error' ? (
            <AlertCircle className="size-4" aria-hidden="true" />
          ) : (
            <CheckCircle2
              className="size-4 text-emerald-700"
              aria-hidden="true"
            />
          )}
          <AlertTitle>
            {actionFeedback.type === 'error'
              ? 'Operation Could Not Complete'
              : 'Reception Update Confirmed'}
          </AlertTitle>
          <AlertDescription>{actionFeedback.message}</AlertDescription>
        </Alert>
      ) : null}

      {/* Daily Branch Summary Cards */}
      {canViewDashboard ? (
        summaryQuery.isLoading ? (
          <LoadingState label="Loading branch operational overview..." />
        ) : summaryQuery.isError ? (
          <ErrorState
            title="Unable to load reception overview"
            message={normalizeServiceError(summaryQuery.error).message}
            onRetry={() => void summaryQuery.refetch()}
          />
        ) : summary ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Expected Arrivals</CardDescription>
                <CardTitle
                  className="text-2xl"
                  data-testid="metric-expected-appointments"
                >
                  {summary.expectedAppointmentsCount}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                {summary.confirmedAppointmentsCount} confirmed ·{' '}
                {summary.branchCode}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Checked In / Active Visits</CardDescription>
                <CardTitle
                  className="text-2xl"
                  data-testid="metric-checked-in-visits"
                >
                  {summary.checkedInVisitsCount}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                {summary.awaitingNextStepCount} awaiting next step ·{' '}
                {summary.walkInVisitsCount} walk-ins
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Pending Online Requests</CardDescription>
                <CardTitle
                  className="text-2xl"
                  data-testid="metric-pending-requests"
                >
                  {summary.pendingOnlineRequestsCount}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                <Link
                  to="/patients/requests"
                  className="text-primary hover:underline"
                >
                  Review verification queue &rarr;
                </Link>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Cancelled &amp; No-Show</CardDescription>
                <CardTitle
                  className="text-2xl"
                  data-testid="metric-cancelled-noshow"
                >
                  {summary.cancelledAppointmentsCount +
                    summary.noShowAppointmentsCount}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                {summary.cancelledAppointmentsCount} cancelled ·{' '}
                {summary.noShowAppointmentsCount} no-show
              </CardContent>
            </Card>
          </div>
        ) : null
      ) : null}

      {/* Global Patient Search Matches from Reception Quick Search */}
      {patientMatches !== null ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Patient Search Matches ({patientMatches.length})
            </CardTitle>
            <CardDescription>
              Direct arrival and scheduling shortcuts without creating duplicate
              identities.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {patientMatches.length === 0 ? (
              <EmptyState
                title="No existing patients matched"
                description="Use Walk-In Registration to create a new permanent patient ID before check-in."
                action={
                  <Button asChild size="sm">
                    <Link to="/patients/register">
                      <UserPlus className="mr-1.5 size-4" aria-hidden="true" />
                      Register Walk-In Patient
                    </Link>
                  </Button>
                }
              />
            ) : (
              <div className="divide-y divide-border rounded-lg border border-border">
                {patientMatches.map((pat) => (
                  <div
                    key={pat.id}
                    className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">{pat.fullName}</span>
                        <Badge variant="outline" className="font-mono text-xs">
                          {pat.patientNumber}
                        </Badge>
                        {pat.selectedBranchRegistrationNumber ? (
                          <Badge variant="secondary" className="font-mono text-xs">
                            {pat.selectedBranchRegistrationNumber}
                          </Badge>
                        ) : (
                          <Badge variant="outline">Not Registered Here</Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Phone: {pat.phone} · Branches:{' '}
                        {pat.registeredBranchCodes.join(', ') || 'None'}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {!pat.hasSelectedBranchRegistration ? (
                        <Button asChild size="sm" variant="outline">
                          <Link to={`/patients/register?patientId=${pat.id}`}>
                            Link to Branch First
                          </Link>
                        </Button>
                      ) : (
                        <>
                          {canCreateAppointments ? (
                            <Button asChild size="sm" variant="outline">
                              <Link
                                to={`/appointments/new?patientId=${pat.id}&branchId=${activeBranchId}`}
                              >
                                Book Appointment
                              </Link>
                            </Button>
                          ) : null}
                          {canCheckIn ? (
                            <Button asChild size="sm">
                              <Link
                                to={`/reception/check-in?patientId=${pat.id}&branchId=${activeBranchId}`}
                              >
                                Check In Walk-In
                              </Link>
                            </Button>
                          ) : null}
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Scheduled Arrivals Today */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <CalendarCheck2
                  className="size-4 text-primary"
                  aria-hidden="true"
                />
                Appointments ({targetDate})
              </CardTitle>
              <CardDescription>
                Appointments do not create a visit until arrival is checked in.
              </CardDescription>
            </div>
            <Button asChild size="sm" variant="ghost">
              <Link to="/appointments">All Schedule</Link>
            </Button>
          </CardHeader>
          <CardContent>
            {appointmentsQuery.isLoading ? (
              <LoadingState label="Loading branch schedule..." />
            ) : appointmentsQuery.isError ? (
              <ErrorState
                title="Unable to load schedule"
                message={normalizeServiceError(appointmentsQuery.error).message}
                onRetry={() => void appointmentsQuery.refetch()}
              />
            ) : filteredAppointments.length === 0 ? (
              <EmptyState
                title="No appointments for this date"
                description="Book a new appointment or check other dates in Appointments."
              />
            ) : (
              <div className="divide-y divide-border rounded-lg border border-border">
                {filteredAppointments.map((apt) => {
                  const canCheckInApt =
                    canCheckIn &&
                    ['scheduled', 'confirmed', 'rescheduled'].includes(
                      apt.appointmentStatus,
                    );
                  return (
                    <div key={apt.id} className="space-y-2 p-3.5 text-sm">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold">
                              {apt.scheduledStartTime.slice(0, 5)}
                            </span>
                            <span className="font-semibold">
                              {apt.patientName ?? apt.patientId}
                            </span>
                            <AppointmentStatusBadge
                              status={apt.appointmentStatus}
                            />
                          </div>
                          <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                            <span className="font-mono">
                              {apt.appointmentNumber}
                            </span>
                            {apt.patientNumber ? (
                              <span className="font-mono">
                                {apt.patientNumber}
                              </span>
                            ) : null}
                            {apt.registrationNumber ? (
                              <span className="font-mono">
                                {apt.registrationNumber}
                              </span>
                            ) : null}
                            {apt.departmentName ? (
                              <span>· {apt.departmentName}</span>
                            ) : null}
                            {apt.providerEmployeeId ? (
                              <span>
                                ·{' '}
                                {providerNameById.get(apt.providerEmployeeId) ??
                                  'Assigned Provider'}
                              </span>
                            ) : null}
                          </div>
                          <p className="text-xs text-muted-foreground">
                            Reason: {apt.reason}
                          </p>
                        </div>

                        <Button asChild size="sm" variant="ghost">
                          <Link to={`/appointments/${apt.id}`}>
                            Open
                            <ChevronRight
                              className="ml-1 size-4"
                              aria-hidden="true"
                            />
                          </Link>
                        </Button>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {canUpdateAppointments &&
                        ['scheduled', 'rescheduled'].includes(
                          apt.appointmentStatus,
                        ) ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              void handleQuickAppointmentStatus(
                                apt.id,
                                'confirmed',
                              )
                            }
                            disabled={updateAptStatusMutation.isPending}
                          >
                            Confirm
                          </Button>
                        ) : null}

                        {canCheckInApt ? (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() =>
                              void handleQuickCheckInAppointment(apt)
                            }
                            disabled={checkInMutation.isPending}
                          >
                            Check In Arrival
                          </Button>
                        ) : null}

                        {canUpdateAppointments &&
                        ['scheduled', 'confirmed', 'rescheduled'].includes(
                          apt.appointmentStatus,
                        ) ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              void handleQuickAppointmentStatus(
                                apt.id,
                                'no_show',
                              )
                            }
                            disabled={updateAptStatusMutation.isPending}
                          >
                            No-Show
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Active Visits & Recent Check-Ins */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Clock3 className="size-4 text-primary" aria-hidden="true" />
              Checked-In Visits ({targetDate})
            </CardTitle>
            <CardDescription>
              Actual attendance records created via reception check-in.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {visitsQuery.isLoading ? (
              <LoadingState label="Loading branch visits..." />
            ) : visitsQuery.isError ? (
              <ErrorState
                title="Unable to load branch visits"
                message={normalizeServiceError(visitsQuery.error).message}
                onRetry={() => void visitsQuery.refetch()}
              />
            ) : filteredVisits.length === 0 ? (
              <EmptyState
                title="No visits checked in for this date"
                description="Check in an expected appointment or process a walk-in patient arrival."
              />
            ) : (
              <div className="divide-y divide-border rounded-lg border border-border">
                {filteredVisits.map((visit) => (
                  <div key={visit.id} className="space-y-2 p-3.5 text-sm">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold">
                            {visit.visitNumber}
                          </span>
                          <VisitStatusBadge status={visit.visitStatus} />
                          <Badge variant="outline">{visit.visitSource}</Badge>
                        </div>
                        <p className="font-medium text-foreground">
                          {visit.patientName ?? visit.patientId}{' '}
                          {visit.patientNumber ? (
                            <span className="font-mono text-xs text-muted-foreground">
                              ({visit.patientNumber})
                            </span>
                          ) : null}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {visit.departmentName
                            ? `Dept: ${visit.departmentName} · `
                            : ''}
                          {visit.checkedInAt
                            ? `Checked in ${new Date(visit.checkedInAt).toLocaleTimeString()}`
                            : `Registered ${new Date(visit.registeredAt).toLocaleTimeString()}`}
                          {visit.chiefReason ? ` · ${visit.chiefReason}` : ''}
                        </p>
                      </div>

                      <Button asChild size="sm" variant="ghost">
                        <Link to={`/patients/${visit.patientId}`}>Profile</Link>
                      </Button>
                    </div>

                    {canCheckIn &&
                    ['registered', 'checked_in', 'awaiting_next_step'].includes(
                      visit.visitStatus,
                    ) ? (
                      <div className="flex flex-wrap gap-2">
                        {visit.visitStatus === 'checked_in' ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              void handleVisitStatusChange(
                                visit.id,
                                'awaiting_next_step',
                              )
                            }
                            disabled={updateVisitStatusMutation.isPending}
                          >
                            Mark Awaiting Next Step
                          </Button>
                        ) : null}
                        {visit.visitStatus === 'registered' ? (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() =>
                              void handleVisitStatusChange(
                                visit.id,
                                'checked_in',
                              )
                            }
                            disabled={updateVisitStatusMutation.isPending}
                          >
                            Confirm Arrival Check-In
                          </Button>
                        ) : null}
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            void handleVisitStatusChange(visit.id, 'closed')
                          }
                          disabled={updateVisitStatusMutation.isPending}
                        >
                          Close Visit
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setConfirmCancelVisitId((prev) =>
                              prev === visit.id ? null : visit.id,
                            )
                          }
                        >
                          <XCircle
                            className="mr-1 size-3.5"
                            aria-hidden="true"
                          />
                          Cancel
                        </Button>
                      </div>
                    ) : null}

                    {confirmCancelVisitId === visit.id ? (
                      <div className="flex flex-wrap gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-2.5">
                        <Input
                          value={cancelVisitReason}
                          onChange={(e) => setCancelVisitReason(e.target.value)}
                          placeholder="Required cancellation reason..."
                          className="h-8 flex-1 text-xs"
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          disabled={
                            cancelVisitReason.trim().length < 3 ||
                            updateVisitStatusMutation.isPending
                          }
                          onClick={() =>
                            void handleVisitStatusChange(
                              visit.id,
                              'cancelled',
                              cancelVisitReason,
                            )
                          }
                        >
                          Confirm Cancel
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
