import {
  AlertCircle,
  ArrowRightLeft,
  CheckCircle2,
  DoorOpen,
  History,
  ListOrdered,
  Loader2,
  Megaphone,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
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
import { useBranchVisits } from '@/features/reception/hooks/useReceptionQueries';
import { normalizeServiceError } from '@/services/api/client';
import {
  supabaseOrganizationService,
  type OrganizationService,
} from '@/services/organization/organizationService';
import {
  supabaseQueueService,
  type QueueService,
} from '@/services/queue/queueService';
import {
  supabaseReceptionService,
  type ReceptionService,
} from '@/services/reception/receptionService';
import type { QueueEntry, QueuePriority, QueueStatus } from '@/types/queue';
import { formatElapsedSince, getTodayInTimezone } from '@/utils/format';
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
  useCallQueueEntry,
  useCreateQueueEntry,
  useDepartmentQueueEntries,
  useQueueRealtimeSync,
  useRecallQueueEntry,
  useRestoreQueueEntry,
} from '../hooks/useQueueQueries';

interface ReceptionQueuePageProps {
  queueService?: QueueService;
  receptionService?: ReceptionService;
  organizationService?: OrganizationService;
}

const ACTIVE_QUEUE_STATUSES: QueueStatus[] = [
  'waiting',
  'called',
  'recalled',
  'arrived',
  'in_service',
];

