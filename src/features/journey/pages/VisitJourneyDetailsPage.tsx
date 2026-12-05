import { zodResolver } from '@hookform/resolvers/zod';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ClipboardPlus,
  HeartPulse,
  History,
  Loader2,
  ShieldAlert,
  Siren,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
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
import {
  supabaseOrganizationService,
  type OrganizationService,
} from '@/services/organization/organizationService';
import {
  useBranchDepartments,
  useBranchRooms,
} from '@/features/organization/hooks/useOrganizationQueries';
import { QueuePriorityBadge } from '@/features/queues/components/QueueBadges';
import { useVisitById } from '@/features/reception/hooks/useReceptionQueries';
import { normalizeServiceError } from '@/services/api/client';
import {
  subscribeToBranchJourneyRealtime,
  supabaseJourneyService,
  type JourneyService,
} from '@/services/journey/journeyService';
import { formatDateTime } from '@/utils/format';
import { generateIdempotencyKey } from '@/utils/idempotency';
import {
  DepartmentOrderStatusBadge,
  JourneyStatusBadge,
} from '../components/JourneyStatusBadges';
import {
  useBranchDepartmentOrders,
  useBranchWorkflowTransitions,
  useCompletePatientVisitJourney,
  useCreateDepartmentOrder,
  useEscalateJourneyPriority,
  useJourneyEvents,
  useRecordTriageAssessment,
  useTriageAssessments,
  useVisitJourney,
} from '../hooks/useJourneyQueries';
import {
  createDepartmentOrderFormSchema,
  escalateJourneyPrioritySchema,
  triageAssessmentFormSchema,
  type CreateDepartmentOrderFormValues,
  type EscalateJourneyPriorityFormValues,
  type TriageAssessmentFormValues,
} from '../schemas/journey.schemas';

interface VisitJourneyDetailsPageProps {
  journeyService?: JourneyService;
  organizationService?: OrganizationService;
}

