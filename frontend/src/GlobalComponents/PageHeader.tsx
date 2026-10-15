// Title bar at the top of every logged-in screen, with the Help and Notifications buttons
import { ThemeToggle } from './ThemeToggle';
import { useUi } from './UiContext';

export function PageHeader({ title, subtitle }: { title: string; subtitle: string }) {
  const { help, notify } = useUi();

  return (
    <header className="page-header">
      <div>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      <div className="header-actions">
        <ThemeToggle />
        <button className="btn help" type="button" onClick={() => help(title, subtitle)}>Help</button>
        <button className="icon-btn notify" type="button" aria-label="Notifications" onClick={notify}>
          <img src="/assets/bell.svg" alt="" width={18} height={18} />
        </button>
      </div>
    </header>
  );
}
