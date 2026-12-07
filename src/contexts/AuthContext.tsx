import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ApiError, apiFetch } from '../lib/apiClient';

export type UserRole = 'admin' | 'operator';

export const ACTIVE_SESSION_STORAGE_KEY = 'simkop_active_session_id';
const HEARTBEAT_INTERVAL_MS = 5 * 60 * 1000;
const SESSION_REVOKED_MSG =
  'Sesi Anda telah berakhir atau digunakan di perangkat lain. Silakan login kembali.';

function getStoredSessionId(): string | null {
  try {
    return typeof sessionStorage !== 'undefined'
      ? sessionStorage.getItem(ACTIVE_SESSION_STORAGE_KEY)
      : null;
  } catch {
    return null;
  }
}

function setStoredSessionId(sessionId: string | null | undefined): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    if (sessionId) {
      sessionStorage.setItem(ACTIVE_SESSION_STORAGE_KEY, sessionId);
    } else {
      sessionStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY);
    }
  } catch {
    // ignore storage restriction
  }
}

export interface AuthUser {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  can_access_pos: boolean;
  can_access_opname: boolean;
  opname_only: boolean;
  restrictions: string[];
  active_session_id?: string | null;
}

export interface SetupAdminPayload {
  full_name: string;
  email: string;
  password: string;
}

export interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  sessionError: string | null;
  login: (email: string, password: string) => Promise<AuthUser>;
  setupAdmin: (payload: SetupAdminPayload) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<AuthUser | null>;
  verifySession: () => Promise<boolean>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function normalizeAuthUser(raw: Partial<AuthUser> & { opname_only_login?: boolean }): AuthUser {
  return {
    id: String(raw.id ?? ''),
    email: String(raw.email ?? ''),
    full_name: String(raw.full_name ?? ''),
    role: raw.role === 'admin' ? 'admin' : 'operator',
    is_active: raw.is_active !== false,
    can_access_pos: raw.can_access_pos !== false,
    can_access_opname: raw.can_access_opname !== false,
    opname_only: Boolean(raw.opname_only ?? raw.opname_only_login ?? false),
    restrictions: Array.isArray(raw.restrictions) ? raw.restrictions : [],
    active_session_id: raw.active_session_id ?? null,
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [sessionError, setSessionError] = useState<string | null>(null);

  const applyAuthenticatedUser = useCallback((rawUser: AuthUser): boolean => {
    const normalized = normalizeAuthUser(rawUser);
    const localSid = getStoredSessionId();
    if (localSid && normalized.active_session_id && localSid !== normalized.active_session_id) {
      setStoredSessionId(null);
      setUser(null);
      setSessionError(SESSION_REVOKED_MSG);
      return false;
    }
    if (normalized.active_session_id) {
      setStoredSessionId(normalized.active_session_id);
    }
    setSessionError(null);
    setUser(normalized);
    return true;
  }, []);

  const refreshUser = useCallback(async (): Promise<AuthUser | null> => {
    try {
      const data = await apiFetch<{ user?: AuthUser }>('/api/auth/me', {
        method: 'GET',
      });
      if (data?.user) {
        const ok = applyAuthenticatedUser(data.user);
        return ok ? normalizeAuthUser(data.user) : null;
      }
      setStoredSessionId(null);
      setUser(null);
      return null;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setStoredSessionId(null);
        setSessionError(err.message || SESSION_REVOKED_MSG);
        setUser(null);
        return null;
      }
      setUser(null);
      return null;
    }
  }, [applyAuthenticatedUser]);

  const verifySession = useCallback(async (): Promise<boolean> => {
    try {
      const data = await apiFetch<{ ok?: boolean; session_id?: string | null }>(
        '/api/auth/heartbeat',
        {
          method: 'POST',
        }
      );
      const localSid = getStoredSessionId();
      if (localSid && data?.session_id && data.session_id !== localSid) {
        setStoredSessionId(null);
        setSessionError(SESSION_REVOKED_MSG);
        setUser(null);
        return false;
      }
      if (data?.session_id && !localSid) {
        setStoredSessionId(data.session_id);
      }
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setStoredSessionId(null);
        setSessionError(err.message || SESSION_REVOKED_MSG);
        setUser(null);
        return false;
      }
      // Jangan paksa logout saat koneksi offline sementara
      return true;
    }
  }, []);

  useEffect(() => {
    let active = true;

    async function bootstrapSession() {
      try {
        const data = await apiFetch<{ user?: AuthUser }>('/api/auth/me', {
          method: 'GET',
        });
        if (!active) return;
        if (data?.user) {
          applyAuthenticatedUser(data.user);
        } else {
          setUser(null);
        }
      } catch (err) {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          const hadLocalSession = Boolean(getStoredSessionId());
          setStoredSessionId(null);
          if (hadLocalSession) {
            setSessionError(err.message || SESSION_REVOKED_MSG);
          }
        } else {
          console.warn('Gagal memeriksa sesi autentikasi:', err);
        }
        setUser(null);
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    bootstrapSession();

    return () => {
      active = false;
    };
  }, [applyAuthenticatedUser]);

  useEffect(() => {
    if (!user) return;

    const timer = setInterval(() => {
      verifySession();
    }, HEARTBEAT_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        verifySession();
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    return () => {
      clearInterval(timer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, [user, verifySession]);

  const login = useCallback(async (email: string, password: string): Promise<AuthUser> => {
    const deviceInfo =
      typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 200) : 'Browser';
    const data = await apiFetch<{ user: AuthUser; session_id?: string | null }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password, device_info: deviceInfo }),
    });
    const normalized = normalizeAuthUser(data.user);
    const sid = data.session_id || normalized.active_session_id;
    setStoredSessionId(sid ?? null);
    setSessionError(null);
    setUser(normalized);
    return normalized;
  }, []);

  const setupAdmin = useCallback(async (payload: SetupAdminPayload): Promise<AuthUser> => {
    const data = await apiFetch<{ user: AuthUser; session_id?: string | null }>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const normalized = normalizeAuthUser(data.user);
    setStoredSessionId(data.session_id ?? normalized.active_session_id ?? null);
    setSessionError(null);
    setUser(normalized);
    return normalized;
  }, []);

  const logout = useCallback(async (): Promise<void> => {
    try {
      await apiFetch<{ ok?: boolean }>('/api/auth/logout', {
        method: 'POST',
      });
    } catch {
      // Tetap bersihkan state lokal meskipun permintaan logout gagal
    } finally {
      setStoredSessionId(null);
      setSessionError(null);
      setUser(null);
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      sessionError,
      login,
      setupAdmin,
      logout,
      refreshUser,
      verifySession,
    }),
    [user, loading, sessionError, login, setupAdmin, logout, refreshUser, verifySession]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth harus digunakan di dalam <AuthProvider>.');
  }
  return ctx;
}

export function useOptionalAuth(): AuthContextValue | null {
  return useContext(AuthContext);
}
