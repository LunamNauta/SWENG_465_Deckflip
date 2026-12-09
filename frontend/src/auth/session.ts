// Where the browser keeps the signed-in session (the tokens from POST /api/users/login, see users.controller.ts).
//   "Stay signed in" checked:   localStorage, kept after the browser closes
//   "Stay signed in" unchecked: sessionStorage, cleared when the tab closes
// Keys: authToken (15 minute access token), refreshToken, user ({ id, username, email, displayName, avatarUrl })
// The 'deckflip-session-user' event fires whenever the saved user changes, so every screen showing it can update (useSessionUser)
import { useEffect, useState } from 'react';

export interface SessionUser {
  id: number;
  username: string;
  email: string;
  // Sessions saved before profiles existed have neither
  displayName?: string | null;
  avatarUrl?: string | null;
}

export interface SessionTokens {
  token: string;
  refreshToken: string;
  user: SessionUser;
}

const ACCESS_KEY = 'authToken';
const REFRESH_KEY = 'refreshToken';
const USER_KEY = 'user';
const USER_EVENT = 'deckflip-session-user';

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
  window.dispatchEvent(new Event(USER_EVENT));
}

// Replace the saved user (after a profile change), in the same place the session is kept, so it lasts as long as the session.
// Does nothing when nobody is signed in
export function updateSessionUser(user: SessionUser): void {
  const store = readStored(USER_KEY)?.remember ? localStorage : sessionStorage;
  if (!readStored(USER_KEY)) return;
  store.setItem(USER_KEY, JSON.stringify(user));
  window.dispatchEvent(new Event(USER_EVENT));
}

// The signed-in user, kept up to date: re-renders when saveSession or updateSessionUser changes it
export function useSessionUser(): SessionUser | null {
  const [user, setUser] = useState(readSessionUser);
  useEffect(() => {
    const sync = () => setUser(readSessionUser());
    window.addEventListener(USER_EVENT, sync);
    return () => window.removeEventListener(USER_EVENT, sync);
  }, []);
  return user;
}

// The name to show for someone: their display name, else their username
export function nameOf(user: SessionUser | null): string {
  return user?.displayName?.trim() || user?.username || 'Seller';
}

export function clearSession() {
  for (const store of [localStorage, sessionStorage]) {
    store.removeItem(ACCESS_KEY);
    store.removeItem(REFRESH_KEY);
    store.removeItem(USER_KEY);
  }
  window.dispatchEvent(new Event(USER_EVENT));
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
