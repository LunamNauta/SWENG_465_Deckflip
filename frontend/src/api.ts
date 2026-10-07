// Calls our backend with the logged-in user's token attached.
// Use this for any endpoint that uses requireAuth on the backend (drafts, inventory, ...).
// Throws an Error with the backend's error message if the request fails.
export async function authFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem('authToken');

  const response = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
      ...options.headers,
    },
  });

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(data?.error ?? `Request failed (HTTP ${response.status})`);
  }

  return data as T;
}
