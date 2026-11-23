// Links to the public storefront pages, and the "Member since" text they show

// The storefront page for a seller, e.g. '/u/test'
export function storefrontPath(username: string): string {
  return `/u/${encodeURIComponent(username)}`;
}

// The full link to share, e.g. 'http://localhost:3000/u/test'
export function storefrontUrl(username: string): string {
  return `${window.location.origin}${storefrontPath(username)}`;
}

// A sign-up date as a month and year, e.g. 'Nov 2026'
export function memberSince(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}
