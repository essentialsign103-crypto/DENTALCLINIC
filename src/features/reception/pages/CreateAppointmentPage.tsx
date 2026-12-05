import { zodResolver } from '@hookform/resolvers/zod';
import {
  AlertCircle,
  ArrowLeft,
  CalendarCheck2,
  CheckCircle2,
  Loader2,
  Search,
  ShieldAlert,
  UserPlus,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Link, useSearchParams } from 'react-router-dom';
import { FormFieldError } from '@/components/forms/FormFieldError';
import { EmptyState, LoadingState } from '@/components/shared/StateFeedback';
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
  useSchedulingRealtimeSync,
} from '@/features/scheduling/hooks/useSchedulingQueries';
import { getTodayInTimezone } from '@/utils/format';
import { ROOM_RESERVATION_MODE_LABELS } from '@/features/scheduling/utils/schedulingConstants';
import {
  supabaseSchedulingService,
  type SchedulingService,
} from '@/services/scheduling/schedulingService';
import { PatientMatchList } from '@/features/patients/components/PatientMatchList';
import {
  usePatientBranchRegistrations,
  usePatientProfile,
  useSearchPatientCandidates,
} from '@/features/patients/hooks/usePatientQueries';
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
import type { Appointment } from '@/types/reception';
import {
  useBranchProviders,
  useCreateAppointment,
} from '../hooks/useReceptionQueries';
import {
  createAppointmentSchema,
  type CreateAppointmentFormValues,
} from '../schemas/reception.schemas';

interface CreateAppointmentPageProps {
  receptionService?: ReceptionService;
  patientService?: PatientService;
  organizationService?: OrganizationService;
  schedulingService?: SchedulingService;
}

