// Left-hand navigation for the logged-in pages: full width on desktop, a slim icon rail on tablets.
// Phones use TopBar + TabBar instead (see layout.css)
import { NavLink, useLocation } from 'react-router';
import { AvatarFace } from '../util/avatar';
import { readSessionUser } from '../auth/session';
import { Brand } from './Brand';
import { Icon } from './Icon';
import { NAV, isOn } from './nav';

export function Sidebar() {
  const { pathname } = useLocation();
  const account = readSessionUser();
  const accountName = account?.username ?? 'Seller';
  const accountOpen = pathname === '/profile' || pathname === '/logout';

  return (
    <aside className="sidebar">
      <Brand />
      <nav className="nav" aria-label="Workspace">
        {NAV.map((item) => {
          const on = isOn(item, pathname);
          return (
            <NavLink
              key={item.path}
              to={item.path}
              className={on ? 'nav-item is-active' : 'nav-item'}
              aria-current={on ? 'page' : undefined}
              data-label={item.label}
            >
              <Icon name={item.icon} />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>
      <NavLink
        to="/profile"
        className={accountOpen ? 'account is-active' : 'account'}
        aria-current={accountOpen ? 'page' : undefined}
        data-label="Profile"
      >
        <AvatarFace userId={account?.id} name={accountName} className="account-initials" />
        <div className="account-copy">
          <p className="account-name">{accountName}</p>
          <p className="account-plan">Pro seller</p>
        </div>
        <Icon name="chevron-right" size={16} className="more" />
      </NavLink>
    </aside>
  );
}
