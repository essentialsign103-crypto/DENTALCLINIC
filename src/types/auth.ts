import type { AuthorizationContext } from './staff';

export type AccountStatus =
  | 'active'
  | 'disabled'
  | 'pending_password_reset';

export type AuthStatus =
  | 'loading'
  | 'unconfigured'
  | 'unauthenticated'
  | 'authenticated'
  | 'disabled'
  | 'password_recovery';

export interface AuthSessionSummary {
  userId: string;
  email: string;
  expiresAt: number | null;
}

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  accountStatus: AccountStatus;
  isBootstrapAdmin: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuthState {
  status: AuthStatus;
  session: AuthSessionSummary | null;
  profile: UserProfile | null;
  authorization: AuthorizationContext | null;
  errorMessage: string | null;
}
