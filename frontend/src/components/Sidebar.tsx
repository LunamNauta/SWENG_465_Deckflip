// Left-hand navigation for the logged-in pages. Highlights the item for the current page
import { useLocation, useNavigate } from 'react-router';
import { AvatarFace } from '../util/avatar';
import { readSessionUser } from '../auth/session';

interface NavItem {
  path: string;
  label: string;
  icon: string;
  also?: string[]; // Pages without their own sidebar item that highlight this one
}

const NAV: NavItem[] = [
  { path: '/search', label: 'Search', icon: '/assets/search.svg' },
  // A public page, so it opens without the sidebar. Its header has a Back to dashboard button
  { path: '/sellers', label: 'Sellers', icon: '/assets/icon-sellers.svg' },
  { path: '/overview', label: 'Overview', icon: '/assets/house.svg', also: ['/fulfillment'] },
  // Integrations is hidden for now (may be removed later). Uncomment to bring it back
  // { path: '/integrations', label: 'Integrations', icon: '/assets/icon-integrations.svg' },
  { path: '/analytics', label: 'Analytics', icon: '/assets/icon-analytics.svg' },
  { path: '/inventory', label: 'Inventory', icon: '/assets/icon-inventory.svg' },
  { path: '/drafts', label: 'Drafts', icon: '/assets/icon-drafts.svg' },
  { path: '/scanner', label: 'Scanner', icon: '/assets/icon-scanner.svg', also: ['/editor', '/pricing', '/publisher'] },
];

export function Sidebar() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const account = readSessionUser();
  const accountName = account?.username ?? 'Seller';
  const accountOpen = pathname === '/profile' || pathname === '/logout';

  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark">
          <div className="brand-logo">
            <img src="/assets/logo.png" alt="The DeckFlip website logo" width={18} height={16} />
          </div>
        </div>
        <div className="brand-copy">
          <p className="brand-name">DECK FLIP</p>
          <p className="brand-sub">SELLER WORKSPACE</p>
        </div>
      </div>
      <nav className="nav" aria-label="Workspace">
        {NAV.map((item) => {
          const on = item.path === pathname || (item.also?.includes(pathname) ?? false);
          return (
            <button
              key={item.path}
              className={on ? 'nav-item is-active' : 'nav-item'}
              type="button"
              aria-current={on ? 'page' : undefined}
              onClick={() => navigate(item.path)}
            >
              <img src={item.icon} alt="" width={18} height={18} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
      <button
        className={accountOpen ? 'account is-active' : 'account'}
        type="button"
        aria-current={accountOpen ? 'page' : undefined}
        onClick={() => navigate('/profile')}
      >
        <AvatarFace userId={account?.id} name={accountName} className="account-initials" />
        <div>
          <p className="account-name">{accountName}</p>
          <p className="account-plan">Pro seller</p>
        </div>
        <img className="more" src="/assets/more.svg" alt="" width={16} height={16} />
      </button>
    </aside>
  );
}
