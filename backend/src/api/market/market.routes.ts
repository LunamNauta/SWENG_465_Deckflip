import type { Express } from 'express';
import { requireAuth } from '../../core/auth.middleware.ts';
import { get_market_data, get_market_recommend } from './market.controller.ts';

export function register_market_api(app: Express): void {
  // Both routes need a logged-in user. requireAuth checks Authorization: Bearer <access token>.

  // GET /api/market/recommend - Recommend where to sell a card based on net payout
  app.get('/api/market/recommend', requireAuth, get_market_recommend);

  // GET /api/market/data - Get all market data (prices, listings, card details) for a card from one marketplace
  app.get('/api/market/data', requireAuth, get_market_data);
}
