import { zodResolver } from '@hookform/resolvers/zod';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Search,
  ShieldAlert,
  UserCheck,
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
  useBranches,
} from '@/features/organization/hooks/useOrganizationQueries';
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
import type { CheckInPatientResult } from '@/types/reception';
import { generateIdempotencyKey } from '@/utils/idempotency';
import { useCheckInPatient } from '../hooks/useReceptionQueries';
import {
  checkInPatientSchema,
  type CheckInPatientFormValues,
} from '../schemas/reception.schemas';

interface WalkInCheckInPageProps {
  receptionService?: ReceptionService;
  patientService?: PatientService;
  organizationService?: OrganizationService;
}

export function WalkInCheckInPage({
  receptionService = supabaseReceptionService,
  patientService = supabasePatientService,
  organizationService = supabaseOrganizationService,
}: WalkInCheckInPageProps) {
  const [searchParams] = useSearchParams();
  const initialPatientId = searchParams.get('patientId') ?? '';
  const initialBranchId = searchParams.get('branchId') ?? '';

  const { hasPermission } = useAuth();
  const canCheckIn = hasPermission('visits.check_in');
  const canSearchPatients = hasPermission('patients.search');

  const branchesQuery = useBranches(organizationService, canCheckIn);
  const activeBranches = useMemo(
    () => (branchesQuery.data ?? []).filter((b) => b.isActive),
    [branchesQuery.data],
  );

  const [selectedBranchId, setSelectedBranchId] = useState(initialBranchId);
  const effectiveBranchId = selectedBranchId || activeBranches[0]?.id || '';
  const [selectedPatientId, setSelectedPatientId] = useState(initialPatientId);
  const [selectedDepartmentId, setSelectedDepartmentId] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [candidates, setCandidates] = useState<PatientCandidateMatch[]>([]);
  const [idempotencyKey, setIdempotencyKey] = useState(() =>
    generateIdempotencyKey('wlkchk'),
  );
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<CheckInPatientResult | null>(null);

  const departmentsQuery = useBranchDepartments(
    organizationService,
    effectiveBranchId,
    canCheckIn && Boolean(effectiveBranchId),
  );
  const patientProfileQuery = usePatientProfile(
    selectedPatientId || undefined,
    patientService,
    canCheckIn && Boolean(selectedPatientId),
  );
  const registrationsQuery = usePatientBranchRegistrations(
    selectedPatientId || undefined,
    patientService,
    canCheckIn && Boolean(selectedPatientId),
  );
  const searchMutation = useSearchPatientCandidates(patientService);
  const checkInMutation = useCheckInPatient(receptionService);

  const activeDepartments = useMemo(
    () => (departmentsQuery.data ?? []).filter((d) => d.isActive),
    [departmentsQuery.data],
  );
  const defaultDeptId = useMemo(() => {
    const triageOrReception = activeDepartments.find(
      (d) =>
        d.departmentType === 'triage' || d.departmentType === 'reception',
    );
    return triageOrReception?.id ?? activeDepartments[0]?.id ?? '';
  }, [activeDepartments]);
  const effectiveDepartmentId = selectedDepartmentId || defaultDeptId;

  const form = useForm<CheckInPatientFormValues>({
    resolver: zodResolver(checkInPatientSchema),
    defaultValues: {
      branchId: '00000000-0000-4000-8000-000000000000',
      patientId: '00000000-0000-4000-8000-000000000000',
      departmentId: '00000000-0000-4000-8000-000000000000',
      initialVisitStatus: 'checked_in',
      visitType: 'walk_in',
      chiefReason: '',
      notes: '',
      allowRepeatSameDayVisit: false,
      repeatVisitReason: '',
    },
  });

  const watchedAllowRepeat = useWatch({
    control: form.control,
    name: 'allowRepeatSameDayVisit',
  });

  if (!canCheckIn) {
    return (
      <Alert>
        <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
        <AlertTitle>Check-In Permission Required</AlertTitle>
        <AlertDescription>
          Requires active branch authorization with <code>visits.check_in</code>.
        </AlertDescription>
      </Alert>
    );
  }

  const activeReg = (registrationsQuery.data ?? []).find(
    (r) =>
      r.branchId === effectiveBranchId && r.registrationStatus === 'active',
  );
  const selectedPatient = patientProfileQuery.data ?? null;

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    const trimmed = searchQuery.trim();
    if (!trimmed) return;
    try {
      const results = await searchMutation.mutateAsync({
        branchId: effectiveBranchId || null,
        searchTerm: trimmed,
      });
      setCandidates(results);
    } catch (error) {
      setSubmitError(normalizeServiceError(error).message);
    }
  };

  const onSubmit = async (values: CheckInPatientFormValues) => {
    setSubmitError(null);
    if (!effectiveBranchId || !selectedPatientId || !effectiveDepartmentId) {
      setSubmitError('Select a branch, patient, and department first.');
      return;
    }
    try {
      const res = await checkInMutation.mutateAsync({
        branchId: effectiveBranchId,
        patientId: selectedPatientId,
        branchRegistrationId: activeReg?.id ?? null,
        departmentId: effectiveDepartmentId,
        initialVisitStatus: values.initialVisitStatus,
        visitType: values.visitType,
        chiefReason: values.chiefReason,
        notes: values.notes,
        allowRepeatSameDayVisit: values.allowRepeatSameDayVisit,
        repeatVisitReason: values.repeatVisitReason,
        idempotencyKey,
      });
      setResult(res);
    } catch (error) {
      setSubmitError(normalizeServiceError(error).message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <Button asChild variant="ghost" size="sm">
            <Link to="/reception">
              <ArrowLeft className="mr-1 size-4" aria-hidden="true" />
              Back to Reception Dashboard
            </Link>
          </Button>
          <h1 className="text-2xl font-semibold tracking-tight">
            Walk-In Arrival &amp; Check-In
          </h1>
          <p className="text-sm text-muted-foreground">
            Identify an arriving patient, confirm their active branch
            registration, and execute atomic visit check-in.
          </p>
        </div>

        <Button asChild variant="outline">
          <Link to="/patients/register">
            <UserPlus className="mr-1.5 size-4" aria-hidden="true" />
            New Patient Walk-In Registration
          </Link>
        </Button>
      </div>

      {result ? (
        <Card className="border-emerald-300 bg-emerald-50/50">
          <CardHeader>
            <div className="flex items-center gap-2 text-emerald-700">
              <CheckCircle2 className="size-5" aria-hidden="true" />
              <CardTitle>Patient Checked In</CardTitle>
            </div>
            <CardDescription>
              Actual attendance visit created and audited in PostgreSQL.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 rounded-lg border border-border bg-card p-4 sm:grid-cols-4">
              <div>
                <p className="text-xs text-muted-foreground">Visit Number</p>
                <p
                  className="font-mono text-base font-semibold"
                  data-testid="checkin-visit-number"
                >
                  {result.visitNumber}
                </p>
              </div>
              {result.queueNumber ? (
                <div>
                  <p className="text-xs text-muted-foreground">Queue Number</p>
                  <p
                    className="font-mono text-base font-bold text-primary"
                    data-testid="checkin-queue-number"
                  >
                    {result.queueNumber}
                  </p>
                </div>
              ) : null}
              <div>
                <p className="text-xs text-muted-foreground">Visit Status</p>
                <Badge>{result.visitStatus}</Badge>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Source</p>
                <Badge variant="outline">{result.visitSource}</Badge>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button asChild>
                <Link to="/reception/queue">Open Queue Board</Link>
              </Button>
              <Button asChild variant="outline">
                <Link to="/reception">Return to Reception Dashboard</Link>
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setResult(null);
                  setIdempotencyKey(generateIdempotencyKey('wlkchk'));
                }}
              >
                Check In Another Patient
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-1">
            <CardHeader>
              <CardTitle className="text-base">
                1. Identify Arriving Patient
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {branchesQuery.isLoading ? (
                <LoadingState label="Loading branches..." />
              ) : (
                <div className="space-y-1.5">
                  <Label htmlFor="chk-branch">Branch *</Label>
                  <select
                    id="chk-branch"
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
                  onSubmit={(e) => void handleSearch(e)}
                  className="flex gap-2"
                >
                  <Input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search ID, name, or phone..."
                    aria-label="Search arriving patient"
                  />
                  <Button
                    type="submit"
                    variant="outline"
                    aria-label="Search patients"
                    disabled={searchMutation.isPending}
                  >
                    <Search className="size-4" aria-hidden="true" />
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
                  {activeReg ? (
                    <Badge variant="secondary" className="font-mono text-xs">
                      Active Branch Reg: {activeReg.registrationNumber}
                    </Badge>
                  ) : !registrationsQuery.isLoading ? (
                    <div className="space-y-2 pt-1">
                      <p className="text-xs font-medium text-amber-700">
                        Missing active branch registration here. Link first:
                      </p>
                      <Button asChild size="sm" variant="outline">
                        <Link
                          to={`/patients/register?patientId=${selectedPatient.id}`}
                        >
                          Link Patient to Branch
                        </Link>
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {candidates.length > 0 ? (
                <PatientMatchList
                  candidates={candidates}
                  selectedPatientId={selectedPatientId}
                  onSelectCandidate={(c) => {
                    setSelectedPatientId(c.id);
                    form.setValue('patientId', c.id, { shouldValidate: true });
                  }}
                  actionLabel="Select for Check-In"
                />
              ) : !selectedPatientId ? (
                <EmptyState
                  title="Locate patient first"
                  description="Search existing records or register a new walk-in patient."
                />
              ) : null}
            </CardContent>
          </Card>

          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <UserCheck className="size-4 text-primary" aria-hidden="true" />
                2. Check-In Details &amp; Visit Activation
              </CardTitle>
              <CardDescription>
                Generates an atomic daily visit number and records attendance.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {submitError ? (
                <Alert variant="destructive" className="mb-4">
                  <AlertCircle className="size-4" aria-hidden="true" />
                  <AlertTitle>Check-In Failed</AlertTitle>
                  <AlertDescription>{submitError}</AlertDescription>
                </Alert>
              ) : null}

              <form
                onSubmit={form.handleSubmit(onSubmit)}
                noValidate
                className="space-y-4"
              >
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="wlk-dept">Initial Department *</Label>
                    <select
                      id="wlk-dept"
                      value={effectiveDepartmentId}
                      onChange={(e) => setSelectedDepartmentId(e.target.value)}
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
                    >
                      <option value="">Select department...</option>
                      {activeDepartments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="wlk-type">Visit Type</Label>
                    <select
                      id="wlk-type"
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
                      {...form.register('visitType')}
                    >
                      <option value="walk_in">Walk-In</option>
                      <option value="follow_up">Follow-Up</option>
                      <option value="emergency">Emergency</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="wlk-status">Initial Visit Status</Label>
                    <select
                      id="wlk-status"
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
                      {...form.register('initialVisitStatus')}
                    >
                      <option value="checked_in">Checked In</option>
                      <option value="awaiting_next_step">
                        Awaiting Next Step
                      </option>
                    </select>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="wlk-reason">Reason for Attendance</Label>
                    <Input
                      id="wlk-reason"
                      placeholder="e.g. Toothache / Initial dental checkup"
                      {...form.register('chiefReason')}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="wlk-notes">Reception Notes</Label>
                    <Input
                      id="wlk-notes"
                      placeholder="Optional administrative check-in note"
                      {...form.register('notes')}
                    />
                  </div>
                </div>

                <div className="space-y-2 rounded-md border border-border bg-muted/20 p-3 text-xs">
                  <label className="flex items-center gap-2 font-medium">
                    <input
                      type="checkbox"
                      {...form.register('allowRepeatSameDayVisit')}
                    />
                    <span>
                      Authorize intentional repeat same-day check-in (if patient
                      already has an active visit open today)
                    </span>
                  </label>
                  {watchedAllowRepeat ? (
                    <div className="space-y-1">
                      <Input
                        placeholder="Required documented reason (min 3 characters)..."
                        {...form.register('repeatVisitReason')}
                      />
                      <FormFieldError
                        message={
                          form.formState.errors.repeatVisitReason?.message
                        }
                      />
                    </div>
                  ) : null}
                </div>

                <Button
                  type="submit"
                  disabled={
                    checkInMutation.isPending ||
                    !selectedPatientId ||
                    !activeReg
                  }
                >
                  {checkInMutation.isPending ? (
                    <>
                      <Loader2
                        className="mr-1.5 size-4 animate-spin"
                        aria-hidden="true"
                      />
                      Checking In...
                    </>
                  ) : (
                    <>
                      <UserCheck
                        className="mr-1.5 size-4"
                        aria-hidden="true"
                      />
                      Check In Patient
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
