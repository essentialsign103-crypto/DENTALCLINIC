import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers/AppProviders';
import { appRoutes } from '@/app/router/routes';
import { ServiceError } from '@/services/api/client';
import type { AuthService } from '@/services/auth/authService';
import type { AuthSessionSummary, UserProfile } from '@/types/auth';
import type { PublicRuntimeConfig } from '@/types/foundation';

const configuredRuntime: PublicRuntimeConfig = {
  appName: 'Dr. Sadam Speciality Dental Clinic',
  appEnv: 'development',
  supabaseUrl: 'http://127.0.0.1:54321',
  hasSupabaseAnonKey: true,
  backendConfigStatus: 'configured',
  configWarnings: [],
};

const unconfiguredRuntime: PublicRuntimeConfig = {
  ...configuredRuntime,
  supabaseUrl: null,
  hasSupabaseAnonKey: false,
  backendConfigStatus: 'unconfigured',
};

const activeProfile: UserProfile = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'admin.dev@dsd-clinic.local',
  fullName: 'Test Admin Staff',
  accountStatus: 'active',
  isBootstrapAdmin: true,
  lastLoginAt: '2026-12-02T09:00:00Z',
  createdAt: '2026-12-02T08:00:00Z',
  updatedAt: '2026-12-02T09:00:00Z',
};

const activeSession: AuthSessionSummary = {
  userId: activeProfile.id,
  email: activeProfile.email,
  expiresAt: 1900000000,
};

function createMockAuthService(
  overrides: Partial<AuthService> = {},
): AuthService {
  return {
    isConfigured: () => true,
    getSession: vi.fn().mockResolvedValue(null),
    onAuthStateChange: vi.fn().mockReturnValue(() => undefined),
    fetchUserProfile: vi.fn().mockResolvedValue(activeProfile),
    signInWithPassword: vi.fn().mockResolvedValue({
      session: activeSession,
      profile: activeProfile,
    }),
    signOut: vi.fn().mockResolvedValue(undefined),
    requestPasswordReset: vi.fn().mockResolvedValue(undefined),
    updatePassword: vi.fn().mockResolvedValue(undefined),
    updateProfileName: vi.fn().mockResolvedValue(activeProfile),
    ...overrides,
  };
}

function renderAppAt(
  initialEntry: string,
  authService: AuthService,
  runtimeConfig: PublicRuntimeConfig = configuredRuntime,
) {
  const router = createMemoryRouter(appRoutes, {
    initialEntries: [initialEntry],
  });

  return render(
    <AppProviders runtimeConfig={runtimeConfig} authService={authService}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
}

describe('Authentication routes and guards', () => {
  it('redirects unauthenticated users from / to /login', async () => {
    const authService = createMockAuthService();
    renderAppAt('/', authService);

    expect(
      await screen.findByRole('heading', { name: 'Staff Sign In' }),
    ).toBeInTheDocument();
  });

  it('disables sign-in cleanly when backend environment is unconfigured', async () => {
    const authService = createMockAuthService({
      isConfigured: () => false,
    });
    renderAppAt('/login', authService, unconfiguredRuntime);

    expect(
      await screen.findByText(/Backend Connection Not Configured/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign In' })).toBeDisabled();
  });

  it('signs in valid staff user and loads protected platform overview', async () => {
    const user = userEvent.setup();
    const authService = createMockAuthService();
    renderAppAt('/login', authService);

    await screen.findByRole('heading', { name: 'Staff Sign In' });
    await user.type(
      screen.getByLabelText('Email Address'),
      'admin.dev@dsd-clinic.local',
    );
    await user.type(screen.getByLabelText('Password'), 'ValidPassword!1');
    await user.click(screen.getByRole('button', { name: 'Sign In' }));

    expect(
      await screen.findByRole('heading', {
        name: 'Dr. Sadam Speciality Dental Clinic',
      }),
    ).toBeInTheDocument();
    expect(screen.getByText('Test Admin Staff')).toBeInTheDocument();
  });

  it('displays server error when sign-in credentials fail', async () => {
    const user = userEvent.setup();
    const authService = createMockAuthService({
      signInWithPassword: vi.fn().mockRejectedValue(
        new ServiceError({
          code: 'INVALID_CREDENTIALS',
          message: 'Incorrect email or password.',
          retryable: false,
        }),
      ),
    });
    renderAppAt('/login', authService);

    await screen.findByRole('heading', { name: 'Staff Sign In' });
    await user.type(
      screen.getByLabelText('Email Address'),
      'admin.dev@dsd-clinic.local',
    );
    await user.type(screen.getByLabelText('Password'), 'WrongPassword1!');
    await user.click(screen.getByRole('button', { name: 'Sign In' }));

    expect(
      await screen.findByText('Incorrect email or password.'),
    ).toBeInTheDocument();
  });

  it('blocks disabled staff accounts from accessing protected routes', async () => {
    const disabledProfile: UserProfile = {
      ...activeProfile,
      accountStatus: 'disabled',
    };
    const authService = createMockAuthService({
      getSession: vi.fn().mockResolvedValue(activeSession),
      fetchUserProfile: vi.fn().mockResolvedValue(disabledProfile),
    });
    renderAppAt('/', authService);

    expect(
      await screen.findByText('Staff Account Disabled'),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(authService.signOut).toHaveBeenCalled();
    });
  });

  it('handles forgot-password submission with non-enumerating message', async () => {
    const user = userEvent.setup();
    const authService = createMockAuthService();
    renderAppAt('/forgot-password', authService);

    await screen.findByRole('heading', { name: 'Reset Staff Password' });
    await user.type(
      screen.getByLabelText('Work Email Address'),
      'staff@dsd-clinic.local',
    );
    await user.click(
      screen.getByRole('button', { name: 'Send Reset Instructions' }),
    );

    expect(await screen.findByText('Check Email Inbox')).toBeInTheDocument();
    expect(authService.requestPasswordReset).toHaveBeenCalled();
  });

  it('signs out authenticated staff back to /login', async () => {
    const user = userEvent.setup();
    const authService = createMockAuthService({
      getSession: vi.fn().mockResolvedValue(activeSession),
    });
    renderAppAt('/account', authService);

    expect(
      await screen.findByRole('heading', { name: /Account & Security/i }),
    ).toBeInTheDocument();

    await user.click(screen.getAllByRole('button', { name: /Sign Out/i })[0]);

    expect(
      await screen.findByRole('heading', { name: 'Staff Sign In' }),
    ).toBeInTheDocument();
    expect(authService.signOut).toHaveBeenCalled();
  });

  it('allows authenticated/recovery session to set a strong new password on /reset-password', async () => {
    const user = userEvent.setup();
    const authService = createMockAuthService({
      onAuthStateChange: vi.fn((cb) => {
        cb('PASSWORD_RECOVERY', activeSession);
        return () => undefined;
      }),
    });
    renderAppAt('/reset-password', authService);

    await screen.findByRole('heading', { name: 'Set New Password' });
    await user.type(screen.getByLabelText('New Password'), 'NewStrongPass!9');
    await user.type(
      screen.getByLabelText('Confirm New Password'),
      'NewStrongPass!9',
    );
    await user.click(screen.getByRole('button', { name: 'Update Password' }));

    expect(await screen.findByText('Password Updated')).toBeInTheDocument();
    expect(authService.updatePassword).toHaveBeenCalledWith('NewStrongPass!9');
  });
});
