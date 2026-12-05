import { zodResolver } from '@hookform/resolvers/zod';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Search,
  ShieldAlert,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { useState } from 'react';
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
import { useBranches } from '@/features/organization/hooks/useOrganizationQueries';
import { normalizeServiceError } from '@/services/api/client';
import {
  supabaseOrganizationService,
  type OrganizationService,
} from '@/services/organization/organizationService';
import {
  supabasePatientService,
  type PatientService,
} from '@/services/patients/patientService';
import type {
  MinimalVisitType,
  PatientCandidateMatch,
  WalkInRegistrationResult,
} from '@/types/patient';
import { PatientMatchList } from '../components/PatientMatchList';
import {
  usePatientProfile,
  useSearchPatientCandidates,
  useWalkInRegistration,
} from '../hooks/usePatientQueries';
import {
  walkInNewPatientSchema,
  type WalkInNewPatientFormValues,
} from '../schemas/patient.schemas';

interface WalkInRegistrationPageProps {
  patientService?: PatientService;
  organizationService?: OrganizationService;
}

type RegistrationMode = 'create_new' | 'link_existing';

export function WalkInRegistrationPage({
  patientService = supabasePatientService,
  organizationService = supabaseOrganizationService,
}: WalkInRegistrationPageProps) {
  const [searchParams] = useSearchParams();
  const initialPatientId = searchParams.get('patientId');

  const { hasPermission } = useAuth();
  const canCreateRegistration = hasPermission('patient_registrations.create');
  const canSearchPatients = hasPermission('patients.search');
  const canCreatePatient = hasPermission('patients.create');
  const canCreateVisit = hasPermission('visits.create');

  const branchesQuery = useBranches(
    organizationService,
    canCreateRegistration,
  );
  const preselectedPatientQuery = usePatientProfile(
    initialPatientId ?? undefined,
    patientService,
    Boolean(initialPatientId && canCreateRegistration),
  );
  const searchMutation = useSearchPatientCandidates(patientService);
  const walkInMutation = useWalkInRegistration(patientService);

  const [mode, setMode] = useState<RegistrationMode>(
    initialPatientId ? 'link_existing' : 'create_new',
  );
  const [selectedExistingId, setSelectedExistingId] = useState<string | null>(
    initialPatientId,
  );
  const [selectedBranchForExisting, setSelectedBranchForExisting] =
    useState<string>('');
  const [existingSearchQuery, setExistingSearchQuery] = useState('');
  const [existingCandidates, setExistingCandidates] = useState<
    PatientCandidateMatch[]
  >([]);
  const [createVisitForExisting, setCreateVisitForExisting] = useState(true);
  const [visitTypeForExisting, setVisitTypeForExisting] =
    useState<MinimalVisitType>('walk_in');
  const [existingNotes, setExistingNotes] = useState('');

  const [duplicateCheckedMatches, setDuplicateCheckedMatches] = useState<
    PatientCandidateMatch[] | null
  >(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [result, setResult] = useState<WalkInRegistrationResult | null>(null);

  const activeBranches = (branchesQuery.data ?? []).filter((b) => b.isActive);
  const resolvedExistingBranchId =
    selectedBranchForExisting || activeBranches[0]?.id || '';

  const form = useForm<WalkInNewPatientFormValues>({
    resolver: zodResolver(walkInNewPatientSchema),
    defaultValues: {
      branchId: activeBranches[0]?.id ?? '',
      firstName: '',
      middleName: '',
      lastName: '',
      dateOfBirth: '',
      sex: 'unknown',
      phone: '',
      alternativePhone: '',
      email: '',
      city: '',
      subcity: '',
      addressLine: '',
      emergencyContactName: '',
      emergencyContactPhone: '',
      emergencyContactRelation: '',
      registrationNotes: '',
      duplicateReviewNotes: '',
      confirmDistinctDespiteMatches: false,
      createInitialVisit: canCreateVisit,
      visitType: 'walk_in',
      visitNotes: '',
    },
  });

  const watchedBranchId = useWatch({
    control: form.control,
    name: 'branchId',
  });
  const watchedCreateVisit = useWatch({
    control: form.control,
    name: 'createInitialVisit',
  });
  const watchedConfirmDistinct = useWatch({
    control: form.control,
    name: 'confirmDistinctDespiteMatches',
  });

  if (!canCreateRegistration) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">
          Walk-In Patient Registration
        </h1>
        <Alert>
          <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
          <AlertTitle>Registration Permission Required</AlertTitle>
          <AlertDescription>
            Requires active branch authorization with{' '}
            <code>patient_registrations.create</code>.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  const effectiveNewBranchId = watchedBranchId || activeBranches[0]?.id || '';

  const handleDuplicateCheckForNew = async () => {
    setActionError(null);
    const values = form.getValues();
    try {
      const matches = await searchMutation.mutateAsync({
        branchId: effectiveNewBranchId || null,
        firstName: values.firstName,
        middleName: values.middleName,
        lastName: values.lastName,
        phone: values.phone,
        alternativePhone: values.alternativePhone,
        dateOfBirth: values.dateOfBirth || undefined,
      });
      setDuplicateCheckedMatches(matches);
    } catch (error) {
      setActionError(normalizeServiceError(error).message);
    }
  };

  const handleSwitchToExisting = (candidate: PatientCandidateMatch) => {
    setSelectedExistingId(candidate.id);
    setExistingCandidates((prev) =>
      prev.some((c) => c.id === candidate.id) ? prev : [candidate, ...prev],
    );
    if (effectiveNewBranchId) {
      setSelectedBranchForExisting(effectiveNewBranchId);
    }
    setMode('link_existing');
  };

  const handleSearchExisting = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    const trimmed = existingSearchQuery.trim();
    if (!trimmed) return;
    try {
      const matches = await searchMutation.mutateAsync({
        branchId: resolvedExistingBranchId || null,
        searchTerm: trimmed,
      });
      setExistingCandidates(matches);
    } catch (error) {
      setActionError(normalizeServiceError(error).message);
    }
  };

  const handleSubmitExisting = async () => {
    if (!selectedExistingId || !resolvedExistingBranchId) return;
    setActionError(null);
    try {
      const res = await walkInMutation.mutateAsync({
        branchId: resolvedExistingBranchId,
        mode: 'link_existing_patient',
        existingPatientId: selectedExistingId,
        registrationNotes: existingNotes,
        createInitialVisit: canCreateVisit && createVisitForExisting,
        visitType: visitTypeForExisting,
        visitNotes: existingNotes,
      });
      setResult(res);
    } catch (error) {
      setActionError(normalizeServiceError(error).message);
    }
  };

  const handleSubmitNew = async (values: WalkInNewPatientFormValues) => {
    const branchId = values.branchId || effectiveNewBranchId;
    if (!branchId) {
      setActionError('Select an authorized branch first.');
      return;
    }
    setActionError(null);
    try {
      const res = await walkInMutation.mutateAsync({
        branchId,
        mode: 'create_new_patient',
        firstName: values.firstName,
        middleName: values.middleName,
        lastName: values.lastName,
        dateOfBirth: values.dateOfBirth || undefined,
        sex: values.sex,
        phone: values.phone,
        alternativePhone: values.alternativePhone,
        email: values.email,
        city: values.city,
        subcity: values.subcity,
        addressLine: values.addressLine,
        emergencyContactName: values.emergencyContactName,
        emergencyContactPhone: values.emergencyContactPhone,
        emergencyContactRelation: values.emergencyContactRelation,
        registrationNotes: values.registrationNotes,
        confirmDistinctDespiteMatches: values.confirmDistinctDespiteMatches,
        duplicateReviewNotes: values.duplicateReviewNotes,
        createInitialVisit: canCreateVisit && values.createInitialVisit,
        visitType: values.visitType,
        visitNotes: values.visitNotes,
      });
      setResult(res);
    } catch (error) {
      setActionError(normalizeServiceError(error).message);
    }
  };

  const hasMatches = (duplicateCheckedMatches?.length ?? 0) > 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            Walk-In Reception Registration
          </h1>
          <p className="text-sm text-muted-foreground">
            Search and link existing global patients before creating any new
            permanent ID. Supports immediate branch registration and optional
            initial walk-in visit numbering.
          </p>
        </div>

        <Button asChild variant="outline">
          <Link to="/patients">Back to Patient Search</Link>
        </Button>
      </div>

      {result ? (
        <Card className="border-emerald-300 bg-emerald-50/50">
          <CardHeader>
            <div className="flex items-center gap-2 text-emerald-700">
              <CheckCircle2 className="size-5" aria-hidden="true" />
              <CardTitle>Walk-In Registration Confirmed</CardTitle>
            </div>
            <CardDescription>
              Saved in PostgreSQL and recorded in immutable audit history.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 rounded-lg border border-border bg-card p-4 sm:grid-cols-3">
              <div>
                <p className="text-xs text-muted-foreground">
                  Permanent Patient ID
                </p>
                <p
                  className="font-mono text-base font-semibold"
                  data-testid="walkin-patient-number"
                >
                  {result.patientNumber}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">
                  Branch Registration ID
                </p>
                <p
                  className="font-mono text-base font-semibold"
                  data-testid="walkin-registration-number"
                >
                  {result.registrationNumber}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">
                  Initial Visit ID
                </p>
                <p
                  className="font-mono text-base font-semibold"
                  data-testid="walkin-visit-number"
                >
                  {result.visitNumber ?? 'Not created (registration only)'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button asChild>
                <Link to={`/patients/${result.patientId}`}>
                  Open Patient Profile
                </Link>
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setResult(null);
                  setDuplicateCheckedMatches(null);
                  form.reset();
                }}
              >
                Register Another Patient
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant={mode === 'link_existing' ? 'default' : 'outline'}
              onClick={() => setMode('link_existing')}
            >
              <UserCheck className="mr-1.5 size-4" aria-hidden="true" />
              Link Existing Patient
            </Button>
            {canCreatePatient ? (
              <Button
                type="button"
                variant={mode === 'create_new' ? 'default' : 'outline'}
                onClick={() => setMode('create_new')}
              >
                <UserPlus className="mr-1.5 size-4" aria-hidden="true" />
                Register New Walk-In Patient
              </Button>
            ) : null}
          </div>

          {actionError ? (
            <Alert variant="destructive">
              <AlertCircle className="size-4" aria-hidden="true" />
              <AlertTitle>Registration Error</AlertTitle>
              <AlertDescription>{actionError}</AlertDescription>
            </Alert>
          ) : null}

          {branchesQuery.isLoading ? (
            <LoadingState label="Loading branches available to your reception role..." />
          ) : mode === 'link_existing' ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Link Existing Global Patient to Branch
                </CardTitle>
                <CardDescription>
                  Select an authorized branch and search by Patient ID, Branch
                  Registration ID, name, or phone.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="existing-branch">Target Branch *</Label>
                    <select
                      id="existing-branch"
                      value={resolvedExistingBranchId}
                      onChange={(e) =>
                        setSelectedBranchForExisting(e.target.value)
                      }
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    >
                      {activeBranches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name} ({b.code})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {preselectedPatientQuery.data ? (
                  <div className="rounded-lg border border-primary/40 bg-primary/5 p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold">
                          {preselectedPatientQuery.data.fullName}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          <Badge variant="outline" className="mr-2">
                            {preselectedPatientQuery.data.patientNumber}
                          </Badge>
                          Phone: {preselectedPatientQuery.data.phone}
                        </p>
                      </div>
                      <Badge variant="default">Preselected</Badge>
                    </div>
                  </div>
                ) : null}

                {canSearchPatients ? (
                  <form
                    onSubmit={(e) => void handleSearchExisting(e)}
                    className="flex flex-wrap gap-2"
                  >
                    <Input
                      value={existingSearchQuery}
                      onChange={(e) => setExistingSearchQuery(e.target.value)}
                      placeholder="Search existing patient by ID, registration number, name, or phone..."
                      className="min-w-[220px] flex-1"
                      aria-label="Search existing patients for walk-in"
                    />
                    <Button
                      type="submit"
                      variant="outline"
                      disabled={searchMutation.isPending}
                    >
                      {searchMutation.isPending ? (
                        <Loader2
                          className="mr-1.5 size-4 animate-spin"
                          aria-hidden="true"
                        />
                      ) : (
                        <Search className="mr-1.5 size-4" aria-hidden="true" />
                      )}
                      Find Patient
                    </Button>
                  </form>
                ) : null}

                {existingCandidates.length > 0 ? (
                  <PatientMatchList
                    candidates={existingCandidates}
                    selectedPatientId={selectedExistingId}
                    onSelectCandidate={(c) => setSelectedExistingId(c.id)}
                  />
                ) : !preselectedPatientQuery.data ? (
                  <EmptyState
                    title="Search for an existing patient"
                    description="Enter a Patient ID (DSD-P-*), registration number, name, or phone above."
                  />
                ) : null}

                {selectedExistingId ? (
                  <div className="space-y-4 rounded-lg border border-border bg-muted/20 p-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="existing-reg-notes">
                        Registration / Visit Notes
                      </Label>
                      <Input
                        id="existing-reg-notes"
                        value={existingNotes}
                        onChange={(e) => setExistingNotes(e.target.value)}
                        placeholder="Optional walk-in registration note"
                      />
                    </div>

                    {canCreateVisit ? (
                      <div className="flex flex-wrap items-center gap-4">
                        <label className="flex items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            checked={createVisitForExisting}
                            onChange={(e) =>
                              setCreateVisitForExisting(e.target.checked)
                            }
                          />
                          <span>
                            Create initial minimal walk-in visit record now
                          </span>
                        </label>
                        {createVisitForExisting ? (
                          <select
                            value={visitTypeForExisting}
                            onChange={(e) =>
                              setVisitTypeForExisting(
                                e.target.value as MinimalVisitType,
                              )
                            }
                            aria-label="Visit type"
                            className="flex h-8 rounded-md border border-input bg-background px-2 text-xs"
                          >
                            <option value="walk_in">Walk-In</option>
                            <option value="follow_up">Follow-Up</option>
                            <option value="emergency">Emergency</option>
                          </select>
                        ) : null}
                      </div>
                    ) : null}

                    <Button
                      type="button"
                      onClick={() => void handleSubmitExisting()}
                      disabled={
                        walkInMutation.isPending || !resolvedExistingBranchId
                      }
                    >
                      {walkInMutation.isPending ? (
                        <Loader2
                          className="mr-1.5 size-4 animate-spin"
                          aria-hidden="true"
                        />
                      ) : (
                        <CheckCircle2
                          className="mr-1.5 size-4"
                          aria-hidden="true"
                        />
                      )}
                      Confirm Walk-In Branch Registration
                    </Button>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  New Walk-In Patient Registration
                </CardTitle>
                <CardDescription>
                  Check for possible duplicates before creating a new global
                  patient identity (<code>DSD-P-*</code>).
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form
                  onSubmit={form.handleSubmit(handleSubmitNew)}
                  noValidate
                  className="space-y-4"
                >
                  <div className="space-y-1.5">
                    <Label htmlFor="walkin-branch">Target Branch *</Label>
                    <select
                      id="walkin-branch"
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      value={effectiveNewBranchId}
                      onChange={(e) =>
                        form.setValue('branchId', e.target.value, {
                          shouldValidate: true,
                        })
                      }
                    >
                      {activeBranches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name} ({b.code})
                        </option>
                      ))}
                    </select>
                    <FormFieldError
                      message={form.formState.errors.branchId?.message}
                    />
                  </div>

                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="walkin-first-name">First Name *</Label>
                      <Input
                        id="walkin-first-name"
                        {...form.register('firstName')}
                      />
                      <FormFieldError
                        message={form.formState.errors.firstName?.message}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="walkin-middle-name">Middle Name</Label>
                      <Input
                        id="walkin-middle-name"
                        {...form.register('middleName')}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="walkin-last-name">Last Name *</Label>
                      <Input
                        id="walkin-last-name"
                        {...form.register('lastName')}
                      />
                      <FormFieldError
                        message={form.formState.errors.lastName?.message}
                      />
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="walkin-phone">Primary Phone *</Label>
                      <Input
                        id="walkin-phone"
                        type="tel"
                        {...form.register('phone')}
                      />
                      <FormFieldError
                        message={form.formState.errors.phone?.message}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="walkin-dob">Date of Birth</Label>
                      <Input
                        id="walkin-dob"
                        type="date"
                        {...form.register('dateOfBirth')}
                      />
                      <FormFieldError
                        message={form.formState.errors.dateOfBirth?.message}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="walkin-sex">Sex</Label>
                      <select
                        id="walkin-sex"
                        className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        {...form.register('sex')}
                      >
                        <option value="unknown">Unknown</option>
                        <option value="female">Female</option>
                        <option value="male">Male</option>
                        <option value="other">Other</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="walkin-alt-phone">Alternative Phone</Label>
                      <Input
                        id="walkin-alt-phone"
                        type="tel"
                        {...form.register('alternativePhone')}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="walkin-email">Email</Label>
                      <Input
                        id="walkin-email"
                        type="email"
                        {...form.register('email')}
                      />
                    </div>
                  </div>

                  {canSearchPatients ? (
                    <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-medium">
                            Duplicate Prevention Check
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Search existing records by entered name, phone, and
                            date of birth before minting a new ID.
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void handleDuplicateCheckForNew()}
                          disabled={searchMutation.isPending}
                        >
                          {searchMutation.isPending ? (
                            <Loader2
                              className="mr-1.5 size-4 animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <Search
                              className="mr-1.5 size-4"
                              aria-hidden="true"
                            />
                          )}
                          Check Existing Patients
                        </Button>
                      </div>

                      {hasMatches && duplicateCheckedMatches ? (
                        <div className="space-y-3">
                          <Alert>
                            <AlertTriangle
                              className="size-4 text-amber-600"
                              aria-hidden="true"
                            />
                            <AlertTitle>
                              {duplicateCheckedMatches.length} Possible Existing
                              Match(es) Found
                            </AlertTitle>
                            <AlertDescription>
                              Link an existing record if this is the same
                              patient, or explicitly confirm they are a distinct
                              person (e.g., family member sharing a phone).
                            </AlertDescription>
                          </Alert>

                          <PatientMatchList
                            candidates={duplicateCheckedMatches}
                            onSelectCandidate={handleSwitchToExisting}
                            actionLabel="Use Existing Patient"
                          />

                          <label className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50/60 p-3 text-xs">
                            <input
                              type="checkbox"
                              {...form.register('confirmDistinctDespiteMatches')}
                              className="mt-0.5"
                            />
                            <span>
                              I reviewed the suspected matches above and confirm
                              this is a <strong>distinct person</strong>.
                            </span>
                          </label>

                          <div className="space-y-1.5">
                            <Label htmlFor="walkin-dup-notes">
                              Duplicate Review Decision Notes
                            </Label>
                            <Input
                              id="walkin-dup-notes"
                              placeholder="e.g. Different DOB and identity; shares family phone"
                              {...form.register('duplicateReviewNotes')}
                            />
                          </div>
                        </div>
                      ) : duplicateCheckedMatches !== null ? (
                        <p className="text-xs text-emerald-700">
                          No existing patient matches found for entered details.
                        </p>
                      ) : null}
                    </div>
                  ) : null}

                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="walkin-city">City</Label>
                      <Input id="walkin-city" {...form.register('city')} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="walkin-emg-name">Emergency Contact</Label>
                      <Input
                        id="walkin-emg-name"
                        {...form.register('emergencyContactName')}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="walkin-emg-phone">Emergency Phone</Label>
                      <Input
                        id="walkin-emg-phone"
                        {...form.register('emergencyContactPhone')}
                      />
                    </div>
                  </div>

                  {canCreateVisit ? (
                    <div className="space-y-3 rounded-lg border border-border p-4">
                      <div className="flex flex-wrap items-center gap-4">
                        <label className="flex items-center gap-2 text-sm font-medium">
                          <input
                            type="checkbox"
                            {...form.register('createInitialVisit')}
                          />
                          <span>
                            Create initial minimal walk-in visit record (
                            <code>YYYYMMDD-NNNNN-BRANCH</code>)
                          </span>
                        </label>
                        {watchedCreateVisit ? (
                          <select
                            {...form.register('visitType')}
                            aria-label="Initial visit type"
                            className="flex h-8 rounded-md border border-input bg-background px-2 text-xs"
                          >
                            <option value="walk_in">Walk-In</option>
                            <option value="emergency">Emergency</option>
                            <option value="follow_up">Follow-Up</option>
                          </select>
                        ) : null}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Creates a registered visit identifier only. Check-in,
                        triage routing, and live queues belong to Phase 3.
                      </p>
                    </div>
                  ) : null}

                  <Button
                    type="submit"
                    disabled={
                      walkInMutation.isPending ||
                      (hasMatches && !watchedConfirmDistinct)
                    }
                  >
                    {walkInMutation.isPending ? (
                      <>
                        <Loader2
                          className="mr-1.5 size-4 animate-spin"
                          aria-hidden="true"
                        />
                        Saving Registration...
                      </>
                    ) : (
                      <>
                        <UserPlus
                          className="mr-1.5 size-4"
                          aria-hidden="true"
                        />
                        Complete Walk-In Registration
                      </>
                    )}
                  </Button>
                </form>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
