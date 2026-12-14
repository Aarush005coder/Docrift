import { createContext, useContext, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '../../services/apiClient';
import type { UserProfile } from '../../types/docupolish';

interface AuthContextValue {
  user: UserProfile | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<UserProfile>;
  register: (email: string, password: string, fullName: string) => Promise<UserProfile>;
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

  const login = async (email: string, password: string) => {
    const res = await apiRequest<{ user: UserProfile }>('/api/auth/login/', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    queryClient.setQueryData(['auth', 'me'], res);
    return res.user;
  };

  const register = async (email: string, password: string, fullName: string) => {
    const res = await apiRequest<{ user: UserProfile }>('/api/auth/register/', {
      method: 'POST',
      body: JSON.stringify({ email, password, full_name: fullName }),
    });
    queryClient.setQueryData(['auth', 'me'], res);
    return res.user;
  };

  const logout = async () => {
    await apiRequest<void>('/api/auth/logout/', { method: 'POST', body: '{}' });
    queryClient.setQueryData(['auth', 'me'], null);
    queryClient.removeQueries({ queryKey: ['documents'] });
  };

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
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
