// What Pricing hands to Publisher with navigate('/publisher', { state: { publish } })
import type { DraftInput } from './drafts';
import type { EbayMiss, MarketData } from './market';

// The card Pricing prices: what the Editor sent it
export type PricingCard = Pick<DraftInput, 'game' | 'cardName' | 'setName' | 'cardNumber' | 'printing' | 'tcgplayerId' | 'cardsightId'>;

export interface PublishState {
  card: PricingCard;
  tcgplayer: MarketData | null;     // null if TCGplayer had no price, or failed
  ebay: MarketData | null;          // null if eBay had no recent sales, or failed
  ebayMiss: EbayMiss | null;        // Why ebay is null, from /api/market/recommend. null when eBay has a price
  recommendedPrice: number | null;  // From /api/market/recommend
  listPrice: number | null;         // What the user typed on Pricing. null if empty or not a number
}
