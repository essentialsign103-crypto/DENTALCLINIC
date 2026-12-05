import { zodResolver } from '@hookform/resolvers/zod';
import {
  ArrowLeft,
  CalendarRange,
  CheckCircle2,
  Plus,
  ShieldAlert,
  ThumbsDown,
  ThumbsUp,
  XCircle,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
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
  useBranchDepartments,
  useBranchRooms,
  useBranches,
} from '@/features/organization/hooks/useOrganizationQueries';
import { useEmployees } from '@/features/staff/hooks/useStaffQueries';
import { normalizeServiceError } from '@/services/api/client';
import {
  supabaseOrganizationService,
  type OrganizationService,
} from '@/services/organization/organizationService';
import {
  supabaseSchedulingService,
  type SchedulingService,
} from '@/services/scheduling/schedulingService';
import {
  supabaseStaffService,
  type StaffService,
} from '@/services/staff/staffService';
import type { ExceptionScopeType } from '@/types/scheduling';
import { getTodayInTimezone } from '@/utils/format';
import {
  ApprovalStatusBadge,
  ExceptionTypeBadge,
} from '../components/ScheduleBadges';
import {
  useCreateScheduleException,
  useReviewScheduleException,
  useScheduleExceptions,
} from '../hooks/useSchedulingQueries';
import {
  createScheduleExceptionSchema,
  type CreateScheduleExceptionFormValues,
} from '../schemas/scheduling.schemas';
import {
  EXCEPTION_SCOPE_LABELS,
  EXCEPTION_TYPE_LABELS,
} from '../utils/schedulingConstants';

interface ScheduleExceptionsPageProps {
  schedulingService?: SchedulingService;
  organizationService?: OrganizationService;
  staffService?: StaffService;
}

