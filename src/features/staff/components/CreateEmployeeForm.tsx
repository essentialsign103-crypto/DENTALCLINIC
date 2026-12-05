import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, Loader2, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { FormFieldError } from '@/components/forms/FormFieldError';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { normalizeServiceError } from '@/services/api/client';
import type { StaffService } from '@/services/staff/staffService';
import type { Branch } from '@/types/organization';
import type { Role, UnlinkedUserProfile } from '@/types/staff';
import {
  useCreateEmployeeWithAuth,
  useLinkExistingEmployee,
} from '../hooks/useStaffQueries';
import {
  createEmployeeWithAuthSchema,
  linkExistingEmployeeSchema,
  type CreateEmployeeWithAuthFormInput,
  type CreateEmployeeWithAuthFormValues,
  type LinkExistingEmployeeFormInput,
  type LinkExistingEmployeeFormValues,
} from '../schemas/staff.schemas';

interface CreateEmployeeFormProps {
  staffService: StaffService;
  branches: Branch[];
  roles: Role[];
  unlinkedUsers: UnlinkedUserProfile[];
  isCentralAdmin: boolean;
  onSuccess?: () => void;
}

export function CreateEmployeeForm({
  staffService,
  branches,
  roles,
  unlinkedUsers,
  isCentralAdmin,
  onSuccess,
}: CreateEmployeeFormProps) {
  const [mode, setMode] = useState<'new_account' | 'link_existing'>(
    'new_account',
  );
  const [selectedBranchIds, setSelectedBranchIds] = useState<string[]>(() =>
    branches[0] ? [branches[0].id] : [],
  );
  const [primaryBranchId, setPrimaryBranchId] = useState<string>(
    branches[0]?.id ?? '',
  );
  const [selectedRoleId, setSelectedRoleId] = useState<string>('');
  const [submitError, setSubmitError] = useState<string | null>(null);

  const createNewMutation = useCreateEmployeeWithAuth(staffService);
  const linkExistingMutation = useLinkExistingEmployee(staffService);

  const availableRoles = roles.filter(
    (r) => r.isActive && (isCentralAdmin || r.roleScope === 'branch'),
  );
  const selectedRole = availableRoles.find((r) => r.id === selectedRoleId);

  const newAccountForm = useForm<
    CreateEmployeeWithAuthFormInput,
    unknown,
    CreateEmployeeWithAuthFormValues
  >({
    resolver: zodResolver(createEmployeeWithAuthSchema),
    defaultValues: {
      email: '',
      password: '',
      employeeCode: '',
      fullName: '',
      phone: '',
      jobTitle: '',
    },
  });

  const linkForm = useForm<
    LinkExistingEmployeeFormInput,
    unknown,
    LinkExistingEmployeeFormValues
  >({
    resolver: zodResolver(linkExistingEmployeeSchema),
    defaultValues: {
      userId: unlinkedUsers[0]?.id ?? '',
      employeeCode: '',
      fullName: unlinkedUsers[0]?.fullName ?? '',
      phone: '',
      jobTitle: '',
    },
  });

  const toggleBranch = (branchId: string) => {
    setSelectedBranchIds((prev) => {
      const exists = prev.includes(branchId);
      const next = exists
        ? prev.filter((id) => id !== branchId)
        : [...prev, branchId];
      if (!next.includes(primaryBranchId)) {
        setPrimaryBranchId(next[0] ?? '');
      }
      return next;
    });
  };

  const buildRoleAssignments = () => {
    if (!selectedRole) return [];
    if (selectedRole.roleScope === 'global') {
      return [{ roleId: selectedRole.id, branchId: null }];
    }
    const targetBranch = primaryBranchId || selectedBranchIds[0] || null;
    if (!targetBranch) return [];
    return [{ roleId: selectedRole.id, branchId: targetBranch }];
  };

  const handleNewAccountSubmit = async (
    values: CreateEmployeeWithAuthFormValues,
  ) => {
    setSubmitError(null);
    if (
      selectedRole &&
      selectedRole.roleScope === 'branch' &&
      selectedBranchIds.length === 0
    ) {
      setSubmitError(
        'Select at least one assigned branch before assigning a branch-scoped role.',
      );
      return;
    }
    try {
      await createNewMutation.mutateAsync({
        email: values.email,
        password: values.password,
        employeeCode: values.employeeCode,
        fullName: values.fullName,
        phone: values.phone || undefined,
        jobTitle: values.jobTitle || undefined,
        primaryBranchId: primaryBranchId || selectedBranchIds[0] || null,
        branchIds: selectedBranchIds,
        roleAssignments: buildRoleAssignments(),
      });
      newAccountForm.reset();
      onSuccess?.();
    } catch (error) {
      setSubmitError(normalizeServiceError(error).message);
    }
  };

  const handleLinkSubmit = async (values: LinkExistingEmployeeFormValues) => {
    setSubmitError(null);
    if (
      selectedRole &&
      selectedRole.roleScope === 'branch' &&
      selectedBranchIds.length === 0
    ) {
      setSubmitError(
        'Select at least one assigned branch before assigning a branch-scoped role.',
      );
      return;
    }
    try {
      const linkedUser = unlinkedUsers.find((u) => u.id === values.userId);
      await linkExistingMutation.mutateAsync({
        userId: values.userId,
        employeeCode: values.employeeCode,
        fullName: values.fullName,
        email: linkedUser?.email,
        phone: values.phone || undefined,
        jobTitle: values.jobTitle || undefined,
        primaryBranchId: primaryBranchId || selectedBranchIds[0] || null,
        branchIds: selectedBranchIds,
        roleAssignments: buildRoleAssignments(),
      });
      linkForm.reset();
      onSuccess?.();
    } catch (error) {
      setSubmitError(normalizeServiceError(error).message);
    }
  };

  const renderBranchAndRolePickers = () => (
    <div className="space-y-4 rounded-lg border border-border bg-background/60 p-3">
      <div className="space-y-2">
        <Label>Assigned Branches</Label>
        {branches.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            No active branches available.
          </p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-3">
            {branches
              .filter((b) => b.isActive)
              .map((branch) => {
                const checked = selectedBranchIds.includes(branch.id);
                return (
                  <label
                    key={branch.id}
                    className="flex cursor-pointer items-center gap-2 rounded-md border border-border px-2.5 py-2 text-xs hover:bg-muted/40"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleBranch(branch.id)}
                    />
                    <span className="font-mono font-semibold">
                      {branch.code}
                    </span>
                    <span className="truncate">{branch.name}</span>
                  </label>
                );
              })}
          </div>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="emp-primary-branch">Primary Branch</Label>
          <select
            id="emp-primary-branch"
            value={primaryBranchId}
            onChange={(e) => setPrimaryBranchId(e.target.value)}
            className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">None (Central / Unassigned)</option>
            {branches
              .filter((b) => selectedBranchIds.includes(b.id))
              .map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name} ({branch.code})
                </option>
              ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="emp-initial-role">Initial Role (Optional)</Label>
          <select
            id="emp-initial-role"
            value={selectedRoleId}
            onChange={(e) => setSelectedRoleId(e.target.value)}
            className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">Assign roles later</option>
            {availableRoles.map((role) => (
              <option key={role.id} value={role.id}>
                {role.name} ({role.roleScope})
              </option>
            ))}
          </select>
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-4 rounded-xl border border-border bg-muted/20 p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-sm font-semibold text-foreground">
            Create Employee Profile
          </h3>
          <p className="text-xs text-muted-foreground">
            Provision a new staff login via Edge Function or link an existing
            user account in PostgreSQL.
          </p>
        </div>

        <div className="flex gap-1.5" role="group" aria-label="Provisioning mode">
          <Button
            type="button"
            size="xs"
            variant={mode === 'new_account' ? 'default' : 'outline'}
            onClick={() => {
              setMode('new_account');
              setSubmitError(null);
            }}
          >
            New Staff Account
          </Button>
          <Button
            type="button"
            size="xs"
            variant={mode === 'link_existing' ? 'default' : 'outline'}
            onClick={() => {
              setMode('link_existing');
              setSubmitError(null);
            }}
          >
            Link Existing User ({unlinkedUsers.length})
          </Button>
        </div>
      </div>

      {submitError ? (
        <Alert variant="destructive">
          <AlertCircle className="size-4" aria-hidden="true" />
          <AlertTitle>Unable to Create Employee</AlertTitle>
          <AlertDescription>{submitError}</AlertDescription>
        </Alert>
      ) : null}

      {mode === 'new_account' ? (
        <form
          onSubmit={newAccountForm.handleSubmit(handleNewAccountSubmit)}
          noValidate
          className="space-y-4"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="emp-code">Employee Code</Label>
              <Input
                id="emp-code"
                placeholder="e.g. EMP-0010"
                aria-invalid={Boolean(
                  newAccountForm.formState.errors.employeeCode,
                )}
                {...newAccountForm.register('employeeCode')}
              />
              <FormFieldError
                message={newAccountForm.formState.errors.employeeCode?.message}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="emp-full-name">Full Name</Label>
              <Input
                id="emp-full-name"
                placeholder="Staff full name"
                aria-invalid={Boolean(
                  newAccountForm.formState.errors.fullName,
                )}
                {...newAccountForm.register('fullName')}
              />
              <FormFieldError
                message={newAccountForm.formState.errors.fullName?.message}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="emp-email">Work Email</Label>
              <Input
                id="emp-email"
                type="email"
                placeholder="staff@dsd-clinic.local"
                aria-invalid={Boolean(newAccountForm.formState.errors.email)}
                {...newAccountForm.register('email')}
              />
              <FormFieldError
                message={newAccountForm.formState.errors.email?.message}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="emp-password">Initial Strong Password</Label>
              <Input
                id="emp-password"
                type="password"
                autoComplete="new-password"
                placeholder="Min 10 chars, upper/lower/num/symbol"
                aria-invalid={Boolean(
                  newAccountForm.formState.errors.password,
                )}
                {...newAccountForm.register('password')}
              />
              <FormFieldError
                message={newAccountForm.formState.errors.password?.message}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="emp-phone">Phone (Optional)</Label>
              <Input id="emp-phone" {...newAccountForm.register('phone')} />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="emp-job-title">Job Title (Optional)</Label>
              <Input
                id="emp-job-title"
                placeholder="e.g. Dental Specialist"
                {...newAccountForm.register('jobTitle')}
              />
            </div>
          </div>

          {renderBranchAndRolePickers()}

          <Button
            type="submit"
            size="sm"
            disabled={newAccountForm.formState.isSubmitting}
          >
            {newAccountForm.formState.isSubmitting ? (
              <>
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                <span>Provisioning Employee...</span>
              </>
            ) : (
              <>
                <UserPlus className="size-3.5" aria-hidden="true" />
                <span>Create Staff Account &amp; Employee</span>
              </>
            )}
          </Button>
        </form>
      ) : (
        <form
          onSubmit={linkForm.handleSubmit(handleLinkSubmit)}
          noValidate
          className="space-y-4"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="link-user-id">Unlinked Auth Account</Label>
              <select
                id="link-user-id"
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                {...linkForm.register('userId')}
              >
                <option value="">Select unlinked account...</option>
                {unlinkedUsers.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.fullName} ({user.email})
                  </option>
                ))}
              </select>
              <FormFieldError
                message={linkForm.formState.errors.userId?.message}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="link-emp-code">Employee Code</Label>
              <Input
                id="link-emp-code"
                placeholder="e.g. EMP-0011"
                {...linkForm.register('employeeCode')}
              />
              <FormFieldError
                message={linkForm.formState.errors.employeeCode?.message}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="link-full-name">Full Name</Label>
              <Input id="link-full-name" {...linkForm.register('fullName')} />
              <FormFieldError
                message={linkForm.formState.errors.fullName?.message}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="link-phone">Phone (Optional)</Label>
              <Input id="link-phone" {...linkForm.register('phone')} />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="link-job-title">Job Title (Optional)</Label>
              <Input id="link-job-title" {...linkForm.register('jobTitle')} />
            </div>
          </div>

          {renderBranchAndRolePickers()}

          <Button
            type="submit"
            size="sm"
            disabled={
              linkForm.formState.isSubmitting || unlinkedUsers.length === 0
            }
          >
            {linkForm.formState.isSubmitting ? (
              <>
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                <span>Linking Employee...</span>
              </>
            ) : (
              <>
                <UserPlus className="size-3.5" aria-hidden="true" />
                <span>Link Existing Account</span>
              </>
            )}
          </Button>
        </form>
      )}
    </div>
  );
}
