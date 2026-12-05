import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, CheckCircle2, Loader2, LogOut } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { FormFieldError } from '@/components/forms/FormFieldError';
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
import { normalizeServiceError } from '@/services/api/client';
import { useAuth } from '../context/authContext';
import {
  profileUpdateSchema,
  resetPasswordSchema,
  type ProfileUpdateFormValues,
  type ResetPasswordFormValues,
} from '../schemas/auth.schemas';

export function AccountProfilePage() {
  const {
    profile,
    session,
    authorization,
    isCentralAdmin,
    updateProfileName,
    updatePassword,
    signOut,
  } = useAuth();
  const [profileMessage, setProfileMessage] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [passwordMessage, setPasswordMessage] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const profileForm = useForm<ProfileUpdateFormValues>({
    resolver: zodResolver(profileUpdateSchema),
    values: {
      fullName: profile?.fullName ?? '',
    },
  });

  const passwordForm = useForm<ResetPasswordFormValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: {
      newPassword: '',
      confirmPassword: '',
    },
  });

  const handleProfileSave = async (values: ProfileUpdateFormValues) => {
    setProfileError(null);
    setProfileMessage(null);
    try {
      await updateProfileName(values.fullName);
      setProfileMessage('Display name updated.');
    } catch (error) {
      setProfileError(normalizeServiceError(error).message);
    }
  };

  const handlePasswordChange = async (values: ResetPasswordFormValues) => {
    setPasswordError(null);
    setPasswordMessage(null);
    try {
      await updatePassword(values.newPassword);
      passwordForm.reset();
      setPasswordMessage('Password changed and recorded in audit history.');
    } catch (error) {
      setPasswordError(normalizeServiceError(error).message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Account &amp; Security
          </h1>
          <p className="text-sm text-muted-foreground">
            Manage your authenticated staff profile, password, and inspect your
            active role and branch permissions.
          </p>
        </div>

        <Button variant="outline" onClick={() => void signOut()}>
          <LogOut className="size-4" aria-hidden="true" />
          Sign Out
        </Button>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Authenticated Staff Profile</CardTitle>
            <CardDescription>
              Protected by PostgreSQL Row Level Security
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Email</span>
                <span className="font-medium text-foreground">
                  {profile?.email ?? session?.email}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Account Status</span>
                <Badge variant="secondary">
                  {profile?.accountStatus ?? 'unknown'}
                </Badge>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Employee Code</span>
                <span className="font-mono text-xs text-foreground">
                  {authorization?.employee?.employeeCode ?? 'Not provisioned'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Central Admin</span>
                <Badge variant={isCentralAdmin ? 'default' : 'outline'}>
                  {isCentralAdmin ? 'Yes (Role-Based)' : 'No'}
                </Badge>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Assigned Roles</span>
                <span className="text-right text-xs font-medium text-foreground">
                  {authorization?.roles.length
                    ? authorization.roles
                        .map((r) =>
                          r.branchCode
                            ? `${r.roleName} (${r.branchCode})`
                            : `${r.roleName} (Global)`,
                        )
                        .join(', ')
                    : 'None assigned'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Assigned Branches</span>
                <span className="text-right text-xs font-medium text-foreground">
                  {authorization?.branches.length
                    ? authorization.branches
                        .map((b) => `${b.name} (${b.code})`)
                        .join(', ')
                    : isCentralAdmin
                      ? 'All branches (Central)'
                      : 'None'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Last Login</span>
                <span className="font-mono text-xs text-foreground">
                  {profile?.lastLoginAt
                    ? new Date(profile.lastLoginAt).toLocaleString()
                    : 'Current session'}
                </span>
              </div>
            </div>

            {profileError ? (
              <Alert variant="destructive">
                <AlertCircle className="size-4" aria-hidden="true" />
                <AlertTitle>Update Failed</AlertTitle>
                <AlertDescription>{profileError}</AlertDescription>
              </Alert>
            ) : null}

            {profileMessage ? (
              <Alert>
                <CheckCircle2
                  className="size-4 text-emerald-700"
                  aria-hidden="true"
                />
                <AlertTitle>Saved</AlertTitle>
                <AlertDescription>{profileMessage}</AlertDescription>
              </Alert>
            ) : null}

            <form
              onSubmit={profileForm.handleSubmit(handleProfileSave)}
              noValidate
              className="space-y-3"
            >
              <div className="space-y-1.5">
                <Label htmlFor="profile-full-name">Full Name</Label>
                <Input
                  id="profile-full-name"
                  aria-invalid={Boolean(profileForm.formState.errors.fullName)}
                  {...profileForm.register('fullName')}
                />
                <FormFieldError
                  message={profileForm.formState.errors.fullName?.message}
                />
              </div>

              <Button
                type="submit"
                disabled={profileForm.formState.isSubmitting}
              >
                {profileForm.formState.isSubmitting ? (
                  <>
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    <span>Saving...</span>
                  </>
                ) : (
                  'Save Display Name'
                )}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Change Password</CardTitle>
            <CardDescription>
              Enforces minimum 10 characters with uppercase, lowercase, digit,
              and symbol
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {passwordError ? (
              <Alert variant="destructive">
                <AlertCircle className="size-4" aria-hidden="true" />
                <AlertTitle>Password Change Failed</AlertTitle>
                <AlertDescription>{passwordError}</AlertDescription>
              </Alert>
            ) : null}

            {passwordMessage ? (
              <Alert>
                <CheckCircle2
                  className="size-4 text-emerald-700"
                  aria-hidden="true"
                />
                <AlertTitle>Password Updated</AlertTitle>
                <AlertDescription>{passwordMessage}</AlertDescription>
              </Alert>
            ) : null}

            <form
              onSubmit={passwordForm.handleSubmit(handlePasswordChange)}
              noValidate
              className="space-y-3"
            >
              <div className="space-y-1.5">
                <Label htmlFor="account-new-password">New Password</Label>
                <Input
                  id="account-new-password"
                  type="password"
                  autoComplete="new-password"
                  aria-invalid={Boolean(
                    passwordForm.formState.errors.newPassword,
                  )}
                  {...passwordForm.register('newPassword')}
                />
                <FormFieldError
                  message={passwordForm.formState.errors.newPassword?.message}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="account-confirm-password">
                  Confirm New Password
                </Label>
                <Input
                  id="account-confirm-password"
                  type="password"
                  autoComplete="new-password"
                  aria-invalid={Boolean(
                    passwordForm.formState.errors.confirmPassword,
                  )}
                  {...passwordForm.register('confirmPassword')}
                />
                <FormFieldError
                  message={
                    passwordForm.formState.errors.confirmPassword?.message
                  }
                />
              </div>

              <Button
                type="submit"
                disabled={passwordForm.formState.isSubmitting}
              >
                {passwordForm.formState.isSubmitting ? (
                  <>
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    <span>Updating...</span>
                  </>
                ) : (
                  'Update Password'
                )}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
