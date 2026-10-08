// Calls the backend. Every fetch() in the frontend goes through apiRequest

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE';

// Where the backend lives. Empty means the same origin (Vite proxies /api to the backend in dev)
const BASE_URL = import.meta.env.VITE_API_URL ?? '';

// localStorage key for the JWT that sign in / sign up saves
export const TOKEN_KEY = 'authToken';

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

export async function apiRequest<T>(endpoint: string, method: HttpMethod = 'GET', body?: unknown): Promise<T> {
  const token = localStorage.getItem(TOKEN_KEY);

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(`${BASE_URL}${endpoint}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const data: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    throw new ApiError(backendError(data) ?? `Request failed (HTTP ${response.status})`, response.status);
  }

  return data as T;
}
