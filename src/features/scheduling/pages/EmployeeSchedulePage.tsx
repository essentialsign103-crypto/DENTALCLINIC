import { zodResolver } from '@hookform/resolvers/zod';
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Save,
  ShieldAlert,
  Stethoscope,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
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
import {
  useEmployee,
  useEmployeeBranches,
  useEmployeeDepartments,
  useEmployeeRoles,
  useRoles,
} from '@/features/staff/hooks/useStaffQueries';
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
import type { WorkingPeriodInput } from '@/types/scheduling';
import { WorkingPeriodsEditorCard } from '../components/WorkingPeriodsEditorCard';
import {
  useClinicianAvailabilityHours,
  useClinicianProfiles,
  useEmployeeWorkingHours,
  useSetEmployeeWorkingHours,
  useUpsertClinicianAvailabilityProfile,
} from '../hooks/useSchedulingQueries';
import { clinicianProfileSettingsSchema } from '../schemas/scheduling.schemas';
import { normalizePeriodRowsToInputs } from '../utils/schedulingConstants';

interface EmployeeSchedulePageProps {
  schedulingService?: SchedulingService;
  staffService?: StaffService;
  organizationService?: OrganizationService;
}

export function EmployeeSchedulePage({
  schedulingService = supabaseSchedulingService,
  staffService = supabaseStaffService,
  organizationService = supabaseOrganizationService,
}: EmployeeSchedulePageProps) {
  const { employeeId = '' } = useParams<{ employeeId: string }>();
  const [searchParams] = useSearchParams();
  const hintBranchId = searchParams.get('branchId') ?? '';

  const { hasPermission } = useAuth();
  const canViewScheduling = hasPermission('scheduling.view');
  const canViewEmployee = hasPermission('employees.view');

  const employeeQuery = useEmployee(
    staffService,
    employeeId,
    canViewScheduling && canViewEmployee,
  );
  const empBranchesQuery = useEmployeeBranches(
    staffService,
    employeeId,
    canViewScheduling,
  );
  const empRolesQuery = useEmployeeRoles(
    staffService,
    employeeId,
    canViewScheduling,
  );
  const branchesQuery = useBranches(organizationService, canViewScheduling);
  const rolesQuery = useRoles(staffService, canViewScheduling);

  const activeAssignments = useMemo(
    () => (empBranchesQuery.data ?? []).filter((b) => b.isActive),
    [empBranchesQuery.data],
  );

  const [selectedBranchId, setSelectedBranchId] = useState(hintBranchId);
  const effectiveBranchId =
    selectedBranchId || activeAssignments[0]?.branchId || hintBranchId || '';

  const canManageEmployee = effectiveBranchId
    ? hasPermission('scheduling.manage_employee', effectiveBranchId)
    : false;
  const canManageClinician = effectiveBranchId
    ? hasPermission('scheduling.manage_clinician', effectiveBranchId)
    : false;

  const branchDeptsQuery = useBranchDepartments(
    organizationService,
    effectiveBranchId,
    canViewScheduling && Boolean(effectiveBranchId),
  );
  const empDeptAssignsQuery = useEmployeeDepartments(
    staffService,
    employeeId,
    effectiveBranchId || undefined,
    canViewScheduling && Boolean(effectiveBranchId),
  );

  const activeBranchDepts = useMemo(
    () => (branchDeptsQuery.data ?? []).filter((d) => d.isActive),
    [branchDeptsQuery.data],
  );
  const branchLabelById = useMemo(
    () =>
      new Map(
        (branchesQuery.data ?? []).map((b) => [b.id, `${b.name} (${b.code})`]),
      ),
    [branchesQuery.data],
  );
  const deptLabelById = useMemo(
    () => new Map(activeBranchDepts.map((d) => [d.id, d.name])),
    [activeBranchDepts],
  );
  const roleCodeById = useMemo(
    () => new Map((rolesQuery.data ?? []).map((r) => [r.id, r.code])),
    [rolesQuery.data],
  );

  const [shiftDeptFilter, setShiftDeptFilter] = useState<string>('');
  const [clinicianDeptId, setClinicianDeptId] = useState<string>('');
  const effectiveClinicianDeptId =
    clinicianDeptId ||
    activeBranchDepts.find((d) => d.departmentType === 'dental')?.id ||
    activeBranchDepts[0]?.id ||
    '';

  const shiftHoursQuery = useEmployeeWorkingHours(
    employeeId || undefined,
    effectiveBranchId || undefined,
    schedulingService,
    canViewScheduling && Boolean(effectiveBranchId),
  );
  const profilesQuery = useClinicianProfiles(
    effectiveBranchId || undefined,
    employeeId || undefined,
    schedulingService,
    canViewScheduling && Boolean(effectiveBranchId),
  );

  const matchedProfile = (profilesQuery.data ?? []).find(
    (p) => p.departmentId === effectiveClinicianDeptId,
  );

  const clinHoursQuery = useClinicianAvailabilityHours(
    matchedProfile?.id,
    schedulingService,
    canViewScheduling && Boolean(matchedProfile?.id),
  );

  const saveShiftMutation = useSetEmployeeWorkingHours(schedulingService);
  const saveClinicianMutation =
    useUpsertClinicianAvailabilityProfile(schedulingService);

  const [clinDraftPeriods, setClinDraftPeriods] = useState<
    WorkingPeriodInput[] | null
  >(null);
  const [clinFeedback, setClinFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const clinForm = useForm({
    resolver: zodResolver(clinicianProfileSettingsSchema),
    values: matchedProfile
      ? {
          acceptsAppointments: matchedProfile.acceptsAppointments,
          requireExplicitSchedule: matchedProfile.requireExplicitSchedule,
          slotIntervalMinutes: matchedProfile.slotIntervalMinutes,
          defaultDurationMinutes: matchedProfile.defaultDurationMinutes,
          bufferMinutes: matchedProfile.bufferMinutes,
          notes: matchedProfile.notes ?? '',
        }
      : {
          acceptsAppointments: true,
          requireExplicitSchedule: false,
          slotIntervalMinutes: 30,
          defaultDurationMinutes: 30,
          bufferMinutes: 0,
          notes: '',
        },
  });

  if (!canViewScheduling) {
    return (
      <Alert>
        <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
        <AlertTitle>Staff Schedule Access Restricted</AlertTitle>
        <AlertDescription>
          Requires <code>scheduling.view</code> permission.
        </AlertDescription>
      </Alert>
    );
  }

  if (empBranchesQuery.isLoading) {
    return <LoadingState label="Loading employee & clinician schedules..." />;
  }

  if (empBranchesQuery.error) {
    return (
      <ErrorState
        message={normalizeServiceError(empBranchesQuery.error).message}
      />
    );
  }

  const emp = employeeQuery.data;
  const roleCodes = (empRolesQuery.data ?? [])
    .filter((r) => r.isActive)
    .map((r) => roleCodeById.get(r.roleId) ?? '')
    .filter(Boolean);
  const isClinicalCandidate =
    roleCodes.length === 0 ||
    roleCodes.some((c) =>
      [
        'DENTIST',
        'TRIAGE_STAFF',
        'TREATMENT_STAFF',
        'INVESTIGATION_XRAY_STAFF',
      ].includes(c.toUpperCase()),
    );

  const filteredShiftRows = (shiftHoursQuery.data ?? []).filter((r) =>
    shiftDeptFilter ? r.departmentId === shiftDeptFilter : r.departmentId === null,
  );
  const clinicianHoursInputs =
    clinDraftPeriods ?? normalizePeriodRowsToInputs(clinHoursQuery.data ?? []);

  const handleSaveClinicianProfile = async (
    values: {
      acceptsAppointments: boolean;
      requireExplicitSchedule: boolean;
      slotIntervalMinutes: unknown;
      defaultDurationMinutes: unknown;
      bufferMinutes: unknown;
      notes: string;
    },
    periodsOverride?: WorkingPeriodInput[],
  ) => {
    setClinFeedback(null);
    if (!effectiveBranchId || !effectiveClinicianDeptId) return;
    try {
      const periodsToSave = periodsOverride ?? clinicianHoursInputs;
      await saveClinicianMutation.mutateAsync({
        employeeId,
        branchId: effectiveBranchId,
        departmentId: effectiveClinicianDeptId,
        acceptsAppointments: values.acceptsAppointments,
        requireExplicitSchedule: values.requireExplicitSchedule,
        slotIntervalMinutes: Number(values.slotIntervalMinutes),
        defaultDurationMinutes: Number(values.defaultDurationMinutes),
        bufferMinutes: Number(values.bufferMinutes),
        periods: periodsToSave,
        notes: values.notes,
      });
      setClinDraftPeriods(null);
      setClinFeedback({
        type: 'success',
        message: 'Clinician appointment availability profile and windows saved.',
      });
    } catch (err) {
      setClinFeedback({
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
            {emp?.employeeCode ? (
              <Badge variant="secondary" className="font-mono">
                {emp.employeeCode}
              </Badge>
            ) : null}
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {emp?.fullName ?? 'Employee'} — Staff &amp; Clinician Schedule
          </h1>
          <p className="text-sm text-muted-foreground">
            Manage branch working shifts and distinct clinician appointment
            availability without automatically overriding RBAC department permissions.
          </p>
        </div>

        <Button asChild variant="outline" size="sm">
          <Link to={`/staff/employees/${employeeId}`}>Open Staff Profile</Link>
        </Button>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-4 pt-5">
          <div className="flex flex-wrap items-center gap-3">
            <Label htmlFor="emp-sched-branch">Schedule Branch Scope</Label>
            <select
              id="emp-sched-branch"
              value={effectiveBranchId}
              onChange={(e) => {
                setSelectedBranchId(e.target.value);
                setShiftDeptFilter('');
                setClinicianDeptId('');
                setClinDraftPeriods(null);
              }}
              className="flex h-9 rounded-md border border-input bg-background px-3 text-sm"
            >
              {activeAssignments.map((a) => (
                <option key={a.branchId} value={a.branchId}>
                  {branchLabelById.get(a.branchId) ?? a.branchId}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {(empDeptAssignsQuery.data ?? [])
              .filter((d) => d.isActive)
              .map((d) => (
                <Badge key={d.id} variant="outline">
                  Assigned: {deptLabelById.get(d.departmentId) ?? d.departmentId}
                </Badge>
              ))}
          </div>
        </CardContent>
      </Card>

      {!effectiveBranchId ? (
        <EmptyState
          title="No Branch Assignment Found"
          description="Assign this employee to a branch in Staff Management before configuring shifts."
        />
      ) : (
        <>
          {/* 1. General Employee Working Shifts */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <CalendarClock className="size-4 text-primary" aria-hidden="true" />
              <Label htmlFor="emp-shift-dept">Shift Department Scope</Label>
              <select
                id="emp-shift-dept"
                value={shiftDeptFilter}
                onChange={(e) => setShiftDeptFilter(e.target.value)}
                className="flex h-9 rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">General Branch Shifts (All Assigned Units)</option>
                {activeBranchDepts.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.code})
                  </option>
                ))}
              </select>
            </div>

            <WorkingPeriodsEditorCard
              title="Employee Working Shifts & Breaks"
              description="Operational duty schedule in this branch (kept independent of queue RBAC permissions)."
              initialPeriods={normalizePeriodRowsToInputs(filteredShiftRows)}
              canManage={canManageEmployee}
              allowShiftLabel
              isSaving={saveShiftMutation.isPending}
              onSave={async (periods) => {
                await saveShiftMutation.mutateAsync({
                  employeeId,
                  branchId: effectiveBranchId,
                  departmentId: shiftDeptFilter || null,
                  periods,
                });
              }}
            />
          </div>

          {/* 2. Distinct Clinician Appointment Availability */}
          {isClinicalCandidate ? (
            <div className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Stethoscope
                      className="size-4 text-primary"
                      aria-hidden="true"
                    />
                    Clinician Appointment Booking Profile
                  </CardTitle>
                  <CardDescription>
                    Controls appointment acceptance, consultation slot interval,
                    default duration, and turnaround buffer per branch &amp;
                    department.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {clinFeedback ? (
                    <Alert
                      variant={
                        clinFeedback.type === 'error'
                          ? 'destructive'
                          : 'default'
                      }
                    >
                      {clinFeedback.type === 'success' ? (
                        <CheckCircle2
                          className="size-4 text-emerald-700"
                          aria-hidden="true"
                        />
                      ) : null}
                      <AlertTitle>
                        {clinFeedback.type === 'error'
                          ? 'Unable to Update Clinician Availability'
                          : 'Saved'}
                      </AlertTitle>
                      <AlertDescription>{clinFeedback.message}</AlertDescription>
                    </Alert>
                  ) : null}

                  <div className="space-y-1.5">
                    <Label htmlFor="clin-dept-select">
                      Target Clinical Department
                    </Label>
                    <select
                      id="clin-dept-select"
                      value={effectiveClinicianDeptId}
                      onChange={(e) => {
                        setClinicianDeptId(e.target.value);
                        setClinDraftPeriods(null);
                      }}
                      className="flex h-9 w-full max-w-md rounded-md border border-input bg-background px-3 text-sm"
                    >
                      {activeBranchDepts.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} ({d.code})
                        </option>
                      ))}
                    </select>
                  </div>

                  <form
                    onSubmit={clinForm.handleSubmit((vals) =>
                      handleSaveClinicianProfile(vals),
                    )}
                    className="grid gap-4 sm:grid-cols-4"
                  >
                    <div className="space-y-1">
                      <Label htmlFor="clin-interval">Slot Grid (min)</Label>
                      <Input
                        id="clin-interval"
                        type="number"
                        min={5}
                        max={120}
                        disabled={!canManageClinician}
                        {...clinForm.register('slotIntervalMinutes')}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="clin-duration">
                        Default Duration (min)
                      </Label>
                      <Input
                        id="clin-duration"
                        type="number"
                        min={5}
                        max={480}
                        disabled={!canManageClinician}
                        {...clinForm.register('defaultDurationMinutes')}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="clin-buffer">
                        Turnaround Buffer (min)
                      </Label>
                      <Input
                        id="clin-buffer"
                        type="number"
                        min={0}
                        max={120}
                        disabled={!canManageClinician}
                        {...clinForm.register('bufferMinutes')}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="clin-notes">Booking Notes</Label>
                      <Input
                        id="clin-notes"
                        disabled={!canManageClinician}
                        {...clinForm.register('notes')}
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-4 sm:col-span-4">
                      <div className="flex flex-wrap gap-4 text-xs font-medium">
                        <label className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            disabled={!canManageClinician}
                            {...clinForm.register('acceptsAppointments')}
                          />
                          <span>Accepting appointments in this department</span>
                        </label>
                        <label className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            disabled={!canManageClinician}
                            {...clinForm.register('requireExplicitSchedule')}
                          />
                          <span>
                            Require explicit appointment session hours
                          </span>
                        </label>
                      </div>

                      {canManageClinician ? (
                        <Button
                          type="submit"
                          size="sm"
                          disabled={saveClinicianMutation.isPending}
                        >
                          <Save className="mr-1.5 size-4" aria-hidden="true" />
                          Save Booking Settings
                        </Button>
                      ) : null}
                    </div>
                  </form>
                </CardContent>
              </Card>

              <WorkingPeriodsEditorCard
                title="Clinician Appointment Consultation Sessions & Breaks"
                description="Separate from general employee shift hours: defines exact appointment consultation windows at this branch and department."
                initialPeriods={clinicianHoursInputs}
                canManage={canManageClinician}
                isSaving={saveClinicianMutation.isPending}
                onSave={async (periods) => {
                  setClinDraftPeriods(periods);
                  await handleSaveClinicianProfile(clinForm.getValues(), periods);
                }}
              />
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
