import { zodResolver } from '@hookform/resolvers/zod';
import {
  AlertTriangle,
  ArrowRightLeft,
  Copy,
  DoorOpen,
  History,
  KeyRound,
  Loader2,
  Monitor,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Link } from 'react-router-dom';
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
import { useBranchRooms } from '@/features/organization/hooks/useOrganizationQueries';
import { normalizeServiceError } from '@/services/api/client';
import {
  supabaseOrganizationService,
  type OrganizationService,
} from '@/services/organization/organizationService';
import {
  supabaseQueueService,
  type QueueService,
} from '@/services/queue/queueService';
import type { Department, Room } from '@/types/organization';
import type { IssuedQueueDisplayToken, QueueEntry } from '@/types/queue';
import { formatDateTime } from '@/utils/format';
import {
  useAssignQueueRoom,
  useCancelQueueEntry,
  useChangeQueuePriority,
  useIssueDisplayToken,
  useQueueCalls,
  useQueueDisplayTokens,
  useQueueHistory,
  useRevokeDisplayTokens,
  useSkipQueueEntry,
  useTransferQueueEntry,
} from '../hooks/useQueueQueries';
import {
  changeQueuePrioritySchema,
  issueDisplayTokenSchema,
  queueActionReasonSchema,
  transferQueueSchema,
  type ChangeQueuePriorityFormValues,
  type IssueDisplayTokenFormValues,
  type QueueActionReasonFormValues,
  type TransferQueueFormValues,
} from '../schemas/queue.schemas';
import { QueuePriorityBadge, QueueStatusBadge } from './QueueBadges';

export type QueueInspectorMode =
  | 'room'
  | 'priority'
  | 'transfer'
  | 'skip'
  | 'cancel'
  | 'history';

interface QueueInspectorPanelProps {
  entry: QueueEntry;
  mode: QueueInspectorMode;
  branchDepartments: Department[];
  branchRooms: Room[];
  canEmergencyOverride: boolean;
  onClose: () => void;
  onSuccessMessage: (msg: string) => void;
  onErrorMessage: (msg: string) => void;
  queueService?: QueueService;
}

