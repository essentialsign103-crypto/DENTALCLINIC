import {
  AlertCircle,
  ArrowRightLeft,
  CheckCircle2,
  DoorOpen,
  History,
  ListChecks,
  Megaphone,
  Play,
  RotateCcw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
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
  supabaseQueueService,
  type QueueService,
} from '@/services/queue/queueService';
import type { QueueEntry, QueueStatus } from '@/types/queue';
import { formatElapsedSince } from '@/utils/format';
import { generateIdempotencyKey } from '@/utils/idempotency';
import {
  DisplayTokenPanel,
  QueueInspectorPanel,
  type QueueInspectorMode,
} from '../components/QueueActionModalPanels';
import {
  QueuePriorityBadge,
  QueueStatusBadge,
} from '../components/QueueBadges';
import {
  useAcknowledgeQueueArrival,
  useAuthorizedQueueDepartments,
  useCallQueueEntry,
  useCompleteQueueService,
  useCreateQueueEntry,
  useDepartmentQueueEntries,
  useQueueRealtimeSync,
  useRecallQueueEntry,
  useRestoreQueueEntry,
  useStartQueueService,
} from '../hooks/useQueueQueries';

interface DepartmentQueuesPageProps {
  queueService?: QueueService;
  organizationService?: OrganizationService;
}

const ACTIVE_STATUSES: QueueStatus[] = [
  'waiting',
  'called',
  'recalled',
  'arrived',
  'in_service',
];