export function CreateAppointmentPage({
  receptionService = supabaseReceptionService,
  patientService = supabasePatientService,
  organizationService = supabaseOrganizationService,
  schedulingService = supabaseSchedulingService,
}: CreateAppointmentPageProps) {
  const [searchParams] = useSearchParams();
  const initialPatientId = searchParams.get('patientId') ?? '';
  const initialBranchId = searchParams.get('branchId') ?? '';

  const { hasPermission } = useAuth();
  const canCreate = hasPermission('appointments.create');
  const canSearchPatients = hasPermission('patients.search');

  const branchesQuery = useBranches(organizationService, canCreate);
  const activeBranches = useMemo(
    () => (branchesQuery.data ?? []).filter((b) => b.isActive),
    [branchesQuery.data],
  );

  const [selectedBranchId, setSelectedBranchId] = useState(initialBranchId);
  const activeBranch =
    activeBranches.find((b) => b.id === selectedBranchId) ?? activeBranches[0];
  const effectiveBranchId = activeBranch?.id ?? '';

  const [selectedPatientId, setSelectedPatientId] = useState(initialPatientId);
  const [selectedDepartmentId, setSelectedDepartmentId] = useState('');
  const [selectedRoomId, setSelectedRoomId] = useState('');
  const [overrideUnconfigured, setOverrideUnconfigured] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [patientSearchQuery, setPatientSearchQuery] = useState('');
  const [searchCandidates, setSearchCandidates] = useState<
    PatientCandidateMatch[]
  >([]);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [createdAppointment, setCreatedAppointment] =
    useState<Appointment | null>(null);

  const departmentsQuery = useBranchDepartments(
    organizationService,
    effectiveBranchId,
    canCreate && Boolean(effectiveBranchId),
  );
  const roomsQuery = useBranchRooms(
    organizationService,
    effectiveBranchId,
    canCreate && Boolean(effectiveBranchId),
  );
  const providersQuery = useBranchProviders(
    effectiveBranchId || undefined,
    receptionService,
    canCreate && Boolean(effectiveBranchId),
  );
  const preselectedPatientQuery = usePatientProfile(
    selectedPatientId || undefined,
    patientService,
    canCreate && Boolean(selectedPatientId),
  );
  const selectedPatientRegsQuery = usePatientBranchRegistrations(
    selectedPatientId || undefined,
    patientService,
    canCreate && Boolean(selectedPatientId),
  );

  const searchMutation = useSearchPatientCandidates(patientService);
  const createMutation = useCreateAppointment(receptionService);

  const activeDepartments = useMemo(
    () => (departmentsQuery.data ?? []).filter((d) => d.isActive),
    [departmentsQuery.data],
  );
  const defaultDeptId = useMemo(() => {
    const dentalOrTriage = activeDepartments.find(
      (d) => d.departmentType === 'dental' || d.departmentType === 'triage',
    );
    return dentalOrTriage?.id ?? activeDepartments[0]?.id ?? '';
  }, [activeDepartments]);
  const effectiveDepartmentId = selectedDepartmentId || defaultDeptId;

  const canOverrideUnconfigured = effectiveBranchId
    ? hasPermission('scheduling.override_unconfigured_booking', effectiveBranchId)
    : false;
  const todayIso = getTodayInTimezone(activeBranch?.timezone);

  const form = useForm<CreateAppointmentFormValues>({
    resolver: zodResolver(createAppointmentSchema) as never,
    defaultValues: {
      branchId: '00000000-0000-4000-8000-000000000000',
      patientId: '00000000-0000-4000-8000-000000000000',
      departmentId: '00000000-0000-4000-8000-000000000000',
      providerEmployeeId: '',
      roomId: '',
      scheduledDate: todayIso,
      scheduledStartTime: '09:00',
      durationMinutes: 30,
      bookingSource: 'reception',
      reason: '',
      notes: '',
    },
  });

  const watchedDate = useWatch({ control: form.control, name: 'scheduledDate' });
  const watchedProviderId = useWatch({
    control: form.control,
    name: 'providerEmployeeId',
  });
  const watchedDuration = useWatch({
    control: form.control,
    name: 'durationMinutes',
  });
  const watchedStartTime = useWatch({
    control: form.control,
    name: 'scheduledStartTime',
  });

  useSchedulingRealtimeSync(
    effectiveBranchId || undefined,
    canCreate &&
      Boolean(effectiveBranchId) &&
      schedulingService === supabaseSchedulingService,
  );

  const slotsQuery = useAvailableAppointmentSlots(
    {
      branchId: effectiveBranchId || undefined,
      departmentId: effectiveDepartmentId || undefined,
      date: watchedDate,
      durationMinutes: Number(watchedDuration) || 30,
      providerEmployeeId: watchedProviderId || null,
      roomId: selectedRoomId || null,
      patientId: selectedPatientId || null,
    },
    schedulingService,
    canCreate &&
      Boolean(effectiveBranchId && effectiveDepartmentId && watchedDate),
  );
  const configStatusQuery = useSchedulingConfigurationStatus(
    {
      branchId: effectiveBranchId || undefined,
      departmentId: effectiveDepartmentId || undefined,
      providerEmployeeId: watchedProviderId || null,
      roomId: selectedRoomId || null,
    },
    schedulingService,
    canCreate && Boolean(effectiveBranchId),
  );
  const missingSchedules = useMemo(() => {
    const cfg = configStatusQuery.data;
    if (!cfg || !cfg.globalStrictEnabled) return [];
    const list: string[] = [];
    if (!cfg.branchConfigured) list.push('Branch operating hours');
    if (cfg.departmentConfigured === false)
      list.push('Department operating schedule');
    if (watchedProviderId && cfg.clinicianConfigured === false)
      list.push('Clinician availability schedule');
    if (selectedRoomId && cfg.roomConfigured === false)
      list.push('Selected room operating schedule');
    else if (
      !selectedRoomId &&
      cfg.roomReservationMode === 'required' &&
      cfg.reservableConfiguredRoomsCount === 0
    ) {
      list.push('Required reservable room schedule');
    }
    return list;
  }, [configStatusQuery.data, watchedProviderId, selectedRoomId]);

  const selectedDeptObj = activeDepartments.find(
    (d) => d.id === effectiveDepartmentId,
  );
  const eligibleRooms = useMemo(
    () =>
      (roomsQuery.data ?? []).filter(
        (r) =>
          r.departmentId === effectiveDepartmentId &&
          r.isActive &&
          r.isAvailable &&
          r.isReservable !== false,
      ),
    [roomsQuery.data, effectiveDepartmentId],
  );

  if (!canCreate) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">
          Book Appointment
        </h1>
        <Alert>
          <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
          <AlertTitle>Appointment Booking Restricted</AlertTitle>
          <AlertDescription>
            Requires active branch authorization with{' '}
            <code>appointments.create</code>.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  const activeRegAtBranch = (selectedPatientRegsQuery.data ?? []).find(
    (r) =>
      r.branchId === effectiveBranchId && r.registrationStatus === 'active',
  );

  const handleSearchPatient = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    const trimmed = patientSearchQuery.trim();
    if (!trimmed) return;
    try {
      const results = await searchMutation.mutateAsync({
        branchId: effectiveBranchId || null,
        searchTerm: trimmed,
      });
      setSearchCandidates(results);
    } catch (error) {
      setSubmitError(normalizeServiceError(error).message);
    }
  };

  const onSubmit = async (values: CreateAppointmentFormValues) => {
    setSubmitError(null);
    if (!effectiveBranchId) {
      setSubmitError('Select a branch before scheduling.');
      return;
    }
    if (!selectedPatientId) {
      setSubmitError('Search and select a patient before scheduling.');
      return;
    }
    if (!effectiveDepartmentId) {
      setSubmitError('Select a department before scheduling.');
      return;
    }
    try {
      const created = await createMutation.mutateAsync({
        branchId: effectiveBranchId,
        patientId: selectedPatientId,
        departmentId: effectiveDepartmentId,
        providerEmployeeId: values.providerEmployeeId || null,
        roomId: selectedRoomId || null,
        scheduledDate: values.scheduledDate,
        scheduledStartTime: values.scheduledStartTime,
        durationMinutes: Number(values.durationMinutes),
        bookingSource: values.bookingSource,
        reason: values.reason,
        notes: values.notes,
        overrideUnconfiguredSchedule: overrideUnconfigured,
        overrideReason: overrideUnconfigured ? overrideReason.trim() : undefined,
      });
      setCreatedAppointment(created);
    } catch (error) {
      setSubmitError(normalizeServiceError(error).message);
    }
  };

  const selectedPatient = preselectedPatientQuery.data ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Button asChild variant="ghost" size="sm">
              <Link to="/appointments">
                <ArrowLeft className="mr-1 size-4" aria-hidden="true" />
                Back to Appointments
              </Link>
            </Button>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Schedule New Appointment
          </h1>
          <p className="text-sm text-muted-foreground">
            Link an existing registered patient to a branch schedule slot.
            Appointments stay distinct from clinical visits until arrival check-in.
          </p>
        </div>
      </div>

      {createdAppointment ? (
        <Card className="border-emerald-300 bg-emerald-50/50">
          <CardHeader>
            <div className="flex items-center gap-2 text-emerald-700">
              <CheckCircle2 className="size-5" aria-hidden="true" />
              <CardTitle>Appointment Scheduled</CardTitle>
            </div>
            <CardDescription>
              Saved in PostgreSQL and recorded in audit history.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div className="grid gap-3 rounded-lg border border-border bg-card p-4 sm:grid-cols-3">
              <div>
                <p className="text-xs text-muted-foreground">
                  Appointment Reference
                </p>
                <p
                  className="font-mono text-base font-semibold"
                  data-testid="created-appointment-number"
                >
                  {createdAppointment.appointmentNumber}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Date &amp; Time</p>
                <p className="font-medium">
                  {createdAppointment.scheduledDate} ·{' '}
                  {createdAppointment.scheduledStartTime.slice(0, 5)} (
                  {createdAppointment.branchTimezone})
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Status</p>
                <Badge>{createdAppointment.appointmentStatus}</Badge>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button asChild>
                <Link to={`/appointments/${createdAppointment.id}`}>
                  Open Appointment Details
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link to="/reception">Open Reception Dashboard</Link>
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setCreatedAppointment(null);
                  form.reset();
                }}
              >
                Schedule Another
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Patient Selection Panel */}
          <Card className="lg:col-span-1">
            <CardHeader>
              <CardTitle className="text-base">
                1. Branch &amp; Patient Selection
              </CardTitle>
              <CardDescription>
                Appointments require an existing patient registered at the
                selected branch.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {branchesQuery.isLoading ? (
                <LoadingState label="Loading authorized branches..." />
              ) : (
                <div className="space-y-1.5">
                  <Label htmlFor="apt-branch">Branch *</Label>
                  <select
                    id="apt-branch"
                    value={effectiveBranchId}
                    onChange={(e) => {
                      setSelectedBranchId(e.target.value);
                      setSelectedDepartmentId('');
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
              )}

              {canSearchPatients ? (
                <form
                  onSubmit={(e) => void handleSearchPatient(e)}
                  className="flex gap-2"
                >
                  <Input
                    value={patientSearchQuery}
                    onChange={(e) => setPatientSearchQuery(e.target.value)}
                    placeholder="Search DSD-P-..., name, phone..."
                    aria-label="Search patient for appointment"
                  />
                  <Button
                    type="submit"
                    variant="outline"
                    aria-label="Search patients"
                    disabled={searchMutation.isPending}
                  >
                    {searchMutation.isPending ? (
                      <Loader2
                        className="size-4 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Search className="size-4" aria-hidden="true" />
                    )}
                  </Button>
                </form>
              ) : null}

              {selectedPatient ? (
                <div className="space-y-2 rounded-lg border border-primary/40 bg-primary/5 p-3 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">
                      {selectedPatient.fullName}
                    </span>
                    <Badge variant="outline" className="font-mono text-xs">
                      {selectedPatient.patientNumber}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Phone: {selectedPatient.phone}
                  </p>
                  {activeRegAtBranch ? (
                    <Badge variant="secondary" className="font-mono text-xs">
                      Branch Reg: {activeRegAtBranch.registrationNumber}
                    </Badge>
                  ) : !selectedPatientRegsQuery.isLoading ? (
                    <div className="space-y-2 pt-1">
                      <p className="text-xs font-medium text-amber-700">
                        Not yet registered at this branch.
                      </p>
                      <Button asChild size="sm" variant="outline">
                        <Link
                          to={`/patients/register?patientId=${selectedPatient.id}`}
                        >
                          <UserPlus
                            className="mr-1.5 size-3.5"
                            aria-hidden="true"
                          />
                          Register at Branch First
                        </Link>
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {searchCandidates.length > 0 ? (
                <PatientMatchList
                  candidates={searchCandidates}
                  selectedPatientId={selectedPatientId}
                  onSelectCandidate={(candidate) => {
                    setSelectedPatientId(candidate.id);
                    form.setValue('patientId', candidate.id, {
                      shouldValidate: true,
                    });
                  }}
                  actionLabel="Select Patient"
                />
              ) : !selectedPatientId ? (
                <EmptyState
                  title="Select an existing patient"
                  description="Search above or open Walk-In Registration for new patients."
                />
              ) : null}
            </CardContent>
          </Card>

          {/* Scheduling Form */}
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <CalendarCheck2
                  className="size-4 text-primary"
                  aria-hidden="true"
                />
                2. Schedule &amp; Clinical Routing Details
              </CardTitle>
              <CardDescription>
                Overlapping slots for the same patient or assigned provider are
                strictly prevented in PostgreSQL.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {submitError ? (
                <Alert variant="destructive" className="mb-4">
                  <AlertCircle className="size-4" aria-hidden="true" />
                  <AlertTitle>Booking Failed</AlertTitle>
                  <AlertDescription>{submitError}</AlertDescription>
                </Alert>
              ) : null}

              <form
                onSubmit={form.handleSubmit(onSubmit)}
                noValidate
                className="space-y-4"
              >
                <FormFieldError
                  message={form.formState.errors.patientId?.message}
                />

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="apt-dept">Department *</Label>
                    <select
                      id="apt-dept"
                      value={effectiveDepartmentId}
                      onChange={(e) => {
                        setSelectedDepartmentId(e.target.value);
                        setSelectedRoomId('');
                      }}
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
                    >
                      <option value="">Select department...</option>
                      {activeDepartments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} ({d.code})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="apt-provider">
                      Assigned Dentist / Provider (Optional)
                    </Label>
                    <select
                      id="apt-provider"
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
                      {...form.register('providerEmployeeId')}
                    >
                      <option value="">
                        Any available clinician in department
                      </option>
                      {(providersQuery.data ?? []).map((p) => (
                        <option key={p.employeeId} value={p.employeeId}>
                          {p.fullName}
                          {p.jobTitle ? ` — ${p.jobTitle}` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="apt-date">Appointment Date *</Label>
                    <Input
                      id="apt-date"
                      type="date"
                      {...form.register('scheduledDate')}
                    />
                    <FormFieldError
                      message={form.formState.errors.scheduledDate?.message}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="apt-time">Start Time *</Label>
                    <Input
                      id="apt-time"
                      type="time"
                      {...form.register('scheduledStartTime')}
                    />
                    <FormFieldError
                      message={
                        form.formState.errors.scheduledStartTime?.message
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="apt-duration">Duration (minutes) *</Label>
                    <Input
                      id="apt-duration"
                      type="number"
                      min={5}
                      max={480}
                      step={5}
                      {...form.register('durationMinutes')}
                    />
                    <FormFieldError
                      message={form.formState.errors.durationMinutes?.message}
                    />
                  </div>
                </div>

                {/* Step 8 Room Reservation & Live Availability Slots */}
                <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor="apt-room">
                        Room Reservation (
                        {selectedDeptObj?.roomReservationMode === 'required'
                          ? 'Required by Dept'
                          : selectedDeptObj?.roomReservationMode ===
                              'auto_assign'
                            ? 'Auto-Assign Enabled'
                            : 'Optional'}
                        )
                      </Label>
                      <select
                        id="apt-room"
                        value={selectedRoomId}
                        onChange={(e) => setSelectedRoomId(e.target.value)}
                        className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                      >
                        <option value="">
                          {selectedDeptObj?.roomReservationMode === 'auto_assign'
                            ? 'Auto-assign available department room'
                            : 'No specific room / auto if configured'}
                        </option>
                        {eligibleRooms.map((rm) => (
                          <option key={rm.id} value={rm.id}>
                            {rm.roomCode} — {rm.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex flex-col justify-end text-xs text-muted-foreground">
                      <p>
                        Policy:{' '}
                        {
                          ROOM_RESERVATION_MODE_LABELS[
                            selectedDeptObj?.roomReservationMode ?? 'optional'
                          ]
                        }
                      </p>
                    </div>
                  </div>

                  {missingSchedules.length > 0 ? (
                    <Alert variant="destructive">
                      <AlertCircle className="size-4" aria-hidden="true" />
                      <AlertTitle>
                        Schedule Configuration Required Before Booking
                      </AlertTitle>
                      <AlertDescription className="space-y-2 text-xs">
                        <p>
                          Missing configuration:{' '}
                          <strong>{missingSchedules.join(', ')}</strong>. Ordinary
                          booking is blocked until configured in{' '}
                          <Link
                            to="/scheduling"
                            className="underline font-medium"
                          >
                            Schedules &amp; Availability
                          </Link>
                          .
                        </p>
                        {canOverrideUnconfigured ? (
                          <div className="space-y-2 rounded-md border border-destructive/40 bg-background/90 p-2.5 text-foreground">
                            <label className="flex items-center gap-2 font-medium">
                              <input
                                type="checkbox"
                                checked={overrideUnconfigured}
                                onChange={(e) =>
                                  setOverrideUnconfigured(e.target.checked)
                                }
                              />
                              <span>
                                Authorize Administrative Override (audited, does
                                not bypass conflicts or holidays)
                              </span>
                            </label>
                            {overrideUnconfigured ? (
                              <Input
                                value={overrideReason}
                                onChange={(e) =>
                                  setOverrideReason(e.target.value)
                                }
                                placeholder="Required override justification (min 5 characters)..."
                                aria-label="Administrative override reason"
                                className="h-8 text-xs"
                              />
                            ) : null}
                          </div>
                        ) : null}
                      </AlertDescription>
                    </Alert>
                  ) : null}

                  {slotsQuery.data && slotsQuery.data.length > 0 ? (
                    <div className="space-y-2">
                      <p className="text-xs font-medium text-foreground">
                        Available Slots (click to populate start time):
                      </p>
                      <div className="grid max-h-40 grid-cols-3 gap-1.5 overflow-y-auto sm:grid-cols-5">
                        {slotsQuery.data.map((slot) => {
                          const short = slot.slotStartTime.slice(0, 5);
                          const isSelected =
                            watchedStartTime?.slice(0, 5) === short;
                          return (
                            <button
                              key={slot.slotStartTime}
                              type="button"
                              disabled={!slot.isAvailable}
                              title={slot.blockerReason ?? 'Click to select'}
                              onClick={() => {
                                form.setValue('scheduledStartTime', short, {
                                  shouldValidate: true,
                                });
                              }}
                              className={`rounded border px-2 py-1 text-left font-mono text-xs transition ${
                                !slot.isAvailable
                                  ? 'cursor-not-allowed border-border bg-muted/50 text-muted-foreground line-through opacity-70'
                                  : isSelected
                                    ? 'border-primary bg-primary text-primary-foreground'
                                    : 'border-emerald-300 bg-emerald-50 text-emerald-950 hover:bg-emerald-100'
                              }`}
                            >
                              {short}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : !slotsQuery.isLoading && missingSchedules.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      No operating slot window found for this date. Configure
                      branch/department hours or special hours first.
                    </p>
                  ) : null}
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="apt-source">Booking Source</Label>
                    <select
                      id="apt-source"
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
                      {...form.register('bookingSource')}
                    >
                      <option value="reception">Reception Desk</option>
                      <option value="phone">Phone Call</option>
                      <option value="online_followup">Follow-Up</option>
                      <option value="referral">Referral</option>
                      <option value="walk_in_converted">
                        Scheduled from Walk-In
                      </option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="apt-reason">Reason for Appointment *</Label>
                    <Input
                      id="apt-reason"
                      placeholder="e.g. Root canal consultation / Dental cleaning"
                      {...form.register('reason')}
                    />
                    <FormFieldError
                      message={form.formState.errors.reason?.message}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="apt-notes">Administrative Notes</Label>
                  <Input
                    id="apt-notes"
                    placeholder="Optional notes for reception or preparation"
                    {...form.register('notes')}
                  />
                </div>

                <Button
                  type="submit"
                  disabled={
                    createMutation.isPending ||
                    !selectedPatientId ||
                    !effectiveBranchId ||
                    Boolean(selectedPatient && !activeRegAtBranch)
                  }
                >
                  {createMutation.isPending ? (
                    <>
                      <Loader2
                        className="mr-1.5 size-4 animate-spin"
                        aria-hidden="true"
                      />
                      Scheduling Appointment...
                    </>
                  ) : (
                    <>
                      <CalendarCheck2
                        className="mr-1.5 size-4"
                        aria-hidden="true"
                      />
                      Save Appointment
                    </>
                  )}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
