import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers/AppProviders';
import { appRoutes } from '@/app/router/routes';
import type { AuthService } from '@/services/auth/authService';
import type { AuthSessionSummary, UserProfile } from '@/types/auth';
import type { PublicRuntimeConfig } from '@/types/foundation';
import type { AuthorizationContext } from '@/types/staff';

const testRuntimeConfig: PublicRuntimeConfig = {
  appName: 'Dr. Sadam Speciality Dental Clinic',
  appEnv: 'development',
  supabaseUrl: 'http://127.0.0.1:54321',
  hasSupabaseAnonKey: true,
  backendConfigStatus: 'configured',
  configWarnings: [],
};

const testProfile: UserProfile = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'admin.dev@dsd-clinic.local',
  fullName: 'Dev Bootstrap Admin',
  accountStatus: 'active',
  isBootstrapAdmin: true,
  lastLoginAt: '2026-12-02T09:00:00Z',
  createdAt: '2026-12-02T08:00:00Z',
  updatedAt: '2026-12-02T09:00:00Z',
};

const testSession: AuthSessionSummary = {
  userId: testProfile.id,
  email: testProfile.email,
  expiresAt: 1900000000,
};

const testAuthContext: AuthorizationContext = {
  isActiveUser: true,
  isCentralAdmin: true,
  employee: null,
  branches: [],
  roles: [
    {
      userRoleId: '00000000-0000-4000-8000-000000000099',
      roleId: '00000000-0000-4000-8000-000000000088',
      roleCode: 'CENTRAL_SUPER_ADMIN',
      roleName: 'Central Super Administrator',
      roleScope: 'global',
      branchId: null,
      branchCode: null,
      branchName: null,
    },
  ],
  permissions: ['organization.view', 'branches.view', 'employees.view'],
};

function createAuthenticatedMockService(): AuthService {
  return {
    isConfigured: () => true,
    getSession: vi.fn().mockResolvedValue(testSession),
    onAuthStateChange: vi.fn().mockReturnValue(() => undefined),
    fetchUserProfile: vi.fn().mockResolvedValue(testProfile),
    fetchAuthorizationContext: vi.fn().mockResolvedValue(testAuthContext),
    signInWithPassword: vi.fn(),
    signOut: vi.fn().mockResolvedValue(undefined),
    requestPasswordReset: vi.fn(),
    updatePassword: vi.fn(),
    updateProfileName: vi.fn().mockResolvedValue(testProfile),
  };
}

function renderAuthenticatedRoute(initialEntry: string) {
  const router = createMemoryRouter(appRoutes, {
    initialEntries: [initialEntry],
  });

  return render(
    <AppProviders
      runtimeConfig={testRuntimeConfig}
      authService={createAuthenticatedMockService()}
    >
      <RouterProvider router={router} />
    </AppProviders>,
  );
}

describe('Authenticated Foundation routes', () => {
  it('renders the foundation entry page for authenticated staff', async () => {
    renderAuthenticatedRoute('/');

    expect(
      await screen.findByRole('heading', {
        name: 'Dr. Sadam Speciality Dental Clinic',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /Phase 3 Step 8 Active — Department Configuration, Schedules & Availability/i,
      ),
    ).toBeInTheDocument();
    const orgLinks = screen.getAllByRole('link', {
      name: /Organization & Branches/i,
    });
    expect(orgLinks.length).toBeGreaterThanOrEqual(2);
    for (const link of orgLinks) {
      expect(link).toHaveAttribute('href', '/organization');
    }
    expect(
      screen.getByRole('link', { name: /View Roadmap/i }),
    ).toHaveAttribute('href', '/roadmap');
  });

  it('renders the 20-step confirmed development roadmap', async () => {
    renderAuthenticatedRoute('/roadmap');

    expect(
      await screen.findByRole('heading', {
        name: 'Confirmed Implementation Roadmap',
      }),
    ).toBeInTheDocument();
    expect(screen.getByText('Step 1: Project Foundation')).toBeInTheDocument();
    expect(screen.getByText('Step 2: Authentication')).toBeInTheDocument();
    expect(
      screen.getByText('Step 20: Production Hardening'),
    ).toBeInTheDocument();
  });

  it('renders safe runtime diagnostics without exposing secrets', async () => {
    renderAuthenticatedRoute('/system-status');

    expect(
      await screen.findByRole('heading', { name: 'Runtime Diagnostics' }),
    ).toBeInTheDocument();
    expect(screen.getByText('configured')).toBeInTheDocument();
    expect(screen.getByText('Yes (hidden)')).toBeInTheDocument();
  });
});
