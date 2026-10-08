// Tracks whether the user is signed in, and checks the saved token with the backend once on load
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { restoreSession, revokeRefreshToken } from '../../api/apiHelper';
import { clearSession, hasSession, readRefreshToken, saveSession } from '../../session';
import type { AuthResponse } from '../../types/users';

interface AuthValue {
  isAuthenticated: boolean;
  loading: boolean; // True while the saved token is being checked with the backend
  login: (session: AuthResponse, remember: boolean) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthValue | null>(null);

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}

// Only checks the session and stores the result. RequireAuth does the redirecting
export function AuthProvider({ children }: { children: ReactNode }) {
  const [isAuthenticated, setIsAuthenticated] = useState(hasSession);
  const [loading, setLoading] = useState(hasSession() || Boolean(readRefreshToken()));

  // Save the session from sign in / sign up. remember keeps it after the browser closes
  const login = useCallback((session: AuthResponse, remember: boolean) => {
    saveSession(session, remember);
    setIsAuthenticated(true);
  }, []);

  const logout = useCallback(() => {
    const refreshToken = readRefreshToken()?.token;
    clearSession();
    setIsAuthenticated(false);
    if (refreshToken) revokeRefreshToken(refreshToken);
  }, []);

  useEffect(() => {
    const onExpired = () => setIsAuthenticated(false);
    window.addEventListener('deckflip-session-expired', onExpired);
    return () => window.removeEventListener('deckflip-session-expired', onExpired);
  }, []);

  // Ask the backend whether the saved token is still valid, once on load.
  // An expired access token is renewed with the refresh token before the user is signed out.
  useEffect(() => {
    if (!hasSession() && !readRefreshToken()) return;

    let cancelled = false;

    restoreSession()
      .then((result) => {
        if (cancelled || result === 'offline') return;
        setIsAuthenticated(result === 'ok');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const value = useMemo(
    () => ({ isAuthenticated, loading, login, logout }),
    [isAuthenticated, loading, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
