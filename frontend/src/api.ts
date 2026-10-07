import { clearSession, readAccessToken, readRefreshToken, saveSession } from './session';
import type { SessionTokens } from './session';

let refreshInFlight: Promise<boolean> | null = null;

function expireSession() {
  clearSession();
  window.dispatchEvent(new Event('deckflip-session-expired'));
}

// Exchange the saved refresh token for a new 15-minute access token.
// Returns false when the refresh token is missing or the server rejects it.
export function refreshSession(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = exchangeRefreshToken().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

async function exchangeRefreshToken(): Promise<boolean> {
  const current = readRefreshToken();
  if (!current) return false;

  try {
    const response = await fetch('/api/users/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: current.token }),
    });

    if (!response.ok) {
      expireSession();
      return false;
    }

    const session = await response.json() as SessionTokens;
    saveSession(session, current.remember);
    return true;
  } catch {
    return false;
  }
}

// On page load, keep a still-valid access token or renew it with the refresh token.
export async function restoreSession(): Promise<'ok' | 'signed-out' | 'offline'> {
  const accessToken = readAccessToken();

  if (accessToken) {
    try {
      const response = await fetch('/api/users/verify', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (response.ok) return 'ok';
      if (response.status !== 401) return 'offline';
    } catch {
      return 'offline';
    }
  }

  if (!readRefreshToken()) {
    if (accessToken) clearSession();
    return 'signed-out';
  }

  const refreshed = await refreshSession();
  return refreshed ? 'ok' : 'signed-out';
}

// Calls our backend with the logged-in user's token attached.
// Use this for any endpoint that uses requireAuth on the backend (drafts, inventory, ...).
// Throws an Error with the backend's error message if the request fails.
export async function authFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetchWithAuth(url, options);
  const data = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(data?.error ?? `Request failed (HTTP ${response.status})`);
  }

  return data as T;
}

async function fetchWithAuth(url: string, options: RequestInit): Promise<Response> {
  const response = await send(url, options, readAccessToken());
  if (response.status !== 401) return response;

  const refreshed = await refreshSession();
  if (!refreshed) return response;
  return send(url, options, readAccessToken());
}

function send(url: string, options: RequestInit, token: string | null) {
  return fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...options.headers,
    },
  });
}
