import {
  Building2,
  CalendarCog,
  CalendarRange,
  CheckCircle2,
  DoorOpen,
  Search,
  ShieldAlert,
  Users,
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
import { Label } from '@/components/ui/label';
import { useAuth } from '@/features/authentication/context/authContext';
import {
  useBranchDepartments,
  useBranchRooms,
  useBranches,
} from '@/features/organization/hooks/useOrganizationQueries';
import { normalizeServiceError } from '@/services/api/client';
import {
  supabaseOrganizationService,
  type OrganizationService,
} from '@/services/organization/organizationService';
import {
  supabaseSchedulingService,
  type SchedulingService,
} from '@/services/scheduling/schedulingService';
import { getTodayInTimezone } from '@/utils/format';
import {
  useAvailableAppointmentSlots,
  useBranchWorkingHours,
  useSchedulableClinicians,
  useScheduleExceptions,
  useSchedulingConfigurationStatus,
  useSchedulingRealtimeSync,
} from '../hooks/useSchedulingQueries';
import {
  formatShortTime,
  ROOM_RESERVATION_MODE_LABELS,
} from '../utils/schedulingConstants';

interface SchedulingOverviewPageProps {
  schedulingService?: SchedulingService;
  organizationService?: OrganizationService;
}

export function SchedulingOverviewPage({
  schedulingService = supabaseSchedulingService,
  organizationService = supabaseOrganizationService,
}: SchedulingOverviewPageProps) {
  const { hasPermission } = useAuth();
  const canViewScheduling = hasPermission('scheduling.view');

  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [selectedDeptId, setSelectedDeptId] = useState('');
  const [selectedClinicianId, setSelectedClinicianId] = useState('');
  const [selectedDateOverride, setSelectedDateOverride] = useState('');

  const branchesQuery = useBranches(organizationService, canViewScheduling);
  const activeBranches = useMemo(
    () => (branchesQuery.data ?? []).filter((b) => b.isActive),
    [branchesQuery.data],
  );
  const activeBranch =
    activeBranches.find((b) => b.id === selectedBranchId) ?? activeBranches[0];
  const branchId = activeBranch?.id ?? '';
  const selectedDate =
    selectedDateOverride || getTodayInTimezone(activeBranch?.timezone);

  useSchedulingRealtimeSync(
    branchId || undefined,
    canViewScheduling &&
      Boolean(branchId) &&
      schedulingService === supabaseSchedulingService,
  );

  const departmentsQuery = useBranchDepartments(
    organizationService,
    branchId,
    canViewScheduling && Boolean(branchId),
  );
  const activeDepartments = useMemo(
    () => (departmentsQuery.data ?? []).filter((d) => d.isActive),
    [departmentsQuery.data],
  );
  const effectiveDept =
    activeDepartments.find((d) => d.id === selectedDeptId) ??
    activeDepartments.find((d) => d.departmentType === 'dental') ??
    activeDepartments[0];
  const deptId = effectiveDept?.id ?? '';

  const roomsQuery = useBranchRooms(
    organizationService,
    branchId,
    canViewScheduling && Boolean(branchId),
  );
  const branchHoursQuery = useBranchWorkingHours(
    branchId || undefined,
    schedulingService,
    canViewScheduling && Boolean(branchId),
  );
  const cliniciansQuery = useSchedulableClinicians(
    branchId || undefined,
    deptId || undefined,
    schedulingService,
    canViewScheduling && Boolean(branchId),
  );
  const exceptionsQuery = useScheduleExceptions(
    {
      branchId: branchId || undefined,
      startDate: selectedDate,
      endDate: selectedDate,
      includeUnapproved: true,
    },
    schedulingService,
    canViewScheduling && Boolean(branchId),
  );
  const slotsQuery = useAvailableAppointmentSlots(
    {
      branchId: branchId || undefined,
      departmentId: deptId || undefined,
      date: selectedDate,
      providerEmployeeId: selectedClinicianId || null,
    },
    schedulingService,
    canViewScheduling && Boolean(branchId && deptId && selectedDate),
  );
  const configStatusQuery = useSchedulingConfigurationStatus(
    {
      branchId: branchId || undefined,
      departmentId: deptId || undefined,
      providerEmployeeId: selectedClinicianId || null,
    },
    schedulingService,
    canViewScheduling && Boolean(branchId),
  );

  if (!canViewScheduling) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">
          Scheduling &amp; Availability
        </h1>
        <Alert>
          <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
          <AlertTitle>Scheduling Access Restricted</AlertTitle>
          <AlertDescription>
            Requires <code>scheduling.view</code> permission inside an authorized
            branch.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  const branchRooms = (roomsQuery.data ?? []).filter((r) => r.isActive);
  const availableSlots = (slotsQuery.data ?? []).filter((s) => s.isAvailable);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Department Configuration &amp; Scheduling Hub
          </h1>
          <p className="text-sm text-muted-foreground">
            Manage branch opening hours, department schedules, employee shifts,
            clinician availability, room schedules, and calendar exceptions.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {activeBranch ? (
            <Button asChild variant="outline" size="sm">
              <Link to={`/scheduling/branches/${activeBranch.id}`}>
                <Building2 className="mr-1.5 size-4" aria-hidden="true" />
                Branch Schedule
              </Link>
            </Button>
          ) : null}
          <Button asChild variant="outline" size="sm">
            <Link to="/scheduling/exceptions">
              <CalendarRange className="mr-1.5 size-4" aria-hidden="true" />
              Holidays, Leave &amp; Maintenance
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to="/staff/employees">
              <Users className="mr-1.5 size-4" aria-hidden="true" />
              Staff &amp; Clinician Directory
            </Link>
          </Button>
        </div>
      </div>

      {/* Branch Selector */}
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-4 pt-5">
          <div className="flex flex-wrap items-center gap-3">
            <Label htmlFor="sched-branch">Active Branch</Label>
            <select
              id="sched-branch"
              value={branchId}
              onChange={(e) => {
                setSelectedBranchId(e.target.value);
                setSelectedDeptId('');
                setSelectedClinicianId('');
              }}
              className="flex h-9 rounded-md border border-input bg-background px-3 text-sm"
            >
              {activeBranches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.code}) · {b.timezone}
                </option>
              ))}
            </select>
          </div>

          {activeBranch ? (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Badge variant="outline">
                Timezone: {activeBranch.timezone}
              </Badge>
              {(branchHoursQuery.data?.length ?? 0) === 0 ? (
                <Badge variant="destructive">
                  Branch Hours Unconfigured — Bookings Blocked
                </Badge>
              ) : (
                <Badge variant="outline">
                  {branchHoursQuery.data?.length ?? 0} Active Branch Periods
                </Badge>
              )}
              <Badge
                variant={
                  activeBranch.requireExplicitSchedule
                    ? 'default'
                    : 'secondary'
                }
              >
                {activeBranch.requireExplicitSchedule
                  ? 'Strict Explicit Schedule'
                  : 'Enforce Configured Hours + Exceptions'}
              </Badge>
              <Badge variant="outline">
                {(exceptionsQuery.data ?? []).length} Exceptions Today
              </Badge>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {branchesQuery.isLoading ? (
        <LoadingState label="Loading branch scheduling data..." />
      ) : branchesQuery.isError ? (
        <ErrorState
          message={normalizeServiceError(branchesQuery.error).message}
          onRetry={() => void branchesQuery.refetch()}
        />
      ) : !activeBranch ? (
        <EmptyState
          title="No Authorized Branches"
          description="No active clinic branches are available in your account scope."
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Department Schedules */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <CalendarCog className="size-4 text-primary" aria-hidden="true" />
                Department Schedules ({activeDepartments.length})
              </CardTitle>
              <CardDescription>
                Configure sessions, slot intervals, turnaround buffers, and room
                reservation rules.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {activeDepartments.map((dept) => (
                <div
                  key={dept.id}
                  className="flex flex-col justify-between gap-2 rounded-lg border border-border p-3 sm:flex-row sm:items-center"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="secondary" className="font-mono">
                        {dept.code}
                      </Badge>
                      <span className="text-sm font-medium">{dept.name}</span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Room Mode:{' '}
                      {
                        ROOM_RESERVATION_MODE_LABELS[
                          dept.roomReservationMode ?? 'optional'
                        ]
                      }
                      {' · '}
                      Buffer: {dept.bufferMinutes ?? 0}m
                    </p>
                  </div>
                  <Button asChild size="xs" variant="outline">
                    <Link
                      to={`/scheduling/departments/${dept.id}?branchId=${activeBranch.id}`}
                    >
                      Configure Schedule
                    </Link>
                  </Button>
                </div>
              ))}
            </CardContent>
          </Card>

          {/* Room Availability & Schedules */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <DoorOpen className="size-4 text-primary" aria-hidden="true" />
                Rooms &amp; Operatories ({branchRooms.length})
              </CardTitle>
              <CardDescription>
                Room operating hours, maintenance blocks, and appointment
                reservability.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {branchRooms.length === 0 ? (
                <EmptyState
                  title="No Active Rooms"
                  description="Add rooms inside Branch Details to configure room availability."
                />
              ) : (
                branchRooms.map((rm) => (
                  <div
                    key={rm.id}
                    className="flex flex-col justify-between gap-2 rounded-lg border border-border p-3 sm:flex-row sm:items-center"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="secondary" className="font-mono">
                          {rm.roomCode}
                        </Badge>
                        <span className="text-sm font-medium">{rm.name}</span>
                        <Badge
                          variant={rm.isAvailable ? 'outline' : 'destructive'}
                        >
                          {rm.isAvailable ? 'Operational' : 'Unavailable'}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {rm.isReservable !== false
                          ? 'Reservable for appointments'
                          : 'Queue / walk-in use only'}
                      </p>
                    </div>
                    <Button asChild size="xs" variant="outline">
                      <Link
                        to={`/scheduling/rooms/${rm.id}?branchId=${activeBranch.id}`}
                      >
                        Room Schedule
                      </Link>
                    </Button>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          {/* Schedulable Clinicians */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Users className="size-4 text-primary" aria-hidden="true" />
                Clinician Appointment Profiles ({cliniciansQuery.data?.length ?? 0})
              </CardTitle>
              <CardDescription>
                Manage employee work shifts and separate dentist/clinician
                appointment windows.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {(cliniciansQuery.data ?? []).length === 0 ? (
                <EmptyState
                  title="No Schedulable Clinicians Found"
                  description="Assign Dentists or clinical staff to this branch in Staff Management."
                />
              ) : (
                (cliniciansQuery.data ?? []).map((cl) => (
                  <div
                    key={cl.employeeId}
                    className="flex flex-col justify-between gap-2 rounded-lg border border-border p-3 sm:flex-row sm:items-center"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium">
                          {cl.fullName}
                        </span>
                        <Badge
                          variant={cl.acceptsAppointments ? 'secondary' : 'outline'}
                        >
                          {cl.acceptsAppointments
                            ? 'Accepting Bookings'
                            : 'Bookings Paused'}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Slot: {cl.slotIntervalMinutes}m · Duration:{' '}
                        {cl.defaultDurationMinutes}m · Buffer:{' '}
                        {cl.bufferMinutes}m
                      </p>
                    </div>
                    <Button asChild size="xs" variant="outline">
                      <Link
                        to={`/scheduling/employees/${cl.employeeId}?branchId=${activeBranch.id}`}
                      >
                        Manage Schedule
                      </Link>
                    </Button>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          {/* Live Slot Availability Inspector */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Search className="size-4 text-primary" aria-hidden="true" />
                Live Appointment Slot Checker
              </CardTitle>
              <CardDescription>
                Evaluated in branch timezone ({activeBranch.timezone}) across
                schedules, exceptions, buffers, and cross-branch bookings.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label htmlFor="slot-dept">Department</Label>
                  <select
                    id="slot-dept"
                    value={deptId}
                    onChange={(e) => setSelectedDeptId(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-2 text-xs"
                  >
                    {activeDepartments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="slot-clinician">Clinician</Label>
                  <select
                    id="slot-clinician"
                    value={selectedClinicianId}
                    onChange={(e) => setSelectedClinicianId(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="">Any Available Clinician</option>
                    {(cliniciansQuery.data ?? []).map((c) => (
                      <option key={c.employeeId} value={c.employeeId}>
                        {c.fullName}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="slot-date">Date</Label>
                  <Input
                    id="slot-date"
                    type="date"
                    value={selectedDate}
                    onChange={(e) => setSelectedDateOverride(e.target.value)}
                    className="h-9 text-xs"
                  />
                </div>
              </div>

              {configStatusQuery.data &&
              (!configStatusQuery.data.branchConfigured ||
                configStatusQuery.data.departmentConfigured === false ||
                (selectedClinicianId &&
                  configStatusQuery.data.clinicianConfigured === false)) ? (
                <Alert variant="destructive">
                  <AlertTitle>Schedule Configuration Required</AlertTitle>
                  <AlertDescription className="text-xs">
                    {[
                      !configStatusQuery.data.branchConfigured
                        ? 'Branch working hours'
                        : null,
                      configStatusQuery.data.departmentConfigured === false
                        ? 'Department operating schedule'
                        : null,
                      selectedClinicianId &&
                      configStatusQuery.data.clinicianConfigured === false
                        ? 'Clinician availability windows'
                        : null,
                    ]
                      .filter(Boolean)
                      .join(', ')}{' '}
                    must be configured before ordinary appointments can be booked.
                  </AlertDescription>
                </Alert>
              ) : null}

              {slotsQuery.isLoading ? (
                <LoadingState label="Checking real-time availability..." />
              ) : (slotsQuery.data ?? []).length === 0 ? (
                <EmptyState
                  title="No Operating Slots Configured"
                  description="Configure branch and department working hours (or add special operating hours) for this date before booking."
                />
              ) : (
                <div className="space-y-2">
                  <p className="text-xs text-muted-foreground">
                    <strong>{availableSlots.length}</strong> open slots of{' '}
                    {(slotsQuery.data ?? []).length} evaluated slots:
                  </p>
                  <div className="grid max-h-60 gap-2 overflow-y-auto sm:grid-cols-3">
                    {(slotsQuery.data ?? []).map((slot) => (
                      <div
                        key={slot.slotStartTime}
                        title={slot.blockerReason ?? 'Available'}
                        className={`rounded-md border px-2.5 py-2 text-xs ${
                          slot.isAvailable
                            ? 'border-emerald-300 bg-emerald-50/50 text-emerald-950'
                            : 'border-border bg-muted/30 text-muted-foreground'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 font-mono font-semibold">
                          <span>
                            {formatShortTime(slot.slotStartTime)}–
                            {formatShortTime(slot.slotEndTime)}
                          </span>
                          {slot.isAvailable ? (
                            <CheckCircle2 className="size-3.5 text-emerald-700" aria-hidden="true" />
                          ) : (
                            <XCircle className="size-3.5 text-destructive" aria-hidden="true" />
                          )}
                        </div>
                        <p className="mt-1 truncate text-[11px]">
                          {slot.isAvailable
                            ? slot.suggestedRoomName ?? 'Available'
                            : slot.blockerReason ?? 'Unavailable'}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