export function ScheduleExceptionsPage({
  schedulingService = supabaseSchedulingService,
  organizationService = supabaseOrganizationService,
  staffService = supabaseStaffService,
}: ScheduleExceptionsPageProps) {
  const { hasPermission } = useAuth();
  const canView = hasPermission('scheduling.view');

  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [scopeFilter, setScopeFilter] = useState<'all' | ExceptionScopeType>(
    'all',
  );
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const branchesQuery = useBranches(organizationService, canView);
  const activeBranches = useMemo(
    () => (branchesQuery.data ?? []).filter((b) => b.isActive),
    [branchesQuery.data],
  );
  const activeBranch =
    activeBranches.find((b) => b.id === selectedBranchId) ?? activeBranches[0];
  const branchId = activeBranch?.id ?? '';

  const canManageExceptions = branchId
    ? hasPermission('scheduling.manage_exceptions', branchId)
    : false;
  const canApproveExceptions = branchId
    ? hasPermission('scheduling.approve_exceptions', branchId)
    : false;
  const canViewEmployees = hasPermission('employees.view', branchId || null);

  const departmentsQuery = useBranchDepartments(
    organizationService,
    branchId,
    canView && Boolean(branchId),
  );
  const roomsQuery = useBranchRooms(
    organizationService,
    branchId,
    canView && Boolean(branchId),
  );
  const employeesQuery = useEmployees(
    staffService,
    canView && canManageExceptions && canViewEmployees,
  );
  const exceptionsQuery = useScheduleExceptions(
    {
      branchId: branchId || undefined,
      scopeType: scopeFilter === 'all' ? undefined : scopeFilter,
      includeUnapproved: true,
    },
    schedulingService,
    canView && Boolean(branchId),
  );

  const createMutation = useCreateScheduleException(schedulingService);
  const reviewMutation = useReviewScheduleException(schedulingService);

  const todayIso = getTodayInTimezone(activeBranch?.timezone);
  const form = useForm<CreateScheduleExceptionFormValues>({
    resolver: zodResolver(createScheduleExceptionSchema) as never,
    defaultValues: {
      branchId: '00000000-0000-4000-8000-000000000000',
      scopeType: 'branch',
      exceptionType: 'holiday',
      startDate: todayIso,
      endDate: todayIso,
      isFullDay: true,
      startTime: '09:00',
      endTime: '13:00',
      departmentId: '',
      employeeId: '',
      roomId: '',
      title: '',
      publicLabel: '',
      privateReason: '',
      autoApprove: true,
    },
  });

  const watchedScope = useWatch({ control: form.control, name: 'scopeType' });
  const watchedType = useWatch({ control: form.control, name: 'exceptionType' });
  const watchedFullDay = useWatch({ control: form.control, name: 'isFullDay' });

  if (!canView) {
    return (
      <Alert>
        <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
        <AlertTitle>Schedule Exceptions Restricted</AlertTitle>
        <AlertDescription>
          Requires <code>scheduling.view</code> permission.
        </AlertDescription>
      </Alert>
    );
  }

  const handleCreate = async (values: CreateScheduleExceptionFormValues) => {
    setFeedback(null);
    if (!branchId) return;
    try {
      await createMutation.mutateAsync({
        branchId,
        scopeType: values.scopeType,
        exceptionType: values.exceptionType,
        startDate: values.startDate,
        endDate: values.endDate,
        isFullDay:
          values.exceptionType === 'special_hours' ? false : values.isFullDay,
        startTime:
          values.exceptionType === 'special_hours' || !values.isFullDay
            ? values.startTime
            : null,
        endTime:
          values.exceptionType === 'special_hours' || !values.isFullDay
            ? values.endTime
            : null,
        departmentId:
          values.scopeType === 'department' || values.scopeType === 'room'
            ? values.departmentId || null
            : null,
        employeeId:
          values.scopeType === 'employee' || values.scopeType === 'clinician'
            ? values.employeeId || null
            : null,
        roomId: values.scopeType === 'room' ? values.roomId || null : null,
        title: values.title,
        publicLabel: values.publicLabel,
        privateReason: values.privateReason,
        autoApprove: canApproveExceptions ? values.autoApprove : false,
      });
      form.reset({
        ...form.getValues(),
        title: '',
        publicLabel: '',
        privateReason: '',
      });
      setFeedback({
        type: 'success',
        message: 'Schedule exception saved in PostgreSQL.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: normalizeServiceError(err).message,
      });
    }
  };

  const handleReview = async (
    exceptionId: string,
    decision: 'approved' | 'rejected' | 'cancelled',
  ) => {
    setFeedback(null);
    try {
      await reviewMutation.mutateAsync({ exceptionId, decision });
      setFeedback({
        type: 'success',
        message: `Exception marked ${decision}.`,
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
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Holidays, Closures, Leave &amp; Exception Calendar
          </h1>
          <p className="text-sm text-muted-foreground">
            Manage branch holidays, department closures, special operating
            hours, room maintenance, and staff leave requests with approval and
            reason privacy protection.
          </p>
        </div>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-4 pt-5">
          <div className="flex flex-wrap items-center gap-3">
            <Label htmlFor="exc-branch-select">Branch</Label>
            <select
              id="exc-branch-select"
              value={branchId}
              onChange={(e) => setSelectedBranchId(e.target.value)}
              className="flex h-9 rounded-md border border-input bg-background px-3 text-sm"
            >
              {activeBranches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.code})
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Label htmlFor="exc-scope-filter">Scope</Label>
            <select
              id="exc-scope-filter"
              value={scopeFilter}
              onChange={(e) =>
                setScopeFilter(e.target.value as 'all' | ExceptionScopeType)
              }
              className="flex h-9 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="all">All Scopes</option>
              {Object.entries(EXCEPTION_SCOPE_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </CardContent>
      </Card>

      {feedback ? (
        <Alert variant={feedback.type === 'error' ? 'destructive' : 'default'}>
          {feedback.type === 'success' ? (
            <CheckCircle2 className="size-4 text-emerald-700" aria-hidden="true" />
          ) : null}
          <AlertTitle>
            {feedback.type === 'error' ? 'Operation Failed' : 'Success'}
          </AlertTitle>
          <AlertDescription>{feedback.message}</AlertDescription>
        </Alert>
      ) : null}

      {canManageExceptions && activeBranch ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Plus className="size-4 text-primary" aria-hidden="true" />
              Create Schedule Exception or Leave Entry
            </CardTitle>
            <CardDescription>
              Private leave notes are hidden from ordinary appointment-booking
              users and protected by column-level PostgreSQL security.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={form.handleSubmit(handleCreate)}
              noValidate
              className="space-y-4"
            >
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label htmlFor="exc-scope">Target Scope *</Label>
                  <select
                    id="exc-scope"
                    {...form.register('scopeType')}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                  >
                    {Object.entries(EXCEPTION_SCOPE_LABELS).map(([k, l]) => (
                      <option key={k} value={k}>
                        {l}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="exc-type">Exception Type *</Label>
                  <select
                    id="exc-type"
                    {...form.register('exceptionType')}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                  >
                    {Object.entries(EXCEPTION_TYPE_LABELS).map(([k, l]) => (
                      <option key={k} value={k}>
                        {l}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="exc-title">Title *</Label>
                  <Input
                    id="exc-title"
                    placeholder="e.g. Public Holiday / Annual Leave / Equipment Calibration"
                    {...form.register('title')}
                  />
                  <FormFieldError
                    message={form.formState.errors.title?.message}
                  />
                </div>
              </div>

              {watchedScope === 'department' || watchedScope === 'room' ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor="exc-dept">Department *</Label>
                    <select
                      id="exc-dept"
                      {...form.register('departmentId')}
                      className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                    >
                      <option value="">Select department...</option>
                      {(departmentsQuery.data ?? [])
                        .filter((d) => d.isActive)
                        .map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name} ({d.code})
                          </option>
                        ))}
                    </select>
                    <FormFieldError
                      message={form.formState.errors.departmentId?.message}
                    />
                  </div>
                  {watchedScope === 'room' ? (
                    <div className="space-y-1">
                      <Label htmlFor="exc-room">Room *</Label>
                      <select
                        id="exc-room"
                        {...form.register('roomId')}
                        className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                      >
                        <option value="">Select room...</option>
                        {(roomsQuery.data ?? [])
                          .filter((r) => r.isActive)
                          .map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.roomCode} — {r.name}
                            </option>
                          ))}
                      </select>
                      <FormFieldError
                        message={form.formState.errors.roomId?.message}
                      />
                    </div>
                  ) : null}
                </div>
              ) : null}

              {watchedScope === 'employee' || watchedScope === 'clinician' ? (
                <div className="space-y-1">
                  <Label htmlFor="exc-employee">Employee / Clinician *</Label>
                  <select
                    id="exc-employee"
                    {...form.register('employeeId')}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                  >
                    <option value="">Select employee...</option>
                    {(employeesQuery.data ?? [])
                      .filter((e) => e.isActive)
                      .map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.fullName} ({e.employeeCode})
                        </option>
                      ))}
                  </select>
                  <FormFieldError
                    message={form.formState.errors.employeeId?.message}
                  />
                </div>
              ) : null}

              <div className="grid gap-3 sm:grid-cols-4">
                <div className="space-y-1">
                  <Label htmlFor="exc-start-date">Start Date *</Label>
                  <Input
                    id="exc-start-date"
                    type="date"
                    {...form.register('startDate')}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="exc-end-date">End Date *</Label>
                  <Input
                    id="exc-end-date"
                    type="date"
                    {...form.register('endDate')}
                  />
                  <FormFieldError
                    message={form.formState.errors.endDate?.message}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="exc-start-time">Start Time</Label>
                  <Input
                    id="exc-start-time"
                    type="time"
                    disabled={
                      watchedType !== 'special_hours' && watchedFullDay
                    }
                    {...form.register('startTime')}
                  />
                  <FormFieldError
                    message={form.formState.errors.startTime?.message}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="exc-end-time">End Time</Label>
                  <Input
                    id="exc-end-time"
                    type="time"
                    disabled={
                      watchedType !== 'special_hours' && watchedFullDay
                    }
                    {...form.register('endTime')}
                  />
                  <FormFieldError
                    message={form.formState.errors.endTime?.message}
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="exc-public-label">
                    Booking-Safe Public Label (Optional)
                  </Label>
                  <Input
                    id="exc-public-label"
                    placeholder="Shown on booking slots (e.g. Unavailable / Public Holiday)"
                    {...form.register('publicLabel')}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="exc-private-reason">
                    Confidential / Leave Reason (Manager &amp; Admin Only)
                  </Label>
                  <Input
                    id="exc-private-reason"
                    placeholder="Never exposed to receptionists or public slot finders"
                    {...form.register('privateReason')}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-4 text-xs font-medium">
                  {watchedType !== 'special_hours' ? (
                    <label className="flex items-center gap-2">
                      <input type="checkbox" {...form.register('isFullDay')} />
                      <span>Full-day block</span>
                    </label>
                  ) : null}
                  {canApproveExceptions ? (
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        {...form.register('autoApprove')}
                      />
                      <span>Approve immediately</span>
                    </label>
                  ) : null}
                </div>

                <Button
                  type="submit"
                  size="sm"
                  disabled={createMutation.isPending}
                >
                  Save Exception
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <CalendarRange className="size-4 text-primary" aria-hidden="true" />
            Configured Exceptions &amp; Leave ({exceptionsQuery.data?.length ?? 0})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {exceptionsQuery.isLoading ? (
            <LoadingState label="Loading exceptions calendar..." />
          ) : exceptionsQuery.isError ? (
            <ErrorState
              message={normalizeServiceError(exceptionsQuery.error).message}
            />
          ) : (exceptionsQuery.data ?? []).length === 0 ? (
            <EmptyState
              title="No Exceptions Recorded"
              description="No holidays, closures, maintenance windows, or leave entries match the filter."
            />
          ) : (
            <div className="space-y-3">
              {(exceptionsQuery.data ?? []).map((exc) => (
                <div
                  key={exc.id}
                  className="flex flex-col justify-between gap-3 rounded-lg border border-border p-3 sm:flex-row sm:items-center"
                >
                  <div className="space-y-1 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <ExceptionTypeBadge exceptionType={exc.exceptionType} />
                      <ApprovalStatusBadge status={exc.approvalStatus} />
                      <Badge variant="outline">
                        {EXCEPTION_SCOPE_LABELS[exc.scopeType]}
                      </Badge>
                      <span className="text-sm font-semibold">{exc.title}</span>
                    </div>
                    <p className="text-muted-foreground">
                      {exc.startDate}
                      {exc.endDate !== exc.startDate ? ` → ${exc.endDate}` : ''}
                      {exc.isFullDay
                        ? ' · Full day'
                        : exc.specialOpenTime
                          ? ` · Special hours ${exc.specialOpenTime.slice(0, 5)}–${exc.specialCloseTime?.slice(0, 5)}`
                          : ''}
                      {exc.employeeName ? ` · Staff: ${exc.employeeName}` : ''}
                      {exc.roomName ? ` · Room: ${exc.roomName}` : ''}
                    </p>
                    {exc.privateReason ? (
                      <p className="text-muted-foreground">
                        Confidential note: {exc.privateReason}
                      </p>
                    ) : null}
                  </div>

                  {canApproveExceptions && exc.approvalStatus === 'pending' ? (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="xs"
                        disabled={reviewMutation.isPending}
                        onClick={() => void handleReview(exc.id, 'approved')}
                      >
                        <ThumbsUp className="mr-1 size-3.5" aria-hidden="true" />
                        Approve
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="destructive"
                        disabled={reviewMutation.isPending}
                        onClick={() => void handleReview(exc.id, 'rejected')}
                      >
                        <ThumbsDown
                          className="mr-1 size-3.5"
                          aria-hidden="true"
                        />
                        Reject
                      </Button>
                    </div>
                  ) : (canApproveExceptions || canManageExceptions) &&
                    exc.approvalStatus === 'approved' ? (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={reviewMutation.isPending}
                      onClick={() => void handleReview(exc.id, 'cancelled')}
                    >
                      <XCircle className="mr-1 size-3.5" aria-hidden="true" />
                      Cancel Block
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
