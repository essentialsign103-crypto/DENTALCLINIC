import {
  ChevronRight,
  Plus,
  Search,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { useMemo, useState } from 'react';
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
import { useAuth } from '@/features/authentication/context/authContext';
import { useBranches } from '@/features/organization/hooks/useOrganizationQueries';
import { normalizeServiceError } from '@/services/api/client';
import {
  supabaseOrganizationService,
  type OrganizationService,
} from '@/services/organization/organizationService';
import {
  supabaseStaffService,
  type StaffService,
} from '@/services/staff/staffService';
import { CreateEmployeeForm } from '../components/CreateEmployeeForm';
import {
  useAllBranchAssignments,
  useAllUserRoles,
  useEmployees,
  useRoles,
  useSetEmployeeStatus,
  useUnlinkedUsers,
} from '../hooks/useStaffQueries';

interface EmployeesPageProps {
  staffService?: StaffService;
  organizationService?: OrganizationService;
}

type StatusFilter = 'all' | 'active' | 'inactive';

export function EmployeesPage({
  staffService = supabaseStaffService,
  organizationService = supabaseOrganizationService,
}: EmployeesPageProps) {
  const { hasPermission, isCentralAdmin } = useAuth();
  const canViewEmployees = hasPermission('employees.view');
  const canCreateEmployees = hasPermission('employees.create');
  const canDeactivateEmployees = hasPermission('employees.deactivate');

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const employeesQuery = useEmployees(staffService, canViewEmployees);
  const assignmentsQuery = useAllBranchAssignments(
    staffService,
    canViewEmployees,
  );
  const userRolesQuery = useAllUserRoles(staffService, canViewEmployees);
  const rolesQuery = useRoles(staffService, canViewEmployees);
  const branchesQuery = useBranches(organizationService, canViewEmployees);
  const unlinkedUsersQuery = useUnlinkedUsers(
    staffService,
    canCreateEmployees && isCentralAdmin,
  );
  const statusMutation = useSetEmployeeStatus(staffService);

  const branchMap = useMemo(() => {
    const map = new Map<string, { code: string; name: string }>();
    for (const b of branchesQuery.data ?? []) {
      map.set(b.id, { code: b.code, name: b.name });
    }
    return map;
  }, [branchesQuery.data]);

  const roleMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of rolesQuery.data ?? []) {
      map.set(r.id, r.name);
    }
    return map;
  }, [rolesQuery.data]);

  const filteredEmployees = useMemo(() => {
    const list = employeesQuery.data ?? [];
    const term = searchTerm.trim().toLowerCase();
    return list.filter((emp) => {
      if (statusFilter === 'active' && !emp.isActive) return false;
      if (statusFilter === 'inactive' && emp.isActive) return false;
      if (!term) return true;
      return (
        emp.fullName.toLowerCase().includes(term) ||
        emp.employeeCode.toLowerCase().includes(term) ||
        emp.email.toLowerCase().includes(term)
      );
    });
  }, [employeesQuery.data, searchTerm, statusFilter]);

  if (!canViewEmployees) {
    return (
      <Alert variant="destructive">
        <ShieldAlert className="size-4" aria-hidden="true" />
        <AlertTitle>Staff Directory Access Restricted</AlertTitle>
        <AlertDescription>
          You need the <code>employees.view</code> permission within an
          authorized branch or global oversight role to inspect the staff
          directory.
        </AlertDescription>
      </Alert>
    );
  }

  const isLoading = employeesQuery.isLoading || rolesQuery.isLoading;
  const loadError = employeesQuery.error ?? rolesQuery.error;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Staff &amp; Employees
          </h1>
          <p className="text-sm text-muted-foreground">
            Manage employee profiles, branch assignments, role bindings, and
            account status.
          </p>
        </div>

        {canCreateEmployees ? (
          <Button
            size="sm"
            variant={showCreateForm ? 'outline' : 'default'}
            onClick={() => setShowCreateForm((prev) => !prev)}
          >
            <Plus className="size-4" aria-hidden="true" />
            <span>{showCreateForm ? 'Cancel' : 'Create Employee'}</span>
          </Button>
        ) : null}
      </div>

      {showCreateForm && canCreateEmployees ? (
        <CreateEmployeeForm
          staffService={staffService}
          branches={branchesQuery.data ?? []}
          roles={rolesQuery.data ?? []}
          unlinkedUsers={unlinkedUsersQuery.data ?? []}
          isCentralAdmin={isCentralAdmin}
          onSuccess={() => setShowCreateForm(false)}
        />
      ) : null}

      {actionError ? (
        <Alert variant="destructive">
          <ShieldAlert className="size-4" aria-hidden="true" />
          <AlertTitle>Employee Action Rejected</AlertTitle>
          <AlertDescription>{actionError}</AlertDescription>
        </Alert>
      ) : null}

      {isLoading ? <LoadingState label="Loading staff directory..." /> : null}

      {loadError ? (
        <ErrorState
          message={normalizeServiceError(loadError).message}
          onRetry={() => {
            void employeesQuery.refetch();
            void rolesQuery.refetch();
          }}
        />
      ) : null}

      {!isLoading && !loadError ? (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <Users className="size-4 text-primary" aria-hidden="true" />
              <div>
                <CardTitle>
                  Employee Directory ({filteredEmployees.length})
                </CardTitle>
                <CardDescription>
                  Filtered automatically by your PostgreSQL branch/global scope
                </CardDescription>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute top-2 left-2.5 size-4 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  aria-label="Search employees"
                  placeholder="Search name, code, email..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="h-8 w-56 pl-8 text-xs"
                />
              </div>

              <div className="flex gap-1" role="group" aria-label="Employee status filter">
                {(['all', 'active', 'inactive'] as const).map((filter) => (
                  <Button
                    key={filter}
                    size="xs"
                    variant={statusFilter === filter ? 'default' : 'outline'}
                    onClick={() => setStatusFilter(filter)}
                  >
                    {filter === 'all'
                      ? 'All'
                      : filter === 'active'
                        ? 'Active'
                        : 'Inactive'}
                  </Button>
                ))}
              </div>
            </div>
          </CardHeader>

          <CardContent>
            {filteredEmployees.length === 0 ? (
              <EmptyState
                title="No Employees Match"
                description="No employee records match your search or current branch authorization scope."
              />
            ) : (
              <div className="space-y-3">
                {filteredEmployees.map((emp) => {
                  const empBranches = (assignmentsQuery.data ?? []).filter(
                    (a) => a.employeeId === emp.id && a.isActive,
                  );
                  const empRoles = (userRolesQuery.data ?? []).filter(
                    (ur) => ur.employeeId === emp.id && ur.isActive,
                  );

                  return (
                    <div
                      key={emp.id}
                      className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-muted/15 p-4 sm:flex-row sm:items-center"
                    >
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="secondary" className="font-mono">
                            {emp.employeeCode}
                          </Badge>
                          <h3 className="text-sm font-semibold text-foreground">
                            {emp.fullName}
                          </h3>
                          <Badge variant={emp.isActive ? 'default' : 'outline'}>
                            {emp.isActive ? 'Active' : 'Inactive'}
                          </Badge>
                          {emp.jobTitle ? (
                            <span className="text-xs text-muted-foreground">
                              · {emp.jobTitle}
                            </span>
                          ) : null}
                        </div>

                        <p className="text-xs text-muted-foreground">
                          {emp.email}
                          {emp.phone ? ` · ${emp.phone}` : ''}
                        </p>

                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {empBranches.map((assignment) => {
                            const branchInfo = branchMap.get(
                              assignment.branchId,
                            );
                            return (
                              <Badge
                                key={assignment.id}
                                variant="outline"
                                className="text-xs"
                              >
                                {branchInfo?.code ?? 'Branch'}
                                {assignment.isPrimary ? ' (Primary)' : ''}
                              </Badge>
                            );
                          })}
                          {empRoles.map((ur) => {
                            const roleName = roleMap.get(ur.roleId) ?? 'Role';
                            const branchInfo = ur.branchId
                              ? branchMap.get(ur.branchId)
                              : null;
                            return (
                              <Badge
                                key={ur.id}
                                variant="secondary"
                                className="text-xs"
                              >
                                {roleName}
                                {branchInfo ? ` @ ${branchInfo.code}` : ' (Global)'}
                              </Badge>
                            );
                          })}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {canDeactivateEmployees ? (
                          <Button
                            size="xs"
                            variant="outline"
                            disabled={statusMutation.isPending}
                            onClick={async () => {
                              setActionError(null);
                              try {
                                await statusMutation.mutateAsync({
                                  employeeId: emp.id,
                                  isActive: !emp.isActive,
                                  reason: emp.isActive
                                    ? 'Deactivated from employee directory'
                                    : 'Reactivated from employee directory',
                                });
                              } catch (err) {
                                setActionError(
                                  normalizeServiceError(err).message,
                                );
                              }
                            }}
                          >
                            {emp.isActive ? 'Deactivate' : 'Activate'}
                          </Button>
                        ) : null}

                        <Button asChild size="sm">
                          <Link to={`/staff/employees/${emp.id}`}>
                            <span>Manage</span>
                            <ChevronRight
                              className="size-4"
                              aria-hidden="true"
                            />
                          </Link>
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
