import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, getStoredToken, setStoredToken } from '../api/client';
import type { User, UserRole } from '../types';

const FALLBACK_ROLE_PERMISSIONS: Record<UserRole, string[]> = {
  POLICE: ['case.create', 'case.expedite'],
  NURSE: [
    'case.view_all',
    'case.create',
    'case.receive',
    'case.assign_doctor',
    'case.request_info',
    'case.ready_deliver',
    'case.expedite',
    'duty.manage',
    'users.manage',
    'settings.manage',
  ],
  DOCTOR: ['case.write_opinion', 'case.request_info', 'duty.manage'],
  ADMIN: [
    'case.view_all',
    'case.create',
    'case.receive',
    'case.assign_doctor',
    'case.write_opinion',
    'case.request_info',
    'case.ready_deliver',
    'case.expedite',
    'duty.manage',
    'users.manage',
    'settings.manage',
  ],
};

interface AuthContextValue {
  user: User | null;
  token: string | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<User>;
  logout: () => void;
  refreshUser: () => Promise<void>;
  hasPermission: (key: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(() => getStoredToken());
  const [loading, setLoading] = useState<boolean>(() => Boolean(getStoredToken()));

  const refreshUser = useCallback(async () => {
    const currentToken = getStoredToken();
    if (!currentToken) {
      setUser(null);
      setToken(null);
      setLoading(false);
      return;
    }
    try {
      const res = await api.me();
      setUser(res.user);
      setToken(currentToken);
    } catch {
      setStoredToken(null);
      setUser(null);
      setToken(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const login = useCallback(async (username: string, password: string) => {
    const res = await api.login(username, password);
    setStoredToken(res.token);
    setToken(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const logout = useCallback(() => {
    setStoredToken(null);
    setToken(null);
    setUser(null);
  }, []);

  const hasPermission = useCallback(
    (key: string): boolean => {
      if (!user) return false;
      if (Array.isArray(user.permissions)) {
        return user.permissions.includes(key);
      }
      const fallback = FALLBACK_ROLE_PERMISSIONS[user.role] || [];
      if (user.custom_permissions && typeof user.custom_permissions[key] === 'boolean') {
        return user.custom_permissions[key];
      }
      return fallback.includes(key);
    },
    [user]
  );

  return (
    <AuthContext.Provider value={{ user, token, loading, login, logout, refreshUser, hasPermission }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
