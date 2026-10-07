export const VIEW_IDS = [
  'signin',
  'signup',
  'overview',
  // Integrations is hidden for now (may be removed later). Uncomment to bring it back
  // 'integrations',
  'analytics',
  'inventory',
  'drafts',
  'scanner',
  'editor',
  'pricing',
  'publisher',
  'fulfillment',
  'profile',
  'logout',
] as const;

export type ViewId = (typeof VIEW_IDS)[number];

export type NavId = 'signin' | 'signup' | 'overview' | 'analytics' | 'inventory' | 'drafts' | 'scanner' | 'account';

export const NAV_FOR: Record<ViewId, NavId> = {
  signin: 'signin',
  signup: 'signup',
  overview: 'overview',
  // integrations: 'integrations',
  analytics: 'analytics',
  inventory: 'inventory',
  drafts: 'drafts',
  scanner: 'scanner',
  editor: 'scanner',
  pricing: 'scanner',
  publisher: 'scanner',
  fulfillment: 'overview',
  profile: 'account',
  logout: 'account',
};

// The card shown on the Pricing page. Set with priceCard() from useWorkspace
export interface PricingCard {
  game: 'Pokemon' | 'Magic';
  cardName: string;
  setName: string;
  cardNumber: string;
  printing: string;
}

export function isViewId(value: string): value is ViewId {
  return (VIEW_IDS as readonly string[]).includes(value);
}

export function money(value: number) {
  return value.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}
