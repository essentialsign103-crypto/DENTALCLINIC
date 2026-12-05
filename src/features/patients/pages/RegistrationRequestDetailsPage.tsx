import { zodResolver } from '@hookform/resolvers/zod';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Search,
  ShieldAlert,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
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
  ApproveRegistrationResult,
  PatientCandidateMatch,
  RegistrationRequestStatus,
} from '@/types/patient';
import { PatientMatchList } from '../components/PatientMatchList';
import { RegistrationStatusBadge } from '../components/RegistrationStatusBadge';
import {
  useApproveRegistrationRequest,
  useRegistrationRequestDetail,
  useRequestDuplicateCandidates,
  useSearchPatientCandidates,
  useUpdateRegistrationRequestStatus,
} from '../hooks/usePatientQueries';
import {
  rejectRequestSchema,
  type RejectRequestFormValues,
} from '../schemas/patient.schemas';

interface RegistrationRequestDetailsPageProps {
  patientService?: PatientService;
  organizationService?: OrganizationService;
}

export function RegistrationRequestDetailsPage({
  patientService = supabasePatientService,
  organizationService = supabaseOrganizationService,
}: RegistrationRequestDetailsPageProps) {
  const { requestId } = useParams<{ requestId: string }>();
  const { hasPermission } = useAuth();
  const canViewRequests = hasPermission('patient_registrations.view');

  const requestQuery = useRegistrationRequestDetail(
    requestId,
    patientService,
    canViewRequests,
  );
  const request = requestQuery.data ?? null;

  const canSearchPatients = request
    ? hasPermission('patients.search', request.branchId)
    : hasPermission('patients.search');
  const canVerifyRequest = request
    ? hasPermission('patient_registrations.verify', request.branchId)
    : false;
  const canRejectRequest = request
    ? hasPermission('patient_registrations.reject', request.branchId)
    : false;
  const canCreatePatient = request
    ? hasPermission('patients.create', request.branchId)
    : false;

  const branchesQuery = useBranches(organizationService, canViewRequests);
  const duplicatesQuery = useRequestDuplicateCandidates(
    requestId,
    patientService,
    Boolean(request && canSearchPatients),
  );
  const manualSearchMutation = useSearchPatientCandidates(patientService);
  const updateStatusMutation = useUpdateRegistrationRequestStatus(patientService);
  const approveMutation = useApproveRegistrationRequest(patientService);

  const [manualSearchTerm, setManualSearchTerm] = useState('');
  const [manualMatches, setManualMatches] = useState<
    PatientCandidateMatch[] | null
  >(null);
  const [selectedExistingPatientId, setSelectedExistingPatientId] = useState<
    string | null
  >(null);
  const [confirmDistinct, setConfirmDistinct] = useState(false);
  const [duplicateNotes, setDuplicateNotes] = useState('');
  const [reviewNotes, setReviewNotes] = useState('');
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [approvalResult, setApprovalResult] =
    useState<ApproveRegistrationResult | null>(null);

  const rejectForm = useForm<RejectRequestFormValues>({
    resolver: zodResolver(rejectRequestSchema),
    defaultValues: {
      rejectionReason: '',
      reviewNotes: '',
    },
  });

  const branchLabel = useMemo(() => {
    if (!request) return '';
    const found = (branchesQuery.data ?? []).find(
      (b) => b.id === request.branchId,
    );
    return found ? `${found.name} (${found.code})` : request.branchId;
  }, [branchesQuery.data, request]);

  const displayedCandidates = useMemo(() => {
    if (manualMatches !== null) {
      const merged = new Map<string, PatientCandidateMatch>();
      for (const c of duplicatesQuery.data ?? []) merged.set(c.id, c);
      for (const c of manualMatches) merged.set(c.id, c);
      return Array.from(merged.values());
    }
    return duplicatesQuery.data ?? [];
  }, [duplicatesQuery.data, manualMatches]);

  const hasAnyMatches = displayedCandidates.length > 0;
  const isTerminal = Boolean(
    request &&
      ['approved', 'rejected', 'cancelled'].includes(request.requestStatus),
  );

  if (!canViewRequests) {
    return (
      <div className="space-y-4">
        <Alert>
          <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
          <AlertTitle>Access Restricted</AlertTitle>
          <AlertDescription>
            <code>patient_registrations.view</code> permission is required.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  if (requestQuery.isLoading) {
    return (
      <LoadingState label="Loading registration request and evaluating duplicate matches..." />
    );
  }

  if (requestQuery.isError) {
    return (
      <ErrorState
        title="Unable to load registration request"
        message={normalizeServiceError(requestQuery.error).message}
        onRetry={() => void requestQuery.refetch()}
      />
    );
  }

  if (!request) {
    return (
      <EmptyState
        title="Registration request not found"
        description="This request does not exist or belongs to a branch outside your authorization."
      />
    );
  }

  const handleManualSearch = async () => {
    const trimmed = manualSearchTerm.trim();
    if (!trimmed) {
      setManualMatches(null);
      return;
    }
    setActionError(null);
    try {
      const results = await manualSearchMutation.mutateAsync({
        branchId: request.branchId,
        searchTerm: trimmed,
      });
      setManualMatches(results);
    } catch (error) {
      setActionError(normalizeServiceError(error).message);
    }
  };

  const handleStatusChange = async (
    newStatus: RegistrationRequestStatus,
    duplicateDecision?: string,
  ) => {
    setActionError(null);
    try {
      await updateStatusMutation.mutateAsync({
        requestId: request.id,
        newStatus,
        reviewNotes,
        duplicateDecision,
      });
    } catch (error) {
      setActionError(normalizeServiceError(error).message);
    }
  };

  const handleRejectSubmit = async (values: RejectRequestFormValues) => {
    setActionError(null);
    try {
      await updateStatusMutation.mutateAsync({
        requestId: request.id,
        newStatus: 'rejected',
        rejectionReason: values.rejectionReason,
        reviewNotes: values.reviewNotes || reviewNotes,
      });
      setShowRejectBox(false);
    } catch (error) {
      setActionError(normalizeServiceError(error).message);
    }
  };

  const handleApproveLinkExisting = async () => {
    if (!selectedExistingPatientId) return;
    setActionError(null);
    try {
      const res = await approveMutation.mutateAsync({
        requestId: request.id,
        resolutionMode: 'link_existing_patient',
        existingPatientId: selectedExistingPatientId,
        duplicateReviewNotes:
          duplicateNotes || 'Linked to matched existing patient by reception.',
        reviewNotes,
      });
      setApprovalResult(res);
    } catch (error) {
      setActionError(normalizeServiceError(error).message);
    }
  };

  const handleApproveCreateNew = async () => {
    setActionError(null);
    try {
      const res = await approveMutation.mutateAsync({
        requestId: request.id,
        resolutionMode: 'create_new_patient',
        confirmDistinctDespiteMatches: confirmDistinct,
        duplicateReviewNotes: duplicateNotes,
        reviewNotes,
      });
      setApprovalResult(res);
    } catch (error) {
      setActionError(normalizeServiceError(error).message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="ghost" size="sm">
              <Link to="/patients/requests">
                <ArrowLeft className="mr-1 size-4" aria-hidden="true" />
                Back to Queue
              </Link>
            </Button>
            <Badge variant="outline" className="font-mono text-xs">
              {request.referenceNumber}
            </Badge>
            <Badge variant="secondary">{branchLabel}</Badge>
            <RegistrationStatusBadge status={request.requestStatus} />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {request.fullName}
          </h1>
          <p className="text-xs text-muted-foreground">
            Submitted {new Date(request.submittedAt).toLocaleString()} · Channel:{' '}
            {request.submissionChannel}
          </p>
        </div>
      </div>

      {actionError ? (
        <Alert variant="destructive">
          <AlertCircle className="size-4" aria-hidden="true" />
          <AlertTitle>Action Failed</AlertTitle>
          <AlertDescription>{actionError}</AlertDescription>
        </Alert>
      ) : null}

      {approvalResult || request.requestStatus === 'approved' ? (
        <Alert className="border-emerald-300 bg-emerald-50/70">
          <CheckCircle2 className="size-4 text-emerald-700" aria-hidden="true" />
          <AlertTitle className="text-emerald-900">
            Registration Verified &amp; Approved
          </AlertTitle>
          <AlertDescription className="space-y-2 text-emerald-900">
            <p>
              {approvalResult
                ? `Permanent Patient ID: ${approvalResult.patientNumber} · Branch Registration: ${approvalResult.registrationNumber}`
                : 'This request has been verified and linked to a permanent patient record and branch registration.'}
            </p>
            {approvalResult?.patientId || request.linkedPatientId ? (
              <Button asChild size="sm" variant="outline">
                <Link
                  to={`/patients/${approvalResult?.patientId ?? request.linkedPatientId}`}
                >
                  Open Patient Profile
                </Link>
              </Button>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle className="text-base">Submitted Applicant Details</CardTitle>
            <CardDescription>
              Verify personal and contact details before linking or creating a
              patient identity.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div>
              <p className="text-xs text-muted-foreground">Full Name</p>
              <p className="font-medium">{request.fullName}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Primary Phone</p>
              <p className="font-medium">{request.phone}</p>
            </div>
            {request.alternativePhone ? (
              <div>
                <p className="text-xs text-muted-foreground">
                  Alternative Phone
                </p>
                <p className="font-medium">{request.alternativePhone}</p>
              </div>
            ) : null}
            <div>
              <p className="text-xs text-muted-foreground">
                Date of Birth / Sex
              </p>
              <p className="font-medium">
                {request.dateOfBirth ?? 'Not specified'} · {request.sex}
              </p>
            </div>
            {request.email ? (
              <div>
                <p className="text-xs text-muted-foreground">Email</p>
                <p className="font-medium">{request.email}</p>
              </div>
            ) : null}
            <div>
              <p className="text-xs text-muted-foreground">Address</p>
              <p className="font-medium">
                {[request.addressLine, request.subcity, request.city]
                  .filter(Boolean)
                  .join(', ') || 'Not provided'}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Emergency Contact</p>
              <p className="font-medium">
                {[
                  request.emergencyContactName,
                  request.emergencyContactRelation,
                  request.emergencyContactPhone,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Not provided'}
              </p>
            </div>
            {request.preferredVisitNotes ? (
              <div>
                <p className="text-xs text-muted-foreground">
                  Applicant Notes
                </p>
                <p className="font-medium">{request.preferredVisitNotes}</p>
              </div>
            ) : null}
            {request.rejectionReason ? (
              <div className="rounded-md border border-destructive/40 bg-destructive/5 p-2.5">
                <p className="text-xs font-semibold text-destructive">
                  Rejection Reason
                </p>
                <p className="text-xs">{request.rejectionReason}</p>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Search className="size-4 text-primary" aria-hidden="true" />
                Duplicate Patient Check &amp; Existing Match Selection
              </CardTitle>
              <CardDescription>
                Matches never auto-merge. Select an existing patient to link to{' '}
                {branchLabel}, or verify this applicant is a distinct person.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {canSearchPatients ? (
                <div className="flex flex-wrap gap-2">
                  <Input
                    value={manualSearchTerm}
                    onChange={(e) => setManualSearchTerm(e.target.value)}
                    placeholder="Manual lookup by DSD-P-..., registration number, name, or phone..."
                    className="min-w-[220px] flex-1"
                    aria-label="Search existing patients"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void handleManualSearch()}
                    disabled={manualSearchMutation.isPending}
                  >
                    {manualSearchMutation.isPending ? (
                      <Loader2
                        className="mr-1.5 size-4 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Search className="mr-1.5 size-4" aria-hidden="true" />
                    )}
                    Search Patients
                  </Button>
                </div>
              ) : null}

              {duplicatesQuery.isLoading ? (
                <LoadingState label="Comparing name, normalized phone, and date of birth..." />
              ) : duplicatesQuery.isError ? (
                <ErrorState
                  title="Duplicate check failed"
                  message={normalizeServiceError(duplicatesQuery.error).message}
                  onRetry={() => void duplicatesQuery.refetch()}
                />
              ) : hasAnyMatches ? (
                <div className="space-y-3">
                  <Alert>
                    <AlertTriangle
                      className="size-4 text-amber-600"
                      aria-hidden="true"
                    />
                    <AlertTitle>
                      {displayedCandidates.length} Possible Existing Patient
                      Match(es) Found
                    </AlertTitle>
                    <AlertDescription>
                      Review carefully. If a shared family phone matched another
                      person, do not merge records — confirm they are distinct
                      before creating a new ID.
                    </AlertDescription>
                  </Alert>

                  <PatientMatchList
                    candidates={displayedCandidates}
                    selectedPatientId={selectedExistingPatientId}
                    onSelectCandidate={(candidate) =>
                      setSelectedExistingPatientId((prev) =>
                        prev === candidate.id ? null : candidate.id,
                      )
                    }
                    actionLabel="Link This Patient"
                  />
                </div>
              ) : (
                <EmptyState
                  title="No existing patient matches detected"
                  description="No matching Patient ID, normalized phone, or full name was found."
                />
              )}
            </CardContent>
          </Card>

          {!isTerminal ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Verification Decision &amp; Status Actions
                </CardTitle>
                <CardDescription>
                  All status updates, duplicate review decisions, and approvals
                  are recorded in the immutable audit log.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="req-review-notes">Reception Notes</Label>
                    <Input
                      id="req-review-notes"
                      value={reviewNotes}
                      onChange={(e) => setReviewNotes(e.target.value)}
                      placeholder="Optional reception verification notes"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="req-dup-notes">
                      Duplicate Review Decision Notes
                    </Label>
                    <Input
                      id="req-dup-notes"
                      value={duplicateNotes}
                      onChange={(e) => setDuplicateNotes(e.target.value)}
                      placeholder="Required if overriding a suspected match (e.g. sibling sharing phone)"
                    />
                  </div>
                </div>

                {hasAnyMatches && !selectedExistingPatientId ? (
                  <label className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50/60 p-3 text-xs text-foreground">
                    <input
                      type="checkbox"
                      checked={confirmDistinct}
                      onChange={(e) => setConfirmDistinct(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>
                      I reviewed all suspected matches above and confirm this
                      applicant is a <strong>distinct person</strong> requiring a
                      new permanent patient ID.
                    </span>
                  </label>
                ) : null}

                <div className="flex flex-wrap gap-2">
                  {canVerifyRequest && selectedExistingPatientId ? (
                    <Button
                      type="button"
                      onClick={() => void handleApproveLinkExisting()}
                      disabled={approveMutation.isPending}
                    >
                      {approveMutation.isPending ? (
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
                      Approve &amp; Link Selected Patient
                    </Button>
                  ) : null}

                  {canVerifyRequest &&
                  canCreatePatient &&
                  !selectedExistingPatientId ? (
                    <Button
                      type="button"
                      onClick={() => void handleApproveCreateNew()}
                      disabled={
                        approveMutation.isPending ||
                        (hasAnyMatches && !confirmDistinct)
                      }
                    >
                      {approveMutation.isPending ? (
                        <Loader2
                          className="mr-1.5 size-4 animate-spin"
                          aria-hidden="true"
                        />
                      ) : (
                        <UserPlus className="mr-1.5 size-4" aria-hidden="true" />
                      )}
                      Approve &amp; Create New Patient
                    </Button>
                  ) : null}

                  {canVerifyRequest ? (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void handleStatusChange('under_review')}
                        disabled={updateStatusMutation.isPending}
                      >
                        Mark Under Review
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          void handleStatusChange('awaiting_patient_information')
                        }
                        disabled={updateStatusMutation.isPending}
                      >
                        Awaiting Patient Info
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          void handleStatusChange(
                            'duplicate_suspected',
                            'rejected_as_duplicate',
                          )
                        }
                        disabled={updateStatusMutation.isPending}
                      >
                        Flag Duplicate Suspected
                      </Button>
                    </>
                  ) : null}

                  {canRejectRequest ? (
                    <>
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        onClick={() => setShowRejectBox((prev) => !prev)}
                      >
                        <XCircle className="mr-1 size-4" aria-hidden="true" />
                        Reject Request
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void handleStatusChange('cancelled')}
                        disabled={updateStatusMutation.isPending}
                      >
                        Cancel Request
                      </Button>
                    </>
                  ) : null}
                </div>

                {showRejectBox && canRejectRequest ? (
                  <form
                    onSubmit={rejectForm.handleSubmit(handleRejectSubmit)}
                    className="space-y-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4"
                  >
                    <div className="space-y-1.5">
                      <Label htmlFor="reject-reason">Rejection Reason *</Label>
                      <Input
                        id="reject-reason"
                        placeholder="e.g. Duplicate submission for already verified record"
                        {...rejectForm.register('rejectionReason')}
                      />
                      <FormFieldError
                        message={
                          rejectForm.formState.errors.rejectionReason?.message
                        }
                      />
                    </div>
                    <div className="flex gap-2">
                      <Button
                        type="submit"
                        variant="destructive"
                        size="sm"
                        disabled={updateStatusMutation.isPending}
                      >
                        Confirm Rejection
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setShowRejectBox(false)}
                      >
                        Close
                      </Button>
                    </div>
                  </form>
                ) : null}
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
