import {
  ArrowLeft,
  CheckCircle2,
  DoorOpen,
  Plus,
  Save,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router-dom';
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
  supabaseSchedulingService,
  type SchedulingService,
} from '@/services/scheduling/schedulingService';
import type { ExceptionType } from '@/types/scheduling';
import { getTodayInTimezone } from '@/utils/format';
import { ApprovalStatusBadge, ExceptionTypeBadge } from '../components/ScheduleBadges';
import { WorkingPeriodsEditorCard } from '../components/WorkingPeriodsEditorCard';
import {
  useCreateScheduleException,
  useRoomWorkingHours,
  useScheduleExceptions,
  useUpsertRoomScheduleSettings,
} from '../hooks/useSchedulingQueries';
import { normalizePeriodRowsToInputs } from '../utils/schedulingConstants';

interface RoomSchedulePageProps {
  schedulingService?: SchedulingService;
  organizationService?: OrganizationService;
}

export function RoomSchedulePage({
  schedulingService = supabaseSchedulingService,
  organizationService = supabaseOrganizationService,
}: RoomSchedulePageProps) {
  const { roomId = '' } = useParams<{ roomId: string }>();
  const [searchParams] = useSearchParams();
  const hintBranchId = searchParams.get('branchId') ?? '';

  const { hasPermission } = useAuth();
  const canView = hasPermission('scheduling.view');

  const branchesQuery = useBranches(organizationService, canView);

  const resolvedRoomQuery = useQuery({
    queryKey: ['scheduling', 'resolve-room', roomId, hintBranchId],
    enabled:
      canView &&
      Boolean(roomId) &&
      (Boolean(hintBranchId) || Boolean(branchesQuery.data)),
    queryFn: async () => {
      if (hintBranchId) {
        const list = await organizationService.fetchRoomsByBranch(hintBranchId);
        return list.find((r) => r.id === roomId) ?? null;
      }
      for (const b of branchesQuery.data ?? []) {
        const list = await organizationService.fetchRoomsByBranch(b.id);
        const found = list.find((r) => r.id === roomId);
        if (found) return found;
      }
      return null;
    },
  });

  const resolvedRoom = resolvedRoomQuery.data ?? null;
  const branchId = resolvedRoom?.branchId ?? hintBranchId;

  const branchRoomsQuery = useBranchRooms(
    organizationService,
    branchId,
    canView && Boolean(branchId),
  );
  const deptsQuery = useBranchDepartments(
    organizationService,
    branchId,
    canView && Boolean(branchId),
  );
  const room =
    (branchRoomsQuery.data ?? []).find((r) => r.id === roomId) ?? resolvedRoom;

  const canManageRoom = branchId
    ? hasPermission('scheduling.manage_room', branchId)
    : false;
  const canManageExceptions = branchId
    ? hasPermission('scheduling.manage_exceptions', branchId)
    : false;

  const hoursQuery = useRoomWorkingHours(
    branchId || undefined,
    roomId || undefined,
    schedulingService,
    canView && Boolean(branchId && roomId),
  );
  const exceptionsQuery = useScheduleExceptions(
    {
      branchId: branchId || undefined,
      scopeType: 'room',
      roomId: roomId || undefined,
    },
    schedulingService,
    canView && Boolean(branchId && roomId),
  );

  const settingsMutation = useUpsertRoomScheduleSettings(schedulingService);
  const createExceptionMutation =
    useCreateScheduleException(schedulingService);

  const [draftAvailable, setDraftAvailable] = useState<boolean | null>(null);
  const [draftReservable, setDraftReservable] = useState<boolean | null>(null);
  const [draftRequireExplicit, setDraftRequireExplicit] = useState<
    boolean | null
  >(null);
  const [draftNotes, setDraftNotes] = useState<string | null>(null);

  const effectiveAvailable = draftAvailable ?? room?.isAvailable ?? true;
  const effectiveReservable = draftReservable ?? room?.isReservable ?? true;
  const effectiveRequireExplicit =
    draftRequireExplicit ?? room?.requireExplicitSchedule ?? false;
  const effectiveNotes = draftNotes ?? room?.availabilityNotes ?? '';

  const [maintDate, setMaintDate] = useState(() =>
    getTodayInTimezone('Africa/Addis_Ababa'),
  );
  const [maintType, setMaintType] = useState<ExceptionType>('room_maintenance');
  const [maintFullDay, setMaintFullDay] = useState(false);
  const [maintStartTime, setMaintStartTime] = useState('12:00');
  const [maintEndTime, setMaintEndTime] = useState('13:00');
  const [maintTitle, setMaintTitle] = useState('');

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  if (!canView) {
    return (
      <Alert>
        <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
        <AlertTitle>Room Schedule Access Restricted</AlertTitle>
        <AlertDescription>
          Requires <code>scheduling.view</code> permission.
        </AlertDescription>
      </Alert>
    );
  }

  if (resolvedRoomQuery.isLoading || hoursQuery.isLoading) {
    return <LoadingState label="Loading room schedule and availability..." />;
  }

  if (resolvedRoomQuery.error || hoursQuery.error) {
    return (
      <ErrorState
        message={
          normalizeServiceError(resolvedRoomQuery.error ?? hoursQuery.error)
            .message
        }
      />
    );
  }

  if (!room) {
    return (
      <EmptyState
        title="Room Not Found"
        description="Requested room was not found in your authorized branch scope."
      />
    );
  }

  const dept = (deptsQuery.data ?? []).find((d) => d.id === room.departmentId);

  const handleSaveRoomSettings = async () => {
    setFeedback(null);
    try {
      await settingsMutation.mutateAsync({
        roomId: room.id,
        isAvailable: effectiveAvailable,
        isReservable: effectiveReservable,
        requireExplicitSchedule: effectiveRequireExplicit,
        availabilityNotes: effectiveNotes,
      });
      setFeedback({
        type: 'success',
        message: 'Room availability settings saved in PostgreSQL.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: normalizeServiceError(err).message,
      });
    }
  };

  const handleAddMaintenanceBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (maintTitle.trim().length < 2) {
      setFeedback({
        type: 'error',
        message: 'Enter a brief maintenance or cleaning title.',
      });
      return;
    }
    try {
      await createExceptionMutation.mutateAsync({
        branchId: room.branchId,
        scopeType: 'room',
        exceptionType: maintType,
        startDate: maintDate,
        endDate: maintDate,
        isFullDay: maintFullDay,
        startTime: maintFullDay ? null : maintStartTime,
        endTime: maintFullDay ? null : maintEndTime,
        departmentId: room.departmentId,
        roomId: room.id,
        title: maintTitle.trim(),
        autoApprove: true,
      });
      setMaintTitle('');
      setFeedback({
        type: 'success',
        message: 'Room unavailability / maintenance block recorded.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: normalizeServiceError(err).message,
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Button asChild variant="ghost" size="sm">
              <Link to="/scheduling">
                <ArrowLeft className="mr-1 size-4" aria-hidden="true" />
                Scheduling Hub
              </Link>
            </Button>
            <Badge variant="secondary" className="font-mono">
              {room.roomCode}
            </Badge>
            {dept ? <Badge variant="outline">{dept.name}</Badge> : null}
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {room.name} — Room Schedule &amp; Maintenance
          </h1>
          <p className="text-sm text-muted-foreground">
            Control appointment reservability, operating schedule, and cleaning
            or equipment unavailability blocks.
          </p>
        </div>
      </div>

      {feedback ? (
        <Alert variant={feedback.type === 'error' ? 'destructive' : 'default'}>
          {feedback.type === 'success' ? (
            <CheckCircle2 className="size-4 text-emerald-700" aria-hidden="true" />
          ) : null}
          <AlertTitle>
            {feedback.type === 'error' ? 'Action Failed' : 'Updated'}
          </AlertTitle>
          <AlertDescription>{feedback.message}</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <DoorOpen className="size-4 text-primary" aria-hidden="true" />
            Room Operational &amp; Reservation Controls
          </CardTitle>
          <CardDescription>
            Prevents overlapping room reservations when appointments reserve
            this space.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="flex items-center gap-2 rounded-md border border-border p-3 text-xs font-medium">
              <input
                type="checkbox"
                disabled={!canManageRoom}
                checked={effectiveAvailable}
                onChange={(e) => setDraftAvailable(e.target.checked)}
              />
              <span>Room is currently operational &amp; available</span>
            </label>

            <label className="flex items-center gap-2 rounded-md border border-border p-3 text-xs font-medium">
              <input
                type="checkbox"
                disabled={!canManageRoom}
                checked={effectiveReservable}
                onChange={(e) => setDraftReservable(e.target.checked)}
              />
              <span>Allow appointment reservations</span>
            </label>

            <label className="flex items-center gap-2 rounded-md border border-border p-3 text-xs font-medium">
              <input
                type="checkbox"
                disabled={!canManageRoom}
                checked={effectiveRequireExplicit}
                onChange={(e) => setDraftRequireExplicit(e.target.checked)}
              />
              <span>Require explicit room operating schedule</span>
            </label>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-[240px] flex-1 space-y-1">
              <Label htmlFor="room-avail-notes">Availability Notes</Label>
              <Input
                id="room-avail-notes"
                disabled={!canManageRoom}
                value={effectiveNotes}
                onChange={(e) => setDraftNotes(e.target.value)}
                placeholder="Equipment note or preparation guidance"
              />
            </div>
            {canManageRoom ? (
              <Button
                type="button"
                size="sm"
                disabled={settingsMutation.isPending}
                onClick={() => void handleSaveRoomSettings()}
              >
                <Save className="mr-1.5 size-4" aria-hidden="true" />
                Save Room Policy
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <WorkingPeriodsEditorCard
        title="Room Operating Schedule & Cleaning Breaks"
        description="Define when this room is open for bookings and recurring sanitization breaks."
        initialPeriods={normalizePeriodRowsToInputs(hoursQuery.data ?? [])}
        canManage={canManageRoom}
        isSaving={settingsMutation.isPending}
        onSave={async (periods) => {
          await settingsMutation.mutateAsync({
            roomId: room.id,
            periods,
          });
        }}
      />

      {/* Room Exceptions / Maintenance */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Wrench className="size-4 text-primary" aria-hidden="true" />
            Maintenance, Cleaning &amp; Equipment Blocks (
            {exceptionsQuery.data?.length ?? 0})
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {canManageExceptions ? (
            <form
              onSubmit={(e) => void handleAddMaintenanceBlock(e)}
              className="grid gap-3 rounded-lg border border-border bg-muted/20 p-4 sm:grid-cols-5"
            >
              <div className="space-y-1">
                <Label htmlFor="rm-exc-type">Block Type</Label>
                <select
                  id="rm-exc-type"
                  value={maintType}
                  onChange={(e) =>
                    setMaintType(e.target.value as ExceptionType)
                  }
                  className="flex h-9 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="room_maintenance">Room Maintenance</option>
                  <option value="room_cleaning">Room Cleaning Block</option>
                  <option value="equipment_unavailable">
                    Equipment Unavailable
                  </option>
                  <option value="room_closure">Temporary Room Closure</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="rm-exc-date">Date</Label>
                <Input
                  id="rm-exc-date"
                  type="date"
                  value={maintDate}
                  onChange={(e) => setMaintDate(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="rm-exc-start">Start Time</Label>
                <Input
                  id="rm-exc-start"
                  type="time"
                  disabled={maintFullDay}
                  value={maintStartTime}
                  onChange={(e) => setMaintStartTime(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="rm-exc-end">End Time</Label>
                <Input
                  id="rm-exc-end"
                  type="time"
                  disabled={maintFullDay}
                  value={maintEndTime}
                  onChange={(e) => setMaintEndTime(e.target.value)}
                />
              </div>
              <div className="flex items-center pt-5">
                <label className="flex items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={maintFullDay}
                    onChange={(e) => setMaintFullDay(e.target.checked)}
                  />
                  Full Day
                </label>
              </div>
              <div className="flex gap-2 sm:col-span-5">
                <Input
                  value={maintTitle}
                  onChange={(e) => setMaintTitle(e.target.value)}
                  placeholder="Block title (e.g. X-ray tube calibration / autoclave sterilization)"
                />
                <Button
                  type="submit"
                  size="sm"
                  disabled={createExceptionMutation.isPending}
                >
                  <Plus className="mr-1 size-4" aria-hidden="true" />
                  Block Room
                </Button>
              </div>
            </form>
          ) : null}

          {(exceptionsQuery.data ?? []).length === 0 ? (
            <EmptyState
              title="No Room Maintenance Blocks"
              description="No scheduled maintenance or closure blocks recorded for this room."
            />
          ) : (
            <div className="space-y-2">
              {(exceptionsQuery.data ?? []).map((exc) => (
                <div
                  key={exc.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <ExceptionTypeBadge exceptionType={exc.exceptionType} />
                      <ApprovalStatusBadge status={exc.approvalStatus} />
                      <span className="font-medium">{exc.title}</span>
                    </div>
                    <p className="text-muted-foreground">
                      {exc.startDate}
                      {exc.endDate !== exc.startDate ? ` → ${exc.endDate}` : ''}
                      {exc.isFullDay
                        ? ' · Full day'
                        : ` · ${new Date(exc.startAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}–${new Date(exc.endAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}`}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
