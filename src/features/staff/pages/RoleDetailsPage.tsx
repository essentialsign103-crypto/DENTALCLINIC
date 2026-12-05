import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  ShieldAlert,
} from 'lucide-react';
import { useMemo, useState } from 'react';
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
import { useAuth } from '@/features/authentication/context/authContext';
import { normalizeServiceError } from '@/services/api/client';
import {
  supabaseStaffService,
  type StaffService,
} from '@/services/staff/staffService';
import type { Permission } from '@/types/staff';
import {
  usePermissions,
  useRolePermissions,
  useRoles,
  useSetRolePermissions,
} from '../hooks/useStaffQueries';

interface RoleDetailsPageProps {
  staffService?: StaffService;
}

export function RoleDetailsPage({
  staffService = supabaseStaffService,
}: RoleDetailsPageProps) {
  const { roleId = '' } = useParams<{ roleId: string }>();
  const { hasPermission, isCentralAdmin } = useAuth();
  const canView =
    hasPermission('permissions.view') ||
    hasPermission('roles_permissions.manage');
  const canManage =
    isCentralAdmin && hasPermission('roles_permissions.manage');

  const rolesQuery = useRoles(staffService, canView);
  const permissionsQuery = usePermissions(staffService, canView);
  const rolePermsQuery = useRolePermissions(staffService, roleId, canView);
  const setPermsMutation = useSetRolePermissions(staffService, roleId);

  const [draftSelectedIds, setDraftSelectedIds] = useState<string[] | null>(
    null,
  );
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const role = useMemo(
    () => (rolesQuery.data ?? []).find((r) => r.id === roleId) ?? null,
    [roleId, rolesQuery.data],
  );

  const selectedIds = useMemo(
    () =>
      draftSelectedIds ??
      (rolePermsQuery.data ?? []).map((rp) => rp.permissionId),
    [draftSelectedIds, rolePermsQuery.data],
  );

  const permissionsByModule = useMemo(() => {
    const groups = new Map<string, Permission[]>();
    for (const perm of permissionsQuery.data ?? []) {
      const existing = groups.get(perm.module);
      if (existing) {
        existing.push(perm);
      } else {
        groups.set(perm.module, [perm]);
      }
    }
    return Array.from(groups.entries());
  }, [permissionsQuery.data]);

  if (!canView) {
    return (
      <Alert variant="destructive">
        <ShieldAlert className="size-4" aria-hidden="true" />
        <AlertTitle>Access Restricted</AlertTitle>
        <AlertDescription>
          You need <code>permissions.view</code> to inspect role permissions.
        </AlertDescription>
      </Alert>
    );
  }

  const isLoading =
    rolesQuery.isLoading ||
    permissionsQuery.isLoading ||
    rolePermsQuery.isLoading;
  const loadError =
    rolesQuery.error ?? permissionsQuery.error ?? rolePermsQuery.error;

  const togglePermission = (permId: string) => {
    setDraftSelectedIds(
      selectedIds.includes(permId)
        ? selectedIds.filter((id) => id !== permId)
        : [...selectedIds, permId],
    );
  };

  return (
    <div className="space-y-6">
      <Button asChild variant="outline" size="sm">
        <Link to="/staff/roles">
          <ArrowLeft className="size-4" aria-hidden="true" />
          <span>Back to Roles</span>
        </Link>
      </Button>

      {isLoading ? <LoadingState label="Loading role permissions..." /> : null}

      {loadError ? (
        <ErrorState
          message={normalizeServiceError(loadError).message}
          onRetry={() => {
            void rolesQuery.refetch();
            void permissionsQuery.refetch();
            void rolePermsQuery.refetch();
          }}
        />
      ) : null}

      {!isLoading && !loadError && !role ? (
        <EmptyState
          title="Role Not Found"
          description="The requested role does not exist or is not visible."
        />
      ) : null}

      {saveError ? (
        <Alert variant="destructive">
          <AlertCircle className="size-4" aria-hidden="true" />
          <AlertTitle>Permission Update Rejected</AlertTitle>
          <AlertDescription>{saveError}</AlertDescription>
        </Alert>
      ) : null}

      {saveMessage ? (
        <Alert>
          <CheckCircle2 className="size-4 text-emerald-700" aria-hidden="true" />
          <AlertTitle>Permissions Updated</AlertTitle>
          <AlertDescription>{saveMessage}</AlertDescription>
        </Alert>
      ) : null}

      {!isLoading && !loadError && role ? (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary" className="font-mono">
                  {role.code}
                </Badge>
                <CardTitle>{role.name}</CardTitle>
                <Badge variant="outline">{role.roleScope}</Badge>
              </div>
              <CardDescription>
                {role.description || 'Configurable role permission matrix'}
              </CardDescription>
            </div>

            {canManage ? (
              <Button
                size="sm"
                disabled={setPermsMutation.isPending}
                onClick={async () => {
                  setSaveError(null);
                  setSaveMessage(null);
                  try {
                    await setPermsMutation.mutateAsync({
                      roleId: role.id,
                      permissionIds: selectedIds,
                    });
                    setDraftSelectedIds(null);
                    setSaveMessage(
                      'Role permissions saved and recorded in audit history.',
                    );
                  } catch (err) {
                    setSaveError(normalizeServiceError(err).message);
                  }
                }}
              >
                {setPermsMutation.isPending ? (
                  <>
                    <Loader2
                      className="size-3.5 animate-spin"
                      aria-hidden="true"
                    />
                    <span>Saving...</span>
                  </>
                ) : (
                  'Save Permissions'
                )}
              </Button>
            ) : null}
          </CardHeader>

          <CardContent className="space-y-4">
            {permissionsByModule.map(([moduleName, perms]) => (
              <div
                key={moduleName}
                className="space-y-2 rounded-xl border border-border bg-muted/15 p-3"
              >
                <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  {moduleName}
                </h3>

                <div className="grid gap-2 md:grid-cols-2">
                  {perms.map((perm) => {
                    const checked = selectedIds.includes(perm.id);
                    return (
                      <label
                        key={perm.id}
                        className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border bg-background/70 p-2.5 text-sm"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={!canManage}
                          onChange={() => togglePermission(perm.id)}
                          className="mt-0.5"
                        />
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium text-foreground">
                              {perm.name}
                            </span>
                            <code className="rounded bg-muted px-1 text-xs text-muted-foreground">
                              {perm.code}
                            </code>
                          </div>
                          {perm.description ? (
                            <p className="text-xs text-muted-foreground">
                              {perm.description}
                            </p>
                          ) : null}
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
