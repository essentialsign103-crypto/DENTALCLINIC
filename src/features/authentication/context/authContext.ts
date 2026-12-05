import { createContext, useContext } from 'react';
import type { AuthState, UserProfile } from '@/types/auth';
import type { SignInCredentials } from '@/services/auth/authService';

export interface AuthContextValue extends AuthState {
  isCentralAdmin: boolean;
  hasPermission: (permissionCode: string, branchId?: string | null) => boolean;
  signIn: (credentials: SignInCredentials) => Promise<void>;
  signOut: () => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  updatePassword: (newPassword: string) => Promise<void>;
  updateProfileName: (fullName: string) => Promise<UserProfile>;
  refreshProfile: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider.');
  }
  return ctx;
}
