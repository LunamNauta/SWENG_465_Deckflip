// Layout for the public pages anyone can open, signed in or not: Sellers and each seller's storefront.
// Signed in, they get the app's sidebar (desktop) and top bar + tab bar (phone), like every other page.
// A visitor without an account gets the sign-in page's brand bar instead, with a Sign in button
import { Link, Outlet, useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { AppLayout } from './AppLayout';
import { ThemeToggle } from './ThemeToggle';

export function PublicLayout() {
  const navigate = useNavigate();
  const { isAuthenticated, loading } = useAuth();

  // Nothing while the saved session is still being checked, so the page doesn't flip from one layout to the other
  if (loading) return null;
  // AppLayout's <Outlet /> shows the page (Sellers or Storefront), the same as for the logged-in routes
  if (isAuthenticated) return <AppLayout />;

  return (
    <div className="gate">
      <header className="gate-bar public-bar">
        <Link className="brand public-brand" to="/sellers" aria-label="Deckflip sellers">
          <div className="brand-mark">
            <div className="brand-logo">
              <img src="/assets/logo.png" alt="" width={18} height={16} />
            </div>
          </div>
          <div className="brand-copy">
            <p className="brand-name">DECK FLIP</p>
            <p className="brand-sub">SELLER WORKSPACE</p>
          </div>
        </Link>
        <div className="public-actions">
          <ThemeToggle />
          <button className="btn btn-primary" type="button" onClick={() => navigate('/signin')}>Sign in</button>
        </div>
      </header>
      <main className="public-main">
        <Outlet />
      </main>
    </div>
  );
}
