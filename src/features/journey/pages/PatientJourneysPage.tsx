import { zodResolver } from '@hookform/resolvers/zod';
import {
  Activity,
  ArrowRight,
  GitBranch,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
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
import { useBranches } from '@/features/organization/hooks/useOrganizationQueries';
import { QueuePriorityBadge } from '@/features/queues/components/QueueBadges';
import { normalizeServiceError } from '@/services/api/client';
import {
  subscribeToBranchJourneyRealtime,
  supabaseJourneyService,
  type JourneyService,
} from '@/services/journey/journeyService';
import { formatDateTime } from '@/utils/format';
import { JourneyStatusBadge } from '../components/JourneyStatusBadges';
import {
  useBranchJourneys,
  useBranchWorkflowTransitions,
  useUpsertWorkflowTransition,
} from '../hooks/useJourneyQueries';
import {
  upsertWorkflowTransitionFormSchema,
  type UpsertWorkflowTransitionFormValues,
} from '../schemas/journey.schemas';

interface PatientJourneysPageProps {
  journeyService?: JourneyService;
  organizationService?: OrganizationService;
}

export function PatientJourneysPage({
  journeyService = supabaseJourneyService,
  organizationService = supabaseOrganizationService,
}: PatientJourneysPageProps) {
  const { authorization, hasPermission } = useAuth();
  const branchesQuery = useBranches(organizationService, true);
  const branches = useMemo(() => branchesQuery.data ?? [], [branchesQuery.data]);

  const [selectedBranchId, setSelectedBranchId] = useState<string>('');
  const [includeTerminal, setIncludeTerminal] = useState<boolean>(false);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [showWorkflowConfig, setShowWorkflowConfig] = useState<boolean>(false);
  const [workflowMessage, setWorkflowMessage] = useState<string | null>(null);
  const [workflowError, setWorkflowError] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedBranchId && branches.length > 0) {
      const primary = authorization?.employee?.primaryBranchId;
      const match = branches.find((b) => b.id === primary) ?? branches[0];
      setSelectedBranchId(match.id);
    }
  }, [authorization?.employee?.primaryBranchId, branches, selectedBranchId]);

  const canViewJourneys = hasPermission('journeys.view', selectedBranchId || undefined);
  const canViewWorkflows = hasPermission('workflows.view', selectedBranchId || undefined);
  const canManageWorkflows = hasPermission('workflows.manage', selectedBranchId || undefined);

  const journeysQuery = useBranchJourneys(
    selectedBranchId || undefined,
    includeTerminal,
    journeyService,
    canViewJourneys,
  );
  const transitionsQuery = useBranchWorkflowTransitions(
    selectedBranchId || undefined,
    journeyService,
    canViewWorkflows && showWorkflowConfig,
  );
  const upsertTransitionMutation = useUpsertWorkflowTransition(journeyService);

  useEffect(() => {
    return subscribeToBranchJourneyRealtime(
      selectedBranchId || undefined,
      () => {
        void journeysQuery.refetch();
      },
    );
  }, [journeysQuery, selectedBranchId]);

  const form = useForm<UpsertWorkflowTransitionFormValues>({
    resolver: zodResolver(upsertWorkflowTransitionFormSchema),
    defaultValues: {
      fromDepartmentType: 'dental',
      toDepartmentType: 'investigation',
      transitionLabel: '',
      defaultOrderType: 'investigation',
      requiresClinicalReason: true,
      isReturnTransition: false,
      isActive: true,
    },
  });

  const filteredJourneys = useMemo(() => {
    const rows = journeysQuery.data ?? [];
    const q = searchTerm.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.patientName.toLowerCase().includes(q) ||
        r.patientNumber.toLowerCase().includes(q) ||
        r.visitNumber.toLowerCase().includes(q) ||
        (r.currentDepartmentName ?? '').toLowerCase().includes(q) ||
        (r.currentQueueNumber ?? '').toLowerCase().includes(q),
    );
  }, [journeysQuery.data, searchTerm]);

  const handleSaveTransition = async (values: UpsertWorkflowTransitionFormValues) => {
    if (!selectedBranchId) return;
    setWorkflowError(null);
    setWorkflowMessage(null);
    try {
      const saved = await upsertTransitionMutation.mutateAsync({
        branchId: selectedBranchId,
        ...values,
      });
      setWorkflowMessage(
        `Saved workflow transition: ${saved.fromDepartmentType} → ${saved.toDepartmentType} (${saved.isActive ? 'Enabled' : 'Disabled'}).`,
      );
      form.reset();
    } catch (error) {
      setWorkflowError(normalizeServiceError(error).message);
    }
  };

  const handleToggleTransition = async (t: {
    fromDepartmentType: UpsertWorkflowTransitionFormValues['fromDepartmentType'];
    toDepartmentType: UpsertWorkflowTransitionFormValues['toDepartmentType'];
    transitionLabel: string;
    defaultOrderType: UpsertWorkflowTransitionFormValues['defaultOrderType'];
    requiresClinicalReason: boolean;
    isReturnTransition: boolean;
    isActive: boolean;
    sortOrder: number;
  }) => {
    if (!selectedBranchId) return;
    setWorkflowError(null);
    setWorkflowMessage(null);
    try {
      await upsertTransitionMutation.mutateAsync({
        branchId: selectedBranchId,
        fromDepartmentType: t.fromDepartmentType,
        toDepartmentType: t.toDepartmentType,
        transitionLabel: t.transitionLabel,
        defaultOrderType: t.defaultOrderType,
        requiresClinicalReason: t.requiresClinicalReason,
        isReturnTransition: t.isReturnTransition,
        isActive: !t.isActive,
        sortOrder: t.sortOrder,
      });
      setWorkflowMessage(
        `Transition "${t.transitionLabel}" ${!t.isActive ? 'enabled' : 'disabled'}.`,
      );
    } catch (error) {
      setWorkflowError(normalizeServiceError(error).message);
    }
  };

  if (!canViewJourneys && selectedBranchId) {
    return (
      <Alert>
        <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
        <AlertTitle>Patient Journeys Restricted</AlertTitle>
        <AlertDescription>
          <code>journeys.view</code> permission is required to view patient journeys.
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Digital Patient Journeys
          </h1>
          <p className="text-sm text-muted-foreground">
            Real-time non-linear patient movement across branch departments, queues, and digital orders.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to="/orders">Department Orders Board</Link>
          </Button>
          {canViewWorkflows ? (
            <Button
              type="button"
              variant={showWorkflowConfig ? 'default' : 'outline'}
              size="sm"
              onClick={() => setShowWorkflowConfig((prev) => !prev)}
            >
              <GitBranch className="mr-1.5 size-4" aria-hidden="true" />
              {showWorkflowConfig ? 'Hide Workflow Rules' : 'Workflow Configuration'}
            </Button>
          ) : null}
        </div>
      </div>

      {/* Filters Bar */}
      <Card>
        <CardContent className="grid gap-4 pt-6 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="journey-branch">Clinic Branch</Label>
            <select
              id="journey-branch"
              value={selectedBranchId}
              onChange={(e) => setSelectedBranchId(e.target.value)}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.code})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="journey-search">Search Patient / Visit / Queue</Label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                id="journey-search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Name, DSD-P-, visit #, queue #..."
                className="pl-8"
              />
            </div>
          </div>

          <div className="flex items-end justify-between gap-2">
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={includeTerminal}
                onChange={(e) => setIncludeTerminal(e.target.checked)}
              />
              Include completed / cancelled
            </label>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void journeysQuery.refetch()}
            >
              <RefreshCw className="mr-1.5 size-3.5" aria-hidden="true" />
              Refresh
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Configurable Workflow Transitions Panel */}
      {showWorkflowConfig && canViewWorkflows ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <GitBranch className="size-4 text-primary" aria-hidden="true" />
              Configurable Non-Linear Department Transitions
            </CardTitle>
            <CardDescription>
              Allowed clinical routing paths enforced by PostgreSQL when creating digital department orders.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {workflowError ? (
              <Alert variant="destructive">
                <AlertTitle>Workflow Update Error</AlertTitle>
                <AlertDescription>{workflowError}</AlertDescription>
              </Alert>
            ) : null}
            {workflowMessage ? (
              <Alert className="border-emerald-300 bg-emerald-50/70">
                <AlertTitle className="text-emerald-900">Saved</AlertTitle>
                <AlertDescription className="text-emerald-900">
                  {workflowMessage}
                </AlertDescription>
              </Alert>
            ) : null}

            {canManageWorkflows ? (
              <form
                onSubmit={form.handleSubmit(handleSaveTransition)}
                className="grid gap-3 rounded-lg border border-border bg-muted/20 p-4 sm:grid-cols-4"
              >
                <div className="space-y-1">
                  <Label htmlFor="wf-from">From Dept Type</Label>
                  <select
                    id="wf-from"
                    className="flex h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                    {...form.register('fromDepartmentType')}
                  >
                    {['reception', 'triage', 'dental', 'investigation', 'treatment', 'pharmacy', 'cashier', 'other'].map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="wf-to">To Dept Type</Label>
                  <select
                    id="wf-to"
                    className="flex h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                    {...form.register('toDepartmentType')}
                  >
                    {['reception', 'triage', 'dental', 'investigation', 'treatment', 'pharmacy', 'cashier', 'other'].map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="wf-order-type">Default Order Type</Label>
                  <select
                    id="wf-order-type"
                    className="flex h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                    {...form.register('defaultOrderType')}
                  >
                    {['triage', 'consultation', 'investigation', 'treatment', 'pharmacy', 'cashier', 'return_referral', 'other'].map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="wf-label">Transition Label</Label>
                  <Input
                    id="wf-label"
                    placeholder="e.g. Refer to Periodontist"
                    {...form.register('transitionLabel')}
                  />
                  <FormFieldError
                    message={form.formState.errors.transitionLabel?.message}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-4 sm:col-span-3">
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      {...form.register('requiresClinicalReason')}
                    />
                    Requires clinical reason
                  </label>
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      {...form.register('isReturnTransition')}
                    />
                    Return referral path
                  </label>
                </div>

                <div className="flex justify-end">
                  <Button
                    type="submit"
                    size="sm"
                    disabled={upsertTransitionMutation.isPending}
                  >
                    {upsertTransitionMutation.isPending ? (
                      <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                    ) : (
                      <Plus className="mr-1.5 size-3.5" />
                    )}
                    Save Transition
                  </Button>
                </div>
              </form>
            ) : null}

            {transitionsQuery.isLoading ? (
              <LoadingState label="Loading workflow rules..." />
            ) : transitionsQuery.isError ? (
              <ErrorState
                title="Unable to load workflow transitions"
                message={normalizeServiceError(transitionsQuery.error).message}
                onRetry={() => void transitionsQuery.refetch()}
              />
            ) : (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {(transitionsQuery.data ?? []).map((t) => (
                  <div
                    key={t.transitionId}
                    className="flex items-center justify-between gap-2 rounded-md border border-border p-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-foreground">
                        {t.fromDepartmentType} → {t.toDepartmentType}
                      </p>
                      <p className="truncate text-muted-foreground">
                        {t.transitionLabel} ({t.defaultOrderType})
                      </p>
                      {t.isReturnTransition ? (
                        <Badge variant="outline" className="mt-1 text-[10px]">
                          Return Path
                        </Badge>
                      ) : null}
                    </div>
                    {canManageWorkflows ? (
                      <Button
                        type="button"
                        size="sm"
                        variant={t.isActive ? 'outline' : 'secondary'}
                        onClick={() => void handleToggleTransition(t)}
                        disabled={upsertTransitionMutation.isPending}
                      >
                        {t.isActive ? 'Enabled' : 'Disabled'}
                      </Button>
                    ) : (
                      <Badge variant={t.isActive ? 'secondary' : 'outline'}>
                        {t.isActive ? 'Enabled' : 'Disabled'}
                      </Badge>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}

      {/* Journeys List */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Activity className="size-4 text-primary" aria-hidden="true" />
            Active &amp; Recent Patient Journeys
          </CardTitle>
          <CardDescription>
            Click any visit to view its timeline, triage intake, digital orders, return referrals, and completion status.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {journeysQuery.isLoading ? (
            <LoadingState label="Loading patient journeys..." />
          ) : journeysQuery.isError ? (
            <ErrorState
              title="Unable to load patient journeys"
              message={normalizeServiceError(journeysQuery.error).message}
              onRetry={() => void journeysQuery.refetch()}
            />
          ) : filteredJourneys.length === 0 ? (
            <EmptyState
              title="No matching patient journeys"
              description="Checked-in visits automatically initialize a digital patient journey."
            />
          ) : (
            <div className="space-y-3">
              {filteredJourneys.map((j) => (
                <div
                  key={j.journeyId}
                  className="flex flex-col gap-3 rounded-lg border border-border p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-foreground">
                        {j.patientName}
                      </span>
                      <Badge variant="outline" className="font-mono text-xs">
                        {j.patientNumber}
                      </Badge>
                      <Badge variant="outline" className="font-mono text-xs">
                        {j.visitNumber}
                      </Badge>
                      <JourneyStatusBadge status={j.journeyStatus} />
                      <QueuePriorityBadge priority={j.priority} />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Current Location:{' '}
                      <strong className="text-foreground">
                        {j.currentDepartmentName ?? 'Unassigned'}
                        {j.currentRoomName ? ` — ${j.currentRoomName}` : ''}
                      </strong>
                      {j.currentQueueNumber
                        ? ` · Queue ${j.currentQueueNumber} (${j.currentQueueStatus})`
                        : ''}
                      {' · '}Open Orders: <strong>{j.openOrdersCount}</strong>
                      {' · '}Completed Orders:{' '}
                      <strong>{j.completedOrdersCount}</strong>
                      {' · '}Started {formatDateTime(j.startedAt)}
                    </p>
                  </div>

                  <Button asChild size="sm">
                    <Link to={`/journeys/${j.visitId}`}>
                      Open Journey Timeline
                      <ArrowRight className="ml-1.5 size-3.5" aria-hidden="true" />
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
