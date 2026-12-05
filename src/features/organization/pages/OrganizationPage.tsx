import {
  Building2,
  ChevronRight,
  MapPin,
  Pencil,
  Plus,
  ShieldAlert,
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
import { Label } from '@/components/ui/label';
import { useAuth } from '@/features/authentication/context/authContext';
import { normalizeServiceError } from '@/services/api/client';
import {
  supabaseOrganizationService,
  type OrganizationService,
} from '@/services/organization/organizationService';
import { AddBranchForm } from '../components/AddBranchForm';
import {
  useBranches,
  useOrganizations,
  useUpdateBranch,
  useUpdateOrganization,
} from '../hooks/useOrganizationQueries';

interface OrganizationPageProps {
  service?: OrganizationService;
}

type BranchStatusFilter = 'all' | 'active' | 'inactive';

export function OrganizationPage({
  service = supabaseOrganizationService,
}: OrganizationPageProps) {
  const { hasPermission } = useAuth();
  const canViewOrganization = hasPermission('organization.view');
  const canViewBranches = hasPermission('branches.view');
  const canManageBranches = hasPermission('branches.manage');
  const canManageOrganization = hasPermission('organization.manage');
  const hasAnyOrgAccess = canViewOrganization || canViewBranches;

  const [statusFilter, setStatusFilter] = useState<BranchStatusFilter>('all');
  const [showAddBranch, setShowAddBranch] = useState(false);
  const [showEditOrg, setShowEditOrg] = useState(false);
  const [orgName, setOrgName] = useState('');
  const [orgLegalName, setOrgLegalName] = useState('');
  const [orgPhone, setOrgPhone] = useState('');
  const [orgEmail, setOrgEmail] = useState('');
  const [orgAddress, setOrgAddress] = useState('');
  const [orgTimezone, setOrgTimezone] = useState('Africa/Addis_Ababa');
  const [mutationError, setMutationError] = useState<string | null>(null);

  const orgQuery = useOrganizations(service, canViewOrganization);
  const branchesQuery = useBranches(service, canViewBranches);
  const updateBranchMutation = useUpdateBranch(service);
  const updateOrgMutation = useUpdateOrganization(service);

  const organization = orgQuery.data?.[0] ?? null;

  const openEditOrganization = () => {
    if (!organization) return;
    setOrgName(organization.name);
    setOrgLegalName(organization.legalName ?? '');
    setOrgPhone(organization.phone ?? '');
    setOrgEmail(organization.email ?? '');
    setOrgAddress(organization.addressLine ?? '');
    setOrgTimezone(organization.timezone || 'Africa/Addis_Ababa');
    setMutationError(null);
    setShowEditOrg((prev) => !prev);
  };

  const handleSaveOrganization = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!organization) return;
    setMutationError(null);
    try {
      await updateOrgMutation.mutateAsync({
        organizationId: organization.id,
        name: orgName.trim(),
        legalName: orgLegalName.trim() || null,
        phone: orgPhone.trim() || null,
        email: orgEmail.trim() || null,
        addressLine: orgAddress.trim() || null,
        timezone: orgTimezone.trim(),
      });
      setShowEditOrg(false);
    } catch (err) {
      setMutationError(normalizeServiceError(err).message);
    }
  };

  const filteredBranches = useMemo(() => {
    const all = branchesQuery.data ?? [];
    if (statusFilter === 'active') return all.filter((b) => b.isActive);
    if (statusFilter === 'inactive') return all.filter((b) => !b.isActive);
    return all;
  }, [branchesQuery.data, statusFilter]);

  if (!hasAnyOrgAccess) {
    return (
      <div className="space-y-6">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Organization &amp; Branches
          </h1>
          <p className="text-sm text-muted-foreground">
            Multi-branch hierarchy and department/room directory
          </p>
        </div>

        <Alert>
          <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
          <AlertTitle>No Branch or Organization Access Assigned</AlertTitle>
          <AlertDescription>
            PostgreSQL Row Level Security denies access until an authorized
            administrator assigns you to a branch and grants{' '}
            <code>branches.view</code> or <code>organization.view</code>.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  const handleToggleBranchActive = async (
    branchId: string,
    currentActive: boolean,
  ) => {
    setMutationError(null);
    try {
      await updateBranchMutation.mutateAsync({
        branchId,
        isActive: !currentActive,
      });
    } catch (error) {
      setMutationError(normalizeServiceError(error).message);
    }
  };

  const isLoading = orgQuery.isLoading || branchesQuery.isLoading;
  const loadError = orgQuery.error ?? branchesQuery.error;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Organization &amp; Branches
          </h1>
          <p className="text-sm text-muted-foreground">
            Manage central organization topology, branches, departments, and
            rooms.
          </p>
        </div>

        {organization && canManageBranches ? (
          <Button
            size="sm"
            variant={showAddBranch ? 'outline' : 'default'}
            onClick={() => setShowAddBranch((prev) => !prev)}
          >
            <Plus className="size-4" aria-hidden="true" />
            <span>{showAddBranch ? 'Cancel' : 'Add Branch'}</span>
          </Button>
        ) : null}
      </div>

      {isLoading ? <LoadingState label="Loading organization and branches..." /> : null}

      {loadError ? (
        <ErrorState
          message={normalizeServiceError(loadError).message}
          onRetry={() => {
            void orgQuery.refetch();
            void branchesQuery.refetch();
          }}
        />
      ) : null}

      {mutationError ? (
        <Alert variant="destructive">
          <ShieldAlert className="size-4" aria-hidden="true" />
          <AlertTitle>Branch Update Failed</AlertTitle>
          <AlertDescription>{mutationError}</AlertDescription>
        </Alert>
      ) : null}

      {!isLoading && !loadError && (organization || (branchesQuery.data?.length ?? 0) > 0) ? (
        <>
          {organization ? (
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <Building2 className="size-5" aria-hidden="true" />
                    </div>
                    <div>
                      <CardTitle>{organization.name}</CardTitle>
                      <CardDescription>
                        Organization Code: {organization.code} · Timezone:{' '}
                        {organization.timezone}
                      </CardDescription>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!organization.addressLine &&
                    !organization.phone &&
                    !organization.email ? (
                      <Badge variant="outline">
                        Contact Details Unconfigured
                      </Badge>
                    ) : null}
                    <Badge variant={organization.isActive ? 'default' : 'outline'}>
                      {organization.isActive ? 'Active Organization' : 'Inactive'}
                    </Badge>
                    {canManageOrganization ? (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={openEditOrganization}
                      >
                        <Pencil className="mr-1 size-3" aria-hidden="true" />
                        {showEditOrg ? 'Cancel' : 'Edit Details'}
                      </Button>
                    ) : null}
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-lg border border-border bg-muted/20 p-3">
                    <p className="text-xs text-muted-foreground">Visible Branches</p>
                    <p className="mt-1 text-xl font-semibold text-foreground">
                      {branchesQuery.data?.length ?? 0}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-muted/20 p-3">
                    <p className="text-xs text-muted-foreground">Active Branches</p>
                    <p className="mt-1 text-xl font-semibold text-foreground">
                      {(branchesQuery.data ?? []).filter((b) => b.isActive).length}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-muted/20 p-3">
                    <p className="text-xs text-muted-foreground">
                      Central Contact &amp; Address
                    </p>
                    <p className="mt-1 text-xs font-medium text-foreground">
                      {organization.addressLine ||
                        organization.phone ||
                        organization.email ||
                        'Unconfigured — click Edit Details'}
                    </p>
                  </div>
                </div>

                {showEditOrg && canManageOrganization ? (
                  <form
                    onSubmit={(e) => void handleSaveOrganization(e)}
                    className="grid gap-3 rounded-lg border border-border bg-muted/15 p-4 sm:grid-cols-2"
                  >
                    <div className="space-y-1">
                      <Label htmlFor="org-edit-name">Organization Name *</Label>
                      <Input
                        id="org-edit-name"
                        required
                        value={orgName}
                        onChange={(e) => setOrgName(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="org-edit-legal">Legal Name</Label>
                      <Input
                        id="org-edit-legal"
                        value={orgLegalName}
                        onChange={(e) => setOrgLegalName(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="org-edit-phone">Central Phone</Label>
                      <Input
                        id="org-edit-phone"
                        value={orgPhone}
                        onChange={(e) => setOrgPhone(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="org-edit-email">Central Email</Label>
                      <Input
                        id="org-edit-email"
                        type="email"
                        value={orgEmail}
                        onChange={(e) => setOrgEmail(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="org-edit-address">Headquarters Address</Label>
                      <Input
                        id="org-edit-address"
                        value={orgAddress}
                        onChange={(e) => setOrgAddress(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="org-edit-tz">Default Timezone *</Label>
                      <Input
                        id="org-edit-tz"
                        required
                        value={orgTimezone}
                        onChange={(e) => setOrgTimezone(e.target.value)}
                      />
                    </div>
                    <div className="flex gap-2 sm:col-span-2">
                      <Button
                        type="submit"
                        size="sm"
                        disabled={updateOrgMutation.isPending}
                      >
                        Save Organization Details
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setShowEditOrg(false)}
                      >
                        Cancel
                      </Button>
                    </div>
                  </form>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          {showAddBranch && organization && canManageBranches ? (
            <AddBranchForm
              organizationId={organization.id}
              service={service}
              onSuccess={() => setShowAddBranch(false)}
            />
          ) : null}

          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>Clinic Branches</CardTitle>
                <CardDescription>
                  Select a branch to view details, departments, and rooms
                </CardDescription>
              </div>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Branch status filter">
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
            </CardHeader>

            <CardContent>
              {filteredBranches.length === 0 ? (
                <EmptyState
                  title="No Branches Match Filter"
                  description="Adjust the status filter or add a new branch to expand clinic operations."
                />
              ) : (
                <div className="space-y-3">
                  {filteredBranches.map((branch) => (
                    <div
                      key={branch.id}
                      className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-muted/15 p-4 sm:flex-row sm:items-center"
                    >
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="secondary" className="font-mono">
                            {branch.code}
                          </Badge>
                          <h3 className="text-base font-semibold text-foreground">
                            {branch.name}
                          </h3>
                          <Badge
                            variant={branch.isActive ? 'default' : 'outline'}
                          >
                            {branch.isActive ? 'Active' : 'Inactive'}
                          </Badge>
                          {branch.isPlaceholderContact ? (
                            <Badge variant="outline">
                              Contact Unconfigured
                            </Badge>
                          ) : null}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="size-3.5" aria-hidden="true" />
                            {[branch.city, branch.region]
                              .filter(Boolean)
                              .join(', ') || 'Location pending'}
                          </span>
                          <span>Timezone: {branch.timezone}</span>
                          {branch.addressLine ? (
                            <span>{branch.addressLine}</span>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {canManageBranches ? (
                          <Button
                            size="xs"
                            variant="outline"
                            disabled={updateBranchMutation.isPending}
                            onClick={() =>
                              void handleToggleBranchActive(
                                branch.id,
                                branch.isActive,
                              )
                            }
                          >
                            {branch.isActive ? 'Deactivate' : 'Activate'}
                          </Button>
                        ) : null}
                        <Button asChild size="sm">
                          <Link to={`/organization/branches/${branch.id}`}>
                            <span>Details &amp; Rooms</span>
                            <ChevronRight
                              className="size-4"
                              aria-hidden="true"
                            />
                          </Link>
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}

      {!isLoading && !loadError && !organization && (branchesQuery.data?.length ?? 0) === 0 ? (
        <EmptyState
          title="No Accessible Organization Records"
          description="Verify your branch assignments or run the database seed to initialize clinic branches."
        />
      ) : null}
    </div>
  );
}
