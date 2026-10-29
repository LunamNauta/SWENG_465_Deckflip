// Where the browser keeps the signed-in session (the tokens from POST /api/users/login, see users.controller.ts).
//   "Stay signed in" checked:   localStorage, kept after the browser closes
//   "Stay signed in" unchecked: sessionStorage, cleared when the tab closes
// Keys: authToken (15 minute access token), refreshToken, user ({ id, username, email })
export interface SessionUser {
  id: number;
  username: string;
  email: string;
}

export interface SessionTokens {
  token: string;
  refreshToken: string;
  user: SessionUser;
}

const ACCESS_KEY = 'authToken';
const REFRESH_KEY = 'refreshToken';
const USER_KEY = 'user';

function readStored(key: string): { value: string; remember: boolean } | null {
  const sessionValue = sessionStorage.getItem(key);
  if (sessionValue && sessionValue !== 'null' && sessionValue !== 'undefined') {
    return { value: sessionValue, remember: false };
  }
  const savedValue = localStorage.getItem(key);
  if (savedValue && savedValue !== 'null' && savedValue !== 'undefined') {
    return { value: savedValue, remember: true };
  }
  return null;
}

export function readAccessToken(): string | null {
  return readStored(ACCESS_KEY)?.value ?? null;
}

export function readRefreshToken(): { token: string; remember: boolean } | null {
  const stored = readStored(REFRESH_KEY);
  if (!stored) return null;
  return { token: stored.value, remember: stored.remember };
}

export function readSessionUser(): SessionUser | null {
  const raw = readStored(USER_KEY)?.value;
  if (!raw) return null;
  try {
    const user = JSON.parse(raw) as SessionUser;
    if (typeof user.username !== 'string' || user.username.trim() === '') return null;
    return user;
  } catch {
    return null;
  }
}

export function hasSession(): boolean {
  return Boolean(readAccessToken() && readSessionUser());
}

export function saveSession(session: SessionTokens, remember: boolean) {
  clearSession();
  const store = remember ? localStorage : sessionStorage;
  store.setItem(ACCESS_KEY, session.token);
  store.setItem(REFRESH_KEY, session.refreshToken);
  store.setItem(USER_KEY, JSON.stringify(session.user));
}

export function clearSession() {
  for (const store of [localStorage, sessionStorage]) {
    store.removeItem(ACCESS_KEY);
    store.removeItem(REFRESH_KEY);
    store.removeItem(USER_KEY);
  }
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0];
  const second = parts[1];
  if (!first) return '?';
  if (!second) return first.slice(0, 2).toUpperCase();
  return `${first[0] ?? ''}${second[0] ?? ''}`.toUpperCase();
}

export function splitName(username: string) {
  const parts = username.trim().split(/\s+/).filter(Boolean);
  const first = parts[0] ?? '';
  if (parts.length < 2) return { first, last: '' };
  return { first, last: parts.slice(1).join(' ') };
}
