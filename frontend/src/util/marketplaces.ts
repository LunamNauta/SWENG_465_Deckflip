// The marketplaces a card can be sold on, what each one charges, and which one pays the seller the most.
// Shared by Pricing (fee calculator) and Publisher (marketplace ranking), so both screens always agree on fees

import type { PricingCard, PublishState } from '../types/publisher';

export interface Marketplace {
  name: string;
  structure: string;              // The fee, written out for the screen
  fee: (price: number) => number; // USD the marketplace keeps when the card sells for price
  logo: string;                   // In frontend/public
  markClass: string;              // Extra class for the logo's .mark box in app.css (its background color)
  homepage: string;               // Where a marketplace goes when we have no link to the card itself
}

export const MARKETPLACES: Marketplace[] = [
  // eBay's final value fee for trading cards plus its per-order fee
  { name: 'eBay', structure: '13.25% + $0.30', fee: (price) => price * 0.1325 + 0.3, logo: '/assets/ebay.png', markClass: 'ebay', homepage: 'https://www.ebay.com' },
  // 10.75% commission + 2.5% + $0.30 payment processing (Feb 2026):
  // https://help.tcgplayer.com/hc/en-us/articles/201357836-Fees
  { name: 'TCGplayer', structure: '13.25% + $0.30', fee: (price) => price * 0.1325 + 0.3, logo: '/assets/tcgplayer.png', markClass: 'tcg', homepage: 'https://www.tcgplayer.com' },
  // Placeholders: we have no prices from these two yet, and their fees aren't checked
  { name: 'CardMarket', structure: '-', fee: () => 0, logo: '/assets/cardmarket.png', markClass: '', homepage: 'https://www.cardmarket.com' },
  { name: 'Depop', structure: '10.00% flat fee', fee: (price) => price * 0.1, logo: '/assets/depop.png', markClass: 'depop', homepage: 'https://www.depop.com' },
];

// eBay's price is for the base card only (backend/src/integrations/cardsight/ebay.ts), so it says nothing about these
const NOT_BASE_PRINTINGS = ['Reverse Holofoil', 'Foil', '1st Edition', '1st Edition Holofoil'];

// One marketplace's result for the card being published
export interface MarketplaceOption {
  marketplace: Marketplace;
  price: number | null;  // What the card sells for there. null when we have no usable price
  fee: number | null;
  payout: number | null; // price - fee: what the seller keeps. Shipping is left out for now
  url: string;           // Where clicking the marketplace goes
  note: string;          // Where the price came from, or why there isn't one
}

// eBay search for the card, used when eBay sent no link of its own
function ebaySearchUrl(card: PricingCard): string {
  const search = [card.cardName, card.setName, card.cardNumber].filter(Boolean).join(' ');
  return `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(search)}`;
}

// The card's price on one marketplace, from the data Pricing sent, plus a link to the card there
function priceOn(name: string, publish: PublishState): { price: number | null; url: string | null; note: string } {
  if (name === 'TCGplayer') {
    const price = publish.tcgplayer?.marketPrice ?? null;
    return {
      price,
      url: publish.tcgplayer?.card.url ?? `https://www.tcgplayer.com/product/${publish.card.tcgplayerId}`,
      note: price === null ? 'No TCGplayer market price' : 'TCGplayer market price',
    };
  }
  if (name === 'eBay') {
    const url = publish.ebay?.card.url ?? ebaySearchUrl(publish.card);
    if (NOT_BASE_PRINTINGS.includes(publish.card.printing)) {
      return { price: null, url, note: `eBay prices only the base card, not ${publish.card.printing}` };
    }
    const price = publish.ebay?.marketPrice ?? null;
    // The backend says why there's no price (card not found, no sales, none near TCGplayer's price, CardSight down, ...)
    const missing = publish.ebayMiss?.message ?? 'No recent eBay sales';
    return { price, url, note: price === null ? missing : 'Median of recent eBay auction sales' };
  }
  return { price: null, url: null, note: 'No price data yet' };
}

/*
 * Every marketplace for the card, best first: the highest payout after fees, using each marketplace's own price.
 * Marketplaces without a price come last. Ties keep MARKETPLACES' order.
 *
 * @param {PublishState} publish What Pricing sent Publisher
 * @returns {MarketplaceOption[]} One option per marketplace, best first
 */
export function rankMarketplaces(publish: PublishState): MarketplaceOption[] {
  const options = MARKETPLACES.map((marketplace): MarketplaceOption => {
    const { price, url, note } = priceOn(marketplace.name, publish);
    const fee = price === null ? null : marketplace.fee(price);
    const payout = price === null || fee === null ? null : price - fee;
    return { marketplace, price, fee, payout, url: url ?? marketplace.homepage, note };
  });

  // sort keeps equal items in their original order, so ties stay in MARKETPLACES' order
  return options.sort((a, b) => {
    if (a.payout === null || b.payout === null) return (a.payout === null ? 1 : 0) - (b.payout === null ? 1 : 0);
    return b.payout - a.payout;
  });
}
