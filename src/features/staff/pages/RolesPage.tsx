import { zodResolver } from '@hookform/resolvers/zod';
import {
  AlertCircle,
  ChevronRight,
  KeyRound,
  Loader2,
  Plus,
  ShieldAlert,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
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
import { normalizeServiceError } from '@/services/api/client';
import {
  supabaseStaffService,
  type StaffService,
} from '@/services/staff/staffService';
import {
  useCreateRole,
  useRolePermissions,
  useRoles,
} from '../hooks/useStaffQueries';
import {
  createRoleSchema,
  type CreateRoleFormInput,
  type CreateRoleFormValues,
} from '../schemas/staff.schemas';

interface RolesPageProps {
  staffService?: StaffService;
}

export function RolesPage({
  staffService = supabaseStaffService,
}: RolesPageProps) {
  const { hasPermission, isCentralAdmin } = useAuth();
  const canViewRoles =
    hasPermission('permissions.view') ||
    hasPermission('roles_permissions.manage');
  const canManageRoles =
    isCentralAdmin && hasPermission('roles_permissions.manage');

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const rolesQuery = useRoles(staffService, canViewRoles);
  const rolePermissionsQuery = useRolePermissions(
    staffService,
    undefined,
    canViewRoles,
  );
  const createRoleMutation = useCreateRole(staffService);

  const roleForm = useForm<
    CreateRoleFormInput,
    unknown,
    CreateRoleFormValues
  >({
    resolver: zodResolver(createRoleSchema),
    defaultValues: {
      code: '',
      name: '',
      roleScope: 'branch',
      description: '',
    },
  });

  const permCountMap = useMemo(() => {
    const counts = new Map<string, number>();
    for (const rp of rolePermissionsQuery.data ?? []) {
      counts.set(rp.roleId, (counts.get(rp.roleId) ?? 0) + 1);
    }
    return counts;
  }, [rolePermissionsQuery.data]);

  if (!canViewRoles) {
    return (
      <Alert variant="destructive">
        <ShieldAlert className="size-4" aria-hidden="true" />
        <AlertTitle>Role &amp; Permission Access Restricted</AlertTitle>
        <AlertDescription>
          You need <code>permissions.view</code> or{' '}
          <code>roles_permissions.manage</code> to inspect role definitions.
        </AlertDescription>
      </Alert>
    );
  }

  const isLoading = rolesQuery.isLoading || rolePermissionsQuery.isLoading;
  const loadError = rolesQuery.error ?? rolePermissionsQuery.error;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Roles &amp; Permissions
          </h1>
          <p className="text-sm text-muted-foreground">
            Configurable clinic roles and least-privilege granular permissions.
          </p>
        </div>

        {canManageRoles ? (
          <Button
            size="sm"
            variant={showCreateForm ? 'outline' : 'default'}
            onClick={() => setShowCreateForm((prev) => !prev)}
          >
            <Plus className="size-4" aria-hidden="true" />
            <span>{showCreateForm ? 'Cancel' : 'Create Role'}</span>
          </Button>
        ) : null}
      </div>

      {showCreateForm && canManageRoles ? (
        <form
          onSubmit={roleForm.handleSubmit(async (values) => {
            setSubmitError(null);
            try {
              await createRoleMutation.mutateAsync({
                code: values.code,
                name: values.name,
                roleScope: values.roleScope,
                description: values.description || undefined,
              });
              roleForm.reset();
              setShowCreateForm(false);
            } catch (err) {
              setSubmitError(normalizeServiceError(err).message);
            }
          })}
          noValidate
          className="space-y-4 rounded-xl border border-border bg-muted/20 p-4"
        >
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-foreground">
              Add Configurable Role
            </h3>
            <p className="text-xs text-muted-foreground">
              Custom roles can be created and configured with granular
              permissions without code changes.
            </p>
          </div>

          {submitError ? (
            <Alert variant="destructive">
              <AlertCircle className="size-4" aria-hidden="true" />
              <AlertTitle>Unable to Create Role</AlertTitle>
              <AlertDescription>{submitError}</AlertDescription>
            </Alert>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="role-code">Role Code</Label>
              <Input
                id="role-code"
                placeholder="e.g. ORTHO_LEAD"
                {...roleForm.register('code')}
              />
              <FormFieldError message={roleForm.formState.errors.code?.message} />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="role-name">Role Name</Label>
              <Input
                id="role-name"
                placeholder="Role display name"
                {...roleForm.register('name')}
              />
              <FormFieldError message={roleForm.formState.errors.name?.message} />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="role-scope">Scope</Label>
              <select
                id="role-scope"
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                {...roleForm.register('roleScope')}
              >
                <option value="branch">Branch-Scoped</option>
                <option value="global">Global (Organization-Wide)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="role-description">Description</Label>
              <Input
                id="role-description"
                placeholder="Responsibilities summary"
                {...roleForm.register('description')}
              />
            </div>
          </div>

          <Button
            type="submit"
            size="sm"
            disabled={roleForm.formState.isSubmitting}
          >
            {roleForm.formState.isSubmitting ? (
              <>
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                <span>Creating Role...</span>
              </>
            ) : (
              'Create Role'
            )}
          </Button>
        </form>
      ) : null}

      {isLoading ? <LoadingState label="Loading roles and permissions..." /> : null}

      {loadError ? (
        <ErrorState
          message={normalizeServiceError(loadError).message}
          onRetry={() => {
            void rolesQuery.refetch();
            void rolePermissionsQuery.refetch();
          }}
        />
      ) : null}

      {!isLoading && !loadError ? (
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <KeyRound className="size-4 text-primary" aria-hidden="true" />
              <div>
                <CardTitle>
                  Role Directory ({rolesQuery.data?.length ?? 0})
                </CardTitle>
                <CardDescription>
                  Select a role to view or configure its granular permission
                  assignments
                </CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent>
            {(rolesQuery.data ?? []).length === 0 ? (
              <EmptyState
                title="No Roles Defined"
                description="Run database migrations/seeds to initialize clinic roles."
              />
            ) : (
              <div className="space-y-2.5">
                {(rolesQuery.data ?? []).map((role) => (
                  <div
                    key={role.id}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-muted/15 p-4 sm:flex-row sm:items-center"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="secondary" className="font-mono">
                          {role.code}
                        </Badge>
                        <h3 className="text-sm font-semibold text-foreground">
                          {role.name}
                        </h3>
                        <Badge variant="outline">{role.roleScope}</Badge>
                        {role.isSystem ? (
                          <Badge variant="default">System</Badge>
                        ) : null}
                        <Badge variant="secondary">
                          {permCountMap.get(role.id) ?? 0} permissions
                        </Badge>
                      </div>
                      {role.description ? (
                        <p className="text-xs text-muted-foreground">
                          {role.description}
                        </p>
                      ) : null}
                    </div>

                    <Button asChild size="sm">
                      <Link to={`/staff/roles/${role.id}`}>
                        <span>Permissions</span>
                        <ChevronRight className="size-4" aria-hidden="true" />
                      </Link>
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
