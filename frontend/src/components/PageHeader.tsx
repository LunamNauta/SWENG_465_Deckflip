// Title bar at the top of every logged-in screen. Sets the browser tab title, and tells the phone's top bar which screen is open
import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { ThemeToggle } from './ThemeToggle';
import { useUi } from './UiContext';
import { Icon } from './Icon';

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle: string; actions?: ReactNode }) {
  const { help, notify, setPage } = useUi();

  useEffect(() => {
    document.title = `${title} · Deck Flip`;
    setPage(title);
  }, [title, setPage]);

  return (
    <header className="page-header">
      <div className="page-title">
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      <div className="header-actions">
        {actions}
        <ThemeToggle />
        <button className="icon-btn" type="button" aria-label="Help for this page" title="Help" onClick={() => help(title, subtitle)}>
          <Icon name="help" />
        </button>
        <button className="icon-btn notify" type="button" aria-label="Notifications" title="Notifications" onClick={notify}>
          <Icon name="bell" />
        </button>
      </div>
    </header>
  );
}
