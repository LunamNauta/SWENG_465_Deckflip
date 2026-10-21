import { marketplaces } from '../external/marketplaces/index.ts';
import type { MarketQuote } from '../external/marketplaces/index.ts';
import type { PricePoint } from '../external/marketplaces/tcgapi-dev.ts';

// One day of the whole collection: the sum of each card's market price that day
export interface PortfolioPoint {
  date: string;
  value: number;
}

// Add every card's price on each date. A card missing that day keeps its most recent earlier price,
// so the total doesn't drop just because one card's history started later.
export function portfolio_value(series: PricePoint[][]): PortfolioPoint[] {
  const cards = series
    .map((points) => [...points].sort((a, b) => a.date.localeCompare(b.date)))
    .filter((points) => points.length > 0);

  const dates = [...new Set(cards.flatMap((points) => points.map((point) => point.date)))].sort();

  return dates.map((date) => {
    let value = 0;
    for (const points of cards) {
      let price: number | undefined;
      for (const point of points) {
        if (point.date > date) break;
        price = point.marketPrice;
      }
      if (price !== undefined) value += price;
    }
    return { date, value: Math.round(value * 100) / 100 };
  });
}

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
