import {
  CheckCircle2,
  ClipboardList,
  CornerUpLeft,
  DoorOpen,
  Loader2,
  PauseCircle,
  Play,
  RefreshCw,
  ShieldAlert,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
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
  useBranchRooms,
  useBranches,
} from '@/features/organization/hooks/useOrganizationQueries';
import { QueuePriorityBadge } from '@/features/queues/components/QueueBadges';
import { useAuthorizedQueueDepartments } from '@/features/queues/hooks/useQueueQueries';
import { normalizeServiceError } from '@/services/api/client';
import {
  subscribeToBranchJourneyRealtime,
  supabaseJourneyService,
  type JourneyService,
} from '@/services/journey/journeyService';
import type { DepartmentOrderItem } from '@/types/journey';
import { formatDateTime } from '@/utils/format';
import { DepartmentOrderStatusBadge } from '../components/JourneyStatusBadges';
import {
  useBranchDepartmentOrders,
  useTransitionDepartmentOrder,
} from '../hooks/useJourneyQueries';

interface DepartmentOrdersPageProps {
  journeyService?: JourneyService;
  organizationService?: OrganizationService;
}

export function DepartmentOrdersPage({
  journeyService = supabaseJourneyService,
  organizationService = supabaseOrganizationService,
}: DepartmentOrdersPageProps) {
  const { departmentId: paramDepartmentId } = useParams<{
    departmentId?: string;
  }>();
  const { authorization, hasPermission } = useAuth();
  const branchesQuery = useBranches(organizationService, true);
  const branches = useMemo(() => branchesQuery.data ?? [], [branchesQuery.data]);

  const [selectedBranchId, setSelectedBranchId] = useState<string>('');
  const [selectedDeptId, setSelectedDeptId] = useState<string>(
    paramDepartmentId ?? '',
  );
  const [includeTerminal, setIncludeTerminal] = useState<boolean>(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  // Active modal/inline state for order completion/return/reason
  const [activeOrderAction, setActiveOrderAction] = useState<{
    order: DepartmentOrderItem;
    mode: 'complete' | 'return' | 'reject' | 'cancel' | 'hold';
  } | null>(null);
  const [actionRoomId, setActionRoomId] = useState<string>('');
  const [reasonText, setReasonText] = useState<string>('');
  const [responseSummary, setResponseSummary] = useState<string>('');

  useEffect(() => {
    if (!selectedBranchId && branches.length > 0) {
      const primary = authorization?.employee?.primaryBranchId;
      const match = branches.find((b) => b.id === primary) ?? branches[0];
      setSelectedBranchId(match.id);
    }
  }, [authorization?.employee?.primaryBranchId, branches, selectedBranchId]);

  useEffect(() => {
    if (paramDepartmentId) {
      setSelectedDeptId(paramDepartmentId);
    }
  }, [paramDepartmentId]);

  const canViewOrders = hasPermission(
    'orders.view',
    selectedBranchId || undefined,
  );
  const canAck = hasPermission(
    'orders.acknowledge',
    selectedBranchId || undefined,
  );
  const canExecute = hasPermission(
    'orders.execute',
    selectedBranchId || undefined,
  );
  const canCancel = hasPermission(
    'orders.cancel',
    selectedBranchId || undefined,
  );

  const authDeptsQuery = useAuthorizedQueueDepartments(
    selectedBranchId || undefined,
  );
  const roomsQuery = useBranchRooms(
    organizationService,
    selectedBranchId || '',
    Boolean(selectedBranchId),
  );
  const ordersQuery = useBranchDepartmentOrders(
    {
      branchId: selectedBranchId || undefined,
      departmentId: selectedDeptId || undefined,
      includeTerminal,
    },
    journeyService,
    canViewOrders,
  );
  const transitionMutation = useTransitionDepartmentOrder(journeyService);

  useEffect(() => {
    return subscribeToBranchJourneyRealtime(
      selectedBranchId || undefined,
      () => {
        void ordersQuery.refetch();
      },
    );
  }, [ordersQuery, selectedBranchId]);

  const roomsByDept = useMemo(() => {
    const map = new Map<string, Array<{ id: string; name: string }>>();
    for (const r of roomsQuery.data ?? []) {
      if (!r.isActive) continue;
      const list = map.get(r.departmentId) ?? [];
      list.push({ id: r.id, name: r.name });
      map.set(r.departmentId, list);
    }
    return map;
  }, [roomsQuery.data]);

  const executeQuickTransition = async (
    order: DepartmentOrderItem,
    targetStatus: 'acknowledged' | 'patient_arrived' | 'in_service',
  ) => {
    setActionError(null);
    setActionMessage(null);
    try {
      await transitionMutation.mutateAsync({
        orderId: order.orderId,
        targetStatus,
      });
      setActionMessage(
        `Order ${order.orderNumber} updated to ${targetStatus.replace(/_/g, ' ')}.`,
      );
    } catch (error) {
      setActionError(normalizeServiceError(error).message);
    }
  };

  const submitDetailedAction = async () => {
    if (!activeOrderAction) return;
    setActionError(null);
    setActionMessage(null);
    const { order, mode } = activeOrderAction;
    try {
      const res = await transitionMutation.mutateAsync({
        orderId: order.orderId,
        targetStatus:
          mode === 'complete'
            ? 'completed'
            : mode === 'return'
              ? 'returned_to_requesting_department'
              : mode === 'hold'
                ? 'on_hold'
                : mode === 'reject'
                  ? 'rejected'
                  : 'cancelled',
        roomId: actionRoomId || undefined,
        reason:
          mode === 'reject' || mode === 'cancel' || mode === 'hold'
            ? reasonText
            : undefined,
        completionNotes:
          mode === 'complete' || mode === 'return' ? reasonText : undefined,
        clinicalResponseSummary:
          mode === 'complete' || mode === 'return' ? responseSummary : undefined,
        returnClinicalReason:
          mode === 'return'
            ? reasonText || `Completed ${order.orderNumber}; return to clinician`
            : undefined,
      });

      setActionMessage(
        res.returnOrder
          ? `Order ${order.orderNumber} completed and linked return referral ${res.returnOrder.order_number} created.`
          : `Order ${order.orderNumber} updated cleanly.`,
      );
      setActiveOrderAction(null);
      setReasonText('');
      setResponseSummary('');
      setActionRoomId('');
    } catch (error) {
      setActionError(normalizeServiceError(error).message);
    }
  };

  if (!canViewOrders && selectedBranchId) {
    return (
      <Alert>
        <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
        <AlertTitle>Department Orders Restricted</AlertTitle>
        <AlertDescription>
          <code>orders.view</code> permission is required to access digital department orders.
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Digital Department Orders &amp; Handoffs
          </h1>
          <p className="text-sm text-muted-foreground">
            Receive department orders, confirm physical patient arrival, track service execution, and send linked return referrals.
          </p>
        </div>

        <Button asChild variant="outline" size="sm">
          <Link to="/journeys">All Patient Journeys</Link>
        </Button>
      </div>

      {/* Filter Bar */}
      <Card>
        <CardContent className="grid gap-4 pt-6 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="orders-branch">Clinic Branch</Label>
            <select
              id="orders-branch"
              value={selectedBranchId}
              onChange={(e) => {
                setSelectedBranchId(e.target.value);
                setSelectedDeptId('');
              }}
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
            <Label htmlFor="orders-dept">Department Scope</Label>
            <select
              id="orders-dept"
              value={selectedDeptId}
              onChange={(e) => setSelectedDeptId(e.target.value)}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
            >
              <option value="">All Authorized Departments</option>
              {(authDeptsQuery.data ?? []).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.code})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end justify-between gap-2">
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={includeTerminal}
                onChange={(e) => setIncludeTerminal(e.target.checked)}
              />
              Show completed / cancelled
            </label>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void ordersQuery.refetch()}
            >
              <RefreshCw className="mr-1.5 size-3.5" aria-hidden="true" />
              Refresh
            </Button>
          </div>
        </CardContent>
      </Card>

      {actionError ? (
        <Alert variant="destructive">
          <AlertTitle>Order Action Failed</AlertTitle>
          <AlertDescription>{actionError}</AlertDescription>
        </Alert>
      ) : null}

      {actionMessage ? (
        <Alert className="border-emerald-300 bg-emerald-50/70">
          <AlertTitle className="text-emerald-900">Order Updated</AlertTitle>
          <AlertDescription className="text-emerald-900">
            {actionMessage}
          </AlertDescription>
        </Alert>
      ) : null}

      {/* Inline Action Drawer for Complete / Return / Hold / Reject / Cancel */}
      {activeOrderAction ? (
        <Card className="border-primary/40 bg-primary/5">
          <CardHeader>
            <CardTitle className="text-base">
              {activeOrderAction.mode === 'return'
                ? `Complete & Return to Requesting Department (${activeOrderAction.order.originDepartmentName})`
                : activeOrderAction.mode === 'complete'
                  ? `Complete Order ${activeOrderAction.order.orderNumber}`
                  : `${activeOrderAction.mode.toUpperCase()} Order ${activeOrderAction.order.orderNumber}`}
            </CardTitle>
            <CardDescription>
              {activeOrderAction.order.patientName} ·{' '}
              {activeOrderAction.order.requestedService}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {activeOrderAction.mode === 'complete' ||
            activeOrderAction.mode === 'return' ? (
              <>
                <div className="space-y-1">
                  <Label htmlFor="order-resp-summary">
                    Clinical / Service Result Summary
                  </Label>
                  <Input
                    id="order-resp-summary"
                    value={responseSummary}
                    onChange={(e) => setResponseSummary(e.target.value)}
                    placeholder="e.g. Periapical radiograph captured; findings attached for dentist review"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="order-comp-notes">Completion Notes</Label>
                  <Input
                    id="order-comp-notes"
                    value={reasonText}
                    onChange={(e) => setReasonText(e.target.value)}
                    placeholder="Optional operational handoff notes"
                  />
                </div>
              </>
            ) : (
              <div className="space-y-1">
                <Label htmlFor="order-reason">
                  Documented Reason * (min 3 chars)
                </Label>
                <Input
                  id="order-reason"
                  value={reasonText}
                  onChange={(e) => setReasonText(e.target.value)}
                  placeholder="Enter reason for hold / rejection / cancellation..."
                />
              </div>
            )}

            <div className="space-y-1">
              <Label htmlFor="order-room">Assigned Room (Optional)</Label>
              <select
                id="order-room"
                value={actionRoomId}
                onChange={(e) => setActionRoomId(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">Keep current room</option>
                {(
                  roomsByDept.get(
                    activeOrderAction.order.destinationDepartmentId,
                  ) ?? []
                ).map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                onClick={() => void submitDetailedAction()}
                disabled={transitionMutation.isPending}
              >
                {transitionMutation.isPending ? (
                  <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                ) : null}
                Confirm Action
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setActiveOrderAction(null)}
              >
                Dismiss
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Orders Board */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ClipboardList className="size-4 text-primary" aria-hidden="true" />
            Department Order Queue
          </CardTitle>
          <CardDescription>
            Sending an order notifies the receiving department; service can start only after physical patient arrival is acknowledged.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {ordersQuery.isLoading ? (
            <LoadingState label="Loading department orders..." />
          ) : ordersQuery.isError ? (
            <ErrorState
              title="Unable to load department orders"
              message={normalizeServiceError(ordersQuery.error).message}
              onRetry={() => void ordersQuery.refetch()}
            />
          ) : (ordersQuery.data ?? []).length === 0 ? (
            <EmptyState
              title="No matching department orders"
              description="Orders created from active patient journeys will appear here in real time."
            />
          ) : (
            <div className="space-y-3">
              {(ordersQuery.data ?? []).map((o) => {
                const isSentOrAck = [
                  'sent',
                  'received',
                  'acknowledged',
                  'patient_waiting',
                  'on_hold',
                ].includes(o.orderStatus);
                const isArrived = o.orderStatus === 'patient_arrived';
                const isInService = o.orderStatus === 'in_service';
                const isTerminal = [
                  'completed',
                  'returned_to_requesting_department',
                  'rejected',
                  'cancelled',
                ].includes(o.orderStatus);

                return (
                  <div
                    key={o.orderId}
                    className="space-y-3 rounded-lg border border-border p-4"
                  >
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-semibold text-foreground">
                            {o.orderNumber}
                          </span>
                          <DepartmentOrderStatusBadge status={o.orderStatus} />
                          <QueuePriorityBadge priority={o.priority} />
                          {o.isReturnReferral ? (
                            <Badge
                              variant="outline"
                              className="border-purple-300 bg-purple-50 text-purple-900"
                            >
                              Return Referral
                            </Badge>
                          ) : null}
                          {o.queueNumber ? (
                            <Badge variant="outline" className="font-mono">
                              Queue {o.queueNumber} ({o.queueStatus})
                            </Badge>
                          ) : null}
                        </div>

                        <p className="text-sm font-medium text-foreground">
                          {o.patientName} ({o.patientNumber}) —{' '}
                          <span className="text-primary">
                            {o.requestedService}
                          </span>
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Route:{' '}
                          <strong>
                            {o.originDepartmentName}
                            {o.originRoomName ? ` (${o.originRoomName})` : ''}
                          </strong>{' '}
                          →{' '}
                          <strong>
                            {o.destinationDepartmentName}
                            {o.destinationRoomName
                              ? ` (${o.destinationRoomName})`
                              : ''}
                          </strong>
                          {' · '}Ordered by {o.orderingEmployeeName} ·{' '}
                          {formatDateTime(o.createdAt)}
                        </p>
                        <p className="text-xs text-foreground">
                          Reason: {o.clinicalReason}
                          {o.instructions ? ` · Instructions: ${o.instructions}` : ''}
                        </p>
                        {o.clinicalResponseSummary ? (
                          <p className="text-xs text-emerald-800">
                            Result / Response: {o.clinicalResponseSummary}
                          </p>
                        ) : null}
                      </div>

                      <Button asChild variant="outline" size="sm">
                        <Link to={`/journeys/${o.visitId}`}>
                          Visit Timeline
                        </Link>
                      </Button>
                    </div>

                    {!isTerminal ? (
                      <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
                        {canAck && o.orderStatus === 'sent' ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              void executeQuickTransition(o, 'acknowledged')
                            }
                            disabled={transitionMutation.isPending}
                          >
                            <DoorOpen className="mr-1.5 size-3.5" />
                            Acknowledge Order
                          </Button>
                        ) : null}

                        {canAck && isSentOrAck ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() =>
                              void executeQuickTransition(o, 'patient_arrived')
                            }
                            disabled={transitionMutation.isPending}
                          >
                            <UserCheck className="mr-1.5 size-3.5" />
                            Confirm Patient Arrived
                          </Button>
                        ) : null}

                        {canExecute && isArrived ? (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() =>
                              void executeQuickTransition(o, 'in_service')
                            }
                            disabled={transitionMutation.isPending}
                          >
                            <Play className="mr-1.5 size-3.5" />
                            Start Service
                          </Button>
                        ) : null}

                        {canExecute && isInService ? (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => {
                                setActiveOrderAction({
                                  order: o,
                                  mode: 'complete',
                                });
                                setReasonText('');
                                setResponseSummary('');
                              }}
                            >
                              <CheckCircle2 className="mr-1.5 size-3.5" />
                              Complete Order
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setActiveOrderAction({
                                  order: o,
                                  mode: 'return',
                                });
                                setReasonText('');
                                setResponseSummary('');
                              }}
                            >
                              <CornerUpLeft className="mr-1.5 size-3.5" />
                              Complete &amp; Return to {o.originDepartmentName}
                            </Button>
                          </>
                        ) : null}

                        {canCancel ? (
                          <>
                            {o.orderStatus !== 'on_hold' ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  setActiveOrderAction({
                                    order: o,
                                    mode: 'hold',
                                  });
                                  setReasonText('');
                                }}
                              >
                                <PauseCircle className="mr-1.5 size-3.5" />
                                Put On Hold
                              </Button>
                            ) : null}
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="text-destructive"
                              onClick={() => {
                                setActiveOrderAction({
                                  order: o,
                                  mode: 'cancel',
                                });
                                setReasonText('');
                              }}
                            >
                              <XCircle className="mr-1.5 size-3.5" />
                              Cancel
                            </Button>
                          </>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
