// Dark is the default. The choice is stored on this browser and applied to <html data-theme>.

export type Theme = 'dark' | 'light';

const THEME_KEY = 'deckflip-theme';

export function readTheme(): Theme {
  return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark';
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem(THEME_KEY, theme);
  window.dispatchEvent(new Event('deckflip-theme'));
}
