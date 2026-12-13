import type { Express } from 'express';
import { requireAuth } from '../../core/auth.middleware.ts';
import { get_market_data, get_market_recommend, get_price_trends, get_public_movers } from './market.controller.ts';

export function register_market_api(app: Express): void {
  // Logged-in routes use requireAuth, which checks Authorization: Bearer <access token>.
  // GET /api/market/movers is public so the sign-in page can show it.

  // GET /api/market/recommend - Recommend a listing price for a card, from its TCGplayer and eBay prices
  app.get('/api/market/recommend', requireAuth, get_market_recommend);

  // GET /api/market/data - Get all market data (prices, listings, card details) for a card from one marketplace
  app.get('/api/market/data', requireAuth, get_market_data);

  // GET /api/market/movers - Weekly TCGplayer moves for the public sign-in page. No login.
  app.get('/api/market/movers', get_public_movers);

  // GET /api/market/trends - Portfolio value of every saved card. ?tcgplayerId= returns that one card instead
  app.get('/api/market/trends', requireAuth, get_price_trends);
}
