import { zodResolver } from '@hookform/resolvers/zod';
import {
  AlertCircle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  History,
  Loader2,
  ShieldAlert,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Link, useParams } from 'react-router-dom';
import { FormFieldError } from '@/components/forms/FormFieldError';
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
import {
  useAvailableAppointmentSlots,
  useSchedulingConfigurationStatus,
} from '@/features/scheduling/hooks/useSchedulingQueries';
import { normalizeServiceError } from '@/services/api/client';
import {
  supabaseSchedulingService,
  type SchedulingService,
} from '@/services/scheduling/schedulingService';
import {
  supabaseOrganizationService,
  type OrganizationService,
} from '@/services/organization/organizationService';
import {
  supabaseReceptionService,
  type ReceptionService,
} from '@/services/reception/receptionService';
import type { CheckInPatientResult } from '@/types/reception';
import { generateIdempotencyKey } from '@/utils/idempotency';
import { AppointmentStatusBadge } from '../components/ReceptionStatusBadges';
import {
  useAppointmentDetail,
  useAppointmentHistory,
  useBranchProviders,
  useCheckInPatient,
  useRescheduleAppointment,
  useUpdateAppointmentStatus,
} from '../hooks/useReceptionQueries';
import {
  cancelAppointmentSchema,
  rescheduleAppointmentSchema,
  type CancelAppointmentFormValues,
  type RescheduleAppointmentFormValues,
} from '../schemas/reception.schemas';

interface AppointmentDetailsPageProps {
  receptionService?: ReceptionService;
  organizationService?: OrganizationService;
  schedulingService?: SchedulingService;
}

