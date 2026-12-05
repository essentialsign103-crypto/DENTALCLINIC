import type { QueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { AuthProvider } from '@/features/authentication/context/AuthProvider';
import type { AuthService } from '@/services/auth/authService';
import type { PublicRuntimeConfig } from '@/types/foundation';
import { AppErrorBoundary } from './AppErrorBoundary';
import { NetworkStatusProvider } from './NetworkStatusProvider';
import { QueryProvider } from './QueryProvider';
import { RuntimeConfigProvider } from './RuntimeConfigProvider';

interface AppProvidersProps {
  children: ReactNode;
  queryClient?: QueryClient;
  runtimeConfig?: PublicRuntimeConfig;
  authService?: AuthService;
}

export function AppProviders({
  children,
  queryClient,
  runtimeConfig,
  authService,
}: AppProvidersProps) {
  return (
    <AppErrorBoundary>
      <RuntimeConfigProvider config={runtimeConfig}>
        <NetworkStatusProvider>
          <QueryProvider client={queryClient}>
            <AuthProvider authService={authService}>{children}</AuthProvider>
          </QueryProvider>
        </NetworkStatusProvider>
      </RuntimeConfigProvider>
    </AppErrorBoundary>
  );
}
