import { useEffect, useState } from 'react';
import { applyTheme, readTheme } from '../theme';
import type { Theme } from '../theme';

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(readTheme);

  useEffect(() => {
    const sync = () => setTheme(readTheme());
    window.addEventListener('deckflip-theme', sync);
    return () => window.removeEventListener('deckflip-theme', sync);
  }, []);

  const next: Theme = theme === 'dark' ? 'light' : 'dark';

  return (
    <button
      className="btn theme-toggle"
      type="button"
      aria-pressed={theme === 'light'}
      onClick={() => applyTheme(next)}
    >
      {next === 'light' ? 'Light mode' : 'Dark mode'}
    </button>
  );
}
