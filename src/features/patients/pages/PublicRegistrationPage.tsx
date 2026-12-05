import { zodResolver } from '@hookform/resolvers/zod';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { useRuntimeConfig } from '@/app/providers/RuntimeConfigProvider';
import { FormFieldError } from '@/components/forms/FormFieldError';
import { ConnectionStatusBadge } from '@/components/shared/ConnectionStatusBadge';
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
import { normalizeServiceError } from '@/services/api/client';
import {
  supabasePatientService,
  type PatientService,
} from '@/services/patients/patientService';
import type {
  OnlineRegistrationSubmissionResult,
  PublicRequestStatusResult,
} from '@/types/patient';
import { generateIdempotencyKey } from '@/utils/idempotency';
import { RegistrationStatusBadge } from '../components/RegistrationStatusBadge';
import {
  useCheckPublicRegistrationStatus,
  usePublicBranches,
  useSubmitOnlineRegistration,
} from '../hooks/usePatientQueries';
import {
  publicOnlineRegistrationSchema,
  publicStatusLookupSchema,
  type PublicOnlineRegistrationFormValues,
  type PublicStatusLookupFormValues,
} from '../schemas/patient.schemas';

interface PublicRegistrationPageProps {
  patientService?: PatientService;
}

type PublicViewTab = 'register' | 'status';

const STATUS_GUIDANCE: Record<string, string> = {
  submitted:
    'Your registration request was received and queued for review by reception at your selected clinic branch.',
  under_review:
    'Branch reception staff are currently reviewing and verifying your details.',
  awaiting_patient_information:
    'Reception requires additional clarification or missing information when you visit or contact the clinic.',
  duplicate_suspected:
    'Reception detected an existing patient record that may match yours and will confirm at the branch.',
  approved:
    'Your branch registration has been verified and approved. Please bring your reference number when you visit.',
  rejected:
    'This request could not be processed. Please contact branch reception for assistance.',
  cancelled: 'This registration request was cancelled.',
};

