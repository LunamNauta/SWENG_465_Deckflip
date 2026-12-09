// Left-hand navigation for the logged-in pages: full width on desktop, a slim icon rail on tablets.
// Phones use TopBar + TabBar instead (see layout.css)
import { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router';
import { countWaitingOnYou, OFFERS_CHANGED } from '../api/offersApi';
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
  const [waitingOffers, setWaitingOffers] = useState(0);

  // Offers that need the user (an answer to give, or a message to read): checked when the sidebar appears, after every offer change in the app, and once a minute
  // so an answer from the other person shows up without a page change
  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      countWaitingOnYou()
        .then((count) => {
          if (!cancelled) setWaitingOffers(count);
        })
        .catch(() => {
          // Leave the count as it was. The Offers page shows the real state
        });
    };
    refresh();
    window.addEventListener(OFFERS_CHANGED, refresh);
    const timer = window.setInterval(refresh, 60_000);
    return () => {
      cancelled = true;
      window.removeEventListener(OFFERS_CHANGED, refresh);
      window.clearInterval(timer);
    };
  }, []);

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
              {item.showsWaitingOffers && waitingOffers > 0 ? (
                <strong className="nav-badge" title={`${waitingOffers} ${waitingOffers === 1 ? 'offer needs' : 'offers need'} you`}>{waitingOffers}</strong>
              ) : null}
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
