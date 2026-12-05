import { useQueryClient } from '@tanstack/react-query';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { normalizeServiceError } from '@/services/api/client';
import {
  supabaseAuthService,
  type AuthService,
  type SignInCredentials,
} from '@/services/auth/authService';
import type { AuthSessionSummary, AuthState } from '@/types/auth';
import type { AuthorizationContext } from '@/types/staff';
import { AuthContext } from './authContext';

interface AuthProviderProps {
  children: ReactNode;
  authService?: AuthService;
}

function defaultEmptyAuthContext(): AuthorizationContext {
  return {
    isActiveUser: true,
    isCentralAdmin: false,
    employee: null,
    branches: [],
    roles: [],
    permissions: [],
  };
}

export function AuthProvider({
  children,
  authService = supabaseAuthService,
}: AuthProviderProps) {
  const queryClient = useQueryClient();
  const isConfigured = authService.isConfigured();
  const isRecoveryRef = useRef(false);

  const [state, setState] = useState<AuthState>(() =>
    isConfigured
      ? {
          status: 'loading',
          session: null,
          profile: null,
          authorization: null,
          errorMessage: null,
        }
      : {
          status: 'unconfigured',
          session: null,
          profile: null,
          authorization: null,
          errorMessage: null,
        },
  );

  const loadAuthorization = useCallback(async (): Promise<AuthorizationContext> => {
    if (!authService.fetchAuthorizationContext) {
      return defaultEmptyAuthContext();
    }
    return authService.fetchAuthorizationContext();
  }, [authService]);

  const hydrateSession = useCallback(
    async (
      session: AuthSessionSummary | null,
      options?: { isRecovery?: boolean; clearCache?: boolean },
    ) => {
      if (!session) {
        if (options?.clearCache) {
          queryClient.clear();
        }
        setState({
          status: 'unauthenticated',
          session: null,
          profile: null,
          authorization: null,
          errorMessage: null,
        });
        return;
      }

      if (options?.isRecovery) {
        setState({
          status: 'password_recovery',
          session,
          profile: null,
          authorization: null,
          errorMessage: null,
        });
        return;
      }

      try {
        const [profile, authorization] = await Promise.all([
          authService.fetchUserProfile(session.userId),
          loadAuthorization(),
        ]);

        const isEmployeeDisabled =
          authorization.employee !== null && !authorization.employee.isActive;

        if (profile.accountStatus !== 'active' || isEmployeeDisabled) {
          await authService.signOut();
          queryClient.clear();
          setState({
            status: 'disabled',
            session: null,
            profile: null,
            authorization: null,
            errorMessage:
              'Your staff account is not active. Contact a Central Super Administrator.',
          });
          return;
        }

        setState({
          status: 'authenticated',
          session,
          profile,
          authorization,
          errorMessage: null,
        });
      } catch (error) {
        const normalized = normalizeServiceError(error);
        setState({
          status: 'unauthenticated',
          session: null,
          profile: null,
          authorization: null,
          errorMessage: normalized.message,
        });
      }
    },
    [authService, loadAuthorization, queryClient],
  );

  useEffect(() => {
    if (!isConfigured) {
      return;
    }

    let isMounted = true;
    let hasAuthEventResolved = false;

    const unsubscribe = authService.onAuthStateChange((event, session) => {
      if (!isMounted) return;
      hasAuthEventResolved = true;

      if (event === 'PASSWORD_RECOVERY') {
        isRecoveryRef.current = true;
        void hydrateSession(session, { isRecovery: true });
        return;
      }
      if (event === 'SIGNED_OUT') {
        isRecoveryRef.current = false;
        void hydrateSession(null, { clearCache: true });
        return;
      }
      if (isRecoveryRef.current) {
        return;
      }
      void hydrateSession(session);
    });

    void authService
      .getSession()
      .then((session) => {
        if (!isMounted || hasAuthEventResolved || isRecoveryRef.current) {
          return;
        }
        return hydrateSession(session);
      })
      .catch((error) => {
        if (!isMounted || hasAuthEventResolved || isRecoveryRef.current) {
          return;
        }
        const normalized = normalizeServiceError(error);
        setState({
          status: 'unauthenticated',
          session: null,
          profile: null,
          authorization: null,
          errorMessage: normalized.message,
        });
      });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, [authService, hydrateSession, isConfigured]);

  const signIn = useCallback(
    async (credentials: SignInCredentials) => {
      isRecoveryRef.current = false;
      const result = await authService.signInWithPassword(credentials);
      const authorization = await loadAuthorization();

      if (authorization.employee !== null && !authorization.employee.isActive) {
        await authService.signOut();
        throw new Error(
          'Your employee record is deactivated. Contact a Central Super Administrator.',
        );
      }

      setState({
        status: 'authenticated',
        session: result.session,
        profile: result.profile,
        authorization,
        errorMessage: null,
      });
    },
    [authService, loadAuthorization],
  );

  const signOut = useCallback(async () => {
    isRecoveryRef.current = false;
    await authService.signOut();
    queryClient.clear();
    setState({
      status: isConfigured ? 'unauthenticated' : 'unconfigured',
      session: null,
      profile: null,
      authorization: null,
      errorMessage: null,
    });
  }, [authService, isConfigured, queryClient]);

  const requestPasswordReset = useCallback(
    async (email: string) => {
      const origin =
        typeof window !== 'undefined' ? window.location.origin : '';
      const redirectTo = `${origin}/reset-password`;
      await authService.requestPasswordReset(email, redirectTo);
    },
    [authService],
  );

  const updatePassword = useCallback(
    async (newPassword: string) => {
      await authService.updatePassword(newPassword);
      isRecoveryRef.current = false;
      const currentSession = await authService.getSession();
      await hydrateSession(currentSession);
    },
    [authService, hydrateSession],
  );

  const updateProfileName = useCallback(
    async (fullName: string) => {
      if (!state.session) {
        throw new Error('Authentication required.');
      }
      const updated = await authService.updateProfileName(
        state.session.userId,
        fullName,
      );
      setState((prev) => ({
        ...prev,
        profile: updated,
      }));
      return updated;
    },
    [authService, state.session],
  );

  const refreshProfile = useCallback(async () => {
    if (!state.session) return;
    await hydrateSession(state.session);
  }, [hydrateSession, state.session]);

  const isCentralAdmin = Boolean(state.authorization?.isCentralAdmin);

  const hasPermission = useCallback(
    (permissionCode: string, branchId?: string | null): boolean => {
      const auth = state.authorization;
      if (!auth || !auth.isActiveUser) {
        return false;
      }
      if (auth.isCentralAdmin) {
        return true;
      }
      const normalized = permissionCode.trim().toLowerCase();
      if (!branchId) {
        return auth.permissions.some((code) => code.toLowerCase() === normalized);
      }
      const hasScopedRole = auth.roles.some((role) => {
        const matchesBranch =
          role.roleScope === 'global' || role.branchId === branchId;
        if (!matchesBranch) return false;
        if (role.permissions) {
          return role.permissions.some((c) => c.toLowerCase() === normalized);
        }
        return auth.permissions.some((c) => c.toLowerCase() === normalized);
      });
      return hasScopedRole;
    },
    [state.authorization],
  );

  const value = useMemo(
    () => ({
      ...state,
      isCentralAdmin,
      hasPermission,
      signIn,
      signOut,
      requestPasswordReset,
      updatePassword,
      updateProfileName,
      refreshProfile,
    }),
    [
      hasPermission,
      isCentralAdmin,
      refreshProfile,
      requestPasswordReset,
      signIn,
      signOut,
      state,
      updatePassword,
      updateProfileName,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
