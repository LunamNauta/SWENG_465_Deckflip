// Guards logged-in pages: shows nothing while the session is checked, sends signed-out users to /signin.
// The page they asked for rides along, so signing in takes them back to it
import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { signInThenReturnTo } from '../util/returnPath';
import { useAuth } from './AuthContext';

export function RequireAuth({ children }: { children: ReactNode }) {
  const { isAuthenticated, loading } = useAuth();
  const location = useLocation();

  if (loading) return null;
  if (!isAuthenticated) return <Navigate to="/signin" replace state={signInThenReturnTo(location.pathname + location.search)} />;

  return <>{children}</>;
}
