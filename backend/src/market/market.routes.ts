import type { Express } from 'express';
import { get_market_data, get_market_recommend } from './market.controller.ts';

export function register_market_api(app: Express): void {
  // GET /api/market/recommend - Recommend where to sell a card based on net payout
  app.get('/api/market/recommend', get_market_recommend);

  // GET /api/market/data - Get all market data (prices, listings, card details) for a card from one marketplace
  app.get('/api/market/data', get_market_data);
}
1