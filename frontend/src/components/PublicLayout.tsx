// Layout for the public pages anyone can open, signed in or not: Sellers and each seller's storefront.
// No sidebar, since a visitor may not have an account. The sign-in page's brand bar instead, with a way in or back
import { Link, Outlet, useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { ThemeToggle } from './ThemeToggle';

export function PublicLayout() {
  const navigate = useNavigate();
  const { isAuthenticated, loading } = useAuth();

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
          {/* Nothing while the saved session is still being checked, so the button doesn't flip from one to the other */}
          {loading ? null : isAuthenticated ? (
            <button className="btn" type="button" onClick={() => navigate('/overview')}>Back to dashboard</button>
          ) : (
            <button className="btn btn-primary" type="button" onClick={() => navigate('/signin')}>Sign in</button>
          )}
        </div>
      </header>
      <main className="public-main">
        <Outlet />
      </main>
    </div>
  );
}
