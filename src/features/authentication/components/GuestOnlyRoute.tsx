import { Navigate, Outlet } from 'react-router-dom';
import { LoadingState } from '@/components/shared/StateFeedback';
import { useAuth } from '../context/authContext';

export function GuestOnlyRoute() {
  const { status } = useAuth();

  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-6">
        <LoadingState
          label="Checking authentication session..."
          className="w-full max-w-md"
        />
      </div>
    );
  }

  if (status === 'authenticated') {
    return <Navigate to="/" replace />;
  }

  if (status === 'password_recovery') {
    return <Navigate to="/reset-password" replace />;
  }

  return <Outlet />;
}
