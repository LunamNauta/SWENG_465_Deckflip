// Tracks whether the user is signed in, and checks the saved token with the backend once on load
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiError, apiRequest, TOKEN_KEY } from '../../api/apiHelper';
import type { User, VerifyResponse } from '../../types/users';

interface AuthValue {
  isAuthenticated: boolean;
  loading: boolean; // True while the saved token is being checked with the backend
  login: (token: string, user: User) => void;
  logout: () => void;
}

// localStorage key for the signed-in user that sign in / sign up saves
const USER_KEY = 'user';

const AuthContext = createContext<AuthValue | null>(null);

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}

// True if a token and user are saved. localStorage can hold the text 'null' or 'undefined', so those don't count
function hasSavedSession(): boolean {
  const token = localStorage.getItem(TOKEN_KEY);
  const user = localStorage.getItem(USER_KEY);

  const hasValidToken = token && token !== 'null' && token !== 'undefined';
  const hasValidUser = user && user !== 'null' && user !== 'undefined';

  return Boolean(hasValidToken && hasValidUser);
}

// Only checks the session and stores the result. RequireAuth does the redirecting
export function AuthProvider({ children }: { children: ReactNode }) {
  const [isAuthenticated, setIsAuthenticated] = useState(hasSavedSession);
  const [loading, setLoading] = useState(hasSavedSession); // Nothing to check without a saved session

  // Save the session from sign in / sign up
  const login = useCallback((token: string, user: User) => {
    localStorage.setItem(USER_KEY, JSON.stringify(user));
    localStorage.setItem(TOKEN_KEY, token);
    setIsAuthenticated(true);
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    setIsAuthenticated(false);
  }, []);

  // Ask the backend whether the saved token is still valid, once on load
  useEffect(() => {
    if (!hasSavedSession()) return;

    let cancelled = false;

    apiRequest<VerifyResponse>('/api/users/verify')
      .catch((err: unknown) => {
        if (cancelled) return;
        // The backend rejected the token (expired, forged, ...), so wipe it
        if (err instanceof ApiError) logout();
        // The backend couldn't be reached. Keep the saved session
        else console.error('Session verification failed', err);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [logout]);

  const value = useMemo(
    () => ({ isAuthenticated, loading, login, logout }),
    [isAuthenticated, loading, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
