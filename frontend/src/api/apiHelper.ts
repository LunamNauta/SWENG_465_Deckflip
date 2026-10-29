// Calls the backend. Every fetch() in the frontend goes through apiRequest, which:
//   - adds the access token (auth/session.ts) as 'Authorization: Bearer <token>'
//   - on a 401, trades the refresh token for a new access token once and retries
//   - throws ApiError with the backend's { error } message on any non-2xx response

import { clearSession, readAccessToken, readRefreshToken, saveSession } from '../auth/session';
import type { SessionTokens } from '../auth/session';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE';

// Where the backend lives. Empty means the same origin (Vite proxies /api to the backend in dev)
const BASE_URL = import.meta.env.VITE_API_URL ?? '';

let refreshInFlight: Promise<boolean> | null = null;

function expireSession() {
  clearSession();
  window.dispatchEvent(new Event('deckflip-session-expired'));
}

// Exchange the saved refresh token for a new 15-minute access token.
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
    const response = await fetch(`${BASE_URL}/api/users/refresh`, {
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
      const response = await fetch(`${BASE_URL}/api/users/verify`, {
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

export function revokeRefreshToken(refreshToken: string) {
  return fetch(`${BASE_URL}/api/users/logout`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken }),
  }).catch(() => undefined);
}

// Thrown when the backend answers with a non-2xx status
export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

// The backend's { error: '...' } message from a response body, or null if it didn't send one
function backendError(data: unknown): string | null {
  if (typeof data === 'object' && data !== null && 'error' in data && typeof data.error === 'string') {
    return data.error;
  }
  return null;
}

// Send a request to the backend and return its JSON. Attaches the logged-in user's token when there is one
// Use this for all api calls in the frontend

export async function apiRequest<T>(
  endpoint: string,
  method: HttpMethod = 'GET',
  headers: Record<string, string> = { 'Content-Type': 'application/json' },
  body?: unknown
): Promise<T> {
  return send<T>(endpoint, method, headers, body, true);
}


async function send<T>(
  endpoint: string,
  method: HttpMethod,
  headers: Record<string, string>,
  body: unknown,
  allowRefresh: boolean
): Promise<T> {
  const token = readAccessToken();

  const requestHeaders = { ...headers };

  if (token) {
    requestHeaders.Authorization = `Bearer ${token}`;
  }

  let requestBody: BodyInit | undefined;

  if (body === undefined) {
    requestBody = undefined;
  } else if (body instanceof Blob) {
    requestBody = body;
  } else if (body instanceof ArrayBuffer) {
    requestBody = body;
  } else {
    requestBody = JSON.stringify(body);
  }

  const response = await fetch(`${BASE_URL}${endpoint}`, {
    method,
    headers: requestHeaders,
    body: requestBody,
  });

  if (response.status === 401 && allowRefresh && readRefreshToken()) {
    const refreshed = await refreshSession();

    if (refreshed) {
      return send<T>(
        endpoint,
        method,
        headers,
        body,
        false
      );
    }
  }

  const data: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    throw new ApiError(
      backendError(data) ??
        `Request failed (HTTP ${response.status})`,
      response.status
    );
  }

  return data as T;
}

