// Phone-only top bar: brand, the title of the open screen, and the quick actions
import { Brand } from './Brand';
import { Icon } from './Icon';
import { ThemeToggle } from './ThemeToggle';
import { useUi } from './UiContext';

export function TopBar() {
  const { page, help, notify } = useUi();

  return (
    <div className="topbar">
      <Brand compact />
      <p className="topbar-title" aria-hidden="true">{page}</p>
      <div className="topbar-actions">
        <ThemeToggle />
        <button className="icon-btn" type="button" aria-label="Help for this page" onClick={() => help(page || 'Help', 'Open a card to see its price history, or add a card with the scan button.')}>
          <Icon name="help" />
        </button>
        <button className="icon-btn" type="button" aria-label="Notifications" onClick={notify}>
          <Icon name="bell" />
        </button>
      </div>
    </div>
  );
}
