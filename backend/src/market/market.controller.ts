// Functions to get all card market data across different marketplaces
// Ideally, we should be able to get the same data from each marketplace returned to our frontend, the way we get that data might be different and be done in /src/external/...

import type { Request, Response } from 'express';
import { recommend_marketplace } from './market.service.ts';
import { get_tcgPlayer_market_data } from '../external/marketplaces/tcgapi-dev.ts';
import { get_ebay_market_data } from '../external/marketplaces/ebay.ts';
import type { MarketData } from '../external/marketplaces/types.ts';

// GET /api/market/recommend?card_name=...&game_name=...
export async function get_market_recommend(req: Request, res: Response): Promise<void> {
  // 1. Validate card_name and game_name from req.query
  // 2. Call recommend_marketplace(...)
  // 3. Send the ranked options back
  res.status(501).json({ error: 'Not implemented yet.' });
}

// Some card data we want to get from every market

// GET /api/market/data?marketplace=tcgplayer&card_name=...&game_name=...
// Returns everything we know about a card on one marketplace (prices, listings, card details)
export async function get_market_data(req: Request, res: Response): Promise<void>{
  // What we expect from the request: card info and which marketplace to ask
  const { marketplace, card_name, game_name } = req.query;

  if (!marketplace || typeof marketplace !== 'string') {
    res.status(400).json({ error: 'Missing or invalid marketplace.' });
    return;
  }

  if (!card_name || typeof card_name !== 'string') {
    res.status(400).json({ error: 'Missing or invalid card_name.' });
    return;
  }

  if (!game_name || typeof game_name !== 'string') {
    res.status(400).json({ error: 'Missing or invalid game_name.' });
    return;
  }

  try {
    // Depending on the marketplace, call the matching function in /src/external
    // Every one of these returns the same MarketData shape
    let marketData: MarketData | null;
    switch (marketplace.toLowerCase()) {
      case 'tcgplayer':
        marketData = await get_tcgPlayer_market_data(card_name, game_name);
        break;
      case 'ebay':
        marketData = await get_ebay_market_data(card_name, game_name);
        break;
      default:
        res.status(400).json({ error: `Unsupported marketplace: ${marketplace}` });
        return;
    }

    if (marketData === null) {
      res.status(404).json({ error: 'No market data found for this card.' });
      return;
    }

    res.status(200).json(marketData);
  }
  catch (err) {
    // The marketplace API failed (bad API key, rate limit, API down, ...)
    console.error('Failed to get market data:', err);
    res.status(500).json({ error: 'Failed to get market data from the marketplace.' });
  }
}
