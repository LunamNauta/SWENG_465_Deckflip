import { initials, readSessionUser } from '../session';
import { NAV_FOR } from '../types';
import type { NavId } from '../types';
import { useWorkspace } from '../workspace';

const NAV: { id: NavId; label: string; icon: string }[] = [
  { id: 'overview', label: 'Overview', icon: '/assets/icon-overview.svg' },
  // Integrations is hidden for now (may be removed later). Uncomment to bring it back
  // { id: 'integrations', label: 'Integrations', icon: '/assets/icon-integrations.svg' },
  { id: 'analytics', label: 'Analytics', icon: '/assets/icon-analytics.svg' },
  { id: 'inventory', label: 'Inventory', icon: '/assets/icon-inventory.svg' },
  { id: 'drafts', label: 'Drafts', icon: '/assets/icon-drafts.svg' },
  { id: 'scanner', label: 'Scanner', icon: '/assets/icon-scanner.svg' },
];

export function Sidebar() {
  const { view, open } = useWorkspace();
  const active = NAV_FOR[view];
  const account = readSessionUser();
  const accountName = account?.username ?? 'Seller';
  const accountOpen = view === 'profile' || view === 'logout';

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
          const on = item.id === active;
          return (
            <button
              key={item.id}
              className={on ? 'nav-item is-active' : 'nav-item'}
              type="button"
              aria-current={on ? 'page' : undefined}
              onClick={() => open(item.id)}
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
        onClick={() => open('profile')}
      >
        <span className="account-initials" aria-hidden="true">{initials(accountName)}</span>
        <div>
          <p className="account-name">{accountName}</p>
          <p className="account-plan">Pro seller</p>
        </div>
        <img className="more" src="/assets/more.svg" alt="" width={16} height={16} />
      </button>
    </aside>
  );
}