export function DepartmentQueuesPage({
  queueService = supabaseQueueService,
  organizationService = supabaseOrganizationService,
}: DepartmentQueuesPageProps) {
  const { departmentId: paramDeptId } = useParams<{ departmentId?: string }>();
  const navigate = useNavigate();
  const { hasPermission } = useAuth();

  const canViewQueues = hasPermission('queues.view');
  const canCreateQueue = hasPermission('queues.create');
  const canCall = hasPermission('queues.call');
  const canRecall = hasPermission('queues.recall');
  const canAckArrival = hasPermission('queues.acknowledge_arrival');
  const canStartService = hasPermission('queues.start_service');
  const canCompleteService = hasPermission('queues.complete_service');
  const canSkip = hasPermission('queues.skip');
  const canTransfer = hasPermission('queues.transfer');
  const canAssignRoom = hasPermission('queues.assign_room');
  const canChangePriority = hasPermission('queues.change_priority');
  const canEmergency = hasPermission('queues.emergency_override');
  const canViewDisplay = hasPermission('queues.display.view');
  const canManageDisplay = hasPermission('queues.display.manage');

  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [selectedDeptId, setSelectedDeptId] = useState(paramDeptId ?? '');
  const [statusBucket, setStatusBucket] = useState<string>('active');
  const [searchTerm, setSearchTerm] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [callNextRoomId, setCallNextRoomId] = useState('');

  const [inspector, setInspector] = useState<{
    entryId: string;
    mode: QueueInspectorMode;
  } | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);

  const branchesQuery = useBranches(organizationService, canViewQueues);
  const activeBranches = useMemo(
    () => (branchesQuery.data ?? []).filter((b) => b.isActive),
    [branchesQuery.data],
  );
  const activeBranch =
    activeBranches.find((b) => b.id === selectedBranchId) ?? activeBranches[0];
  const activeBranchId = activeBranch?.id ?? '';

  // Authorized departments ONLY (enforces department isolation)
  const authorizedDeptsQuery = useAuthorizedQueueDepartments(
    activeBranchId || undefined,
    queueService,
    canViewQueues && Boolean(activeBranchId),
  );
  const authorizedDepts = useMemo(
    () => authorizedDeptsQuery.data ?? [],
    [authorizedDeptsQuery.data],
  );

  // Full branch department list (for Transfer destinations)
  const branchDeptsQuery = useBranchDepartments(
    organizationService,
    activeBranchId,
    canViewQueues && Boolean(activeBranchId),
  );
  const allBranchDepts = useMemo(
    () => (branchDeptsQuery.data ?? []).filter((d) => d.isActive),
    [branchDeptsQuery.data],
  );

  const activeDept = useMemo(() => {
    const requested = paramDeptId || selectedDeptId;
    return (
      authorizedDepts.find((d) => d.id === requested) ?? authorizedDepts[0]
    );
  }, [authorizedDepts, paramDeptId, selectedDeptId]);
  const activeDeptId = activeDept?.id ?? '';

  useQueueRealtimeSync(
    activeBranchId || undefined,
    activeDeptId || undefined,
    Boolean(
      activeBranchId &&
        activeDeptId &&
        canViewQueues &&
        queueService === supabaseQueueService,
    ),
  );

  const roomsQuery = useBranchRooms(
    organizationService,
    activeBranchId,
    canViewQueues && Boolean(activeBranchId),
  );
  const allBranchRooms = useMemo(
    () => roomsQuery.data ?? [],
    [roomsQuery.data],
  );
  const currentDeptRooms = useMemo(
    () =>
      allBranchRooms.filter(
        (r) => r.isActive && r.departmentId === activeDeptId,
      ),
    [allBranchRooms, activeDeptId],
  );

  const entriesQuery = useDepartmentQueueEntries(
    {
      branchId: activeBranchId || undefined,
      departmentId: activeDeptId || undefined,
      queueDate: dateFilter || undefined,
      includeTerminal: true,
    },
    queueService,
    canViewQueues && Boolean(activeBranchId && activeDeptId),
  );

  const callMutation = useCallQueueEntry(queueService);
  const recallMutation = useRecallQueueEntry(queueService);
  const ackMutation = useAcknowledgeQueueArrival(queueService);
  const startMutation = useStartQueueService(queueService);
  const completeMutation = useCompleteQueueService(queueService);
  const restoreMutation = useRestoreQueueEntry(queueService);
  const createQueueMutation = useCreateQueueEntry(queueService);

  const allEntries = useMemo(() => entriesQuery.data ?? [], [entriesQuery.data]);

  const counts = useMemo(() => {
    const waiting = allEntries.filter((e) => e.queueStatus === 'waiting').length;
    const called = allEntries.filter((e) =>
      ['called', 'recalled'].includes(e.queueStatus),
    ).length;
    const arrived = allEntries.filter((e) => e.queueStatus === 'arrived').length;
    const inService = allEntries.filter(
      (e) => e.queueStatus === 'in_service',
    ).length;
    const skipped = allEntries.filter((e) => e.queueStatus === 'skipped').length;
    const completed = allEntries.filter(
      (e) => e.queueStatus === 'completed',
    ).length;
    return { waiting, called, arrived, inService, skipped, completed };
  }, [allEntries]);

  const nextWaitingEntry = useMemo(
    () => allEntries.find((e) => e.queueStatus === 'waiting') ?? null,
    [allEntries],
  );

  const filteredEntries = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return allEntries.filter((entry) => {
      if (
        statusBucket === 'active' &&
        !ACTIVE_STATUSES.includes(entry.queueStatus)
      ) {
        return false;
      }
      if (
        statusBucket === 'called_bucket' &&
        !['called', 'recalled'].includes(entry.queueStatus)
      ) {
        return false;
      }
      if (
        !['active', 'called_bucket', 'all'].includes(statusBucket) &&
        entry.queueStatus !== statusBucket
      ) {
        return false;
      }
      if (!term) return true;
      return (
        entry.queueNumber.toLowerCase().includes(term) ||
        entry.visitNumber.toLowerCase().includes(term) ||
        entry.patientNumber.toLowerCase().includes(term) ||
        entry.patientFullName.toLowerCase().includes(term)
      );
    });
  }, [allEntries, searchTerm, statusBucket]);

  if (!canViewQueues) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">
          Department Queues
        </h1>
        <Alert>
          <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
          <AlertTitle>Department Queue Access Restricted</AlertTitle>
          <AlertDescription>
            Requires an active branch and department role holding{' '}
            <code>queues.view</code>.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  const runAction = async (
    label: string,
    fn: () => Promise<QueueEntry | { queueNumber: string }>,
  ) => {
    setFeedback(null);
    try {
      const updated = await fn();
      setFeedback({
        type: 'success',
        message: `${updated.queueNumber}: ${label}.`,
      });
    } catch (error) {
      setFeedback({
        type: 'error',
        message: normalizeServiceError(error).message,
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            Department Queue Workspace
          </h1>
          <p className="text-sm text-muted-foreground">
            Call waiting patients, acknowledge physical arrival, assign rooms,
            and manage live department throughput.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link to="/reception/queue">Branch Queue Routing</Link>
          </Button>
          {activeBranch && activeDept && canViewDisplay ? (
            <Button asChild variant="outline">
              <Link
                to={`/queue-display/${activeBranch.code}/${activeDept.code}`}
              >
                Open Waiting TV Display
              </Link>
            </Button>
          ) : null}
        </div>
      </div>

      {/* Branch & Department Scope Bar */}
      <Card>
        <CardContent className="space-y-4 pt-5">
          <div className="grid gap-3 md:grid-cols-4 md:items-end">
            <div className="space-y-1">
              <Label htmlFor="dq-branch" className="text-xs">
                Branch
              </Label>
              <select
                id="dq-branch"
                value={activeBranchId}
                onChange={(e) => {
                  setSelectedBranchId(e.target.value);
                  setSelectedDeptId('');
                  setCallNextRoomId('');
                  void navigate('/department-queues');
                }}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                {activeBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="dq-date" className="text-xs">
                Queue Date
              </Label>
              <Input
                id="dq-date"
                type="date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
              />
            </div>

            <div className="space-y-1 md:col-span-2">
              <Label htmlFor="dq-search" className="text-xs">
                Search Queue Number / Patient / Visit
              </Label>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  id="dq-search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="AA-DEN-001, DSD-P-..., or patient name..."
                  className="pl-8"
                />
              </div>
            </div>
          </div>

          {authorizedDeptsQuery.isLoading ? (
            <LoadingState label="Resolving authorized department queues..." />
          ) : authorizedDepts.length === 0 ? (
            <Alert>
              <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
              <AlertTitle>No Authorized Departments in Branch</AlertTitle>
              <AlertDescription>
                Your role does not authorize any active department queue in{' '}
                {activeBranch?.name ?? 'this branch'}. Ask an administrator to
                verify your branch department assignment.
              </AlertDescription>
            </Alert>
          ) : (
            <div
              className="flex flex-wrap gap-2"
              role="tablist"
              aria-label="Authorized department queues"
            >
              {authorizedDepts.map((dept) => {
                const isSelected = dept.id === activeDeptId;
                return (
                  <Button
                    key={dept.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    size="sm"
                    variant={isSelected ? 'default' : 'outline'}
                    onClick={() => {
                      setSelectedDeptId(dept.id);
                      setCallNextRoomId('');
                      void navigate(`/department-queues/${dept.id}`);
                    }}
                  >
                    {dept.name}
                    <Badge
                      variant={isSelected ? 'secondary' : 'outline'}
                      className="ml-2 font-mono text-[10px]"
                    >
                      {dept.queuePrefix}
                    </Badge>
                  </Button>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {feedback ? (
        <Alert variant={feedback.type === 'error' ? 'destructive' : 'default'}>
          {feedback.type === 'error' ? (
            <AlertCircle className="size-4" aria-hidden="true" />
          ) : (
            <CheckCircle2
              className="size-4 text-emerald-700"
              aria-hidden="true"
            />
          )}
          <AlertTitle>
            {feedback.type === 'error' ? 'Queue Action Blocked' : 'Queue Updated'}
          </AlertTitle>
          <AlertDescription>{feedback.message}</AlertDescription>
        </Alert>
      ) : null}

      {activeDept ? (
        <>
          {/* Department Summary + Call Next Bar */}
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Card>
              <CardHeader className="pb-1">
                <CardDescription>Waiting</CardDescription>
                <CardTitle className="text-2xl">{counts.waiting}</CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardDescription>Called / Recalled</CardDescription>
                <CardTitle className="text-2xl">{counts.called}</CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardDescription>Arrived</CardDescription>
                <CardTitle className="text-2xl">{counts.arrived}</CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardDescription>In Service</CardDescription>
                <CardTitle className="text-2xl">{counts.inService}</CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardDescription>Skipped</CardDescription>
                <CardTitle className="text-2xl">{counts.skipped}</CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardDescription>Completed</CardDescription>
                <CardTitle className="text-2xl">{counts.completed}</CardTitle>
              </CardHeader>
            </Card>
          </div>

          {canCall ? (
            <Card className="border-primary/30 bg-primary/5">
              <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-4">
                <div className="space-y-0.5">
                  <p className="text-sm font-semibold">
                    {nextWaitingEntry ? (
                      <>
                        Next Waiting:{' '}
                        <span className="font-mono text-primary">
                          {nextWaitingEntry.queueNumber}
                        </span>{' '}
                        — {nextWaitingEntry.patientFullName} (
                        {nextWaitingEntry.priority.toUpperCase()})
                      </>
                    ) : (
                      `No patients currently waiting in ${activeDept.name}`
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Emergency and urgent entries automatically surface ahead of
                    normal waiting order. Calling does not imply physical arrival.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {currentDeptRooms.length > 0 ? (
                    <select
                      aria-label="Target room for Call Next"
                      value={callNextRoomId}
                      onChange={(e) => setCallNextRoomId(e.target.value)}
                      className="flex h-9 rounded-md border border-input bg-background px-2.5 text-xs"
                    >
                      <option value="">Use entry/default room</option>
                      {currentDeptRooms.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} ({r.roomCode})
                        </option>
                      ))}
                    </select>
                  ) : null}

                  <Button
                    type="button"
                    disabled={!nextWaitingEntry || callMutation.isPending}
                    onClick={() =>
                      nextWaitingEntry &&
                      void runAction('called next patient', () =>
                        callMutation.mutateAsync({
                          queueEntryId: nextWaitingEntry.id,
                          roomId: callNextRoomId || null,
                        }),
                      )
                    }
                  >
                    <Megaphone className="mr-1.5 size-4" aria-hidden="true" />
                    Call Next Patient
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : null}

          {/* Queue Board */}
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <ListChecks
                      className="size-4 text-primary"
                      aria-hidden="true"
                    />
                    {activeDept.name} Live Queue ({filteredEntries.length})
                  </CardTitle>
                  <CardDescription>
                    Filter by operational stage or inspect call &amp; transfer
                    history.
                  </CardDescription>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {[
                    { id: 'active', label: 'Active Board' },
                    { id: 'waiting', label: 'Waiting' },
                    { id: 'called_bucket', label: 'Called' },
                    { id: 'arrived', label: 'Arrived' },
                    { id: 'in_service', label: 'In Service' },
                    { id: 'skipped', label: 'Skipped' },
                    { id: 'completed', label: 'Completed' },
                    { id: 'all', label: 'All' },
                  ].map((tab) => (
                    <Button
                      key={tab.id}
                      type="button"
                      size="xs"
                      variant={statusBucket === tab.id ? 'default' : 'outline'}
                      onClick={() => setStatusBucket(tab.id)}
                    >
                      {tab.label}
                    </Button>
                  ))}
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {entriesQuery.isLoading ? (
                <LoadingState label="Loading department queue entries..." />
              ) : entriesQuery.isError ? (
                <ErrorState
                  title="Unable to load department queue"
                  message={normalizeServiceError(entriesQuery.error).message}
                  onRetry={() => void entriesQuery.refetch()}
                />
              ) : filteredEntries.length === 0 ? (
                <EmptyState
                  title="No queue entries in this view"
                  description="Patients checked into or transferred to this department will appear automatically."
                />
              ) : (
                <div className="divide-y divide-border rounded-lg border border-border">
                  {filteredEntries.map((entry) => {
                    const isInspectorOpen = inspector?.entryId === entry.id;
                    const canRequeueSameDept =
                      canCreateQueue &&
                      ['completed', 'cancelled', 'skipped'].includes(
                        entry.queueStatus,
                      ) &&
                      ['checked_in', 'awaiting_next_step', 'in_progress'].includes(
                        entry.visitStatus,
                      ) &&
                      !allEntries.some(
                        (other) =>
                          other.visitId === entry.visitId &&
                          other.departmentId === entry.departmentId &&
                          ACTIVE_STATUSES.includes(other.queueStatus),
                      );

                    return (
                      <div key={entry.id} className="space-y-3 p-4 text-sm">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-base font-bold text-primary">
                                {entry.queueNumber}
                              </span>
                              <QueueStatusBadge status={entry.queueStatus} />
                              <QueuePriorityBadge priority={entry.priority} />
                              {entry.roomName ? (
                                <Badge variant="secondary">
                                  {entry.roomName} ({entry.roomCode})
                                </Badge>
                              ) : (
                                <Badge variant="outline">No room assigned</Badge>
                              )}
                            </div>

                            <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                              <span className="font-medium text-foreground">
                                {entry.patientFullName}
                              </span>
                              <span className="font-mono">
                                {entry.patientNumber}
                              </span>
                              <span className="font-mono">
                                Visit: {entry.visitNumber}
                              </span>
                              <span>
                                Waiting: {formatElapsedSince(entry.queuedAt, nowMs)}
                              </span>
                              {entry.calledAt ? (
                                <span>
                                  Since Call:{' '}
                                  {formatElapsedSince(
                                    entry.recalledAt ?? entry.calledAt,
                                    nowMs,
                                  )}{' '}
                                  (Calls: {entry.callCount})
                                </span>
                              ) : null}
                              {entry.assignedEmployeeName ? (
                                <span>Staff: {entry.assignedEmployeeName}</span>
                              ) : null}
                              {entry.arrivalAcknowledgedByName ? (
                                <span>
                                  Arrival Ack: {entry.arrivalAcknowledgedByName}
                                </span>
                              ) : null}
                            </div>

                            {entry.priorityReason || entry.statusReason || entry.notes ? (
                              <p className="text-xs text-muted-foreground">
                                {entry.priorityReason ??
                                  entry.statusReason ??
                                  entry.notes}
                              </p>
                            ) : null}
                          </div>

                          <div className="flex flex-wrap gap-1.5">
                            {canCall && entry.queueStatus === 'waiting' ? (
                              <Button
                                type="button"
                                size="xs"
                                onClick={() =>
                                  void runAction('called patient', () =>
                                    callMutation.mutateAsync({
                                      queueEntryId: entry.id,
                                    }),
                                  )
                                }
                                disabled={callMutation.isPending}
                              >
                                <Megaphone
                                  className="mr-1 size-3"
                                  aria-hidden="true"
                                />
                                Call
                              </Button>
                            ) : null}

                            {canRecall &&
                            ['called', 'recalled', 'skipped'].includes(
                              entry.queueStatus,
                            ) ? (
                              <Button
                                type="button"
                                size="xs"
                                variant="outline"
                                onClick={() =>
                                  void runAction('recalled patient', () =>
                                    recallMutation.mutateAsync({
                                      queueEntryId: entry.id,
                                    }),
                                  )
                                }
                                disabled={recallMutation.isPending}
                              >
                                Recall
                              </Button>
                            ) : null}

                            {canAckArrival &&
                            ['waiting', 'called', 'recalled', 'skipped'].includes(
                              entry.queueStatus,
                            ) ? (
                              <Button
                                type="button"
                                size="xs"
                                variant="secondary"
                                onClick={() =>
                                  void runAction(
                                    'acknowledged physical arrival',
                                    () =>
                                      ackMutation.mutateAsync({
                                        queueEntryId: entry.id,
                                      }),
                                  )
                                }
                                disabled={ackMutation.isPending}
                              >
                                <UserCheck
                                  className="mr-1 size-3"
                                  aria-hidden="true"
                                />
                                Acknowledge Arrival
                              </Button>
                            ) : null}

                            {canStartService &&
                            entry.queueStatus === 'arrived' ? (
                              <Button
                                type="button"
                                size="xs"
                                onClick={() =>
                                  void runAction('started service', () =>
                                    startMutation.mutateAsync({
                                      queueEntryId: entry.id,
                                    }),
                                  )
                                }
                                disabled={startMutation.isPending}
                              >
                                <Play
                                  className="mr-1 size-3"
                                  aria-hidden="true"
                                />
                                Start Service
                              </Button>
                            ) : null}

                            {canCompleteService &&
                            entry.queueStatus === 'in_service' ? (
                              <Button
                                type="button"
                                size="xs"
                                onClick={() =>
                                  void runAction('completed service', () =>
                                    completeMutation.mutateAsync({
                                      queueEntryId: entry.id,
                                    }),
                                  )
                                }
                                disabled={completeMutation.isPending}
                              >
                                <CheckCircle2
                                  className="mr-1 size-3"
                                  aria-hidden="true"
                                />
                                Complete Service
                              </Button>
                            ) : null}

                            {canRecall && entry.queueStatus === 'skipped' ? (
                              <Button
                                type="button"
                                size="xs"
                                variant="outline"
                                onClick={() =>
                                  void runAction('restored to waiting', () =>
                                    restoreMutation.mutateAsync({
                                      queueEntryId: entry.id,
                                    }),
                                  )
                                }
                                disabled={restoreMutation.isPending}
                              >
                                <RotateCcw
                                  className="mr-1 size-3"
                                  aria-hidden="true"
                                />
                                Restore
                              </Button>
                            ) : null}

                            {canAssignRoom &&
                            ACTIVE_STATUSES.includes(entry.queueStatus) ? (
                              <Button
                                type="button"
                                size="xs"
                                variant="ghost"
                                onClick={() =>
                                  setInspector(
                                    isInspectorOpen && inspector.mode === 'room'
                                      ? null
                                      : { entryId: entry.id, mode: 'room' },
                                  )
                                }
                              >
                                <DoorOpen
                                  className="mr-1 size-3"
                                  aria-hidden="true"
                                />
                                Room
                              </Button>
                            ) : null}

                            {canChangePriority &&
                            !['completed', 'cancelled', 'transferred'].includes(
                              entry.queueStatus,
                            ) ? (
                              <Button
                                type="button"
                                size="xs"
                                variant="ghost"
                                onClick={() =>
                                  setInspector(
                                    isInspectorOpen &&
                                      inspector.mode === 'priority'
                                      ? null
                                      : { entryId: entry.id, mode: 'priority' },
                                  )
                                }
                              >
                                <SlidersHorizontal
                                  className="mr-1 size-3"
                                  aria-hidden="true"
                                />
                                Priority
                              </Button>
                            ) : null}

                            {canTransfer &&
                            [
                              'waiting',
                              'called',
                              'recalled',
                              'arrived',
                            ].includes(entry.queueStatus) ? (
                              <Button
                                type="button"
                                size="xs"
                                variant="ghost"
                                onClick={() =>
                                  setInspector(
                                    isInspectorOpen &&
                                      inspector.mode === 'transfer'
                                      ? null
                                      : { entryId: entry.id, mode: 'transfer' },
                                  )
                                }
                              >
                                <ArrowRightLeft
                                  className="mr-1 size-3"
                                  aria-hidden="true"
                                />
                                Transfer
                              </Button>
                            ) : null}

                            {canSkip &&
                            [
                              'waiting',
                              'called',
                              'recalled',
                              'arrived',
                            ].includes(entry.queueStatus) ? (
                              <Button
                                type="button"
                                size="xs"
                                variant="ghost"
                                onClick={() =>
                                  setInspector(
                                    isInspectorOpen && inspector.mode === 'skip'
                                      ? null
                                      : { entryId: entry.id, mode: 'skip' },
                                  )
                                }
                              >
                                Skip
                              </Button>
                            ) : null}

                            {canSkip &&
                            [
                              'waiting',
                              'called',
                              'recalled',
                              'arrived',
                              'skipped',
                            ].includes(entry.queueStatus) ? (
                              <Button
                                type="button"
                                size="xs"
                                variant="ghost"
                                onClick={() =>
                                  setInspector(
                                    isInspectorOpen &&
                                      inspector.mode === 'cancel'
                                      ? null
                                      : { entryId: entry.id, mode: 'cancel' },
                                  )
                                }
                              >
                                <XCircle
                                  className="mr-1 size-3"
                                  aria-hidden="true"
                                />
                                Cancel
                              </Button>
                            ) : null}

                            {canRequeueSameDept ? (
                              <Button
                                type="button"
                                size="xs"
                                variant="outline"
                                onClick={() =>
                                  void runAction('re-queued return visit', () =>
                                    createQueueMutation.mutateAsync({
                                      branchId: entry.branchId,
                                      visitId: entry.visitId,
                                      departmentId: entry.departmentId,
                                      priority: 'normal',
                                      notes: `Return visit re-entry following ${entry.queueNumber}`,
                                      idempotencyKey:
                                        generateIdempotencyKey('qret'),
                                    }),
                                  )
                                }
                                disabled={createQueueMutation.isPending}
                              >
                                Return Re-Queue
                              </Button>
                            ) : null}

                            <Button
                              type="button"
                              size="xs"
                              variant="ghost"
                              onClick={() =>
                                setInspector(
                                  isInspectorOpen &&
                                    inspector.mode === 'history'
                                    ? null
                                    : { entryId: entry.id, mode: 'history' },
                                )
                              }
                            >
                              <History
                                className="mr-1 size-3"
                                aria-hidden="true"
                              />
                              History
                            </Button>
                          </div>
                        </div>

                        {isInspectorOpen ? (
                          <QueueInspectorPanel
                            entry={entry}
                            mode={inspector.mode}
                            branchDepartments={allBranchDepts}
                            branchRooms={allBranchRooms}
                            canEmergencyOverride={canEmergency}
                            onClose={() => setInspector(null)}
                            onSuccessMessage={(msg) =>
                              setFeedback({ type: 'success', message: msg })
                            }
                            onErrorMessage={(msg) =>
                              setFeedback({ type: 'error', message: msg })
                            }
                            queueService={queueService}
                          />
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {activeBranch ? (
            <DisplayTokenPanel
              branchId={activeBranch.id}
              branchCode={activeBranch.code}
              departmentId={activeDept.id}
              departmentCode={activeDept.code}
              departmentName={activeDept.name}
              canViewDisplay={canViewDisplay}
              canManageTokens={canManageDisplay}
              queueService={queueService}
              organizationService={organizationService}
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}
