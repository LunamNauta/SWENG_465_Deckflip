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
] as const;

export type ViewId = (typeof VIEW_IDS)[number];

export type NavId = 'signin' | 'signup' | 'overview' | 'analytics' | 'inventory' | 'drafts' | 'scanner';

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
};

export function isViewId(value: string): value is ViewId {
  return (VIEW_IDS as readonly string[]).includes(value);
}

export function money(value: number) {
  return value.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}
