import { marketplaces } from '../external/marketplaces/index.ts';
import type { MarketQuote } from '../external/marketplaces/index.ts';

export interface MarketOption extends MarketQuote {
  estimatedFees: number;
  netPayout: number;
}

export async function recommend_marketplace(cardName: string, game: string): Promise<MarketOption[]> {
  // 1. Ask every marketplace for a quote at the same time
  // 2. Subtract each marketplace's fees to get net payout
  // 3. Sort by net payout, best first
  return [];
}