export function QueueInspectorPanel({
  entry,
  mode,
  branchDepartments,
  branchRooms,
  canEmergencyOverride,
  onClose,
  onSuccessMessage,
  onErrorMessage,
  queueService = supabaseQueueService,
}: QueueInspectorPanelProps) {
  const assignRoomMutation = useAssignQueueRoom(queueService);
  const priorityMutation = useChangeQueuePriority(queueService);
  const transferMutation = useTransferQueueEntry(queueService);
  const skipMutation = useSkipQueueEntry(queueService);
  const cancelMutation = useCancelQueueEntry(queueService);

  const [selectedRoomId, setSelectedRoomId] = useState(entry.roomId ?? '');

  const deptRooms = branchRooms.filter(
    (r) =>
      r.isActive &&
      r.branchId === entry.branchId &&
      r.departmentId === entry.departmentId,
  );

  const priorityForm = useForm<ChangeQueuePriorityFormValues>({
    resolver: zodResolver(changeQueuePrioritySchema),
    defaultValues: {
      newPriority: entry.priority,
      reason: '',
      notes: '',
    },
  });

  const targetDepartments = branchDepartments.filter(
    (d) => d.isActive && d.id !== entry.departmentId,
  );

  const transferForm = useForm<TransferQueueFormValues>({
    resolver: zodResolver(transferQueueSchema),
    defaultValues: {
      targetDepartmentId: targetDepartments[0]?.id ?? '',
      targetRoomId: '',
      reason: '',
      notes: '',
    },
  });

  const watchedTargetDeptId = useWatch({
    control: transferForm.control,
    name: 'targetDepartmentId',
  });

  const transferTargetRooms = branchRooms.filter(
    (r) =>
      r.isActive &&
      r.branchId === entry.branchId &&
      r.departmentId === watchedTargetDeptId,
  );

  const reasonForm = useForm<QueueActionReasonFormValues>({
    resolver: zodResolver(queueActionReasonSchema),
    defaultValues: {
      reason: '',
      notes: '',
    },
  });

  const historyQuery = useQueueHistory(
    entry.id,
    queueService,
    mode === 'history',
  );
  const callsQuery = useQueueCalls(entry.id, queueService, mode === 'history');

  if (mode === 'room') {
    return (
      <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-3.5 text-sm">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-medium">
            <DoorOpen className="size-4 text-primary" aria-hidden="true" />
            <span>
              Assign Department Room — {entry.queueNumber} ({entry.departmentName})
            </span>
          </div>
          <Button type="button" size="xs" variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>

        {deptRooms.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            No active rooms configured in {entry.departmentName}. Add rooms in
            Branch Settings.
          </p>
        ) : (
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[220px] flex-1 space-y-1">
              <Label htmlFor={`room-select-${entry.id}`} className="text-xs">
                Target Room (Same Branch &amp; Department)
              </Label>
              <select
                id={`room-select-${entry.id}`}
                value={selectedRoomId}
                onChange={(e) => setSelectedRoomId(e.target.value)}
                className="flex h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs"
              >
                <option value="">Select department room...</option>
                {deptRooms.map((room) => (
                  <option key={room.id} value={room.id}>
                    {room.name} ({room.roomCode})
                    {room.floorLabel ? ` — ${room.floorLabel}` : ''}
                  </option>
                ))}
              </select>
            </div>
            <Button
              type="button"
              size="sm"
              disabled={!selectedRoomId || assignRoomMutation.isPending}
              onClick={async () => {
                try {
                  await assignRoomMutation.mutateAsync({
                    queueEntryId: entry.id,
                    roomId: selectedRoomId,
                  });
                  onSuccessMessage(
                    `Room assigned for queue ${entry.queueNumber}.`,
                  );
                  onClose();
                } catch (error) {
                  onErrorMessage(normalizeServiceError(error).message);
                }
              }}
            >
              {assignRoomMutation.isPending ? (
                <Loader2 className="mr-1 size-3.5 animate-spin" />
              ) : null}
              Save Room Assignment
            </Button>
          </div>
        )}
      </div>
    );
  }

  if (mode === 'priority') {
    return (
      <form
        onSubmit={priorityForm.handleSubmit(async (values) => {
          try {
            const updated = await priorityMutation.mutateAsync({
              queueEntryId: entry.id,
              newPriority: values.newPriority,
              reason: values.reason,
              notes: values.notes,
            });
            onSuccessMessage(
              `Priority for ${updated.queueNumber} updated to ${updated.priority.toUpperCase()}.`,
            );
            onClose();
          } catch (error) {
            onErrorMessage(normalizeServiceError(error).message);
          }
        })}
        className="space-y-3 rounded-lg border border-amber-300/60 bg-amber-50/40 p-3.5 text-sm"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle
              className="size-4 text-amber-700"
              aria-hidden="true"
            />
            <span>Change Queue Priority — {entry.queueNumber}</span>
          </div>
          <Button type="button" size="xs" variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor={`prio-level-${entry.id}`} className="text-xs">
              New Priority Level
            </Label>
            <select
              id={`prio-level-${entry.id}`}
              className="flex h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs"
              {...priorityForm.register('newPriority')}
            >
              <option value="normal">Normal</option>
              <option value="priority">Priority</option>
              <option value="urgent">Urgent</option>
              <option value="emergency" disabled={!canEmergencyOverride}>
                Emergency
                {!canEmergencyOverride
                  ? ' (Requires emergency authorization)'
                  : ''}
              </option>
            </select>
          </div>

          <div className="space-y-1">
            <Label htmlFor={`prio-reason-${entry.id}`} className="text-xs">
              Audited Reason *
            </Label>
            <Input
              id={`prio-reason-${entry.id}`}
              placeholder="Document operational or clinical urgency reason..."
              className="h-8 text-xs"
              {...priorityForm.register('reason')}
            />
            <FormFieldError
              message={priorityForm.formState.errors.reason?.message}
            />
          </div>
        </div>

        <Button
          type="submit"
          size="sm"
          disabled={priorityMutation.isPending}
        >
          Apply Priority Update
        </Button>
      </form>
    );
  }

  if (mode === 'transfer') {
    return (
      <form
        onSubmit={transferForm.handleSubmit(async (values) => {
          try {
            const res = await transferMutation.mutateAsync({
              queueEntryId: entry.id,
              targetDepartmentId: values.targetDepartmentId,
              targetRoomId: values.targetRoomId || null,
              reason: values.reason,
              notes: values.notes,
            });
            onSuccessMessage(
              `${entry.queueNumber} transferred cleanly to ${res.newEntry.queueNumber}.`,
            );
            onClose();
          } catch (error) {
            onErrorMessage(normalizeServiceError(error).message);
          }
        })}
        className="space-y-3 rounded-lg border border-border bg-muted/20 p-3.5 text-sm"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-medium">
            <ArrowRightLeft className="size-4 text-primary" aria-hidden="true" />
            <span>Transfer Queue Entry — {entry.queueNumber}</span>
          </div>
          <Button type="button" size="xs" variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1">
            <Label htmlFor={`tr-dept-${entry.id}`} className="text-xs">
              Destination Department *
            </Label>
            <select
              id={`tr-dept-${entry.id}`}
              className="flex h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs"
              {...transferForm.register('targetDepartmentId')}
            >
              <option value="">Select target department...</option>
              {targetDepartments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.code})
                </option>
              ))}
            </select>
            <FormFieldError
              message={transferForm.formState.errors.targetDepartmentId?.message}
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor={`tr-room-${entry.id}`} className="text-xs">
              Optional Target Room
            </Label>
            <select
              id={`tr-room-${entry.id}`}
              className="flex h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs"
              {...transferForm.register('targetRoomId')}
            >
              <option value="">Any room in department</option>
              {transferTargetRooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.roomCode})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <Label htmlFor={`tr-reason-${entry.id}`} className="text-xs">
              Transfer Reason
            </Label>
            <Input
              id={`tr-reason-${entry.id}`}
              placeholder="e.g. Direct to dental consultation"
              className="h-8 text-xs"
              {...transferForm.register('reason')}
            />
          </div>
        </div>

        <Button type="submit" size="sm" disabled={transferMutation.isPending}>
          Confirm Department Transfer
        </Button>
      </form>
    );
  }

  if (mode === 'skip' || mode === 'cancel') {
    const isCancel = mode === 'cancel';
    return (
      <form
        onSubmit={reasonForm.handleSubmit(async (values) => {
          try {
            if (isCancel) {
              await cancelMutation.mutateAsync({
                queueEntryId: entry.id,
                reason: values.reason,
                notes: values.notes,
              });
              onSuccessMessage(`Queue ${entry.queueNumber} cancelled.`);
            } else {
              await skipMutation.mutateAsync({
                queueEntryId: entry.id,
                reason: values.reason,
                notes: values.notes,
              });
              onSuccessMessage(
                `Queue ${entry.queueNumber} marked skipped and retained in history.`,
              );
            }
            onClose();
          } catch (error) {
            onErrorMessage(normalizeServiceError(error).message);
          }
        })}
        className="space-y-3 rounded-lg border border-destructive/40 bg-destructive/5 p-3.5 text-sm"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium text-destructive">
            {isCancel
              ? `Cancel Queue Entry (${entry.queueNumber})`
              : `Skip Unresponsive Patient (${entry.queueNumber})`}
          </span>
          <Button type="button" size="xs" variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>

        <div className="space-y-1">
          <Label htmlFor={`reason-input-${entry.id}`} className="text-xs">
            Required Audited Reason *
          </Label>
          <Input
            id={`reason-input-${entry.id}`}
            placeholder={
              isCancel
                ? 'e.g. Patient left clinic before triage'
                : 'e.g. Called 3 times with no response'
            }
            className="h-8 text-xs"
            {...reasonForm.register('reason')}
          />
          <FormFieldError
            message={reasonForm.formState.errors.reason?.message}
          />
        </div>

        <Button
          type="submit"
          size="sm"
          variant="destructive"
          disabled={skipMutation.isPending || cancelMutation.isPending}
        >
          {isCancel ? 'Confirm Cancel Queue' : 'Confirm Skip Entry'}
        </Button>
      </form>
    );
  }

  return (
    <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-3.5 text-sm">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-medium">
          <History className="size-4 text-primary" aria-hidden="true" />
          <span>Queue History &amp; Call Log — {entry.queueNumber}</span>
        </div>
        <Button type="button" size="xs" variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>

      {historyQuery.isLoading || callsQuery.isLoading ? (
        <LoadingState label="Loading queue history and call events..." />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Status &amp; Event Trail
            </p>
            {(historyQuery.data ?? []).length === 0 ? (
              <p className="text-xs text-muted-foreground">No history events.</p>
            ) : (
              <div className="space-y-2">
                {(historyQuery.data ?? []).map((h) => (
                  <div
                    key={h.id}
                    className="rounded border border-border bg-background p-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <div className="flex items-center gap-1.5">
                        <Badge variant="outline">{h.eventType}</Badge>
                        <QueueStatusBadge status={h.newStatus} />
                        {h.newPriority ? (
                          <QueuePriorityBadge priority={h.newPriority} />
                        ) : null}
                      </div>
                      <span className="text-muted-foreground">
                        {formatDateTime(h.changedAt)}
                      </span>
                    </div>
                    {h.reason ? (
                      <p className="mt-1 text-muted-foreground">
                        Reason: {h.reason}
                      </p>
                    ) : null}
                    {h.notes ? (
                      <p className="mt-0.5 text-muted-foreground">{h.notes}</p>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Call / Recall Attempts
            </p>
            {(callsQuery.data ?? []).length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No call attempts logged yet.
              </p>
            ) : (
              <div className="space-y-2">
                {(callsQuery.data ?? []).map((c) => (
                  <div
                    key={c.id}
                    className="rounded border border-border bg-background p-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">
                        Call #{c.callNumber} ({c.callType.replace('_', ' ')})
                      </span>
                      <Badge variant="secondary">{c.responseStatus}</Badge>
                    </div>
                    <p className="mt-0.5 text-muted-foreground">
                      Called: {formatDateTime(c.calledAt)}
                      {c.respondedAt
                        ? ` · Responded: ${formatDateTime(c.respondedAt)}`
                        : ''}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

interface DisplayTokenPanelProps {
  branchId: string;
  branchCode: string;
  departmentId: string;
  departmentCode: string;
  departmentName: string;
  canViewDisplay: boolean;
  canManageTokens: boolean;
  queueService?: QueueService;
  organizationService?: OrganizationService;
}

export function DisplayTokenPanel({
  branchId,
  branchCode,
  departmentId,
  departmentCode,
  departmentName,
  canViewDisplay,
  canManageTokens,
  queueService = supabaseQueueService,
  organizationService = supabaseOrganizationService,
}: DisplayTokenPanelProps) {
  const tokensQuery = useQueueDisplayTokens(
    branchId,
    departmentId,
    queueService,
    canManageTokens && Boolean(branchId && departmentId),
  );
  // Keep organizationService referenced cleanly if needed by shared room lookups
  useBranchRooms(organizationService, branchId, false);

  const issueMutation = useIssueDisplayToken(queueService);
  const revokeMutation = useRevokeDisplayTokens(queueService);

  const [issuedToken, setIssuedToken] =
    useState<IssuedQueueDisplayToken | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const form = useForm<IssueDisplayTokenFormValues>({
    resolver: zodResolver(issueDisplayTokenSchema) as never,
    defaultValues: {
      label: `${departmentName} Waiting TV`,
      expiresInHours: 24,
    },
  });

  if (!canViewDisplay && !canManageTokens) return null;

  const authenticatedUrl = `/queue-display/${branchCode}/${departmentCode}`;
  const kioskRelativeUrl = issuedToken
    ? `${authenticatedUrl}?token=${encodeURIComponent(issuedToken.rawToken)}`
    : null;

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Monitor className="size-4 text-primary" aria-hidden="true" />
              Waiting-Room Display ({branchCode} · {departmentName})
            </CardTitle>
            <CardDescription>
              Zero-PII TV board showing queue numbers, status, and rooms only.
            </CardDescription>
          </div>
          {canViewDisplay ? (
            <Button asChild size="sm" variant="outline">
              <Link to={authenticatedUrl}>Open Display (Staff Session)</Link>
            </Button>
          ) : null}
        </div>
      </CardHeader>
      {canManageTokens ? (
        <CardContent className="space-y-4">
          {error ? (
            <Alert variant="destructive">
              <AlertTitle>Display Token Action Failed</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}

          {issuedToken && kioskRelativeUrl ? (
            <Alert className="border-emerald-300 bg-emerald-50/50">
              <KeyRound
                className="size-4 text-emerald-700"
                aria-hidden="true"
              />
              <AlertTitle>Scoped Display Kiosk URL Ready (Shown Once)</AlertTitle>
              <AlertDescription className="space-y-2">
                <p className="text-xs">
                  Open this URL on the waiting-room TV screen. It carries only a
                  department display token with zero access to patient tables.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <code className="max-w-full overflow-x-auto rounded bg-background px-2 py-1 text-xs">
                    {kioskRelativeUrl}
                  </code>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      void navigator.clipboard?.writeText(
                        `${window.location.origin}${kioskRelativeUrl}`,
                      );
                      setCopied(true);
                    }}
                  >
                    <Copy className="mr-1 size-3" aria-hidden="true" />
                    {copied ? 'Copied' : 'Copy Full URL'}
                  </Button>
                  <Button asChild size="xs">
                    <Link to={kioskRelativeUrl}>Open Kiosk View</Link>
                  </Button>
                </div>
              </AlertDescription>
            </Alert>
          ) : null}

          <form
            onSubmit={form.handleSubmit(async (values) => {
              setError(null);
              setCopied(false);
              try {
                const created = await issueMutation.mutateAsync({
                  branchId,
                  departmentId,
                  label: values.label,
                  expiresInHours: Number(values.expiresInHours),
                });
                setIssuedToken(created);
              } catch (err) {
                setError(normalizeServiceError(err).message);
              }
            })}
            className="flex flex-wrap items-end gap-3"
          >
            <div className="min-w-[180px] flex-1 space-y-1">
              <Label htmlFor="tv-label" className="text-xs">
                Screen Label
              </Label>
              <Input
                id="tv-label"
                className="h-8 text-xs"
                {...form.register('label')}
              />
            </div>
            <div className="w-32 space-y-1">
              <Label htmlFor="tv-hours" className="text-xs">
                Lifetime (hrs)
              </Label>
              <Input
                id="tv-hours"
                type="number"
                min={1}
                max={720}
                className="h-8 text-xs"
                {...form.register('expiresInHours')}
              />
            </div>
            <Button
              type="submit"
              size="sm"
              disabled={issueMutation.isPending}
            >
              Generate Kiosk Link
            </Button>
          </form>

          {(tokensQuery.data ?? []).length === 0 ? (
            <EmptyState
              title="No active kiosk tokens"
              description="Generate a scoped display token for unattended waiting-room TVs."
            />
          ) : (
            <div className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground">
                Active Kiosk Display Tokens ({tokensQuery.data?.length})
              </p>
              <div className="divide-y divide-border rounded-md border border-border">
                {(tokensQuery.data ?? []).map((t) => (
                  <div
                    key={t.id}
                    className="flex flex-wrap items-center justify-between gap-2 p-2.5 text-xs"
                  >
                    <div>
                      <span className="font-medium">{t.label}</span>
                      <p className="text-muted-foreground">
                        Expires: {formatDateTime(t.expiresAt)}
                        {t.lastUsedAt
                          ? ` · Last used: ${formatDateTime(t.lastUsedAt)}`
                          : ' · Never polled yet'}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      disabled={revokeMutation.isPending}
                      onClick={() =>
                        void revokeMutation.mutateAsync({
                          branchId,
                          departmentId,
                          tokenId: t.id,
                        })
                      }
                    >
                      <Trash2
                        className="mr-1 size-3 text-destructive"
                        aria-hidden="true"
                      />
                      Revoke
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      ) : null}
    </Card>
  );
}
