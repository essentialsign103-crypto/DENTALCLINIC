import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, Eye, EyeOff, Info, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router-dom';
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
  loginSchema,
  type LoginFormValues,
} from '../schemas/auth.schemas';

interface LocationState {
  from?: { pathname?: string };
}

export function LoginPage() {
  const { signIn, errorMessage: sessionError } = useAuth();
  const runtimeConfig = useRuntimeConfig();
  const { isOnline } = useNetworkStatus();
  const navigate = useNavigate();
  const location = useLocation();
  const [showPassword, setShowPassword] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const fromPath =
    (location.state as LocationState | null)?.from?.pathname || '/';
  const isBackendConfigured = runtimeConfig.backendConfigStatus === 'configured';

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: '',
      password: '',
    },
  });

  const onSubmit = async (values: LoginFormValues) => {
    setSubmitError(null);
    try {
      await signIn(values);
      navigate(fromPath, { replace: true });
    } catch (error) {
      setSubmitError(normalizeServiceError(error).message);
    }
  };

  const activeError = submitError || sessionError;

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h1 className="text-lg font-semibold">Staff Sign In</h1>
        </CardTitle>
        <CardDescription>
          Sign in with your clinic-provisioned email and password. Staff
          accounts are provisioned by Central Super Administration.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {!isBackendConfigured ? (
          <Alert>
            <Info className="size-4 text-primary" aria-hidden="true" />
            <AlertTitle>Backend Connection Not Configured</AlertTitle>
            <AlertDescription>
              Set <code>VITE_SUPABASE_URL</code> and{' '}
              <code>VITE_SUPABASE_ANON_KEY</code> in <code>.env.local</code> (from{' '}
              <code>supabase status</code>) to enable staff authentication.
            </AlertDescription>
          </Alert>
        ) : null}

        {!isOnline ? (
          <Alert variant="destructive">
            <AlertCircle className="size-4" aria-hidden="true" />
            <AlertTitle>Network Offline</AlertTitle>
            <AlertDescription>
              Reconnect to the network before signing in.
            </AlertDescription>
          </Alert>
        ) : null}

        {activeError ? (
          <Alert variant="destructive">
            <AlertCircle className="size-4" aria-hidden="true" />
            <AlertTitle>Sign-In Failed</AlertTitle>
            <AlertDescription>{activeError}</AlertDescription>
          </Alert>
        ) : null}

        <form
          onSubmit={handleSubmit(onSubmit)}
          noValidate
          className="space-y-4"
        >
          <div className="space-y-1.5">
            <Label htmlFor="login-email">Email Address</Label>
            <Input
              id="login-email"
              type="email"
              autoComplete="email"
              placeholder="staff@dsd-clinic.local"
              aria-invalid={Boolean(errors.email)}
              {...register('email')}
            />
            <FormFieldError message={errors.email?.message} />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="login-password">Password</Label>
              <Link
                to="/forgot-password"
                className="text-xs font-medium text-primary hover:underline"
              >
                Forgot password?
              </Link>
            </div>
            <div className="relative">
              <Input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                aria-invalid={Boolean(errors.password)}
                className="pr-9"
                {...register('password')}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute inset-y-0 right-2 flex items-center text-muted-foreground hover:text-foreground"
              >
                {showPassword ? (
                  <EyeOff className="size-4" aria-hidden="true" />
                ) : (
                  <Eye className="size-4" aria-hidden="true" />
                )}
              </button>
            </div>
            <FormFieldError message={errors.password?.message} />
          </div>

          <Button
            type="submit"
            className="w-full"
            disabled={isSubmitting || !isBackendConfigured || !isOnline}
          >
            {isSubmitting ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                <span>Signing In...</span>
              </>
            ) : (
              'Sign In'
            )}
          </Button>
        </form>
      </CardContent>

      <CardFooter className="flex-wrap justify-between gap-2 text-xs text-muted-foreground">
        <span>Self-registration for staff is disabled by policy.</span>
        <Link to="/register" className="font-medium text-primary hover:underline">
          Patient Online Registration &rarr;
        </Link>
      </CardFooter>
    </Card>
  );
}