export function PublicRegistrationPage({
  patientService = supabasePatientService,
}: PublicRegistrationPageProps) {
  const runtimeConfig = useRuntimeConfig();
  const isBackendConfigured = runtimeConfig.backendConfigStatus === 'configured';

  const [activeTab, setActiveTab] = useState<PublicViewTab>('register');
  const [reviewValues, setReviewValues] =
    useState<PublicOnlineRegistrationFormValues | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() =>
    generateIdempotencyKey('reg'),
  );
  const [submissionResult, setSubmissionResult] =
    useState<OnlineRegistrationSubmissionResult | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [statusResult, setStatusResult] =
    useState<PublicRequestStatusResult | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  const branchesQuery = usePublicBranches(patientService, isBackendConfigured);
  const submitMutation = useSubmitOnlineRegistration(patientService);
  const statusMutation = useCheckPublicRegistrationStatus(patientService);

  const branches = useMemo(
    () => branchesQuery.data ?? [],
    [branchesQuery.data],
  );
  const branchNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of branches) {
      map.set(b.id, `${b.name} (${b.code})`);
    }
    return map;
  }, [branches]);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<PublicOnlineRegistrationFormValues>({
    resolver: zodResolver(publicOnlineRegistrationSchema),
    defaultValues: {
      branchId: '',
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
      preferredVisitNotes: '',
    },
  });

  const statusForm = useForm<PublicStatusLookupFormValues>({
    resolver: zodResolver(publicStatusLookupSchema),
    defaultValues: {
      referenceNumber: '',
      lookupCode: '',
    },
  });

  const handleProceedToReview = (values: PublicOnlineRegistrationFormValues) => {
    setSubmitError(null);
    setReviewValues(values);
  };

  const handleFinalSubmit = async () => {
    if (!reviewValues) return;
    setSubmitError(null);
    try {
      const result = await submitMutation.mutateAsync({
        branchId: reviewValues.branchId,
        firstName: reviewValues.firstName,
        middleName: reviewValues.middleName,
        lastName: reviewValues.lastName,
        dateOfBirth: reviewValues.dateOfBirth || undefined,
        sex: reviewValues.sex,
        phone: reviewValues.phone,
        alternativePhone: reviewValues.alternativePhone,
        email: reviewValues.email,
        city: reviewValues.city,
        subcity: reviewValues.subcity,
        addressLine: reviewValues.addressLine,
        emergencyContactName: reviewValues.emergencyContactName,
        emergencyContactPhone: reviewValues.emergencyContactPhone,
        emergencyContactRelation: reviewValues.emergencyContactRelation,
        preferredVisitNotes: reviewValues.preferredVisitNotes,
        idempotencyKey,
      });
      setSubmissionResult(result);
      setReviewValues(null);
    } catch (error) {
      setSubmitError(normalizeServiceError(error).message);
    }
  };

  const handleStartAnother = () => {
    setSubmissionResult(null);
    setReviewValues(null);
    setSubmitError(null);
    setIdempotencyKey(generateIdempotencyKey('reg'));
    reset();
  };

  const handleCheckStatus = async (values: PublicStatusLookupFormValues) => {
    setStatusError(null);
    setStatusResult(null);
    try {
      const result = await statusMutation.mutateAsync({
        referenceNumber: values.referenceNumber.trim().toUpperCase(),
        lookupCode: values.lookupCode.trim().toUpperCase(),
      });
      setStatusResult(result);
    } catch (error) {
      setStatusError(normalizeServiceError(error).message);
    }
  };

  const handleOpenLookupForSubmission = () => {
    if (!submissionResult) return;
    statusForm.setValue('referenceNumber', submissionResult.referenceNumber);
    if (submissionResult.lookupCode) {
      statusForm.setValue('lookupCode', submissionResult.lookupCode);
    }
    setActiveTab('status');
  };

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex size-9 items-center justify-center rounded-lg bg-primary text-sm font-semibold text-primary-foreground shadow-xs">
              DSD
            </div>
            <div>
              <p className="text-sm font-semibold leading-tight text-foreground">
                {runtimeConfig.appName}
              </p>
              <p className="text-xs text-muted-foreground">
                Public Online Patient Self-Registration
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <ConnectionStatusBadge />
            <Button asChild variant="outline" size="sm">
              <Link to="/login">Staff Sign In</Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-4 py-6 sm:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant={activeTab === 'register' ? 'default' : 'outline'}
            onClick={() => setActiveTab('register')}
          >
            New Registration Request
          </Button>
          <Button
            type="button"
            variant={activeTab === 'status' ? 'default' : 'outline'}
            onClick={() => setActiveTab('status')}
          >
            Check Request Status
          </Button>
        </div>

        {!isBackendConfigured ? (
          <Alert variant="destructive">
            <AlertCircle className="size-4" aria-hidden="true" />
            <AlertTitle>Registration Service Unavailable</AlertTitle>
            <AlertDescription>
              Backend connection environment variables are not configured.
            </AlertDescription>
          </Alert>
        ) : null}

        {activeTab === 'register' ? (
          submissionResult ? (
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2 text-emerald-700">
                  <CheckCircle2 className="size-5" aria-hidden="true" />
                  <CardTitle>Registration Request Submitted</CardTitle>
                </div>
                <CardDescription>
                  Routed to{' '}
                  <strong>
                    {submissionResult.branchName} ({submissionResult.branchCode})
                  </strong>{' '}
                  reception verification queue.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-3 rounded-lg border border-border bg-muted/30 p-4 sm:grid-cols-2">
                  <div>
                    <p className="text-xs text-muted-foreground">
                      Reference Number
                    </p>
                    <p
                      className="font-mono text-base font-semibold text-foreground"
                      data-testid="submission-reference-number"
                    >
                      {submissionResult.referenceNumber}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">
                      Verification Secret Code (save safely)
                    </p>
                    <p
                      className="font-mono text-base font-semibold text-foreground"
                      data-testid="submission-lookup-code"
                    >
                      {submissionResult.lookupCode ?? 'Already issued'}
                    </p>
                  </div>
                </div>

                <Alert>
                  <ShieldCheck
                    className="size-4 text-primary"
                    aria-hidden="true"
                  />
                  <AlertTitle>Important: Not Yet Verified or Checked In</AlertTitle>
                  <AlertDescription>
                    Submitting this form does not mean your registration has been
                    verified or converted into an active clinic visit. Reception at{' '}
                    {submissionResult.branchName} must verify your details first.
                  </AlertDescription>
                </Alert>

                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleOpenLookupForSubmission}
                  >
                    Check Request Status
                  </Button>
                  <Button type="button" onClick={handleStartAnother}>
                    Submit Another Request
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : reviewValues ? (
            <Card>
              <CardHeader>
                <CardTitle>Review Your Information</CardTitle>
                <CardDescription>
                  Please verify your branch and personal details before submitting.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                {submitError ? (
                  <Alert variant="destructive">
                    <AlertCircle className="size-4" aria-hidden="true" />
                    <AlertTitle>Submission Failed</AlertTitle>
                    <AlertDescription>{submitError}</AlertDescription>
                  </Alert>
                ) : null}

                <dl className="grid gap-3 rounded-lg border border-border p-4 sm:grid-cols-2">
                  <div>
                    <dt className="text-xs text-muted-foreground">Branch</dt>
                    <dd className="font-medium">
                      {branchNameById.get(reviewValues.branchId) ??
                        reviewValues.branchId}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Full Name</dt>
                    <dd className="font-medium">
                      {[
                        reviewValues.firstName,
                        reviewValues.middleName,
                        reviewValues.lastName,
                      ]
                        .filter(Boolean)
                        .join(' ')}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      Primary Phone
                    </dt>
                    <dd className="font-medium">{reviewValues.phone}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      Date of Birth / Sex
                    </dt>
                    <dd className="font-medium">
                      {reviewValues.dateOfBirth || 'Not provided'} ·{' '}
                      {reviewValues.sex}
                    </dd>
                  </div>
                  {reviewValues.city || reviewValues.addressLine ? (
                    <div className="sm:col-span-2">
                      <dt className="text-xs text-muted-foreground">Address</dt>
                      <dd className="font-medium">
                        {[
                          reviewValues.addressLine,
                          reviewValues.subcity,
                          reviewValues.city,
                        ]
                          .filter(Boolean)
                          .join(', ')}
                      </dd>
                    </div>
                  ) : null}
                  {reviewValues.emergencyContactName ||
                  reviewValues.emergencyContactPhone ? (
                    <div className="sm:col-span-2">
                      <dt className="text-xs text-muted-foreground">
                        Emergency Contact
                      </dt>
                      <dd className="font-medium">
                        {[
                          reviewValues.emergencyContactName,
                          reviewValues.emergencyContactRelation,
                          reviewValues.emergencyContactPhone,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </dd>
                    </div>
                  ) : null}
                </dl>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setReviewValues(null)}
                    disabled={submitMutation.isPending}
                  >
                    <ArrowLeft className="mr-1.5 size-4" aria-hidden="true" />
                    Back to Edit
                  </Button>
                  <Button
                    type="button"
                    onClick={() => void handleFinalSubmit()}
                    disabled={submitMutation.isPending}
                  >
                    {submitMutation.isPending ? (
                      <>
                        <Loader2
                          className="mr-2 size-4 animate-spin"
                          aria-hidden="true"
                        />
                        Submitting...
                      </>
                    ) : (
                      <>
                        <ClipboardCheck
                          className="mr-2 size-4"
                          aria-hidden="true"
                        />
                        Confirm &amp; Submit Request
                      </>
                    )}
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h1 className="text-lg font-semibold">
                    Online Patient Registration
                  </h1>
                </CardTitle>
                <CardDescription>
                  Select your preferred clinic branch and enter your personal and
                  contact information. Reception staff will review and verify your
                  registration.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {branchesQuery.isError ? (
                  <Alert variant="destructive" className="mb-4">
                    <AlertCircle className="size-4" aria-hidden="true" />
                    <AlertTitle>Unable to Load Branches</AlertTitle>
                    <AlertDescription>
                      {normalizeServiceError(branchesQuery.error).message}
                    </AlertDescription>
                  </Alert>
                ) : null}

                <form
                  onSubmit={handleSubmit(handleProceedToReview)}
                  noValidate
                  className="space-y-4"
                >
                  <div className="space-y-1.5">
                    <Label htmlFor="pub-branch">Preferred Clinic Branch *</Label>
                    <select
                      id="pub-branch"
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      {...register('branchId')}
                    >
                      <option value="">Select a branch...</option>
                      {branches.map((branch) => (
                        <option key={branch.id} value={branch.id}>
                          {branch.name} ({branch.code})
                          {branch.city ? ` — ${branch.city}` : ''}
                        </option>
                      ))}
                    </select>
                    <FormFieldError message={errors.branchId?.message} />
                  </div>

                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="pub-first-name">First Name *</Label>
                      <Input
                        id="pub-first-name"
                        placeholder="e.g. Abebe"
                        {...register('firstName')}
                      />
                      <FormFieldError message={errors.firstName?.message} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="pub-middle-name">Middle Name</Label>
                      <Input
                        id="pub-middle-name"
                        placeholder="Optional"
                        {...register('middleName')}
                      />
                      <FormFieldError message={errors.middleName?.message} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="pub-last-name">Last Name *</Label>
                      <Input
                        id="pub-last-name"
                        placeholder="e.g. Bikila"
                        {...register('lastName')}
                      />
                      <FormFieldError message={errors.lastName?.message} />
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="pub-phone">Primary Phone *</Label>
                      <Input
                        id="pub-phone"
                        type="tel"
                        placeholder="+251911000000"
                        {...register('phone')}
                      />
                      <FormFieldError message={errors.phone?.message} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="pub-dob">Date of Birth</Label>
                      <Input id="pub-dob" type="date" {...register('dateOfBirth')} />
                      <FormFieldError message={errors.dateOfBirth?.message} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="pub-sex">Sex</Label>
                      <select
                        id="pub-sex"
                        className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        {...register('sex')}
                      >
                        <option value="unknown">Prefer not to specify</option>
                        <option value="female">Female</option>
                        <option value="male">Male</option>
                        <option value="other">Other</option>
                      </select>
                      <FormFieldError message={errors.sex?.message} />
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="pub-alt-phone">Alternative Phone</Label>
                      <Input
                        id="pub-alt-phone"
                        type="tel"
                        placeholder="Optional"
                        {...register('alternativePhone')}
                      />
                      <FormFieldError
                        message={errors.alternativePhone?.message}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="pub-email">Email</Label>
                      <Input
                        id="pub-email"
                        type="email"
                        placeholder="Optional"
                        {...register('email')}
                      />
                      <FormFieldError message={errors.email?.message} />
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="pub-city">City</Label>
                      <Input id="pub-city" {...register('city')} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="pub-subcity">Sub-City / Woreda</Label>
                      <Input id="pub-subcity" {...register('subcity')} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="pub-address">Address Line</Label>
                      <Input id="pub-address" {...register('addressLine')} />
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="pub-emg-name">Emergency Contact Name</Label>
                      <Input
                        id="pub-emg-name"
                        {...register('emergencyContactName')}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="pub-emg-phone">
                        Emergency Contact Phone
                      </Label>
                      <Input
                        id="pub-emg-phone"
                        type="tel"
                        {...register('emergencyContactPhone')}
                      />
                      <FormFieldError
                        message={errors.emergencyContactPhone?.message}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="pub-emg-rel">Relationship</Label>
                      <Input
                        id="pub-emg-rel"
                        placeholder="e.g. Spouse / Parent"
                        {...register('emergencyContactRelation')}
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="pub-notes">Notes for Reception (Optional)</Label>
                    <Input
                      id="pub-notes"
                      placeholder="Preferred visit day or special assistance note"
                      {...register('preferredVisitNotes')}
                    />
                  </div>

                  <Button type="submit" disabled={!isBackendConfigured}>
                    Review Registration Details
                  </Button>
                </form>
              </CardContent>
            </Card>
          )
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>Check Online Registration Status</CardTitle>
              <CardDescription>
                Enter both your reference number and the one-time verification
                code issued at submission. No personal medical or contact data is
                exposed publicly.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form
                onSubmit={statusForm.handleSubmit(handleCheckStatus)}
                noValidate
                className="grid gap-4 sm:grid-cols-3 sm:items-end"
              >
                <div className="space-y-1.5">
                  <Label htmlFor="status-ref">Reference Number *</Label>
                  <Input
                    id="status-ref"
                    placeholder="REG-20261202-00001-AA"
                    {...statusForm.register('referenceNumber')}
                  />
                  <FormFieldError
                    message={statusForm.formState.errors.referenceNumber?.message}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="status-code">Verification Code *</Label>
                  <Input
                    id="status-code"
                    placeholder="10-character code"
                    {...statusForm.register('lookupCode')}
                  />
                  <FormFieldError
                    message={statusForm.formState.errors.lookupCode?.message}
                  />
                </div>
                <Button
                  type="submit"
                  disabled={!isBackendConfigured || statusMutation.isPending}
                >
                  {statusMutation.isPending ? (
                    <Loader2
                      className="mr-2 size-4 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <Search className="mr-2 size-4" aria-hidden="true" />
                  )}
                  Check Status
                </Button>
              </form>

              {statusError ? (
                <Alert variant="destructive">
                  <AlertCircle className="size-4" aria-hidden="true" />
                  <AlertTitle>Status Check Failed</AlertTitle>
                  <AlertDescription>{statusError}</AlertDescription>
                </Alert>
              ) : null}

              {statusResult ? (
                <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-sm font-semibold">
                      {statusResult.referenceNumber}
                    </span>
                    <RegistrationStatusBadge status={statusResult.requestStatus} />
                  </div>
                  <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                    <span>
                      Branch:{' '}
                      <Badge variant="outline">
                        {statusResult.branchName} ({statusResult.branchCode})
                      </Badge>
                    </span>
                    <span>
                      Submitted:{' '}
                      {new Date(statusResult.submittedAt).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-sm text-foreground">
                    {STATUS_GUIDANCE[statusResult.requestStatus] ??
                      'Your registration status is being processed by clinic reception.'}
                  </p>
                </div>
              ) : null}
            </CardContent>
          </Card>
        )}
      </main>
    </div>
  );
}
