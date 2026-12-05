import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, ArrowLeft, CheckCircle2, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { useNetworkStatus } from '@/app/providers/NetworkStatusProvider';
import { useRuntimeConfig } from '@/app/providers/RuntimeConfigProvider';
import { FormFieldError } from '@/components/forms/FormFieldError';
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
  forgotPasswordSchema,
  type ForgotPasswordFormValues,
} from '../schemas/auth.schemas';

export function ForgotPasswordPage() {
  const { requestPasswordReset } = useAuth();
  const runtimeConfig = useRuntimeConfig();
  const { isOnline } = useNetworkStatus();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [sentEmail, setSentEmail] = useState<string | null>(null);

  const isBackendConfigured = runtimeConfig.backendConfigStatus === 'configured';

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordFormValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '' },
  });

  const onSubmit = async (values: ForgotPasswordFormValues) => {
    setSubmitError(null);
    try {
      await requestPasswordReset(values.email);
      setSentEmail(values.email.trim().toLowerCase());
    } catch (error) {
      setSubmitError(normalizeServiceError(error).message);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h1 className="text-lg font-semibold">Reset Staff Password</h1>
        </CardTitle>
        <CardDescription>
          Enter your clinic email address to receive a password recovery link.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {submitError ? (
          <Alert variant="destructive">
            <AlertCircle className="size-4" aria-hidden="true" />
            <AlertTitle>Reset Request Failed</AlertTitle>
            <AlertDescription>{submitError}</AlertDescription>
          </Alert>
        ) : null}

        {sentEmail ? (
          <Alert>
            <CheckCircle2
              className="size-4 text-emerald-700"
              aria-hidden="true"
            />
            <AlertTitle>Check Email Inbox</AlertTitle>
            <AlertDescription>
              If an active staff account exists for{' '}
              <span className="font-medium">{sentEmail}</span>, password
              recovery instructions have been sent. (In local Supabase dev,
              check the local Mailpit URL from <code>supabase status</code>.)
            </AlertDescription>
          </Alert>
        ) : (
          <form
            onSubmit={handleSubmit(onSubmit)}
            noValidate
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="reset-email">Work Email Address</Label>
              <Input
                id="reset-email"
                type="email"
                autoComplete="email"
                placeholder="staff@dsd-clinic.local"
                aria-invalid={Boolean(errors.email)}
                {...register('email')}
              />
              <FormFieldError message={errors.email?.message} />
            </div>

            <Button
              type="submit"
              className="w-full"
              disabled={isSubmitting || !isBackendConfigured || !isOnline}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  <span>Sending Reset Link...</span>
                </>
              ) : (
                'Send Reset Instructions'
              )}
            </Button>
          </form>
        )}
      </CardContent>

      <CardFooter>
        <Link
          to="/login"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Back to Sign In
        </Link>
      </CardFooter>
    </Card>
  );
}
