// Phone-only bottom tab bar with a centre "add card" button and a More sheet for the rest
import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router';
import { AvatarFace } from '../util/avatar';
import { readSessionUser } from '../auth/session';
import { Icon } from './Icon';
import { ADD_CARD, MORE, TABS, isOn } from './nav';
import { ThemeToggle } from './ThemeToggle';

export function TabBar() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [moreOpen, setMoreOpen] = useState(false);
  const sheetRef = useRef<HTMLDialogElement>(null);
  const account = readSessionUser();
  const accountName = account?.username ?? 'Seller';

  useEffect(() => {
    const dialog = sheetRef.current;
    if (!dialog) return;
    if (moreOpen && !dialog.open) dialog.showModal();
    if (!moreOpen && dialog.open) dialog.close();
  }, [moreOpen]);

  // Moving to another page closes the sheet
  useEffect(() => setMoreOpen(false), [pathname]);

  const moreActive = MORE.some((item) => isOn(item, pathname)) || pathname === '/profile';
  const addActive = isOn(ADD_CARD, pathname);

  function go(path: string) {
    setMoreOpen(false);
    navigate(path);
  }

  return (
    <>
      <nav className="tabbar" aria-label="Workspace">
        {TABS.slice(0, 2).map((item) => (
          <TabLink key={item.path} item={item} active={isOn(item, pathname)} />
        ))}
        <NavLink to={ADD_CARD.path} className={addActive ? 'tab tab-add is-active' : 'tab tab-add'} aria-current={addActive ? 'page' : undefined}>
          <span className="tab-add-disc"><Icon name="scan" size={24} /></span>
          <span className="tab-label">Add card</span>
        </NavLink>
        <TabLink item={TABS[2] as (typeof TABS)[number]} active={isOn(TABS[2] as (typeof TABS)[number], pathname)} />
        <button className={moreActive ? 'tab is-active' : 'tab'} type="button" aria-haspopup="dialog" onClick={() => setMoreOpen(true)}>
          <Icon name="more" size={22} />
          <span className="tab-label">More</span>
        </button>
      </nav>

      <dialog
        ref={sheetRef}
        className="sheet"
        aria-label="More"
        onClose={() => setMoreOpen(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        <div className="sheet-grip" aria-hidden="true" />
        <button className="sheet-account" type="button" onClick={() => go('/profile')}>
          <AvatarFace userId={account?.id} name={accountName} className="account-initials" />
          <span className="account-copy">
            <span className="account-name">{accountName}</span>
            <span className="account-plan">View profile and settings</span>
          </span>
          <Icon name="chevron-right" size={16} />
        </button>
        <ul className="sheet-list">
          {MORE.map((item) => (
            <li key={item.path}>
              <button type="button" className={isOn(item, pathname) ? 'sheet-item is-active' : 'sheet-item'} onClick={() => go(item.path)}>
                <Icon name={item.icon} />
                <span>{item.label}</span>
                <Icon name="chevron-right" size={16} className="more" />
              </button>
            </li>
          ))}
          <li>
            <button type="button" className="sheet-item is-danger" onClick={() => go('/logout')}>
              <Icon name="logout" />
              <span>Sign out</span>
            </button>
          </li>
        </ul>
        <div className="sheet-foot">
          <ThemeToggle withLabel />
          <button className="btn" type="button" onClick={() => setMoreOpen(false)}>Close</button>
        </div>
      </dialog>
    </>
  );
}

function TabLink({ item, active }: { item: (typeof TABS)[number]; active: boolean }) {
  return (
    <NavLink to={item.path} className={active ? 'tab is-active' : 'tab'} aria-current={active ? 'page' : undefined}>
      <Icon name={item.icon} size={22} />
      <span className="tab-label">{item.label}</span>
    </NavLink>
  );
}
