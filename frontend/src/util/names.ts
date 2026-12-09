// What to call a person on screen. Everyone has a username (their sign-in name and storefront address, /u/<username>), and
// may have a display name they chose in Profile. Show the display name when there is one, but keep using the username for
// links and for matching one person to another, because only it never changes.
import type { Negotiation } from '../types/offers';

export function shownName(username: string, displayName?: string | null): string {
  return displayName?.trim() || username;
}

// The seller and buyer of a negotiation, by the name to show
export const sellerName = (negotiation: Negotiation): string => shownName(negotiation.seller, negotiation.sellerDisplayName);
export const buyerName = (negotiation: Negotiation): string => shownName(negotiation.buyer, negotiation.buyerDisplayName);

// The other person in a negotiation: the buyer if you're the seller, else the seller
export const otherName = (negotiation: Negotiation): string => (negotiation.you === 'seller' ? buyerName(negotiation) : sellerName(negotiation));
