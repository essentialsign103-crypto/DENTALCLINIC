import {
  ArrowLeft,
  Building,
  DoorOpen,
  Pencil,
  Plus,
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/features/authentication/context/authContext';
import { normalizeServiceError } from '@/services/api/client';
import {
  supabaseOrganizationService,
  type OrganizationService,
} from '@/services/organization/organizationService';
import { AddDepartmentForm } from '../components/AddDepartmentForm';
import { AddRoomForm } from '../components/AddRoomForm';
import {
  useBranch,
  useBranchDepartments,
  useBranchRooms,
  useUpdateBranch,
  useUpdateDepartment,
  useUpdateRoom,
} from '../hooks/useOrganizationQueries';

interface BranchDetailsPageProps {
  service?: OrganizationService;
}

export function BranchDetailsPage({
  service = supabaseOrganizationService,
}: BranchDetailsPageProps) {
  const { branchId = '' } = useParams<{ branchId: string }>();
  const { hasPermission } = useAuth();
  const canViewBranch = hasPermission('branches.view', branchId);
  const canManageBranch = hasPermission('branches.manage', branchId);
  const canViewDepartments = hasPermission('departments.view', branchId);
  const canManageDepartments = hasPermission('departments.manage', branchId);
  const canViewRooms = hasPermission('rooms.view', branchId);
  const canManageRooms = hasPermission('rooms.manage', branchId);
  const canViewScheduling = hasPermission('scheduling.view', branchId);

  const [selectedDepartmentId, setSelectedDepartmentId] =
    useState<string>('all');
  const [showAddDepartment, setShowAddDepartment] = useState(false);
  const [showAddRoom, setShowAddRoom] = useState(false);
  const [showEditBranch, setShowEditBranch] = useState(false);
  const [editBranchName, setEditBranchName] = useState('');
  const [editBranchCity, setEditBranchCity] = useState('');
  const [editBranchRegion, setEditBranchRegion] = useState('');
  const [editBranchAddress, setEditBranchAddress] = useState('');
  const [editBranchPhone, setEditBranchPhone] = useState('');
  const [editBranchEmail, setEditBranchEmail] = useState('');
  const [editBranchTz, setEditBranchTz] = useState('Africa/Addis_Ababa');
  const [actionError, setActionError] = useState<string | null>(null);

  const branchQuery = useBranch(service, branchId, canViewBranch);
  const departmentsQuery = useBranchDepartments(
    service,
    branchId,
    canViewBranch && canViewDepartments,
  );
  const roomsQuery = useBranchRooms(
    service,
    branchId,
    canViewBranch && canViewRooms,
  );

  const updateBranchMutation = useUpdateBranch(service);
  const updateDepartmentMutation = useUpdateDepartment(service, branchId);
  const updateRoomMutation = useUpdateRoom(service, branchId);

  const departmentMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const dept of departmentsQuery.data ?? []) {
      map.set(dept.id, dept.name);
    }
    return map;
  }, [departmentsQuery.data]);

  const filteredRooms = useMemo(() => {
    const allRooms = roomsQuery.data ?? [];
    if (selectedDepartmentId === 'all') {
      return allRooms;
    }
    return allRooms.filter((r) => r.departmentId === selectedDepartmentId);
  }, [roomsQuery.data, selectedDepartmentId]);

  if (!canViewBranch) {
    return (
      <div className="space-y-4">
        <Alert>
          <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
          <AlertTitle>Branch Access Denied</AlertTitle>
          <AlertDescription>
            PostgreSQL Row Level Security restricts branch access to staff
            assigned to this branch with <code>branches.view</code> permission.
          </AlertDescription>
        </Alert>
        <Button asChild variant="outline" size="sm">
          <Link to="/organization">Back to Organization</Link>
        </Button>
      </div>
    );
  }

  const isLoading =
    branchQuery.isLoading ||
    departmentsQuery.isLoading ||
    roomsQuery.isLoading;
  const loadError =
    branchQuery.error ?? departmentsQuery.error ?? roomsQuery.error;

  const branch = branchQuery.data ?? null;
  const departments = departmentsQuery.data ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button asChild variant="outline" size="sm">
          <Link to="/organization">
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>All Branches</span>
          </Link>
        </Button>
      </div>

      {isLoading ? <LoadingState label="Loading branch configuration..." /> : null}

      {loadError ? (
        <ErrorState
          message={normalizeServiceError(loadError).message}
          onRetry={() => {
            void branchQuery.refetch();
            void departmentsQuery.refetch();
            void roomsQuery.refetch();
          }}
        />
      ) : null}

      {actionError ? (
        <Alert variant="destructive">
          <ShieldAlert className="size-4" aria-hidden="true" />
          <AlertTitle>Action Failed</AlertTitle>
          <AlertDescription>{actionError}</AlertDescription>
        </Alert>
      ) : null}

      {!isLoading && !loadError && !branch ? (
        <EmptyState
          title="Branch Not Found"
          description="The requested branch could not be found or is outside your current authorization scope."
        />
      ) : null}

      {!isLoading && !loadError && branch ? (
        <>
          <Card>
            <CardHeader>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary" className="font-mono">
                      {branch.code}
                    </Badge>
                    <CardTitle>{branch.name}</CardTitle>
                    <Badge variant={branch.isActive ? 'default' : 'outline'}>
                      {branch.isActive ? 'Active' : 'Inactive'}
                    </Badge>
                    {branch.isPlaceholderContact ? (
                      <Badge variant="outline">Contact Unconfigured</Badge>
                    ) : null}
                  </div>
                  <CardDescription>
                    {[branch.city, branch.region].filter(Boolean).join(', ') ||
                      'Region pending'}{' '}
                    · Timezone: {branch.timezone}
                  </CardDescription>
                </div>

                {canManageBranch || canViewScheduling ? (
                  <div className="flex flex-wrap gap-2">
                    {canViewScheduling ? (
                      <Button asChild size="sm" variant="outline">
                        <Link to={`/scheduling/branches/${branch.id}`}>
                          Branch Schedule
                        </Link>
                      </Button>
                    ) : null}
                    {canManageBranch ? (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setEditBranchName(branch.name);
                            setEditBranchCity(branch.city ?? '');
                            setEditBranchRegion(branch.region ?? '');
                            setEditBranchAddress(branch.addressLine ?? '');
                            setEditBranchPhone(branch.phone ?? '');
                            setEditBranchEmail(branch.email ?? '');
                            setEditBranchTz(branch.timezone || 'Africa/Addis_Ababa');
                            setActionError(null);
                            setShowEditBranch((prev) => !prev);
                          }}
                        >
                          <Pencil className="mr-1.5 size-3.5" aria-hidden="true" />
                          {showEditBranch ? 'Cancel Edit' : 'Edit Contact & Details'}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={updateBranchMutation.isPending}
                          onClick={async () => {
                            setActionError(null);
                            try {
                              await updateBranchMutation.mutateAsync({
                                branchId: branch.id,
                                isActive: !branch.isActive,
                              });
                            } catch (err) {
                              setActionError(normalizeServiceError(err).message);
                            }
                          }}
                        >
                          {branch.isActive ? 'Deactivate Branch' : 'Activate Branch'}
                        </Button>
                      </>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </CardHeader>

            <CardContent className="space-y-4 text-sm">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-lg border border-border bg-muted/20 p-3">
                  <p className="text-xs text-muted-foreground">Address</p>
                  <p className="mt-1 text-xs font-medium text-foreground">
                    {branch.addressLine || 'Unconfigured — enter address'}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-muted/20 p-3">
                  <p className="text-xs text-muted-foreground">Contact Phone &amp; Email</p>
                  <p className="mt-1 text-xs font-medium text-foreground">
                    {[branch.phone, branch.email].filter(Boolean).join(' · ') ||
                      'Unconfigured'}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-muted/20 p-3">
                  <p className="text-xs text-muted-foreground">
                    Configured Units
                  </p>
                  <p className="mt-1 text-xs font-medium text-foreground">
                    {departments.length} departments ·{' '}
                    {roomsQuery.data?.length ?? 0} rooms
                  </p>
                </div>
              </div>

              {showEditBranch && canManageBranch ? (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setActionError(null);
                    try {
                      await updateBranchMutation.mutateAsync({
                        branchId: branch.id,
                        name: editBranchName.trim(),
                        city: editBranchCity.trim() || null,
                        region: editBranchRegion.trim() || null,
                        addressLine: editBranchAddress.trim() || null,
                        phone: editBranchPhone.trim() || null,
                        email: editBranchEmail.trim() || null,
                        timezone: editBranchTz.trim(),
                      });
                      setShowEditBranch(false);
                    } catch (err) {
                      setActionError(normalizeServiceError(err).message);
                    }
                  }}
                  className="grid gap-3 rounded-lg border border-border bg-muted/15 p-4 sm:grid-cols-2"
                >
                  <div className="space-y-1">
                    <Label htmlFor="branch-edit-name">Branch Name *</Label>
                    <Input
                      id="branch-edit-name"
                      required
                      value={editBranchName}
                      onChange={(e) => setEditBranchName(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="branch-edit-tz">IANA Timezone *</Label>
                    <Input
                      id="branch-edit-tz"
                      required
                      value={editBranchTz}
                      onChange={(e) => setEditBranchTz(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="branch-edit-city">City</Label>
                    <Input
                      id="branch-edit-city"
                      value={editBranchCity}
                      onChange={(e) => setEditBranchCity(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="branch-edit-region">Region</Label>
                    <Input
                      id="branch-edit-region"
                      value={editBranchRegion}
                      onChange={(e) => setEditBranchRegion(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <Label htmlFor="branch-edit-address">Street Address</Label>
                    <Input
                      id="branch-edit-address"
                      value={editBranchAddress}
                      onChange={(e) => setEditBranchAddress(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="branch-edit-phone">Phone</Label>
                    <Input
                      id="branch-edit-phone"
                      value={editBranchPhone}
                      onChange={(e) => setEditBranchPhone(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="branch-edit-email">Email</Label>
                    <Input
                      id="branch-edit-email"
                      type="email"
                      value={editBranchEmail}
                      onChange={(e) => setEditBranchEmail(e.target.value)}
                    />
                  </div>
                  <div className="flex gap-2 sm:col-span-2">
                    <Button
                      type="submit"
                      size="sm"
                      disabled={updateBranchMutation.isPending}
                    >
                      Save Branch Details
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setShowEditBranch(false)}
                    >
                      Cancel
                    </Button>
                  </div>
                </form>
              ) : null}
            </CardContent>
          </Card>

          {/* Departments Section */}
          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <Building className="size-4 text-primary" aria-hidden="true" />
                <div>
                  <CardTitle>Departments ({departments.length})</CardTitle>
                  <CardDescription>
                    Branch-scoped operational and clinical departments
                  </CardDescription>
                </div>
              </div>
              {canManageDepartments ? (
                <Button
                  size="sm"
                  variant={showAddDepartment ? 'outline' : 'default'}
                  onClick={() => setShowAddDepartment((prev) => !prev)}
                >
                  <Plus className="size-4" aria-hidden="true" />
                  <span>
                    {showAddDepartment ? 'Cancel' : 'Add Department'}
                  </span>
                </Button>
              ) : null}
            </CardHeader>

            <CardContent className="space-y-4">
              {showAddDepartment && canManageDepartments ? (
                <AddDepartmentForm
                  branchId={branch.id}
                  service={service}
                  onSuccess={() => setShowAddDepartment(false)}
                />
              ) : null}

              {departments.length === 0 ? (
                <EmptyState
                  title="No Departments Configured"
                  description="Add the first department for this branch."
                />
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {departments.map((dept) => (
                    <div
                      key={dept.id}
                      className="flex flex-col justify-between gap-2 rounded-lg border border-border bg-muted/15 p-3"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="secondary" className="font-mono">
                            {dept.code}
                          </Badge>
                          <p className="text-sm font-semibold text-foreground">
                            {dept.name}
                          </p>
                          <Badge
                            variant={dept.isActive ? 'default' : 'outline'}
                          >
                            {dept.isActive ? 'Active' : 'Inactive'}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Type: {dept.departmentType}
                          {dept.description ? ` — ${dept.description}` : ''}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() => setSelectedDepartmentId(dept.id)}
                        >
                          Filter Rooms
                        </Button>
                        {canViewScheduling ? (
                          <Button asChild size="xs" variant="outline">
                            <Link
                              to={`/scheduling/departments/${dept.id}?branchId=${branch.id}`}
                            >
                              Schedule
                            </Link>
                          </Button>
                        ) : null}
                        {canManageDepartments ? (
                          <Button
                            size="xs"
                            variant="outline"
                            disabled={updateDepartmentMutation.isPending}
                            onClick={async () => {
                              setActionError(null);
                              try {
                                await updateDepartmentMutation.mutateAsync({
                                  departmentId: dept.id,
                                  isActive: !dept.isActive,
                                });
                              } catch (err) {
                                setActionError(
                                  normalizeServiceError(err).message,
                                );
                              }
                            }}
                          >
                            {dept.isActive ? 'Deactivate' : 'Activate'}
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Rooms Section */}
          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <DoorOpen className="size-4 text-primary" aria-hidden="true" />
                <div>
                  <CardTitle>Rooms ({filteredRooms.length})</CardTitle>
                  <CardDescription>
                    Configurable rooms linked strictly to departments in{' '}
                    {branch.name}
                  </CardDescription>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filter rooms by department"
                  value={selectedDepartmentId}
                  onChange={(event) =>
                    setSelectedDepartmentId(event.target.value)
                  }
                  className="h-8 rounded-md border border-input bg-background px-2.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="all">All Departments</option>
                  {departments.map((dept) => (
                    <option key={dept.id} value={dept.id}>
                      {dept.name}
                    </option>
                  ))}
                </select>

                {canManageRooms ? (
                  <Button
                    size="sm"
                    variant={showAddRoom ? 'outline' : 'default'}
                    disabled={departments.length === 0}
                    onClick={() => setShowAddRoom((prev) => !prev)}
                  >
                    <Plus className="size-4" aria-hidden="true" />
                    <span>{showAddRoom ? 'Cancel' : 'Add Room'}</span>
                  </Button>
                ) : null}
              </div>
            </CardHeader>

            <CardContent className="space-y-4">
              {showAddRoom && canManageRooms && departments.length > 0 ? (
                <AddRoomForm
                  branchId={branch.id}
                  departments={departments}
                  service={service}
                  onSuccess={() => setShowAddRoom(false)}
                />
              ) : null}

              {filteredRooms.length === 0 ? (
                <EmptyState
                  title="No Rooms Found"
                  description="No rooms match the selected department filter yet."
                />
              ) : (
                <div className="space-y-2.5">
                  {filteredRooms.map((room) => (
                    <div
                      key={room.id}
                      className="flex flex-col justify-between gap-2 rounded-lg border border-border bg-muted/15 p-3 sm:flex-row sm:items-center"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="secondary" className="font-mono">
                            {room.roomCode}
                          </Badge>
                          <p className="text-sm font-medium text-foreground">
                            {room.name}
                          </p>
                          <Badge variant="outline">
                            {departmentMap.get(room.departmentId) ??
                              'Department'}
                          </Badge>
                          <Badge
                            variant={room.isActive ? 'default' : 'outline'}
                          >
                            {room.isActive ? 'Active' : 'Inactive'}
                          </Badge>
                          <Badge
                            variant={
                              room.isAvailable ? 'secondary' : 'destructive'
                            }
                          >
                            {room.isAvailable ? 'Available' : 'Unavailable'}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Type: {room.roomType}
                          {room.floorLabel ? ` · ${room.floorLabel}` : ''}
                        </p>
                      </div>

                      {canManageRooms || canViewScheduling ? (
                        <div className="flex flex-wrap items-center gap-2">
                          {canViewScheduling ? (
                            <Button asChild size="xs" variant="outline">
                              <Link
                                to={`/scheduling/rooms/${room.id}?branchId=${branch.id}`}
                              >
                                Schedule
                              </Link>
                            </Button>
                          ) : null}
                          {canManageRooms ? (
                            <>
                              <Button
                                size="xs"
                                variant="outline"
                                disabled={updateRoomMutation.isPending}
                                onClick={async () => {
                                  setActionError(null);
                                  try {
                                    await updateRoomMutation.mutateAsync({
                                      roomId: room.id,
                                      isAvailable: !room.isAvailable,
                                    });
                                  } catch (err) {
                                    setActionError(
                                      normalizeServiceError(err).message,
                                    );
                                  }
                                }}
                              >
                                {room.isAvailable
                                  ? 'Mark Unavailable'
                                  : 'Mark Available'}
                              </Button>
                              <Button
                                size="xs"
                                variant="outline"
                                disabled={updateRoomMutation.isPending}
                                onClick={async () => {
                                  setActionError(null);
                                  try {
                                    await updateRoomMutation.mutateAsync({
                                      roomId: room.id,
                                      isActive: !room.isActive,
                                    });
                                  } catch (err) {
                                    setActionError(
                                      normalizeServiceError(err).message,
                                    );
                                  }
                                }}
                              >
                                {room.isActive ? 'Deactivate' : 'Activate'}
                              </Button>
                            </>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}
