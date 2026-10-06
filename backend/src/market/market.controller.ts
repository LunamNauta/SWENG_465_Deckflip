import type { Request, Response } from 'express';
import { recommend_marketplace } from './market.service.ts';

// GET /api/market/recommend?card_name=...&game_name=...
export async function get_market_recommend(req: Request, res: Response): Promise<void> {
  // 1. Validate card_name and game_name from req.query
  // 2. Call recommend_marketplace(...)
  // 3. Send the ranked options back
  res.status(501).json({ error: 'Not implemented yet.' });
}