export function ReceptionQueuePage({
  queueService = supabaseQueueService,
  receptionService = supabaseReceptionService,
  organizationService = supabaseOrganizationService,
}: ReceptionQueuePageProps) {
  const { hasPermission } = useAuth();
  const canViewQueues = hasPermission('queues.view');
  const canCreateQueue = hasPermission('queues.create');
  const canCall = hasPermission('queues.call');
  const canRecall = hasPermission('queues.recall');
  const canAckArrival = hasPermission('queues.acknowledge_arrival');
  const canSkip = hasPermission('queues.skip');
  const canTransfer = hasPermission('queues.transfer');
  const canAssignRoom = hasPermission('queues.assign_room');
  const canChangePriority = hasPermission('queues.change_priority');
  const canEmergency = hasPermission('queues.emergency_override');
  const canViewVisits = hasPermission('visits.view');
  const canViewDisplay = hasPermission('queues.display.view');
  const canManageDisplay = hasPermission('queues.display.manage');

  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [selectedDateOverride, setSelectedDateOverride] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('active');
  const [searchTerm, setSearchTerm] = useState('');

  // Controlled enqueue state for checked-in visits awaiting queue routing
  const [enqueueVisitId, setEnqueueVisitId] = useState('');
  const [enqueueDeptId, setEnqueueDeptId] = useState('');
  const [enqueueRoomId, setEnqueueRoomId] = useState('');
  const [enqueuePriority, setEnqueuePriority] =
    useState<QueuePriority>('normal');
  const [enqueueNotes, setEnqueueNotes] = useState('');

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

  const targetDate =
    selectedDateOverride || getTodayInTimezone(activeBranch?.timezone);

  useQueueRealtimeSync(
    activeBranchId || undefined,
    deptFilter || undefined,
    Boolean(
      activeBranchId &&
        canViewQueues &&
        queueService === supabaseQueueService,
    ),
  );

  const deptsQuery = useBranchDepartments(
    organizationService,
    activeBranchId,
    canViewQueues && Boolean(activeBranchId),
  );
  const activeDepts = useMemo(
    () => (deptsQuery.data ?? []).filter((d) => d.isActive),
    [deptsQuery.data],
  );

  const roomsQuery = useBranchRooms(
    organizationService,
    activeBranchId,
    canViewQueues && Boolean(activeBranchId),
  );
  const allRooms = useMemo(() => roomsQuery.data ?? [], [roomsQuery.data]);

  const queueEntriesQuery = useDepartmentQueueEntries(
    {
      branchId: activeBranchId || undefined,
      departmentId: deptFilter || undefined,
      queueDate: selectedDateOverride || undefined,
      includeTerminal: true,
    },
    queueService,
    canViewQueues && Boolean(activeBranchId),
  );

  const visitsQuery = useBranchVisits(
    {
      branchId: activeBranchId || undefined,
      visitDate: targetDate,
    },
    receptionService,
    canViewQueues && canViewVisits && Boolean(activeBranchId),
  );

  const createQueueMutation = useCreateQueueEntry(queueService);
  const callMutation = useCallQueueEntry(queueService);
  const recallMutation = useRecallQueueEntry(queueService);
  const ackArrivalMutation = useAcknowledgeQueueArrival(queueService);
  const restoreMutation = useRestoreQueueEntry(queueService);

  const queueEntries = useMemo(
    () => queueEntriesQuery.data ?? [],
    [queueEntriesQuery.data],
  );

  // Checked-in / active visits today that currently have ZERO active queue entries
  const unqueuedCheckedInVisits = useMemo(() => {
    const activeQueuedVisitIds = new Set(
      queueEntries
        .filter((qe) => ACTIVE_QUEUE_STATUSES.includes(qe.queueStatus))
        .map((qe) => qe.visitId),
    );
    return (visitsQuery.data ?? []).filter(
      (v) =>
        ['checked_in', 'awaiting_next_step', 'in_progress'].includes(
          v.visitStatus,
        ) && !activeQueuedVisitIds.has(v.id),
    );
  }, [queueEntries, visitsQuery.data]);

  const defaultEnqueueDeptId = useMemo(() => {
    if (enqueueDeptId) return enqueueDeptId;
    const triageOrDental = activeDepts.find(
      (d) => d.departmentType === 'triage' || d.departmentType === 'dental',
    );
    return triageOrDental?.id ?? activeDepts[0]?.id ?? '';
  }, [activeDepts, enqueueDeptId]);

  const enqueueDeptRooms = useMemo(
    () =>
      allRooms.filter(
        (r) => r.isActive && r.departmentId === defaultEnqueueDeptId,
      ),
    [allRooms, defaultEnqueueDeptId],
  );

  const filteredQueueEntries = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return queueEntries.filter((entry) => {
      if (
        statusFilter === 'active' &&
        !ACTIVE_QUEUE_STATUSES.includes(entry.queueStatus)
      ) {
        return false;
      }
      if (
        statusFilter !== 'active' &&
        statusFilter !== 'all' &&
        entry.queueStatus !== statusFilter
      ) {
        return false;
      }
      if (!term) return true;
      return (
        entry.queueNumber.toLowerCase().includes(term) ||
        entry.visitNumber.toLowerCase().includes(term) ||
        entry.patientNumber.toLowerCase().includes(term) ||
        entry.patientFullName.toLowerCase().includes(term) ||
        entry.departmentName.toLowerCase().includes(term)
      );
    });
  }, [queueEntries, searchTerm, statusFilter]);

  const selectedDisplayDept = useMemo(
    () =>
      activeDepts.find((d) => d.id === deptFilter) ??
      activeDepts.find((d) => d.departmentType === 'triage') ??
      activeDepts[0],
    [activeDepts, deptFilter],
  );

  if (!canViewQueues) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">
          Reception Queue Routing
        </h1>
        <Alert>
          <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
          <AlertTitle>Queue Access Restricted</AlertTitle>
          <AlertDescription>
            Requires active branch authorization with{' '}
            <code>queues.view</code>.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  const handleEnqueueVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const visitId = enqueueVisitId || unqueuedCheckedInVisits[0]?.id || '';
    if (!activeBranchId || !visitId || !defaultEnqueueDeptId) {
      setFeedback({
        type: 'error',
        message: 'Select both a checked-in visit and a destination department.',
      });
      return;
    }
    try {
      const created = await createQueueMutation.mutateAsync({
        branchId: activeBranchId,
        visitId,
        departmentId: defaultEnqueueDeptId,
        priority: enqueuePriority,
        roomId: enqueueRoomId || null,
        notes: enqueueNotes || undefined,
        priorityReason:
          enqueuePriority === 'emergency'
            ? enqueueNotes || 'Reception urgent routing'
            : undefined,
        idempotencyKey: generateIdempotencyKey('qenq'),
      });
      setFeedback({
        type: 'success',
        message: `Assigned queue number ${created.queueNumber}.`,
      });
      setEnqueueVisitId('');
      setEnqueueRoomId('');
      setEnqueueNotes('');
      setEnqueuePriority('normal');
    } catch (error) {
      setFeedback({
        type: 'error',
        message: normalizeServiceError(error).message,
      });
    }
  };

  const runQuickMutation = async (
    actionLabel: string,
    fn: () => Promise<QueueEntry | { queueNumber: string }>,
  ) => {
    setFeedback(null);
    try {
      const updated = await fn();
      setFeedback({
        type: 'success',
        message: `${updated.queueNumber}: ${actionLabel}.`,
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
            Reception &amp; Branch Queue Board
          </h1>
          <p className="text-sm text-muted-foreground">
            Route checked-in patients into branch department queues and monitor
            real-time waiting and call statuses.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link to="/reception">Reception Dashboard</Link>
          </Button>
          <Button asChild>
            <Link to="/department-queues">Open Department Queues</Link>
          </Button>
        </div>
      </div>

      {/* Filters Bar */}
      <Card>
        <CardContent className="grid gap-3 pt-5 md:grid-cols-5">
          <div className="space-y-1">
            <Label htmlFor="rq-branch" className="text-xs">
              Branch
            </Label>
            <select
              id="rq-branch"
              value={activeBranchId}
              onChange={(e) => {
                setSelectedBranchId(e.target.value);
                setDeptFilter('');
                setEnqueueVisitId('');
              }}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
            >
              {activeBranches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.code})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <Label htmlFor="rq-dept" className="text-xs">
              Department Filter
            </Label>
            <select
              id="rq-dept"
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
            >
              <option value="">All Authorized Departments</option>
              {activeDepts.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <Label htmlFor="rq-status" className="text-xs">
              Queue Status
            </Label>
            <select
              id="rq-status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
            >
              <option value="active">Active (Waiting / Called / Service)</option>
              <option value="all">All Today</option>
              <option value="waiting">Waiting Only</option>
              <option value="called">Called</option>
              <option value="recalled">Recalled</option>
              <option value="arrived">Arrived</option>
              <option value="in_service">In Service</option>
              <option value="skipped">Skipped</option>
              <option value="completed">Completed</option>
              <option value="transferred">Transferred</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>

          <div className="space-y-1">
            <Label htmlFor="rq-date" className="text-xs">
              Queue Date
            </Label>
            <Input
              id="rq-date"
              type="date"
              value={selectedDateOverride}
              onChange={(e) => setSelectedDateOverride(e.target.value)}
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="rq-search" className="text-xs">
              Search Queue / Patient
            </Label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                id="rq-search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="AA-TRI-001, DSD-P-..."
                className="pl-8"
              />
            </div>
          </div>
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

      {/* Checked-In Visits Needing Queue Assignment */}
      {canCreateQueue ? (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Plus className="size-4 text-primary" aria-hidden="true" />
                  Route Checked-In Visit to Queue
                </CardTitle>
                <CardDescription>
                  {unqueuedCheckedInVisits.length} active checked-in visit(s)
                  currently without an open department queue entry.
                </CardDescription>
              </div>
              <Badge variant="outline">
                Unqueued Active: {unqueuedCheckedInVisits.length}
              </Badge>
            </div>
          </CardHeader>
          <CardContent>
            {unqueuedCheckedInVisits.length === 0 ? (
              <EmptyState
                title="All checked-in visits are queued"
                description="Use Walk-In Check-In or Appointment Arrival to check in additional patients."
              />
            ) : (
              <form
                onSubmit={(e) => void handleEnqueueVisit(e)}
                className="grid gap-3 md:grid-cols-5 md:items-end"
              >
                <div className="space-y-1 md:col-span-2">
                  <Label htmlFor="enq-visit" className="text-xs">
                    Checked-In Visit *
                  </Label>
                  <select
                    id="enq-visit"
                    value={enqueueVisitId || unqueuedCheckedInVisits[0]?.id}
                    onChange={(e) => setEnqueueVisitId(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-xs"
                  >
                    {unqueuedCheckedInVisits.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.visitNumber} — {v.patientName ?? v.patientNumber} (
                        {v.visitStatus.replace(/_/g, ' ')})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="enq-dept" className="text-xs">
                    Department *
                  </Label>
                  <select
                    id="enq-dept"
                    value={defaultEnqueueDeptId}
                    onChange={(e) => {
                      setEnqueueDeptId(e.target.value);
                      setEnqueueRoomId('');
                    }}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-xs"
                  >
                    {activeDepts.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="enq-prio" className="text-xs">
                    Priority
                  </Label>
                  <select
                    id="enq-prio"
                    value={enqueuePriority}
                    onChange={(e) =>
                      setEnqueuePriority(e.target.value as QueuePriority)
                    }
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-xs"
                  >
                    <option value="normal">Normal</option>
                    <option value="priority" disabled={!canChangePriority}>
                      Priority
                    </option>
                    <option value="urgent" disabled={!canChangePriority}>
                      Urgent
                    </option>
                    <option value="emergency" disabled={!canEmergency}>
                      Emergency
                    </option>
                  </select>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="enq-room" className="text-xs">
                    Optional Room
                  </Label>
                  <select
                    id="enq-room"
                    value={enqueueRoomId}
                    onChange={(e) => setEnqueueRoomId(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-xs"
                  >
                    <option value="">Any dept room</option>
                    {enqueueDeptRooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({r.roomCode})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-4">
                  <Input
                    value={enqueueNotes}
                    onChange={(e) => setEnqueueNotes(e.target.value)}
                    placeholder="Operational queue note (e.g. mobility help or priority note)..."
                    className="h-8 text-xs"
                    aria-label="Queue routing note"
                  />
                </div>

                <Button
                  type="submit"
                  size="sm"
                  disabled={createQueueMutation.isPending}
                >
                  {createQueueMutation.isPending ? (
                    <Loader2 className="mr-1.5 size-4 animate-spin" />
                  ) : null}
                  Assign Queue Number
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      ) : null}

      {/* Live Branch Queue Directory */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <ListOrdered
                  className="size-4 text-primary"
                  aria-hidden="true"
                />
                Department Queue Entries ({filteredQueueEntries.length})
              </CardTitle>
              <CardDescription>
                Queue numbers, departments, waiting times, rooms, and statuses
                for {activeBranch?.name ?? 'selected branch'}.
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {queueEntriesQuery.isLoading ? (
            <LoadingState label="Loading branch queues..." />
          ) : queueEntriesQuery.isError ? (
            <ErrorState
              title="Unable to load queues"
              message={normalizeServiceError(queueEntriesQuery.error).message}
              onRetry={() => void queueEntriesQuery.refetch()}
            />
          ) : filteredQueueEntries.length === 0 ? (
            <EmptyState
              title="No queue entries match current filters"
              description="Checked-in patients routed to departments appear here in real time."
            />
          ) : (
            <div className="divide-y divide-border rounded-lg border border-border">
              {filteredQueueEntries.map((entry) => {
                const isInspectorOpen = inspector?.entryId === entry.id;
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
                          <Badge variant="outline">{entry.departmentName}</Badge>
                          {entry.roomName ? (
                            <Badge variant="secondary">
                              {entry.roomName} ({entry.roomCode})
                            </Badge>
                          ) : null}
                        </div>
                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                          <span className="font-medium text-foreground">
                            {entry.patientFullName}
                          </span>
                          <span className="font-mono">{entry.patientNumber}</span>
                          <span className="font-mono">
                            Visit: {entry.visitNumber}
                          </span>
                          <span>
                            Wait: {formatElapsedSince(entry.queuedAt, nowMs)}
                          </span>
                          {entry.calledAt ? (
                            <span>
                              Called:{' '}
                              {formatElapsedSince(
                                entry.recalledAt ?? entry.calledAt,
                                nowMs,
                              )}{' '}
                              ago (x{entry.callCount})
                            </span>
                          ) : null}
                          {entry.assignedEmployeeName ? (
                            <span>Staff: {entry.assignedEmployeeName}</span>
                          ) : null}
                        </div>
                        {entry.statusReason || entry.priorityReason ? (
                          <p className="text-xs text-muted-foreground">
                            Note:{' '}
                            {entry.priorityReason ?? entry.statusReason}
                          </p>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {canCall && entry.queueStatus === 'waiting' ? (
                          <Button
                            type="button"
                            size="xs"
                            onClick={() =>
                              void runQuickMutation('patient called', () =>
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
                              void runQuickMutation('patient recalled', () =>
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
                              void runQuickMutation(
                                'physical arrival confirmed',
                                () =>
                                  ackArrivalMutation.mutateAsync({
                                    queueEntryId: entry.id,
                                  }),
                              )
                            }
                            disabled={ackArrivalMutation.isPending}
                          >
                            <UserCheck
                              className="mr-1 size-3"
                              aria-hidden="true"
                            />
                            Arrived
                          </Button>
                        ) : null}

                        {canRecall && entry.queueStatus === 'skipped' ? (
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            onClick={() =>
                              void runQuickMutation('restored to waiting', () =>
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
                        ACTIVE_QUEUE_STATUSES.includes(entry.queueStatus) ? (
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
                                isInspectorOpen && inspector.mode === 'priority'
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
                        ['waiting', 'called', 'recalled', 'arrived'].includes(
                          entry.queueStatus,
                        ) ? (
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            onClick={() =>
                              setInspector(
                                isInspectorOpen && inspector.mode === 'transfer'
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
                        ['waiting', 'called', 'recalled', 'arrived'].includes(
                          entry.queueStatus,
                        ) ? (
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
                                isInspectorOpen && inspector.mode === 'cancel'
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

                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          onClick={() =>
                            setInspector(
                              isInspectorOpen && inspector.mode === 'history'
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
                        branchDepartments={activeDepts}
                        branchRooms={allRooms}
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

      {activeBranch && selectedDisplayDept ? (
        <DisplayTokenPanel
          branchId={activeBranch.id}
          branchCode={activeBranch.code}
          departmentId={selectedDisplayDept.id}
          departmentCode={selectedDisplayDept.code}
          departmentName={selectedDisplayDept.name}
          canViewDisplay={canViewDisplay}
          canManageTokens={canManageDisplay}
          queueService={queueService}
          organizationService={organizationService}
        />
      ) : null}
    </div>
  );
}
