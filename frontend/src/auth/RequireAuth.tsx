// Guards logged-in pages: shows nothing while the session is checked, sends signed-out users to /signin
import type { ReactNode } from 'react';
import { Navigate } from 'react-router';
import { useAuth } from './AuthContext';

export function RequireAuth({ children }: { children: ReactNode }) {
  const { isAuthenticated, loading } = useAuth();

  if (loading) return null;
  if (!isAuthenticated) return <Navigate to="/signin" replace />;

  return <>{children}</>;
}
