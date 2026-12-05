import { zodResolver } from '@hookform/resolvers/zod';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Plus,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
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
  useBranchDepartments,
  useBranches,
} from '@/features/organization/hooks/useOrganizationQueries';
import { normalizeServiceError } from '@/services/api/client';
import {
  supabaseOrganizationService,
  type OrganizationService,
} from '@/services/organization/organizationService';
import {
  supabaseStaffService,
  type StaffService,
} from '@/services/staff/staffService';
import {
  useAssignEmployeeRole,
  useEmployee,
  useEmployeeBranches,
  useEmployeeDepartments,
  useEmployeeRoles,
  useRevokeEmployeeRole,
  useRoles,
  useSetEmployeeBranches,
  useSetEmployeeDepartments,
  useSetEmployeeStatus,
  useUpdateEmployee,
} from '../hooks/useStaffQueries';
import {
  updateEmployeeSchema,
  type UpdateEmployeeFormInput,
  type UpdateEmployeeFormValues,
} from '../schemas/staff.schemas';

interface EmployeeDetailsPageProps {
  staffService?: StaffService;
  organizationService?: OrganizationService;
}

export function EmployeeDetailsPage({
  staffService = supabaseStaffService,
  organizationService = supabaseOrganizationService,
}: EmployeeDetailsPageProps) {
  const { employeeId = '' } = useParams<{ employeeId: string }>();
  const { hasPermission, isCentralAdmin } = useAuth();

  const canView = hasPermission('employees.view');
  const canUpdate = hasPermission('employees.update');
  const canDeactivate = hasPermission('employees.deactivate');
  const canAssignRoles = hasPermission('roles.assign');
  const canRevokeRoles = hasPermission('roles.revoke');
  const canViewScheduling = hasPermission('scheduling.view');

  const employeeQuery = useEmployee(staffService, employeeId, canView);
  const branchesAssignQuery = useEmployeeBranches(
    staffService,
    employeeId,
    canView,
  );
  const employeeRolesQuery = useEmployeeRoles(
    staffService,
    employeeId,
    canView,
  );
  const allBranchesQuery = useBranches(organizationService, canView);
  const rolesQuery = useRoles(staffService, canView);

  const updateEmployeeMutation = useUpdateEmployee(staffService, employeeId);
  const statusMutation = useSetEmployeeStatus(staffService);
  const setBranchesMutation = useSetEmployeeBranches(staffService, employeeId);
  const setDepartmentsMutation = useSetEmployeeDepartments(
    staffService,
    employeeId,
  );
  const assignRoleMutation = useAssignEmployeeRole(staffService, employeeId);
  const revokeRoleMutation = useRevokeEmployeeRole(staffService, employeeId);

  const [draftBranchIds, setDraftBranchIds] = useState<string[] | null>(null);
  const [draftPrimaryBranchId, setDraftPrimaryBranchId] = useState<
    string | null
  >(null);
  const [deptBranchId, setDeptBranchId] = useState<string>('');
  const [draftDeptIds, setDraftDeptIds] = useState<string[] | null>(null);
  const [newRoleId, setNewRoleId] = useState<string>('');
  const [newRoleBranchId, setNewRoleBranchId] = useState<string>('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const employee = employeeQuery.data ?? null;

  const activeBranchAssignments = useMemo(
    () => (branchesAssignQuery.data ?? []).filter((b) => b.isActive),
    [branchesAssignQuery.data],
  );

  const effectiveDeptBranchId =
    deptBranchId || activeBranchAssignments[0]?.branchId || '';

  const branchDepartmentsQuery = useBranchDepartments(
    organizationService,
    effectiveDeptBranchId,
    canView && Boolean(effectiveDeptBranchId),
  );
  const empDepartmentsQuery = useEmployeeDepartments(
    staffService,
    employeeId,
    effectiveDeptBranchId || undefined,
    canView && Boolean(effectiveDeptBranchId),
  );
  const activeBranchDepts = useMemo(
    () => (branchDepartmentsQuery.data ?? []).filter((d) => d.isActive),
    [branchDepartmentsQuery.data],
  );
  const selectedDeptIds = useMemo(
    () => draftDeptIds ?? (empDepartmentsQuery.data ?? []).map((a) => a.departmentId),
    [draftDeptIds, empDepartmentsQuery.data],
  );

  const selectedBranchIds = useMemo(
    () => draftBranchIds ?? activeBranchAssignments.map((a) => a.branchId),
    [activeBranchAssignments, draftBranchIds],
  );

  const primaryBranchId = useMemo(
    () =>
      draftPrimaryBranchId ??
      activeBranchAssignments.find((a) => a.isPrimary)?.branchId ??
      selectedBranchIds[0] ??
      '',
    [activeBranchAssignments, draftPrimaryBranchId, selectedBranchIds],
  );

  const profileForm = useForm<
    UpdateEmployeeFormInput,
    unknown,
    UpdateEmployeeFormValues
  >({
    resolver: zodResolver(updateEmployeeSchema),
    values: {
      fullName: employee?.fullName ?? '',
      phone: employee?.phone ?? '',
      jobTitle: employee?.jobTitle ?? '',
    },
  });

  const branchMap = useMemo(() => {
    const map = new Map<string, { code: string; name: string }>();
    for (const b of allBranchesQuery.data ?? []) {
      map.set(b.id, { code: b.code, name: b.name });
    }
    return map;
  }, [allBranchesQuery.data]);

  const roleMap = useMemo(() => {
    const map = new Map<
      string,
      { name: string; code: string; scope: 'global' | 'branch' }
    >();
    for (const r of rolesQuery.data ?? []) {
      map.set(r.id, { name: r.name, code: r.code, scope: r.roleScope });
    }
    return map;
  }, [rolesQuery.data]);

  const selectableRoles = useMemo(
    () =>
      (rolesQuery.data ?? []).filter(
        (r) => r.isActive && (isCentralAdmin || r.roleScope === 'branch'),
      ),
    [isCentralAdmin, rolesQuery.data],
  );

  const chosenRoleMeta = selectableRoles.find((r) => r.id === newRoleId);

  if (!canView) {
    return (
      <Alert variant="destructive">
        <ShieldAlert className="size-4" aria-hidden="true" />
        <AlertTitle>Access Restricted</AlertTitle>
        <AlertDescription>
          You need <code>employees.view</code> to inspect employee records.
        </AlertDescription>
      </Alert>
    );
  }

  const isLoading =
    employeeQuery.isLoading ||
    branchesAssignQuery.isLoading ||
    employeeRolesQuery.isLoading;
  const loadError =
    employeeQuery.error ??
    branchesAssignQuery.error ??
    employeeRolesQuery.error;

  const toggleBranch = (branchId: string) => {
    const next = selectedBranchIds.includes(branchId)
      ? selectedBranchIds.filter((id) => id !== branchId)
      : [...selectedBranchIds, branchId];
    setDraftBranchIds(next);
    if (!next.includes(primaryBranchId)) {
      setDraftPrimaryBranchId(next[0] ?? '');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button asChild variant="outline" size="sm">
          <Link to="/staff/employees">
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>Back to Staff Directory</span>
          </Link>
        </Button>
        {canViewScheduling ? (
          <Button asChild variant="outline" size="sm">
            <Link to={`/scheduling/employees/${employeeId}`}>
              Staff &amp; Clinician Schedule
            </Link>
          </Button>
        ) : null}
      </div>

      {isLoading ? <LoadingState label="Loading employee details..." /> : null}

      {loadError ? (
        <ErrorState
          message={normalizeServiceError(loadError).message}
          onRetry={() => {
            void employeeQuery.refetch();
            void branchesAssignQuery.refetch();
            void employeeRolesQuery.refetch();
          }}
        />
      ) : null}

      {!isLoading && !loadError && !employee ? (
        <EmptyState
          title="Employee Not Found"
          description="This employee record does not exist or is outside your branch authorization scope."
        />
      ) : null}

      {actionError ? (
        <Alert variant="destructive">
          <AlertCircle className="size-4" aria-hidden="true" />
          <AlertTitle>Action Failed</AlertTitle>
          <AlertDescription>{actionError}</AlertDescription>
        </Alert>
      ) : null}

      {feedback ? (
        <Alert>
          <CheckCircle2 className="size-4 text-emerald-700" aria-hidden="true" />
          <AlertTitle>Updated</AlertTitle>
          <AlertDescription>{feedback}</AlertDescription>
        </Alert>
      ) : null}

      {!isLoading && !loadError && employee ? (
        <>
          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="secondary" className="font-mono">
                    {employee.employeeCode}
                  </Badge>
                  <CardTitle>{employee.fullName}</CardTitle>
                  <Badge variant={employee.isActive ? 'default' : 'outline'}>
                    {employee.isActive ? 'Active' : 'Inactive'}
                  </Badge>
                </div>
                <CardDescription>
                  {employee.email}
                  {employee.jobTitle ? ` · ${employee.jobTitle}` : ''}
                </CardDescription>
              </div>

              {canDeactivate ? (
                <Button
                  size="sm"
                  variant={employee.isActive ? 'destructive' : 'default'}
                  disabled={statusMutation.isPending}
                  onClick={async () => {
                    setActionError(null);
                    setFeedback(null);
                    try {
                      await statusMutation.mutateAsync({
                        employeeId: employee.id,
                        isActive: !employee.isActive,
                      });
                      setFeedback(
                        employee.isActive
                          ? 'Employee deactivated and auth account disabled.'
                          : 'Employee reactivated.',
                      );
                    } catch (err) {
                      setActionError(normalizeServiceError(err).message);
                    }
                  }}
                >
                  {employee.isActive
                    ? 'Deactivate Employee'
                    : 'Activate Employee'}
                </Button>
              ) : null}
            </CardHeader>

            {canUpdate ? (
              <CardContent>
                <form
                  onSubmit={profileForm.handleSubmit(async (values) => {
                    setActionError(null);
                    setFeedback(null);
                    try {
                      await updateEmployeeMutation.mutateAsync({
                        employeeId: employee.id,
                        fullName: values.fullName,
                        phone: values.phone || null,
                        jobTitle: values.jobTitle || null,
                      });
                      setFeedback('Employee profile details saved.');
                    } catch (err) {
                      setActionError(normalizeServiceError(err).message);
                    }
                  })}
                  noValidate
                  className="grid gap-3 sm:grid-cols-3"
                >
                  <div className="space-y-1.5">
                    <Label htmlFor="detail-full-name">Full Name</Label>
                    <Input
                      id="detail-full-name"
                      {...profileForm.register('fullName')}
                    />
                    <FormFieldError
                      message={profileForm.formState.errors.fullName?.message}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="detail-phone">Phone</Label>
                    <Input
                      id="detail-phone"
                      {...profileForm.register('phone')}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="detail-job-title">Job Title</Label>
                    <Input
                      id="detail-job-title"
                      {...profileForm.register('jobTitle')}
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <Button
                      type="submit"
                      size="sm"
                      disabled={profileForm.formState.isSubmitting}
                    >
                      {profileForm.formState.isSubmitting ? (
                        <>
                          <Loader2
                            className="size-3.5 animate-spin"
                            aria-hidden="true"
                          />
                          <span>Saving...</span>
                        </>
                      ) : (
                        'Save Profile'
                      )}
                    </Button>
                  </div>
                </form>
              </CardContent>
            ) : null}
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            {/* Branch Assignments */}
            <Card>
              <CardHeader>
                <CardTitle>Branch Assignments</CardTitle>
                <CardDescription>
                  Staff may access multiple branches only when explicitly
                  assigned by Central Super Administrator
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {isCentralAdmin && canUpdate ? (
                  <>
                    <div className="space-y-2">
                      {(allBranchesQuery.data ?? []).map((branch) => (
                        <label
                          key={branch.id}
                          className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm hover:bg-muted/30"
                        >
                          <span className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={selectedBranchIds.includes(branch.id)}
                              onChange={() => toggleBranch(branch.id)}
                            />
                            <Badge variant="secondary" className="font-mono">
                              {branch.code}
                            </Badge>
                            <span>{branch.name}</span>
                          </span>
                          {!branch.isActive ? (
                            <Badge variant="outline">Inactive</Badge>
                          ) : null}
                        </label>
                      ))}
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="detail-primary-branch">
                        Primary Branch
                      </Label>
                      <select
                        id="detail-primary-branch"
                        value={primaryBranchId}
                        onChange={(e) => setDraftPrimaryBranchId(e.target.value)}
                        className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <option value="">None (Central only)</option>
                        {(allBranchesQuery.data ?? [])
                          .filter((b) => selectedBranchIds.includes(b.id))
                          .map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name} ({b.code})
                            </option>
                          ))}
                      </select>
                    </div>

                    <Button
                      size="sm"
                      disabled={setBranchesMutation.isPending}
                      onClick={async () => {
                        setActionError(null);
                        setFeedback(null);
                        try {
                          await setBranchesMutation.mutateAsync({
                            employeeId: employee.id,
                            branchIds: selectedBranchIds,
                            primaryBranchId: primaryBranchId || null,
                          });
                          setDraftBranchIds(null);
                          setDraftPrimaryBranchId(null);
                          setFeedback('Employee branch assignments updated.');
                        } catch (err) {
                          setActionError(normalizeServiceError(err).message);
                        }
                      }}
                    >
                      Save Branch Assignments
                    </Button>
                  </>
                ) : activeBranchAssignments.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No active branch assignments.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {activeBranchAssignments.map((a) => {
                      const info = branchMap.get(a.branchId);
                      return (
                        <Badge key={a.id} variant="outline">
                          {info?.name ?? a.branchId} ({info?.code ?? ''})
                          {a.isPrimary ? ' · Primary' : ''}
                        </Badge>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Role Assignments */}
            <Card>
              <CardHeader>
                <CardTitle>Role Assignments</CardTitle>
                <CardDescription>
                  Employees can hold multiple roles across global or assigned
                  branch scope
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {(employeeRolesQuery.data ?? []).filter((ur) => ur.isActive)
                  .length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No active roles assigned yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {(employeeRolesQuery.data ?? [])
                      .filter((ur) => ur.isActive)
                      .map((ur) => {
                        const roleInfo = roleMap.get(ur.roleId);
                        const branchInfo = ur.branchId
                          ? branchMap.get(ur.branchId)
                          : null;
                        return (
                          <div
                            key={ur.id}
                            className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/15 px-3 py-2 text-sm"
                          >
                            <div className="space-y-0.5">
                              <p className="font-medium text-foreground">
                                {roleInfo?.name ?? ur.roleId}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                {branchInfo
                                  ? `Branch: ${branchInfo.name} (${branchInfo.code})`
                                  : 'Global Scope'}
                              </p>
                            </div>

                            {canRevokeRoles &&
                            (isCentralAdmin ||
                              roleInfo?.scope !== 'global') ? (
                              <Button
                                size="xs"
                                variant="destructive"
                                disabled={revokeRoleMutation.isPending}
                                onClick={async () => {
                                  setActionError(null);
                                  setFeedback(null);
                                  try {
                                    await revokeRoleMutation.mutateAsync({
                                      userRoleId: ur.id,
                                      reason: 'Revoked via staff management UI',
                                    });
                                    setFeedback('Role assignment revoked.');
                                  } catch (err) {
                                    setActionError(
                                      normalizeServiceError(err).message,
                                    );
                                  }
                                }}
                              >
                                <Trash2
                                  className="size-3.5"
                                  aria-hidden="true"
                                />
                                <span>Revoke</span>
                              </Button>
                            ) : null}
                          </div>
                        );
                      })}
                  </div>
                )}

                {canAssignRoles ? (
                  <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-3">
                    <p className="text-xs font-semibold text-foreground">
                      Assign Role
                    </p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <div className="space-y-1">
                        <Label htmlFor="assign-role-select" className="text-xs">
                          Role
                        </Label>
                        <select
                          id="assign-role-select"
                          value={newRoleId}
                          onChange={(e) => {
                            setNewRoleId(e.target.value);
                            setNewRoleBranchId('');
                          }}
                          className="flex h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <option value="">Select role...</option>
                          {selectableRoles.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.name} ({r.roleScope})
                            </option>
                          ))}
                        </select>
                      </div>

                      {chosenRoleMeta?.roleScope === 'branch' ? (
                        <div className="space-y-1">
                          <Label
                            htmlFor="assign-role-branch"
                            className="text-xs"
                          >
                            Branch Scope
                          </Label>
                          <select
                            id="assign-role-branch"
                            value={newRoleBranchId}
                            onChange={(e) => setNewRoleBranchId(e.target.value)}
                            className="flex h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <option value="">Select assigned branch...</option>
                            {activeBranchAssignments.map((a) => {
                              const b = branchMap.get(a.branchId);
                              return (
                                <option key={a.branchId} value={a.branchId}>
                                  {b?.name ?? a.branchId} ({b?.code ?? ''})
                                </option>
                              );
                            })}
                          </select>
                        </div>
                      ) : null}
                    </div>

                    <Button
                      size="xs"
                      disabled={
                        assignRoleMutation.isPending ||
                        !newRoleId ||
                        (chosenRoleMeta?.roleScope === 'branch' &&
                          !newRoleBranchId)
                      }
                      onClick={async () => {
                        setActionError(null);
                        setFeedback(null);
                        try {
                          await assignRoleMutation.mutateAsync({
                            employeeId: employee.id,
                            roleId: newRoleId,
                            branchId:
                              chosenRoleMeta?.roleScope === 'branch'
                                ? newRoleBranchId
                                : null,
                          });
                          setNewRoleId('');
                          setNewRoleBranchId('');
                          setFeedback('Role assigned and logged to audit trail.');
                        } catch (err) {
                          setActionError(normalizeServiceError(err).message);
                        }
                      }}
                    >
                      <Plus className="size-3.5" aria-hidden="true" />
                      <span>Assign Role</span>
                    </Button>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          </div>

          {/* Branch-Scoped Explicit Department Assignments (Hybrid Queue Isolation) */}
          <Card>
            <CardHeader>
              <CardTitle>Department Queue Assignments</CardTitle>
              <CardDescription>
                Optional explicit department overrides per branch. When left
                unassigned, clinical roles default automatically by role type;
                when set, department queues restrict strictly to selected rooms/departments.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {activeBranchAssignments.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Assign at least one branch before configuring department
                  assignments.
                </p>
              ) : (
                <>
                  <div className="max-w-xs space-y-1">
                    <Label htmlFor="emp-dept-branch" className="text-xs">
                      Department Branch Scope
                    </Label>
                    <select
                      id="emp-dept-branch"
                      value={effectiveDeptBranchId}
                      onChange={(e) => {
                        setDeptBranchId(e.target.value);
                        setDraftDeptIds(null);
                      }}
                      className="flex h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs"
                    >
                      {activeBranchAssignments.map((a) => {
                        const info = branchMap.get(a.branchId);
                        return (
                          <option key={a.branchId} value={a.branchId}>
                            {info?.name ?? a.branchId} ({info?.code ?? ''})
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  {activeBranchDepts.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      No active departments found in this branch.
                    </p>
                  ) : (
                    <>
                      <div className="grid gap-2 sm:grid-cols-3">
                        {activeBranchDepts.map((dept) => {
                          const checked = selectedDeptIds.includes(dept.id);
                          return (
                            <label
                              key={dept.id}
                              className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={!canUpdate}
                                onChange={(e) => {
                                  const next = e.target.checked
                                    ? [...selectedDeptIds, dept.id]
                                    : selectedDeptIds.filter((id) => id !== dept.id);
                                  setDraftDeptIds(next);
                                }}
                              />
                              <span>
                                {dept.name} ({dept.code})
                              </span>
                            </label>
                          );
                        })}
                      </div>

                      {canUpdate ? (
                        <Button
                          size="sm"
                          disabled={setDepartmentsMutation.isPending}
                          onClick={async () => {
                            setActionError(null);
                            setFeedback(null);
                            try {
                              await setDepartmentsMutation.mutateAsync({
                                employeeId: employee.id,
                                branchId: effectiveDeptBranchId,
                                departmentIds: selectedDeptIds,
                                primaryDepartmentId: selectedDeptIds[0] ?? null,
                              });
                              setDraftDeptIds(null);
                              setFeedback(
                                'Department queue assignments updated and audited.',
                              );
                            } catch (err) {
                              setActionError(normalizeServiceError(err).message);
                            }
                          }}
                        >
                          Save Department Assignments
                        </Button>
                      ) : null}
                    </>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}