export function VisitJourneyDetailsPage({
  journeyService = supabaseJourneyService,
  organizationService = supabaseOrganizationService,
}: VisitJourneyDetailsPageProps) {
  const { visitId } = useParams<{ visitId: string }>();
  const { hasPermission } = useAuth();

  const visitQuery = useVisitById(visitId);
  const visit = visitQuery.data;
  const branchId = visit?.branchId;

  const canViewJourneys = hasPermission('journeys.view', branchId);
  const canManageJourneys = hasPermission('journeys.manage', branchId);
  const canCreateOrders = hasPermission('orders.create', branchId);
  const canViewTriage = hasPermission('triage.view', branchId);
  const canRecordTriage = hasPermission('triage.record', branchId);
  const canChangePriority = hasPermission('queues.change_priority', branchId);
  const canEmergencyOverride = hasPermission(
    'queues.emergency_override',
    branchId,
  );

  const journeyQuery = useVisitJourney(
    visitId,
    journeyService,
    Boolean(visitId && canViewJourneys),
  );
  const journey = journeyQuery.data;

  const eventsQuery = useJourneyEvents(
    journey?.id,
    journeyService,
    Boolean(journey?.id && canViewJourneys),
  );
  const deptsQuery = useBranchDepartments(
    organizationService,
    branchId ?? '',
    Boolean(branchId),
  );
  const roomsQuery = useBranchRooms(
    organizationService,
    branchId ?? '',
    Boolean(branchId),
  );
  const transitionsQuery = useBranchWorkflowTransitions(
    branchId,
    journeyService,
    Boolean(branchId && canCreateOrders),
  );
  const ordersQuery = useBranchDepartmentOrders(
    { branchId, includeTerminal: true },
    journeyService,
    Boolean(branchId && hasPermission('orders.view', branchId)),
  );
  const triageQuery = useTriageAssessments(
    visitId,
    journeyService,
    Boolean(visitId && canViewTriage),
  );

  const createOrderMutation = useCreateDepartmentOrder(journeyService);
  const escalateMutation = useEscalateJourneyPriority(journeyService);
  const triageMutation = useRecordTriageAssessment(journeyService);
  const completeJourneyMutation = useCompletePatientVisitJourney(journeyService);

  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [orderIdempotencyKey, setOrderIdempotencyKey] = useState<string>(() =>
    generateIdempotencyKey('ord'),
  );

  useEffect(() => {
    return subscribeToBranchJourneyRealtime(branchId, () => {
      void journeyQuery.refetch();
      void eventsQuery.refetch();
      void ordersQuery.refetch();
      if (canViewTriage) void triageQuery.refetch();
    });
  }, [
    branchId,
    canViewTriage,
    eventsQuery,
    journeyQuery,
    ordersQuery,
    triageQuery,
  ]);

  const activeDepts = useMemo(
    () => (deptsQuery.data ?? []).filter((d) => d.isActive),
    [deptsQuery.data],
  );
  const activeRooms = useMemo(
    () => (roomsQuery.data ?? []).filter((r) => r.isActive),
    [roomsQuery.data],
  );
  const visitOrders = useMemo(
    () => (ordersQuery.data ?? []).filter((o) => o.visitId === visitId),
    [ordersQuery.data, visitId],
  );

  const orderForm = useForm<CreateDepartmentOrderFormValues>({
    resolver: zodResolver(createDepartmentOrderFormSchema),
    defaultValues: {
      originDepartmentId: '',
      originRoomId: '',
      destinationDepartmentId: '',
      destinationRoomId: '',
      orderType: 'consultation',
      requestedService: '',
      clinicalReason: '',
      instructions: '',
      priority: 'normal',
      priorityReason: '',
    },
  });

  const triageForm = useForm<TriageAssessmentFormValues>({
    resolver: zodResolver(triageAssessmentFormSchema),
    defaultValues: {
      triageDepartmentId: '',
      chiefComplaint: visit?.chiefReason ?? '',
      painScore: '',
      temperatureC: '',
      systolicBp: '',
      diastolicBp: '',
      pulseBpm: '',
      allergyAlert: false,
      allergySummary: '',
      triageUrgency: 'normal',
      assessmentNotes: '',
    },
  });

  const priorityForm = useForm<EscalateJourneyPriorityFormValues>({
    resolver: zodResolver(escalateJourneyPrioritySchema),
    defaultValues: {
      priority: 'urgent',
      reason: '',
    },
  });

  // Pre-fill defaults when journey & departments load
  useEffect(() => {
    if (!orderForm.getValues('originDepartmentId') && activeDepts.length > 0) {
      const defaultOrigin =
        journey?.currentDepartmentId ??
        visit?.departmentId ??
        activeDepts[0].id;
      orderForm.setValue('originDepartmentId', defaultOrigin);
    }
    if (!triageForm.getValues('triageDepartmentId') && activeDepts.length > 0) {
      const triageDept =
        activeDepts.find((d) => d.departmentType === 'triage') ?? activeDepts[0];
      triageForm.setValue('triageDepartmentId', triageDept.id);
    }
  }, [activeDepts, journey?.currentDepartmentId, orderForm, triageForm, visit?.departmentId]);

  const watchedOriginDeptId = orderForm.watch('originDepartmentId');
  const watchedDestDeptId = orderForm.watch('destinationDepartmentId');
  const watchedPriority = orderForm.watch('priority');

  const originDept = activeDepts.find((d) => d.id === watchedOriginDeptId);
  const allowedDestTypes = useMemo(() => {
    if (!originDept) return null;
    const activeTransitions = (transitionsQuery.data ?? []).filter(
      (t) => t.isActive && t.fromDepartmentType === originDept.departmentType,
    );
    return new Set(activeTransitions.map((t) => t.toDepartmentType));
  }, [originDept, transitionsQuery.data]);

  const availableDestDepts = useMemo(() => {
    if (!allowedDestTypes || allowedDestTypes.size === 0) return activeDepts;
    return activeDepts.filter((d) => allowedDestTypes.has(d.departmentType));
  }, [activeDepts, allowedDestTypes]);

  const handleCreateOrder = async (values: CreateDepartmentOrderFormValues) => {
    if (!branchId || !visitId) return;
    setActionError(null);
    setActionMessage(null);
    try {
      const created = await createOrderMutation.mutateAsync({
        branchId,
        visitId,
        originDepartmentId: values.originDepartmentId,
        originRoomId: values.originRoomId || null,
        destinationDepartmentId: values.destinationDepartmentId,
        destinationRoomId: values.destinationRoomId || null,
        orderType: values.orderType,
        requestedService: values.requestedService,
        clinicalReason: values.clinicalReason,
        instructions: values.instructions || undefined,
        priority: values.priority,
        priorityReason: values.priorityReason || undefined,
        sendImmediately: true,
        enqueueDestination: true,
        idempotencyKey: orderIdempotencyKey,
      });
      setOrderIdempotencyKey(generateIdempotencyKey('ord'));
      orderForm.reset({
        ...values,
        requestedService: '',
        clinicalReason: '',
        instructions: '',
        priorityReason: '',
      });
      setActionMessage(
        `Digital order ${created.order_number} created, sent, and queued in destination department.`,
      );
    } catch (error) {
      setActionError(normalizeServiceError(error).message);
    }
  };

  const handleRecordTriage = async (values: TriageAssessmentFormValues) => {
    if (!branchId || !visitId) return;
    setActionError(null);
    setActionMessage(null);
    try {
      await triageMutation.mutateAsync({
        branchId,
        visitId,
        triageDepartmentId: values.triageDepartmentId,
        chiefComplaint: values.chiefComplaint,
        painScore: values.painScore ? Number(values.painScore) : null,
        temperatureC: values.temperatureC ? Number(values.temperatureC) : null,
        systolicBp: values.systolicBp ? Number(values.systolicBp) : null,
        diastolicBp: values.diastolicBp ? Number(values.diastolicBp) : null,
        pulseBpm: values.pulseBpm ? Number(values.pulseBpm) : null,
        allergyAlert: values.allergyAlert,
        allergySummary: values.allergySummary || undefined,
        triageUrgency: values.triageUrgency,
        assessmentNotes: values.assessmentNotes || undefined,
      });
      setActionMessage('Triage assessment recorded securely.');
    } catch (error) {
      setActionError(normalizeServiceError(error).message);
    }
  };

  const handleEscalatePriority = async (
    values: EscalateJourneyPriorityFormValues,
  ) => {
    if (!journey) return;
    setActionError(null);
    setActionMessage(null);
    try {
      await escalateMutation.mutateAsync({
        journeyId: journey.id,
        priority: values.priority,
        reason: values.reason,
      });
      priorityForm.reset({ priority: values.priority, reason: '' });
      setActionMessage(
        `Journey priority updated to ${values.priority.toUpperCase()} and audited.`,
      );
    } catch (error) {
      setActionError(normalizeServiceError(error).message);
    }
  };

  const handleCompleteJourney = async () => {
    if (!journey) return;
    setActionError(null);
    setActionMessage(null);
    try {
      await completeJourneyMutation.mutateAsync({
        journeyId: journey.id,
        completionNotes: 'Completed from digital patient journey timeline.',
      });
      setActionMessage('Visit journey marked as completed.');
    } catch (error) {
      setActionError(normalizeServiceError(error).message);
    }
  };

  if (visitQuery.isLoading || journeyQuery.isLoading) {
    return <LoadingState label="Loading patient journey timeline..." />;
  }

  if (visitQuery.isError) {
    return (
      <ErrorState
        title="Unable to load visit"
        message={normalizeServiceError(visitQuery.error).message}
        onRetry={() => void visitQuery.refetch()}
      />
    );
  }

  if (!visit) {
    return (
      <EmptyState
        title="Visit not found"
        description="This visit does not exist or belongs to a branch outside your authorization."
      />
    );
  }

  if (!canViewJourneys) {
    return (
      <Alert>
        <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
        <AlertTitle>Journey Access Restricted</AlertTitle>
        <AlertDescription>
          <code>journeys.view</code> permission is required.
        </AlertDescription>
      </Alert>
    );
  }

  const isTerminalJourney =
    journey?.journeyStatus === 'completed' ||
    journey?.journeyStatus === 'cancelled';

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Button asChild variant="ghost" size="sm" className="mb-1 -ml-2">
            <Link to="/journeys">
              <ArrowLeft className="mr-1.5 size-4" aria-hidden="true" />
              Back to Patient Journeys
            </Link>
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              {visit.patientName}
            </h1>
            <Badge variant="outline" className="font-mono">
              {visit.patientNumber}
            </Badge>
            <Badge variant="outline" className="font-mono">
              {visit.visitNumber}
            </Badge>
            {journey ? <JourneyStatusBadge status={journey.journeyStatus} /> : null}
            {journey ? <QueuePriorityBadge priority={journey.priority} /> : null}
          </div>
          <p className="text-sm text-muted-foreground">
            Visit Status: <strong>{visit.visitStatus}</strong>
            {visit.chiefReason ? ` · Chief Reason: ${visit.chiefReason}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to="/orders">Department Orders Board</Link>
          </Button>
          {canManageJourneys && journey && !isTerminalJourney ? (
            <Button
              type="button"
              size="sm"
              onClick={() => void handleCompleteJourney()}
              disabled={completeJourneyMutation.isPending}
            >
              {completeJourneyMutation.isPending ? (
                <Loader2 className="mr-1.5 size-4 animate-spin" />
              ) : (
                <CheckCircle2 className="mr-1.5 size-4" />
              )}
              Complete Visit Journey
            </Button>
          ) : null}
        </div>
      </div>

      {actionError ? (
        <Alert variant="destructive">
          <AlertTriangle className="size-4" aria-hidden="true" />
          <AlertTitle>Action Blocked</AlertTitle>
          <AlertDescription>{actionError}</AlertDescription>
        </Alert>
      ) : null}

      {actionMessage ? (
        <Alert className="border-emerald-300 bg-emerald-50/70">
          <CheckCircle2 className="size-4 text-emerald-700" aria-hidden="true" />
          <AlertTitle className="text-emerald-900">Updated</AlertTitle>
          <AlertDescription className="text-emerald-900">
            {actionMessage}
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Left Column: Create Digital Order + Emergency Escalation */}
        <div className="space-y-6 lg:col-span-1">
          {canCreateOrders && journey && !isTerminalJourney ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <ClipboardPlus className="size-4 text-primary" />
                  Create Digital Order / Referral
                </CardTitle>
                <CardDescription>
                  Validated against configured branch workflow transitions and automatically queued at destination.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form
                  onSubmit={orderForm.handleSubmit(handleCreateOrder)}
                  className="space-y-3"
                >
                  <div className="space-y-1">
                    <Label htmlFor="ord-origin">From Department *</Label>
                    <select
                      id="ord-origin"
                      className="flex h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                      {...orderForm.register('originDepartmentId')}
                    >
                      <option value="">Select origin...</option>
                      {activeDepts.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} ({d.departmentType})
                        </option>
                      ))}
                    </select>
                    <FormFieldError
                      message={
                        orderForm.formState.errors.originDepartmentId?.message
                      }
                    />
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="ord-dest">Destination Department *</Label>
                    <select
                      id="ord-dest"
                      className="flex h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                      {...orderForm.register('destinationDepartmentId')}
                    >
                      <option value="">Select destination...</option>
                      {availableDestDepts.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} ({d.departmentType})
                        </option>
                      ))}
                    </select>
                    <FormFieldError
                      message={
                        orderForm.formState.errors.destinationDepartmentId
                          ?.message
                      }
                    />
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="ord-dest-room">
                      Destination Room (Optional)
                    </Label>
                    <select
                      id="ord-dest-room"
                      className="flex h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                      {...orderForm.register('destinationRoomId')}
                    >
                      <option value="">Any available room</option>
                      {activeRooms
                        .filter((r) => r.departmentId === watchedDestDeptId)
                        .map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                    </select>
                  </div>

                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor="ord-type">Order Type</Label>
                      <select
                        id="ord-type"
                        className="flex h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                        {...orderForm.register('orderType')}
                      >
                        {[
                          'triage',
                          'consultation',
                          'investigation',
                          'treatment',
                          'pharmacy',
                          'cashier',
                          'return_referral',
                          'other',
                        ].map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <Label htmlFor="ord-priority">Priority</Label>
                      <select
                        id="ord-priority"
                        className="flex h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                        {...orderForm.register('priority')}
                      >
                        <option value="normal">Normal</option>
                        <option value="priority">Priority</option>
                        <option value="urgent">Urgent</option>
                        <option value="emergency">Emergency</option>
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="ord-service">Requested Service *</Label>
                    <Input
                      id="ord-service"
                      placeholder="e.g. Periapical X-Ray #46"
                      {...orderForm.register('requestedService')}
                    />
                    <FormFieldError
                      message={
                        orderForm.formState.errors.requestedService?.message
                      }
                    />
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="ord-reason">Clinical Reason *</Label>
                    <Input
                      id="ord-reason"
                      placeholder="e.g. Evaluate root apex & bone support"
                      {...orderForm.register('clinicalReason')}
                    />
                    <FormFieldError
                      message={
                        orderForm.formState.errors.clinicalReason?.message
                      }
                    />
                  </div>

                  {watchedPriority === 'emergency' ? (
                    <div className="space-y-1">
                      <Label htmlFor="ord-prio-reason">
                        Emergency Justification * (min 5 chars)
                      </Label>
                      <Input
                        id="ord-prio-reason"
                        placeholder="Document emergency clinical basis..."
                        {...orderForm.register('priorityReason')}
                      />
                      <FormFieldError
                        message={
                          orderForm.formState.errors.priorityReason?.message
                        }
                      />
                    </div>
                  ) : null}

                  <Button
                    type="submit"
                    className="w-full"
                    disabled={createOrderMutation.isPending}
                  >
                    {createOrderMutation.isPending ? (
                      <Loader2 className="mr-1.5 size-4 animate-spin" />
                    ) : null}
                    Send Digital Order
                  </Button>
                </form>
              </CardContent>
            </Card>
          ) : null}

          {(canChangePriority || canEmergencyOverride) &&
          journey &&
          !isTerminalJourney ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Siren className="size-4 text-destructive" />
                  Journey Priority &amp; Emergency Override
                </CardTitle>
                <CardDescription>
                  Updates journey, active orders, and queue priority with mandatory audit trail.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form
                  onSubmit={priorityForm.handleSubmit(handleEscalatePriority)}
                  className="space-y-3"
                >
                  <div className="space-y-1">
                    <Label htmlFor="prio-level">Target Priority</Label>
                    <select
                      id="prio-level"
                      className="flex h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                      {...priorityForm.register('priority')}
                    >
                      <option value="normal">Normal</option>
                      <option value="priority">Priority</option>
                      <option value="urgent">Urgent</option>
                      {canEmergencyOverride ? (
                        <option value="emergency">Emergency Override</option>
                      ) : null}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="prio-reason">
                      Audited Reason * (min 5 chars)
                    </Label>
                    <Input
                      id="prio-reason"
                      placeholder="e.g. Acute facial swelling"
                      {...priorityForm.register('reason')}
                    />
                    <FormFieldError
                      message={priorityForm.formState.errors.reason?.message}
                    />
                  </div>
                  <Button
                    type="submit"
                    variant="outline"
                    className="w-full"
                    disabled={escalateMutation.isPending}
                  >
                    Update Journey Priority
                  </Button>
                </form>
              </CardContent>
            </Card>
          ) : null}
        </div>

        {/* Right Column: Triage (Clinical Only), Orders List & Timeline */}
        <div className="space-y-6 lg:col-span-2">
          {/* Clinical Triage Section (strictly gated by triage.view / triage.record) */}
          {(canViewTriage || canRecordTriage) && !isTerminalJourney ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <HeartPulse className="size-4 text-primary" />
                  Clinical Triage Intake &amp; Vitals
                </CardTitle>
                <CardDescription>
                  Protected clinical assessment record (hidden from non-clinical reception &amp; public displays).
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {canRecordTriage ? (
                  <form
                    onSubmit={triageForm.handleSubmit(handleRecordTriage)}
                    className="grid gap-3 rounded-lg border border-border bg-muted/20 p-4 sm:grid-cols-3"
                  >
                    <div className="space-y-1 sm:col-span-2">
                      <Label htmlFor="tri-complaint">Chief Complaint *</Label>
                      <Input
                        id="tri-complaint"
                        placeholder="e.g. Severe lower right molar pain"
                        {...triageForm.register('chiefComplaint')}
                      />
                      <FormFieldError
                        message={
                          triageForm.formState.errors.chiefComplaint?.message
                        }
                      />
                    </div>

                    <div className="space-y-1">
                      <Label htmlFor="tri-urgency">Triage Urgency</Label>
                      <select
                        id="tri-urgency"
                        className="flex h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                        {...triageForm.register('triageUrgency')}
                      >
                        <option value="normal">Normal</option>
                        <option value="priority">Priority</option>
                        <option value="urgent">Urgent</option>
                        <option value="emergency">Emergency</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <Label htmlFor="tri-pain">Pain (0–10)</Label>
                      <Input
                        id="tri-pain"
                        placeholder="0-10"
                        {...triageForm.register('painScore')}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="tri-temp">Temp (°C)</Label>
                      <Input
                        id="tri-temp"
                        placeholder="37.0"
                        {...triageForm.register('temperatureC')}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="tri-pulse">Pulse (bpm)</Label>
                      <Input
                        id="tri-pulse"
                        placeholder="76"
                        {...triageForm.register('pulseBpm')}
                      />
                    </div>

                    <div className="space-y-1 sm:col-span-3">
                      <Label htmlFor="tri-notes">Assessment Notes</Label>
                      <Input
                        id="tri-notes"
                        placeholder="Relevant clinical triage observations..."
                        {...triageForm.register('assessmentNotes')}
                      />
                    </div>

                    <div className="flex items-center justify-between sm:col-span-3">
                      <label className="flex items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          {...triageForm.register('allergyAlert')}
                        />
                        Allergy Alert Flag
                      </label>
                      <Button
                        type="submit"
                        size="sm"
                        disabled={triageMutation.isPending}
                      >
                        Save Triage Assessment
                      </Button>
                    </div>
                  </form>
                ) : null}

                {canViewTriage && (triageQuery.data ?? []).length > 0 ? (
                  <div className="space-y-2">
                    {(triageQuery.data ?? []).map((t) => (
                      <div
                        key={t.id}
                        className="rounded-md border border-border p-3 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-foreground">
                            {t.chiefComplaint}
                          </span>
                          <span className="text-muted-foreground">
                            {formatDateTime(t.recordedAt)}
                          </span>
                        </div>
                        <p className="mt-1 text-muted-foreground">
                          Pain: {t.painScore ?? '—'} · Temp:{' '}
                          {t.temperatureC ?? '—'} °C · Pulse:{' '}
                          {t.pulseBpm ?? '—'} bpm · Urgency: {t.triageUrgency}
                        </p>
                        {t.assessmentNotes ? (
                          <p className="mt-1 text-foreground">
                            {t.assessmentNotes}
                          </p>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          {/* Orders on This Visit */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Activity className="size-4 text-primary" />
                Digital Orders &amp; Referrals on Visit
              </CardTitle>
              <CardDescription>
                Shows simultaneous orders, arrival confirmation status, and linked return referrals.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {visitOrders.length === 0 ? (
                <EmptyState
                  title="No digital orders created yet"
                  description="Use the Create Digital Order form to refer this patient to another department."
                />
              ) : (
                <div className="space-y-3">
                  {visitOrders.map((o) => (
                    <div
                      key={o.orderId}
                      className="rounded-md border border-border p-3 text-sm"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-semibold">
                            {o.orderNumber}
                          </span>
                          <DepartmentOrderStatusBadge status={o.orderStatus} />
                          <QueuePriorityBadge priority={o.priority} />
                          {o.isReturnReferral ? (
                            <Badge variant="outline">Return Referral</Badge>
                          ) : null}
                        </div>
                        <span className="text-xs text-muted-foreground">
                          {formatDateTime(o.createdAt)}
                        </span>
                      </div>
                      <p className="mt-1 font-medium">
                        {o.originDepartmentName} → {o.destinationDepartmentName}
                        {o.destinationRoomName
                          ? ` (${o.destinationRoomName})`
                          : ''}
                        {' — '}
                        {o.requestedService}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Reason: {o.clinicalReason}
                        {o.queueNumber
                          ? ` · Queue ${o.queueNumber} (${o.queueStatus})`
                          : ''}
                      </p>
                      {o.clinicalResponseSummary ? (
                        <p className="mt-1 text-xs text-emerald-800">
                          Result: {o.clinicalResponseSummary}
                        </p>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Immutable Journey Timeline */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <History className="size-4 text-primary" />
                Audited Journey Event Timeline
              </CardTitle>
              <CardDescription>
                Immutable chronological history of check-in, handoffs, arrivals, returns, and completion.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {(eventsQuery.data ?? []).length === 0 ? (
                <EmptyState
                  title="No timeline events yet"
                  description="Events will record automatically as the patient moves through departments."
                />
              ) : (
                <div className="space-y-2">
                  {(eventsQuery.data ?? []).map((ev) => (
                    <div
                      key={ev.id}
                      className="flex flex-col gap-1 rounded-md border border-border/70 px-3 py-2 text-xs sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div>
                        <span className="font-medium text-foreground">
                          {ev.summary}
                        </span>
                        <span className="ml-2 text-muted-foreground">
                          [{ev.eventType}]
                        </span>
                      </div>
                      <span className="text-muted-foreground">
                        {formatDateTime(ev.occurredAt)}
                      </span>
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
