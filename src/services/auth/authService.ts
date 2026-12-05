import type { AuthChangeEvent, Session } from '@supabase/supabase-js';
import { ServiceError } from '@/services/api/client';
import {
  getSupabaseClient,
  requireSupabaseClient,
  type Database,
} from '@/services/supabase/client';
import { mapAuthorizationContextPayload } from '@/services/staff/staffService';
import type { AuthSessionSummary, UserProfile } from '@/types/auth';
import type { AuthorizationContext } from '@/types/staff';

type UserProfileRow = Database['public']['Tables']['user_profiles']['Row'];

export interface SignInCredentials {
  email: string;
  password: string;
}

export interface AuthSubscriptionCallback {
  (event: AuthChangeEvent, session: AuthSessionSummary | null): void;
}

export interface AuthService {
  isConfigured(): boolean;
  getSession(): Promise<AuthSessionSummary | null>;
  onAuthStateChange(callback: AuthSubscriptionCallback): () => void;
  fetchUserProfile(userId: string): Promise<UserProfile>;
  fetchAuthorizationContext?(): Promise<AuthorizationContext>;
  signInWithPassword(credentials: SignInCredentials): Promise<{
    session: AuthSessionSummary;
    profile: UserProfile;
  }>;
  signOut(): Promise<void>;
  requestPasswordReset(email: string, redirectTo: string): Promise<void>;
  updatePassword(newPassword: string): Promise<void>;
  updateProfileName(userId: string, fullName: string): Promise<UserProfile>;
}

function mapSession(session: Session | null): AuthSessionSummary | null {
  if (!session?.user) {
    return null;
  }

  return {
    userId: session.user.id,
    email: session.user.email ?? '',
    expiresAt: session.expires_at ?? null,
  };
}

