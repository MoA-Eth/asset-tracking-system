import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { AuthResponse, AuthUser, UserRole } from '../types/asset-management';
import { api, getErrorStatus } from '../api/client';

interface AuthContextType {
  user: AuthUser | null;
  token: string | null;
  role: UserRole;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (usernameOrEmail: string, password?: string) => Promise<void>;
  refreshSession: () => Promise<void>;
  logout: () => void;
  hasRole: (...roles: UserRole[]) => boolean;
  hasPermission: (permission: string) => boolean;
  canAccessTab: (tabId: string) => boolean;
  /** Why the user was signed out, shown on the login page */
  sessionNotice: string | null;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const TOKEN_KEY = 'moa_token';
const USER_KEY = 'moa_user';
/** Keycloak's sign-out address, kept after a sign-in through Keycloak so signing out here ends that session too */
const SSO_LOGOUT_KEY = 'moa_sso_logout';

const SSO_PROBLEMS: Record<string, string> = {
  failed: 'Signing in with your MoA account did not work. Please try again.',
  expired: 'That sign-in took too long. Please try again.',
  not_set_up: 'Your MoA account is not linked to an employee with access to this system. Ask your System Administrator.',
  off: 'Signing in with your MoA account is not set up here. Sign in with your email or employee ID.',
};

/** The one-time ticket, or the reason it failed, that Keycloak's sign-in brings back in the address; removed from it */
function takeSsoResult(): { ticket?: string; problem?: string } {
  const params = new URLSearchParams(window.location.search);
  const ticket = params.get('sso') ?? undefined;
  const problem = params.get('sso_error') ?? undefined;
  if (ticket || problem) {
    params.delete('sso');
    params.delete('sso_error');
    const rest = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${rest ? `?${rest}` : ''}${window.location.hash}`);
  }
  return { ticket, problem };
}

let ssoStart: { problem?: string; exchange?: Promise<AuthResponse & { logoutUrl: string | null }> } | null = null;
/** Read once when the app opens (effects can run twice in development), and the ticket swapped only once */
function ssoResultOnce() {
  if (!ssoStart) {
    const { ticket, problem } = takeSsoResult();
    ssoStart = { problem, exchange: ticket ? api.ssoExchange(ticket) : undefined };
  }
  return ssoStart;
}

export const normalizeRole = (r: any): UserRole => {
  if (!r) return UserRole.MANAGER;
  if (r === 'TOP_MANAGEMENT' || r === 'manager' || r === 'MANAGER') {
    return UserRole.MANAGER;
  }
  return r as UserRole;
};

export const normalizeUser = (u: any): AuthUser | null => {
  if (!u) return null;
  return {
    ...u,
    role: normalizeRole(u.role),
  };
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(() => {
    const saved = localStorage.getItem(USER_KEY);
    if (saved) {
      try {
        return normalizeUser(JSON.parse(saved));
      } catch {
        return null;
      }
    }
    return null;
  });

  const [token, setToken] = useState<string | null>(() => {
    return localStorage.getItem(TOKEN_KEY);
  });

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const refreshVersion = useRef(0);
  /** Ends the session on this machine (also when it has expired or was ended elsewhere) */
  const clearSession = useCallback(() => {
    setUser(null);
    setToken(null);
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem('moa_active_tab');
    localStorage.removeItem(SSO_LOGOUT_KEY);
  }, []);

  /** Signing out: after a Keycloak sign-in, Keycloak's session ends too, so the next person on this computer isn't signed in */
  const logout = useCallback(() => {
    const keycloakLogout = localStorage.getItem(SSO_LOGOUT_KEY);
    clearSession();
    if (keycloakLogout) window.location.assign(keycloakLogout);
  }, [clearSession]);

  const startSession = useCallback((res: { user: AuthUser; token: string }) => {
    setSessionNotice(null);
    const normalizedUser = normalizeUser(res.user);
    setUser(normalizedUser);
    setToken(res.token);
    localStorage.setItem(TOKEN_KEY, res.token);
    if (normalizedUser) {
      localStorage.setItem(USER_KEY, JSON.stringify(normalizedUser));
    }
    localStorage.removeItem('moa_active_tab');
  }, []);

  const refreshSession = useCallback(async () => {
    const savedToken = localStorage.getItem(TOKEN_KEY);
    if (!savedToken) { setIsLoading(false); return; }
    const version = ++refreshVersion.current;
    try {
      const currentUser = normalizeUser(await api.getMe());
      if (localStorage.getItem(TOKEN_KEY) !== savedToken || version !== refreshVersion.current) return;
      setUser(currentUser);
      if (currentUser) localStorage.setItem(USER_KEY, JSON.stringify(currentUser));
    } catch (err: any) {
      const status = getErrorStatus(err);
      if ((status === 401 || status === 404) && localStorage.getItem(TOKEN_KEY) === savedToken && version === refreshVersion.current) {
        clearSession();
        setSessionNotice('Your session has ended. Please sign in again.');
      }
    } finally {
      if (version === refreshVersion.current) setIsLoading(false);
    }
  }, [clearSession]);

  useEffect(() => {
    const { exchange, problem } = ssoResultOnce();
    if (exchange) {
      exchange
        .then((res) => {
          startSession(res);
          if (res.logoutUrl) localStorage.setItem(SSO_LOGOUT_KEY, res.logoutUrl);
        })
        .catch((err: any) => setSessionNotice(err?.message || SSO_PROBLEMS.failed))
        .finally(() => void refreshSession());
    } else {
      if (problem) setSessionNotice(SSO_PROBLEMS[problem] ?? SSO_PROBLEMS.failed);
      void refreshSession();
    }
    const onFocus = () => { void refreshSession(); };
    const onVisible = () => { if (document.visibilityState === 'visible') onFocus(); };
    const timer = window.setInterval(onVisible, 30000);
    window.addEventListener('focus', onFocus);
    window.addEventListener('moa_access_changed', onFocus);
    window.addEventListener('moa_session_expired', clearSession);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('moa_access_changed', onFocus);
      window.removeEventListener('moa_session_expired', clearSession);
      document.removeEventListener('visibilitychange', onVisible);
    };
    // Runs once, when the app opens: the ticket in the address can be used only once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const login = async (usernameOrEmail: string, password?: string) => {
    const res = await api.login({ usernameOrEmail, password });
    localStorage.removeItem(SSO_LOGOUT_KEY);
    startSession(res);
  };

  const hasRole = (...roles: UserRole[]): boolean => {
    if (!user) return false;
    const current = normalizeRole(user.role);
    if (current === UserRole.SUPER_ADMIN) return true;
    return roles.map(normalizeRole).includes(current);
  };

  const hasPermission = useCallback((permission: string): boolean => {
    if (user?.role === UserRole.SUPER_ADMIN) return true;
    return !!user?.permissions?.includes(permission);
  }, [user?.permissions, user?.role]);

  const canAccessTab = useCallback((tabId: string): boolean => {
    if (user?.role === UserRole.SUPER_ADMIN) return true;
    return !!user?.allowedTabs?.includes(tabId);
  }, [user?.allowedTabs, user?.role]);

  const value: AuthContextType = {
    user,
    token,
    role: normalizeRole(user?.role),
    isAuthenticated: !!user && !!token,
    isLoading,
    login,
    refreshSession,
    logout,
    hasRole,
    hasPermission,
    canAccessTab,
    sessionNotice,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
