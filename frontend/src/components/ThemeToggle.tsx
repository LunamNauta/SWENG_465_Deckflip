// Light / dark switch. The choice is saved by util/theme.ts; the 'deckflip-theme' event keeps every toggle in sync
import { useEffect, useState } from 'react';
import { applyTheme, readTheme } from '../util/theme';
import type { Theme } from '../util/theme';
import { Icon } from './Icon';

export function ThemeToggle({ withLabel = false }: { withLabel?: boolean }) {
  const [theme, setTheme] = useState<Theme>(readTheme);

  useEffect(() => {
    const sync = () => setTheme(readTheme());
    window.addEventListener('deckflip-theme', sync);
    return () => window.removeEventListener('deckflip-theme', sync);
  }, []);

  const next: Theme = theme === 'dark' ? 'light' : 'dark';
  const label = next === 'light' ? 'Light mode' : 'Dark mode';

  return (
    <button
      className={withLabel ? 'btn theme-toggle' : 'icon-btn theme-toggle'}
      type="button"
      aria-pressed={theme === 'light'}
      aria-label={withLabel ? undefined : `Switch to ${label.toLowerCase()}`}
      title={withLabel ? undefined : `Switch to ${label.toLowerCase()}`}
      onClick={() => applyTheme(next)}
    >
      <span className="theme-icon" data-theme-now={theme}>
        <Icon name="sun" className="theme-sun" />
        <Icon name="moon" className="theme-moon" />
      </span>
      {withLabel ? label : null}
    </button>
  );
}
