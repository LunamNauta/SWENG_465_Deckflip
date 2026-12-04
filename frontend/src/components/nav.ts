// The navigation items shared by the sidebar (desktop), the slim rail (tablet) and the tab bar (phone)
import type { IconName } from './Icon';

export interface NavItem {
  path: string;
  label: string;
  icon: IconName;
  also?: string[]; // Pages without their own item that highlight this one
}

export const NAV: NavItem[] = [
  { path: '/search', label: 'Search', icon: 'search' },
  { path: '/overview', label: 'Overview', icon: 'home', also: ['/fulfillment'] },
  { path: '/integrations', label: 'Integrations', icon: 'plug' },
  { path: '/analytics', label: 'Analytics', icon: 'chart' },
  { path: '/inventory', label: 'Inventory', icon: 'box' },
  { path: '/collector', label: 'Collector', icon: 'layers' },
  { path: '/scanner', label: 'Scanner', icon: 'scan', also: ['/editor', '/pricing', '/publisher'] },
];

function item(path: string): NavItem {
  const found = NAV.find((entry) => entry.path === path);
  if (!found) throw new Error(`No nav item for ${path}`);
  return found;
}

// The phone tab bar shows three destinations and the centre "add card" button. The rest live in the More sheet
export const TABS: NavItem[] = [item('/overview'), item('/inventory'), item('/search')];
export const ADD_CARD: NavItem = item('/scanner');
export const MORE: NavItem[] = [item('/collector'), item('/integrations'), item('/analytics')];

export function isOn(item: NavItem, pathname: string): boolean {
  return (
    item.path === pathname ||
    pathname.startsWith(`${item.path}/`) ||
    (item.also?.includes(pathname) ?? false)
  );
}