export function AppointmentDetailsPage({
  receptionService = supabaseReceptionService,
  organizationService = supabaseOrganizationService,
  schedulingService = supabaseSchedulingService,
}: AppointmentDetailsPageProps) {
  const { appointmentId } = useParams<{ appointmentId: string }>();
  const { hasPermission } = useAuth();
  const canView = hasPermission('appointments.view');

  const aptQuery = useAppointmentDetail(
    appointmentId,
    receptionService,
    canView,
  );
  const apt = aptQuery.data ?? null;

  const canUpdate = apt
    ? hasPermission('appointments.update', apt.branchId)
    : false;
  const canReschedule = apt
    ? hasPermission('appointments.reschedule', apt.branchId)
    : false;
  const canCancel = apt
    ? hasPermission('appointments.cancel', apt.branchId)
    : false;
  const canCheckIn = apt
    ? hasPermission('visits.check_in', apt.branchId)
    : false;
  const canOverrideUnconfigured = apt
    ? hasPermission('scheduling.override_unconfigured_booking', apt.branchId)
    : false;

  const historyQuery = useAppointmentHistory(
    appointmentId,
    receptionService,
    canView && Boolean(apt),
  );
  const branchesQuery = useBranches(organizationService, canView);
  const departmentsQuery = useBranchDepartments(
    organizationService,
    apt?.branchId ?? '',
    canView && Boolean(apt),
  );
  const providersQuery = useBranchProviders(
    apt?.branchId,
    receptionService,
    canView && Boolean(apt),
  );
  const roomsQuery = useBranchRooms(
    organizationService,
    apt?.branchId ?? '',
    canView && Boolean(apt),
  );

  const updateStatusMutation = useUpdateAppointmentStatus(receptionService);
  const rescheduleMutation = useRescheduleAppointment(receptionService);
  const checkInMutation = useCheckInPatient(receptionService);

  const [showReschedule, setShowReschedule] = useState(false);
  const [reschedOverride, setReschedOverride] = useState(false);
  const [reschedOverrideReason, setReschedOverrideReason] = useState('');
  const [showCancel, setShowCancel] = useState(false);
  const [reinstateReason, setReinstateReason] = useState('');
  const [checkInDeptId, setCheckInDeptId] = useState('');
  const [checkInStatus, setCheckInStatus] = useState<
    'checked_in' | 'awaiting_next_step'
  >('checked_in');
  const [checkInNotes, setCheckInNotes] = useState('');
  const [allowRepeatSameDay, setAllowRepeatSameDay] = useState(false);
  const [repeatReason, setRepeatReason] = useState('');
  const [checkInIdempotencyKey] = useState(() => generateIdempotencyKey('chk'));
  const [checkInResult, setCheckInResult] =
    useState<CheckInPatientResult | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const branchName = useMemo(() => {
    if (!apt) return '';
    const found = (branchesQuery.data ?? []).find((b) => b.id === apt.branchId);
    return found ? `${found.name} (${found.code})` : apt.branchId;
  }, [apt, branchesQuery.data]);

  const providerName = useMemo(() => {
    if (!apt?.providerEmployeeId) return 'Department Queue (Any Available)';
    const found = (providersQuery.data ?? []).find(
      (p) => p.employeeId === apt.providerEmployeeId,
    );
    return found ? found.fullName : apt.providerEmployeeId;
  }, [apt, providersQuery.data]);

  const rescheduleForm = useForm<RescheduleAppointmentFormValues>({
    resolver: zodResolver(rescheduleAppointmentSchema) as never,
    values: apt
      ? {
          newDate: apt.scheduledDate,
          newStartTime: apt.scheduledStartTime.slice(0, 5),
          durationMinutes: apt.durationMinutes,
          newDepartmentId: apt.departmentId,
          newProviderEmployeeId: apt.providerEmployeeId ?? '',
          newRoomId: apt.roomId ?? '',
          reason: '',
          notes: '',
        }
      : {
          newDate: '',
          newStartTime: '09:00',
          durationMinutes: 30,
          newDepartmentId: '',
          newProviderEmployeeId: '',
          newRoomId: '',
          reason: '',
          notes: '',
        },
  });

  const reschedDate = useWatch({
    control: rescheduleForm.control,
    name: 'newDate',
  });
  const reschedDeptId = useWatch({
    control: rescheduleForm.control,
    name: 'newDepartmentId',
  });
  const reschedProviderId = useWatch({
    control: rescheduleForm.control,
    name: 'newProviderEmployeeId',
  });
  const reschedDuration = useWatch({
    control: rescheduleForm.control,
    name: 'durationMinutes',
  });
  const reschedRoomId = useWatch({
    control: rescheduleForm.control,
    name: 'newRoomId',
  });

  const reschedSlotsQuery = useAvailableAppointmentSlots(
    {
      branchId: apt?.branchId,
      departmentId: reschedDeptId || apt?.departmentId,
      date: reschedDate || apt?.scheduledDate,
      durationMinutes: Number(reschedDuration) || apt?.durationMinutes || 30,
      providerEmployeeId: reschedProviderId || null,
      roomId: reschedRoomId || null,
      patientId: apt?.patientId,
      excludeAppointmentId: apt?.id,
    },
    schedulingService,
    Boolean(apt && showReschedule && reschedDate),
  );
  const reschedConfigQuery = useSchedulingConfigurationStatus(
    {
      branchId: apt?.branchId,
      departmentId: reschedDeptId || apt?.departmentId,
      providerEmployeeId: reschedProviderId || null,
      roomId: reschedRoomId || null,
    },
    schedulingService,
    Boolean(apt && showReschedule),
  );
  const reschedMissingSchedules = useMemo(() => {
    const cfg = reschedConfigQuery.data;
    if (!cfg || !cfg.globalStrictEnabled) return [];
    const list: string[] = [];
    if (!cfg.branchConfigured) list.push('Branch hours');
    if (cfg.departmentConfigured === false) list.push('Department schedule');
    if (reschedProviderId && cfg.clinicianConfigured === false)
      list.push('Clinician availability');
    if (reschedRoomId && cfg.roomConfigured === false)
      list.push('Selected room schedule');
    return list;
  }, [reschedConfigQuery.data, reschedProviderId, reschedRoomId]);

  const cancelForm = useForm<CancelAppointmentFormValues>({
    resolver: zodResolver(cancelAppointmentSchema),
    defaultValues: {
      reason: '',
      notes: '',
    },
  });

  if (!canView) {
    return (
      <Alert>
        <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
        <AlertTitle>Appointment Access Restricted</AlertTitle>
        <AlertDescription>
          <code>appointments.view</code> permission is required.
        </AlertDescription>
      </Alert>
    );
  }

  if (aptQuery.isLoading) {
    return <LoadingState label="Loading appointment details and history..." />;
  }

  if (aptQuery.isError) {
    return (
      <ErrorState
        title="Unable to load appointment"
        message={normalizeServiceError(aptQuery.error).message}
        onRetry={() => void aptQuery.refetch()}
      />
    );
  }

  if (!apt) {
    return (
      <EmptyState
        title="Appointment not found"
        description="The appointment does not exist or belongs to a branch outside your authorization."
      />
    );
  }

  const eligibleForCheckIn =
    ['scheduled', 'confirmed', 'rescheduled'].includes(
      apt.appointmentStatus,
    ) && !apt.visitId;

  const handleStatusUpdate = async (
    newStatus: 'confirmed' | 'no_show' | 'completed',
    reason?: string,
  ) => {
    setActionError(null);
    setActionMessage(null);
    try {
      const updated = await updateStatusMutation.mutateAsync({
        appointmentId: apt.id,
        newStatus,
        reason,
      });
      setActionMessage(
        `Appointment updated to ${updated.appointmentStatus.replace('_', '-')}.`,
      );
      setReinstateReason('');
    } catch (error) {
      setActionError(normalizeServiceError(error).message);
    }
  };

  const handleRescheduleSubmit = async (
    values: RescheduleAppointmentFormValues,
  ) => {
    setActionError(null);
    setActionMessage(null);
    try {
      await rescheduleMutation.mutateAsync({
        appointmentId: apt.id,
        newDate: values.newDate,
        newStartTime: values.newStartTime,
        durationMinutes: Number(values.durationMinutes),
        newDepartmentId: values.newDepartmentId,
        newProviderEmployeeId: values.newProviderEmployeeId || null,
        newRoomId: values.newRoomId || null,
        clearRoom: !values.newRoomId && Boolean(apt.roomId),
        reason: values.reason,
        notes: values.notes,
        overrideUnconfiguredSchedule: reschedOverride,
        overrideReason: reschedOverride
          ? reschedOverrideReason.trim()
          : undefined,
      });
      setShowReschedule(false);
      setActionMessage('Appointment rescheduled and history logged.');
    } catch (error) {
      setActionError(normalizeServiceError(error).message);
    }
  };

  const handleCancelSubmit = async (values: CancelAppointmentFormValues) => {
    setActionError(null);
    setActionMessage(null);
    try {
      await updateStatusMutation.mutateAsync({
        appointmentId: apt.id,
        newStatus: 'cancelled',
        reason: values.reason,
        notes: values.notes,
      });
      setShowCancel(false);
      setActionMessage('Appointment cancelled cleanly.');
    } catch (error) {
      setActionError(normalizeServiceError(error).message);
    }
  };

  const handleCheckInArrival = async () => {
    setActionError(null);
    setActionMessage(null);
    try {
      const result = await checkInMutation.mutateAsync({
        branchId: apt.branchId,
        patientId: apt.patientId,
        branchRegistrationId: apt.branchRegistrationId,
        appointmentId: apt.id,
        departmentId: checkInDeptId || apt.departmentId,
        chiefReason: apt.reason,
        notes: checkInNotes,
        initialVisitStatus: checkInStatus,
        visitType: 'scheduled',
        allowRepeatSameDayVisit: allowRepeatSameDay,
        repeatVisitReason: repeatReason,
        idempotencyKey: checkInIdempotencyKey,
      });
      setCheckInResult(result);
    } catch (error) {
      setActionError(normalizeServiceError(error).message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="ghost" size="sm">
              <Link to="/appointments">
                <ArrowLeft className="mr-1 size-4" aria-hidden="true" />
                Appointments
              </Link>
            </Button>
            <Badge variant="outline" className="font-mono text-xs">
              {apt.appointmentNumber}
            </Badge>
            <Badge variant="secondary">{branchName}</Badge>
            <AppointmentStatusBadge status={apt.appointmentStatus} />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {apt.patientName ?? apt.patientId}
          </h1>
          <p className="text-xs text-muted-foreground">
            {apt.scheduledDate} at {apt.scheduledStartTime.slice(0, 5)} (
            {apt.durationMinutes} min · {apt.branchTimezone})
          </p>
        </div>

        <Button asChild variant="outline" size="sm">
          <Link to={`/patients/${apt.patientId}`}>Open Patient Profile</Link>
        </Button>
      </div>

      {actionError ? (
        <Alert variant="destructive">
          <AlertCircle className="size-4" aria-hidden="true" />
          <AlertTitle>Action Failed</AlertTitle>
          <AlertDescription>{actionError}</AlertDescription>
        </Alert>
      ) : null}

      {actionMessage ? (
        <Alert>
          <CheckCircle2
            className="size-4 text-emerald-700"
            aria-hidden="true"
          />
          <AlertTitle>Appointment Updated</AlertTitle>
          <AlertDescription>{actionMessage}</AlertDescription>
        </Alert>
      ) : null}

      {checkInResult || apt.visitId ? (
        <Alert className="border-emerald-300 bg-emerald-50/70">
          <CheckCircle2
            className="size-4 text-emerald-700"
            aria-hidden="true"
          />
          <AlertTitle className="text-emerald-900">
            Patient Arrival Checked In to Visit
          </AlertTitle>
          <AlertDescription className="text-emerald-900">
            {checkInResult ? (
              <span data-testid="appointment-checkin-visit-number">
                Visit ID: <strong>{checkInResult.visitNumber}</strong>
                {checkInResult.queueNumber ? (
                  <>
                    {' '}
                    · Queue: <strong>{checkInResult.queueNumber}</strong>
                  </>
                ) : null}{' '}
                · Status: {checkInResult.visitStatus}
              </span>
            ) : (
              'This appointment has already been linked to an active visit.'
            )}
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle className="text-base">Booking Summary</CardTitle>
            <CardDescription>
              Appointment metadata and patient registration link.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div>
              <p className="text-xs text-muted-foreground">Patient ID</p>
              <p className="font-mono font-medium">
                {apt.patientNumber ?? apt.patientId}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">
                Branch Registration
              </p>
              <p className="font-mono font-medium">
                {apt.registrationNumber ?? apt.branchRegistrationId}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Department</p>
              <p className="font-medium">
                {apt.departmentName ?? apt.departmentId}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Provider</p>
              <p className="font-medium">{providerName}</p>
            </div>
            {apt.roomId ? (
              <div>
                <p className="text-xs text-muted-foreground">Reserved Room</p>
                <p className="font-medium">
                  {(roomsQuery.data ?? []).find((r) => r.id === apt.roomId)
                    ?.name ?? apt.roomId}
                </p>
              </div>
            ) : null}
            <div>
              <p className="text-xs text-muted-foreground">Reason</p>
              <p className="font-medium">{apt.reason}</p>
            </div>
            {apt.notes ? (
              <div>
                <p className="text-xs text-muted-foreground">Notes</p>
                <p>{apt.notes}</p>
              </div>
            ) : null}
            {apt.cancellationReason ? (
              <div className="rounded-md border border-destructive/30 bg-destructive/5 p-2.5">
                <p className="text-xs font-semibold text-destructive">
                  Cancellation Reason
                </p>
                <p className="text-xs">{apt.cancellationReason}</p>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <div className="space-y-6 lg:col-span-2">
          {/* Check-In Execution Card */}
          {canCheckIn && eligibleForCheckIn ? (
            <Card className="border-primary/30">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <UserCheck
                    className="size-4 text-primary"
                    aria-hidden="true"
                  />
                  Confirm Patient Arrival &amp; Check In
                </CardTitle>
                <CardDescription>
                  Verifies identity &amp; branch registration, mints the atomic
                  visit ID, and links this appointment atomically.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="checkin-dept">Initial Department</Label>
                    <select
                      id="checkin-dept"
                      value={checkInDeptId || apt.departmentId}
                      onChange={(e) => setCheckInDeptId(e.target.value)}
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
                    >
                      {(departmentsQuery.data ?? [])
                        .filter((d) => d.isActive)
                        .map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}
                          </option>
                        ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="checkin-init-status">
                      Initial Visit Status
                    </Label>
                    <select
                      id="checkin-init-status"
                      value={checkInStatus}
                      onChange={(e) =>
                        setCheckInStatus(
                          e.target.value as
                            | 'checked_in'
                            | 'awaiting_next_step',
                        )
                      }
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
                    >
                      <option value="checked_in">Checked In</option>
                      <option value="awaiting_next_step">
                        Awaiting Next Step
                      </option>
                    </select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="checkin-notes">Arrival Notes</Label>
                  <Input
                    id="checkin-notes"
                    value={checkInNotes}
                    onChange={(e) => setCheckInNotes(e.target.value)}
                    placeholder="Optional arrival verification note"
                  />
                </div>

                <div className="space-y-2 rounded-md border border-border bg-muted/20 p-3 text-xs">
                  <label className="flex items-center gap-2 font-medium">
                    <input
                      type="checkbox"
                      checked={allowRepeatSameDay}
                      onChange={(e) => setAllowRepeatSameDay(e.target.checked)}
                    />
                    <span>
                      Authorize intentional repeat same-day check-in (if patient
                      already has an active visit open today)
                    </span>
                  </label>
                  {allowRepeatSameDay ? (
                    <Input
                      value={repeatReason}
                      onChange={(e) => setRepeatReason(e.target.value)}
                      placeholder="Required documented reason for repeat same-day visit..."
                    />
                  ) : null}
                </div>

                <Button
                  type="button"
                  onClick={() => void handleCheckInArrival()}
                  disabled={
                    checkInMutation.isPending ||
                    (allowRepeatSameDay && repeatReason.trim().length < 3)
                  }
                >
                  {checkInMutation.isPending ? (
                    <Loader2
                      className="mr-1.5 size-4 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <UserCheck className="mr-1.5 size-4" aria-hidden="true" />
                  )}
                  Execute Check-In Transaction
                </Button>
              </CardContent>
            </Card>
          ) : null}

          {/* Lifecycle Actions Card */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <CalendarClock
                  className="size-4 text-primary"
                  aria-hidden="true"
                />
                Appointment Lifecycle Actions
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {canUpdate &&
                ['scheduled', 'rescheduled'].includes(
                  apt.appointmentStatus,
                ) ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void handleStatusUpdate('confirmed')}
                    disabled={updateStatusMutation.isPending}
                  >
                    Confirm Appointment
                  </Button>
                ) : null}

                {canUpdate &&
                ['scheduled', 'confirmed', 'rescheduled'].includes(
                  apt.appointmentStatus,
                ) ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void handleStatusUpdate('no_show')}
                    disabled={updateStatusMutation.isPending}
                  >
                    Mark No-Show
                  </Button>
                ) : null}

                {canUpdate && apt.appointmentStatus === 'checked_in' ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void handleStatusUpdate('completed')}
                    disabled={updateStatusMutation.isPending}
                  >
                    Mark Completed
                  </Button>
                ) : null}

                {canReschedule &&
                ['scheduled', 'confirmed', 'rescheduled', 'no_show'].includes(
                  apt.appointmentStatus,
                ) ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setShowReschedule((prev) => !prev);
                      setShowCancel(false);
                    }}
                  >
                    Reschedule
                  </Button>
                ) : null}

                {canCancel &&
                ['scheduled', 'confirmed', 'rescheduled', 'no_show'].includes(
                  apt.appointmentStatus,
                ) &&
                !apt.visitId ? (
                  <Button
                    type="button"
                    variant="destructive"
                    onClick={() => {
                      setShowCancel((prev) => !prev);
                      setShowReschedule(false);
                    }}
                  >
                    <XCircle className="mr-1.5 size-4" aria-hidden="true" />
                    Cancel Appointment
                  </Button>
                ) : null}
              </div>

              {canUpdate && apt.appointmentStatus === 'no_show' ? (
                <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50/50 p-3 text-sm">
                  <p className="text-xs font-medium">
                    No-show appointments cannot be checked in directly. Reinstate
                    to Confirmed with a reason, or reschedule above.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Input
                      value={reinstateReason}
                      onChange={(e) => setReinstateReason(e.target.value)}
                      placeholder="Reason to reinstate no-show (min 3 chars)..."
                      className="flex-1"
                    />
                    <Button
                      type="button"
                      size="sm"
                      disabled={
                        reinstateReason.trim().length < 3 ||
                        updateStatusMutation.isPending
                      }
                      onClick={() =>
                        void handleStatusUpdate('confirmed', reinstateReason)
                      }
                    >
                      Reinstate &amp; Confirm
                    </Button>
                  </div>
                </div>
              ) : null}

              {showReschedule ? (
                <form
                  onSubmit={rescheduleForm.handleSubmit(handleRescheduleSubmit)}
                  className="space-y-3 rounded-lg border border-border bg-muted/20 p-4"
                >
                  <p className="text-sm font-medium">Reschedule Slot</p>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="space-y-1">
                      <Label htmlFor="resched-date">New Date *</Label>
                      <Input
                        id="resched-date"
                        type="date"
                        {...rescheduleForm.register('newDate')}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="resched-time">New Start Time *</Label>
                      <Input
                        id="resched-time"
                        type="time"
                        {...rescheduleForm.register('newStartTime')}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="resched-dur">Duration (min)</Label>
                      <Input
                        id="resched-dur"
                        type="number"
                        min={5}
                        max={480}
                        {...rescheduleForm.register('durationMinutes')}
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="resched-room">Reserved Room (Optional)</Label>
                    <select
                      id="resched-room"
                      {...rescheduleForm.register('newRoomId')}
                      className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                    >
                      <option value="">No specific room / auto if required</option>
                      {(roomsQuery.data ?? [])
                        .filter(
                          (r) =>
                            r.departmentId ===
                              (reschedDeptId || apt.departmentId) &&
                            r.isActive &&
                            r.isAvailable &&
                            r.isReservable !== false,
                        )
                        .map((rm) => (
                          <option key={rm.id} value={rm.id}>
                            {rm.roomCode} — {rm.name}
                          </option>
                        ))}
                    </select>
                  </div>
                  {reschedMissingSchedules.length > 0 ? (
                    <Alert variant="destructive">
                      <AlertTitle className="text-xs">
                        Unconfigured Schedules:{' '}
                        {reschedMissingSchedules.join(', ')}
                      </AlertTitle>
                      {canOverrideUnconfigured ? (
                        <AlertDescription className="mt-1.5 space-y-2 text-xs">
                          <label className="flex items-center gap-2 font-medium text-foreground">
                            <input
                              type="checkbox"
                              checked={reschedOverride}
                              onChange={(e) =>
                                setReschedOverride(e.target.checked)
                              }
                            />
                            <span>Authorize Administrative Override</span>
                          </label>
                          {reschedOverride ? (
                            <Input
                              value={reschedOverrideReason}
                              onChange={(e) =>
                                setReschedOverrideReason(e.target.value)
                              }
                              placeholder="Required override reason (min 5 chars)..."
                              className="h-8 text-xs"
                            />
                          ) : null}
                        </AlertDescription>
                      ) : null}
                    </Alert>
                  ) : null}
                  {reschedSlotsQuery.data &&
                  reschedSlotsQuery.data.length > 0 ? (
                    <div className="space-y-1">
                      <p className="text-xs font-medium">Available Slots:</p>
                      <div className="flex flex-wrap gap-1.5">
                        {reschedSlotsQuery.data
                          .filter((s) => s.isAvailable)
                          .slice(0, 12)
                          .map((s) => (
                            <button
                              key={s.slotStartTime}
                              type="button"
                              onClick={() =>
                                rescheduleForm.setValue(
                                  'newStartTime',
                                  s.slotStartTime.slice(0, 5),
                                )
                              }
                              className="rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 font-mono text-xs text-emerald-900 hover:bg-emerald-100"
                            >
                              {s.slotStartTime.slice(0, 5)}
                            </button>
                          ))}
                      </div>
                    </div>
                  ) : null}
                  <div className="space-y-1">
                    <Label htmlFor="resched-reason">Reschedule Reason *</Label>
                    <Input
                      id="resched-reason"
                      placeholder="Patient requested later slot"
                      {...rescheduleForm.register('reason')}
                    />
                    <FormFieldError
                      message={rescheduleForm.formState.errors.reason?.message}
                    />
                  </div>
                  <div className="flex gap-2">
                    <Button type="submit" disabled={rescheduleMutation.isPending}>
                      Save Reschedule
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setShowReschedule(false)}
                    >
                      Close
                    </Button>
                  </div>
                </form>
              ) : null}

              {showCancel ? (
                <form
                  onSubmit={cancelForm.handleSubmit(handleCancelSubmit)}
                  className="space-y-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4"
                >
                  <p className="text-sm font-medium text-destructive">
                    Confirm Appointment Cancellation
                  </p>
                  <div className="space-y-1">
                    <Label htmlFor="cancel-reason">Cancellation Reason *</Label>
                    <Input
                      id="cancel-reason"
                      placeholder="Patient called to cancel"
                      {...cancelForm.register('reason')}
                    />
                    <FormFieldError
                      message={cancelForm.formState.errors.reason?.message}
                    />
                  </div>
                  <div className="flex gap-2">
                    <Button
                      type="submit"
                      variant="destructive"
                      disabled={updateStatusMutation.isPending}
                    >
                      Confirm Cancellation
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setShowCancel(false)}
                    >
                      Keep Appointment
                    </Button>
                  </div>
                </form>
              ) : null}
            </CardContent>
          </Card>

          {/* Status History Timeline */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <History className="size-4 text-primary" aria-hidden="true" />
                Appointment Lifecycle History
              </CardTitle>
            </CardHeader>
            <CardContent>
              {(historyQuery.data ?? []).length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No history transitions recorded yet.
                </p>
              ) : (
                <div className="divide-y divide-border rounded-lg border border-border">
                  {(historyQuery.data ?? []).map((entry) => (
                    <div key={entry.id} className="space-y-1 p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold">
                          {entry.previousStatus
                            ? `${entry.previousStatus} → ${entry.newStatus}`
                            : `Created (${entry.newStatus})`}
                        </span>
                        <span className="text-muted-foreground">
                          {new Date(entry.changedAt).toLocaleString()}
                        </span>
                      </div>
                      {entry.reason ? <p>Reason: {entry.reason}</p> : null}
                      {entry.notes ? (
                        <p className="text-muted-foreground">{entry.notes}</p>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
