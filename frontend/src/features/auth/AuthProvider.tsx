import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '../../services/apiClient';
import type { UserProfile } from '../../types/docupolish';
import { applyAppearanceToDom } from '../settings/appearanceRuntime';

export const AUTH_ONLY_PATHS = ['/login', '/register', '/verify-otp', '/password-reset'];

export function isSafeRedirectPath(target: string | null | undefined): string | null {
  if (!target) return null;
  const trimmed = target.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return null;
  }
  const pathOnly = trimmed.split('?')[0].split('#')[0];
  if (AUTH_ONLY_PATHS.includes(pathOnly)) {
    return null;
  }
  return trimmed;
}

export interface RegisterOtpChallenge {
  requires_verification?: boolean;
  email?: string;
  masked_email?: string;
  expires_in_seconds?: number;
  resend_cooldown_seconds?: number;
  expires_at?: string;
  resend_available_at?: string;
  message?: string;
  user?: UserProfile;
}

export interface VerifyOtpResponse {
  verified: boolean;
  purpose: string;
  user?: UserProfile;
  reset_token?: string;
  message: string;
}

interface AuthContextValue {
  user: UserProfile | null;
  isLoading: boolean;
  login: (email: string, password: string, rememberMe?: boolean) => Promise<UserProfile>;
  register: (
    email: string,
    password: string,
    fullName: string,
    confirmPassword?: string,
    acceptTerms?: boolean,
  ) => Promise<RegisterOtpChallenge>;
  verifyOtp: (
    email: string,
    otp: string,
    purpose?: 'register' | 'password_reset',
  ) => Promise<VerifyOtpResponse>;
  resendOtp: (
    email: string,
    purpose?: 'register' | 'password_reset',
  ) => Promise<RegisterOtpChallenge>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery<{ user: UserProfile } | null>({
    queryKey: ['auth', 'me'],
    queryFn: async () => {
      try {
        return await apiRequest<{ user: UserProfile }>('/api/auth/me/');
      } catch {
        return null;
      }
    },
    retry: false,
    staleTime: 30_000,
  });

  const login = async (email: string, password: string, rememberMe = false) => {
    const res = await apiRequest<{ user: UserProfile }>('/api/auth/login/', {
      method: 'POST',
      body: JSON.stringify({ email, password, remember_me: rememberMe }),
    });
    queryClient.setQueryData(['auth', 'me'], res);
    return res.user;
  };

  const register = async (
    email: string,
    password: string,
    fullName: string,
    confirmPassword = password,
    acceptTerms = true,
  ) => {
    const res = await apiRequest<RegisterOtpChallenge>('/api/auth/register/', {
      method: 'POST',
      body: JSON.stringify({
        email,
        password,
        confirm_password: confirmPassword,
        full_name: fullName,
        accept_terms: acceptTerms,
      }),
    });
    if (res.user && !res.requires_verification) {
      queryClient.setQueryData(['auth', 'me'], { user: res.user });
    }
    return res;
  };

  const verifyOtp = async (
    email: string,
    otp: string,
    purpose: 'register' | 'password_reset' = 'register',
  ) => {
    const res = await apiRequest<VerifyOtpResponse>('/api/auth/verify-otp/', {
      method: 'POST',
      body: JSON.stringify({ email, otp, purpose }),
    });
    if (res.user) {
      queryClient.setQueryData(['auth', 'me'], { user: res.user });
    }
    return res;
  };

  const resendOtp = async (
    email: string,
    purpose: 'register' | 'password_reset' = 'register',
  ) => {
    return apiRequest<RegisterOtpChallenge>('/api/auth/resend-otp/', {
      method: 'POST',
      body: JSON.stringify({ email, purpose }),
    });
  };

  const logout = async () => {
    await apiRequest<void>('/api/auth/logout/', { method: 'POST', body: '{}' });
    queryClient.setQueryData(['auth', 'me'], null);
    queryClient.removeQueries({ queryKey: ['documents'] });
  };

  const lastAppearanceSigRef = useRef<string>('');

  useEffect(() => {
    if (data?.user?.preferences) {
      const app = data.user.preferences.appearance_json || {
        theme_mode: data.user.preferences.ui_theme || 'light',
      };
      const sig = JSON.stringify(app);
      if (sig !== lastAppearanceSigRef.current) {
        lastAppearanceSigRef.current = sig;
        applyAppearanceToDom(app);
      }
    }
  }, [data?.user]);

  const refreshUser = async () => {
    await queryClient.invalidateQueries({ queryKey: ['auth', 'me'] });
  };

  return (
    <AuthContext.Provider
      value={{
        user: data?.user ?? null,
        isLoading,
        login,
        register,
        verifyOtp,
        resendOtp,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useOptionalAuth() {
  return useContext(AuthContext);
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
