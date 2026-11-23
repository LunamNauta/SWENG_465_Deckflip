// Sending someone to sign in and back again, e.g. from a storefront where they pressed Make an offer.
// The page they came from rides along in the router's location state as { from: '/u/test' }

// The state to navigate to /signin with, so signing in comes back to path
export function signInThenReturnTo(path: string): { from: string } {
  return { from: path };
}

// Where to go after signing in or signing up, or null to use the default. Only paths inside the app count,
// so nothing can send the user off to another site
export function returnPath(state: unknown): string | null {
  if (typeof state !== 'object' || state === null || !('from' in state)) return null;
  const from: unknown = state.from;
  return typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') ? from : null;
}
