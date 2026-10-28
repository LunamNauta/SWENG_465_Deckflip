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

export interface OwnedCardHistory {
  id: number;
  name: string;
  setName: string;
  points: PricePoint[];
}

export interface CardMover {
  id: number;
  name: string;
  setName: string;
  price: number;
  change: number; // Percent from the first saved day to the last
}

// The saved cards whose market price moved the most, largest swing first.
export function top_movers(cards: OwnedCardHistory[], limit = 3): CardMover[] {
  const movers: CardMover[] = [];
  for (const card of cards) {
    const points = [...card.points].sort((a, b) => a.date.localeCompare(b.date));
    const first = points[0];
    const last = points[points.length - 1];
    if (!first || !last || points.length < 2 || first.marketPrice === 0) continue;
    const change = ((last.marketPrice - first.marketPrice) / first.marketPrice) * 100;
    movers.push({
      id: card.id,
      name: card.name,
      setName: card.setName,
      price: last.marketPrice,
      change: Math.round(change * 10) / 10,
    });
  }
  return movers.sort((a, b) => Math.abs(b.change) - Math.abs(a.change)).slice(0, limit);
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