function mapUserProfile(row: UserProfileRow): UserProfile {
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    accountStatus: row.account_status,
    isBootstrapAdmin: row.is_bootstrap_admin,
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSupabaseAuthError(error: { message?: string; status?: number }): ServiceError {
  const rawMessage = error.message ?? 'Authentication request failed.';
  const normalized = rawMessage.toLowerCase();

  if (normalized.includes('invalid login credentials')) {
    return new ServiceError({
      code: 'INVALID_CREDENTIALS',
      message: 'Incorrect email or password.',
      retryable: false,
    });
  }

  if (normalized.includes('rate limit') || error.status === 429) {
    return new ServiceError({
      code: 'RATE_LIMITED',
      message: 'Too many authentication attempts. Please wait briefly and try again.',
      retryable: true,
    });
  }

  if (normalized.includes('fetch') || normalized.includes('network')) {
    return new ServiceError({
      code: 'NETWORK_ERROR',
      message:
        'Unable to reach the authentication server. Verify your connection and try again.',
      retryable: true,
    });
  }

  return new ServiceError({
    code: 'AUTH_ERROR',
    message: rawMessage,
    retryable: false,
  });
}

export const supabaseAuthService: AuthService = {
  isConfigured() {
    return getSupabaseClient() !== null;
  },

  async getSession() {
    const client = getSupabaseClient();
    if (!client) {
      return null;
    }

    const { data, error } = await client.auth.getSession();
    if (error) {
      throw mapSupabaseAuthError(error);
    }

    return mapSession(data.session);
  },

  onAuthStateChange(callback) {
    const client = getSupabaseClient();
    if (!client) {
      return () => undefined;
    }

    const { data } = client.auth.onAuthStateChange((event, session) => {
      callback(event, mapSession(session));
    });

    return () => {
      data.subscription.unsubscribe();
    };
  },

  async fetchUserProfile(userId) {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('user_profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();

    if (error) {
      throw new ServiceError({
        code: 'PROFILE_FETCH_FAILED',
        message: 'Unable to load your staff profile.',
        retryable: true,
      });
    }

    if (!data) {
      throw new ServiceError({
        code: 'PROFILE_NOT_FOUND',
        message:
          'No active staff profile was found for this account. Contact a Central Super Administrator.',
        retryable: false,
      });
    }

    return mapUserProfile(data);
  },

  async fetchAuthorizationContext() {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('get_my_authorization_context');
    if (error) {
      throw new ServiceError({
        code: 'AUTH_CONTEXT_FAILED',
        message: 'Unable to load your roles and branch permissions.',
        retryable: true,
      });
    }
    return mapAuthorizationContextPayload(data);
  },

  async signInWithPassword({ email, password }) {
    const client = requireSupabaseClient();

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new ServiceError({
        code: 'OFFLINE',
        message:
          'You appear to be offline. Sign-in requires live authentication server verification.',
        retryable: true,
      });
    }

    const { data, error } = await client.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });

    if (error || !data.session || !data.user) {
      throw mapSupabaseAuthError(
        error ?? { message: 'Authentication did not return an active session.' },
      );
    }

    const profile = await this.fetchUserProfile(data.user.id);
    if (profile.accountStatus !== 'active') {
      await client.auth.signOut();
      throw new ServiceError({
        code: 'ACCOUNT_DISABLED',
        message:
          'This staff account is not active. Contact a Central Super Administrator.',
        retryable: false,
      });
    }

    const { error: auditError } = await client.rpc('record_auth_event', {
      p_action: 'auth.login_succeeded',
      p_context: { channel: 'web' },
    });

    if (auditError) {
      await client.auth.signOut();
      throw new ServiceError({
        code: 'AUDIT_RECORD_FAILED',
        message: 'Sign-in could not be verified with audit logging. Please retry.',
        retryable: true,
      });
    }

    const refreshedProfile = await this.fetchUserProfile(data.user.id);
    const mappedSession = mapSession(data.session);
    if (!mappedSession) {
      throw new ServiceError({
        code: 'SESSION_INVALID',
        message: 'Session verification failed after login.',
        retryable: false,
      });
    }

    return {
      session: mappedSession,
      profile: refreshedProfile,
    };
  },

  async signOut() {
    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    // Best-effort audit record before revoking session token
    try {
      await client.rpc('record_auth_event', {
        p_action: 'auth.logout',
        p_context: { channel: 'web' },
      });
    } catch {
      // Never block sign-out if audit RPC fails on expired/offline session
    }

    const { error } = await client.auth.signOut();
    if (error) {
      throw mapSupabaseAuthError(error);
    }
  },

  async requestPasswordReset(email, redirectTo) {
    const client = requireSupabaseClient();

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new ServiceError({
        code: 'OFFLINE',
        message: 'You are offline. Reconnect to request a password reset.',
        retryable: true,
      });
    }

    const { error } = await client.auth.resetPasswordForEmail(
      email.trim().toLowerCase(),
      { redirectTo },
    );

    if (error) {
      throw mapSupabaseAuthError(error);
    }
  },

  async updatePassword(newPassword) {
    const client = requireSupabaseClient();

    const { error } = await client.auth.updateUser({
      password: newPassword,
    });

    if (error) {
      throw mapSupabaseAuthError(error);
    }

    const { error: auditError } = await client.rpc('record_auth_event', {
      p_action: 'auth.password_updated',
      p_context: { channel: 'web' },
    });

    if (auditError) {
      throw new ServiceError({
        code: 'AUDIT_RECORD_FAILED',
        message:
          'Password updated, but audit confirmation failed. Please sign in again.',
        retryable: false,
      });
    }
  },

  async updateProfileName(userId, fullName) {
    const client = requireSupabaseClient();

    const { data, error } = await client
      .from('user_profiles')
      .update({ full_name: fullName.trim() })
      .eq('id', userId)
      .select('*')
      .single();

    if (error || !data) {
      throw new ServiceError({
        code: 'PROFILE_UPDATE_FAILED',
        message: 'Unable to update your display name.',
        retryable: false,
      });
    }

    return mapUserProfile(data);
  },
};
