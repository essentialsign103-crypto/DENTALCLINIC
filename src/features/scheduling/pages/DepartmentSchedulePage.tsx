import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, CalendarCog, CheckCircle2, Save, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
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
import type { RoomReservationMode } from '@/types/scheduling';
import { WorkingPeriodsEditorCard } from '../components/WorkingPeriodsEditorCard';
import {
  useDepartmentWorkingHours,
  useSetDepartmentWorkingHours,
  useUpsertDepartmentScheduleSettings,
} from '../hooks/useSchedulingQueries';
import { departmentScheduleSettingsSchema } from '../schemas/scheduling.schemas';
import {
  normalizePeriodRowsToInputs,
  ROOM_RESERVATION_MODE_LABELS,
} from '../utils/schedulingConstants';

interface DepartmentSchedulePageProps {
  schedulingService?: SchedulingService;
  organizationService?: OrganizationService;
}

export function DepartmentSchedulePage({
  schedulingService = supabaseSchedulingService,
  organizationService = supabaseOrganizationService,
}: DepartmentSchedulePageProps) {
  const { departmentId = '' } = useParams<{ departmentId: string }>();
  const [searchParams] = useSearchParams();
  const hintBranchId = searchParams.get('branchId') ?? '';

  const { hasPermission } = useAuth();
  const canView = hasPermission('scheduling.view');

  const branchesQuery = useBranches(organizationService, canView);

  // Resolve department cleanly even if user visits /scheduling/departments/:departmentId directly without ?branchId=
  const resolvedDeptQuery = useQuery({
    queryKey: ['scheduling', 'resolve-dept', departmentId, hintBranchId],
    enabled:
      canView &&
      Boolean(departmentId) &&
      (Boolean(hintBranchId) || Boolean(branchesQuery.data)),
    queryFn: async () => {
      if (hintBranchId) {
        const list = await organizationService.fetchDepartmentsByBranch(hintBranchId);
        return list.find((d) => d.id === departmentId) ?? null;
      }
      for (const b of branchesQuery.data ?? []) {
        const list = await organizationService.fetchDepartmentsByBranch(b.id);
        const found = list.find((d) => d.id === departmentId);
        if (found) return found;
      }
      return null;
    },
  });

  const dept = resolvedDeptQuery.data ?? null;
  const branchId = dept?.branchId ?? hintBranchId;

  const branchDeptsQuery = useBranchDepartments(
    organizationService,
    branchId,
    canView && Boolean(branchId),
  );
  const currentDept =
    (branchDeptsQuery.data ?? []).find((d) => d.id === departmentId) ?? dept;

  const hoursQuery = useDepartmentWorkingHours(
    branchId || undefined,
    departmentId || undefined,
    schedulingService,
    canView && Boolean(branchId && departmentId),
  );

  const settingsMutation = useUpsertDepartmentScheduleSettings(schedulingService);
  const hoursMutation = useSetDepartmentWorkingHours(schedulingService);

  const [settingsSaved, setSettingsSaved] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  const canManage = branchId
    ? hasPermission('scheduling.manage_department', branchId)
    : false;

  const form = useForm({
    resolver: zodResolver(departmentScheduleSettingsSchema),
    values: currentDept
      ? {
          roomReservationMode: (currentDept.roomReservationMode ??
            'optional') as RoomReservationMode,
          requireExplicitSchedule: Boolean(currentDept.requireExplicitSchedule),
          slotIntervalMinutes: currentDept.defaultSlotIntervalMinutes ?? 30,
          defaultDurationMinutes:
            currentDept.defaultAppointmentDurationMinutes ?? 30,
          bufferMinutes: currentDept.bufferMinutes ?? 0,
        }
      : {
          roomReservationMode: 'optional' as RoomReservationMode,
          requireExplicitSchedule: false,
          slotIntervalMinutes: 30,
          defaultDurationMinutes: 30,
          bufferMinutes: 0,
        },
  });

  if (!canView) {
    return (
      <Alert>
        <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
        <AlertTitle>Department Schedule Access Restricted</AlertTitle>
        <AlertDescription>
          Requires <code>scheduling.view</code> permission.
        </AlertDescription>
      </Alert>
    );
  }

  if (resolvedDeptQuery.isLoading || hoursQuery.isLoading) {
    return <LoadingState label="Loading department configuration..." />;
  }

  if (resolvedDeptQuery.error || hoursQuery.error) {
    return (
      <ErrorState
        message={
          normalizeServiceError(resolvedDeptQuery.error ?? hoursQuery.error)
            .message
        }
      />
    );
  }

  if (!currentDept) {
    return (
      <EmptyState
        title="Department Not Found"
        description="Target department was not found in your branch scope."
      />
    );
  }

  const handleSaveSettings = async (values: {
    roomReservationMode: RoomReservationMode;
    requireExplicitSchedule: boolean;
    slotIntervalMinutes: unknown;
    defaultDurationMinutes: unknown;
    bufferMinutes: unknown;
  }) => {
    setSettingsError(null);
    setSettingsSaved(false);
    try {
      await settingsMutation.mutateAsync({
        departmentId: currentDept.id,
        roomReservationMode: values.roomReservationMode,
        requireExplicitSchedule: values.requireExplicitSchedule,
        slotIntervalMinutes: Number(values.slotIntervalMinutes),
        defaultDurationMinutes: Number(values.defaultDurationMinutes),
        bufferMinutes: Number(values.bufferMinutes),
      });
      setSettingsSaved(true);
    } catch (err) {
      setSettingsError(normalizeServiceError(err).message);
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
              {currentDept.code}
            </Badge>
            <Badge variant="outline">{currentDept.departmentType}</Badge>
            {(hoursQuery.data?.length ?? 0) === 0 ? (
              <Badge variant="destructive">
                Unconfigured — Department Schedule Required
              </Badge>
            ) : null}
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {currentDept.name} — Department Schedule &amp; Rules
          </h1>
          <p className="text-sm text-muted-foreground">
            Branch-scoped operating sessions, break periods, turnaround buffers,
            and room reservation requirements.
          </p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <CalendarCog className="size-4 text-primary" aria-hidden="true" />
            Appointment &amp; Room Policy
          </CardTitle>
          <CardDescription>
            Controls whether room reservations are optional, auto-assigned, or
            mandatory for appointments in {currentDept.name}.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {settingsError ? (
            <Alert variant="destructive">
              <AlertTitle>Save Failed</AlertTitle>
              <AlertDescription>{settingsError}</AlertDescription>
            </Alert>
          ) : null}
          {settingsSaved ? (
            <Alert className="border-emerald-300 bg-emerald-50/70">
              <CheckCircle2 className="size-4 text-emerald-700" aria-hidden="true" />
              <AlertTitle className="text-emerald-900">
                Department Rules Updated
              </AlertTitle>
            </Alert>
          ) : null}

          <form
            onSubmit={form.handleSubmit(handleSaveSettings)}
            className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5"
          >
            <div className="space-y-1.5 lg:col-span-2">
              <Label htmlFor="dept-room-mode">Room Reservation Mode</Label>
              <select
                id="dept-room-mode"
                disabled={!canManage}
                {...form.register('roomReservationMode')}
                className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
              >
                {Object.entries(ROOM_RESERVATION_MODE_LABELS).map(
                  ([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ),
                )}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="dept-interval">Slot Grid (min)</Label>
              <Input
                id="dept-interval"
                type="number"
                min={5}
                max={120}
                disabled={!canManage}
                {...form.register('slotIntervalMinutes')}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="dept-duration">Default Duration (min)</Label>
              <Input
                id="dept-duration"
                type="number"
                min={5}
                max={480}
                disabled={!canManage}
                {...form.register('defaultDurationMinutes')}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="dept-buffer">Turnaround Buffer (min)</Label>
              <Input
                id="dept-buffer"
                type="number"
                min={0}
                max={120}
                disabled={!canManage}
                {...form.register('bufferMinutes')}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2 lg:col-span-5">
              <label className="flex items-center gap-2 text-xs font-medium">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  {...form.register('requireExplicitSchedule')}
                />
                <span>
                  Enforce strict department working hours (block bookings if no
                  active schedule exists)
                </span>
              </label>

              {canManage ? (
                <Button
                  type="submit"
                  size="sm"
                  disabled={settingsMutation.isPending}
                >
                  <Save className="mr-1.5 size-4" aria-hidden="true" />
                  Save Department Rules
                </Button>
              ) : null}
            </div>
          </form>
        </CardContent>
      </Card>

      <WorkingPeriodsEditorCard
        title={`${currentDept.name} Recurring Sessions & Breaks`}
        description="Supports multiple working sessions per day, breaks, and effective dates scoped strictly to this branch."
        initialPeriods={normalizePeriodRowsToInputs(hoursQuery.data ?? [])}
        canManage={canManage}
        isSaving={hoursMutation.isPending}
        onSave={async (periods) => {
          await hoursMutation.mutateAsync({
            branchId: currentDept.branchId,
            departmentId: currentDept.id,
            periods,
          });
        }}
      />
    </div>
  );
}
