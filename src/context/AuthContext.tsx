import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { api, UNAUTHORIZED_EVENT } from '../lib/api';
import type { AuthUser } from '../types';

interface AuthContextValue {
  user: AuthUser | null;
  checking: boolean;
  login: (username: string, password: string) => Promise<AuthUser>;
  loginCustomer: (email: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  updateUser: (user: AuthUser) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let mounted = true;
    api<{ user: AuthUser | null }>('/api/auth/me')
      .then((data) => {
        if (mounted) {
          setUser(data.user ? { ...data.user, role: data.user.role ?? (data.user.username ? 'admin' : 'customer') } : null);
        }
      })
      .catch(() => {
        if (mounted) setUser(null);
      })
      .finally(() => {
        if (mounted) setChecking(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const handleUnauthorized = () => setUser(null);
    window.addEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const data = await api<{ user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    const user = { ...data.user, role: 'admin' as const };
    setUser(user);
    return user;
  }, []);

  const loginCustomer = useCallback(async (email: string, password: string) => {
    const data = await api<{ user: AuthUser }>('/api/account/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
    } catch {
      // even if the session has already expired, clear the local state
    } finally {
      setUser(null);
    }
  }, []);

  const updateUser = useCallback((nextUser: AuthUser) => setUser(nextUser), []);

  const value = useMemo<AuthContextValue>(
    () => ({ user, checking, login, loginCustomer, logout, updateUser }),
    [user, checking, login, loginCustomer, logout, updateUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
