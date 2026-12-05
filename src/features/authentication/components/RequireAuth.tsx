import { ShieldAlert } from 'lucide-react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { LoadingState } from '@/components/shared/StateFeedback';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useAuth } from '../context/authContext';

export function RequireAuth() {
  const { status, errorMessage, signOut } = useAuth();
  const location = useLocation();

  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-6">
        <LoadingState
          label="Verifying clinic staff session..."
          className="w-full max-w-md"
        />
      </div>
    );
  }

  if (status === 'disabled') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-6">
        <Card className="w-full max-w-md border-destructive/40">
          <CardHeader>
            <div className="flex items-center gap-2 text-destructive">
              <ShieldAlert className="size-5" aria-hidden="true" />
              <CardTitle>Staff Account Disabled</CardTitle>
            </div>
            <CardDescription>
              {errorMessage ||
                'Your staff account is inactive. Contact a Central Super Administrator to restore access.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button onClick={() => void signOut()} variant="outline">
              Sign Out
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (status === 'password_recovery') {
    return <Navigate to="/reset-password" replace />;
  }

  if (status !== 'authenticated') {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return <Outlet />;
}
