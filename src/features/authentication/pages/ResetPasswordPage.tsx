import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { FormFieldError } from '@/components/forms/FormFieldError';
import { LoadingState } from '@/components/shared/StateFeedback';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { normalizeServiceError } from '@/services/api/client';
import { useAuth } from '../context/authContext';
import {
  resetPasswordSchema,
  type ResetPasswordFormValues,
} from '../schemas/auth.schemas';

export function ResetPasswordPage() {
  const { status, updatePassword } = useAuth();
  const navigate = useNavigate();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordFormValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: {
      newPassword: '',
      confirmPassword: '',
    },
  });

  if (status === 'loading') {
    return (
      <LoadingState label="Validating password recovery session..." />
    );
  }

  const canUpdatePassword =
    status === 'password_recovery' || status === 'authenticated';

  const onSubmit = async (values: ResetPasswordFormValues) => {
    setSubmitError(null);
    try {
      await updatePassword(values.newPassword);
      setIsSuccess(true);
    } catch (error) {
      setSubmitError(normalizeServiceError(error).message);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h1 className="text-lg font-semibold">Set New Password</h1>
        </CardTitle>
        <CardDescription>
          Choose a strong password (minimum 10 characters with uppercase,
          lowercase, number, and symbol).
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {!canUpdatePassword && !isSuccess ? (
          <Alert variant="destructive">
            <AlertCircle className="size-4" aria-hidden="true" />
            <AlertTitle>Recovery Session Missing or Expired</AlertTitle>
            <AlertDescription>
              Open the password reset link from your email or request a new
              recovery email.
            </AlertDescription>
          </Alert>
        ) : null}

        {submitError ? (
          <Alert variant="destructive">
            <AlertCircle className="size-4" aria-hidden="true" />
            <AlertTitle>Password Update Failed</AlertTitle>
            <AlertDescription>{submitError}</AlertDescription>
          </Alert>
        ) : null}

        {isSuccess ? (
          <Alert>
            <CheckCircle2
              className="size-4 text-emerald-700"
              aria-hidden="true"
            />
            <AlertTitle>Password Updated</AlertTitle>
            <AlertDescription className="space-y-3">
              <p>
                Your password has been updated and logged in the security audit
                trail.
              </p>
              <Button size="sm" onClick={() => navigate('/', { replace: true })}>
                Continue to Clinic Platform
              </Button>
            </AlertDescription>
          </Alert>
        ) : canUpdatePassword ? (
          <form
            onSubmit={handleSubmit(onSubmit)}
            noValidate
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="new-password">New Password</Label>
              <Input
                id="new-password"
                type="password"
                autoComplete="new-password"
                aria-invalid={Boolean(errors.newPassword)}
                {...register('newPassword')}
              />
              <FormFieldError message={errors.newPassword?.message} />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="confirm-password">Confirm New Password</Label>
              <Input
                id="confirm-password"
                type="password"
                autoComplete="new-password"
                aria-invalid={Boolean(errors.confirmPassword)}
                {...register('confirmPassword')}
              />
              <FormFieldError message={errors.confirmPassword?.message} />
            </div>

            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  <span>Updating Password...</span>
                </>
              ) : (
                'Update Password'
              )}
            </Button>
          </form>
        ) : null}
      </CardContent>

      <CardFooter className="justify-between text-xs">
        <Link to="/forgot-password" className="text-primary hover:underline">
          Request new reset link
        </Link>
        <Link to="/login" className="text-muted-foreground hover:underline">
          Back to Sign In
        </Link>
      </CardFooter>
    </Card>
  );
}
