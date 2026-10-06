import type { Express } from 'express';
import { get_market_recommend } from './market.controller.ts';

export function register_market_api(app: Express): void {
  // GET /api/market/recommend - Recommend where to sell a card based on net payout
  app.get('/api/market/recommend', get_market_recommend);
}
