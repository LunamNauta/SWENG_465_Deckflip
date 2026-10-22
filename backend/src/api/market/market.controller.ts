// Card prices from each marketplace, all returned in the same MarketData shape (core/market-data.ts).
// Data flow: Pricing.tsx -> GET /api/market/data -> here -> one marketplace's client -> MarketData -> Pricing.tsx
//   TCGplayer: integrations/tcgapi-dev.ts, asked directly (TCGAPI has a 100 requests a day limit)
//   eBay:      market.service.ts, which checks the saved results before asking CardSight (750 requests a month)

import type { Request, Response } from 'express';
import { get_tcgPlayer_market_data } from '../../integrations/tcgapi-dev.ts';
import type { MarketData } from '../../core/market-data.ts';
import { is_uuid } from '../../core/validation.ts';
import { get_ebay_market_data_cached } from './market.service.ts';

// GET /api/market/recommend?card_name=...&game_name=... - Where to sell a card for the best net payout. Not built yet
export async function get_market_recommend(_req: Request, res: Response): Promise<void> {
  // 1. Validate card_name and game_name from req.query
  // 2. Get each marketplace's price, subtract its fees to get net payout
  // 3. Send the marketplaces back sorted by net payout, best first
  res.status(501).json({ error: 'Not implemented yet.' });
}

// GET /api/market/data?marketplace=tcgplayer&card_name=...&game_name=...
// eBay also takes &set_name=...&card_number=...&cardsight_id=... to find the right printing
// Returns everything we know about a card on one marketplace (prices, listings, card details)
export async function get_market_data(req: Request, res: Response): Promise<void> {
  const { marketplace, card_name, game_name, set_name, card_number, cardsight_id } = req.query;

  // Required for every marketplace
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

  // Optional, eBay only. cardsight_id comes from the scanner and skips the card search
  const setName = typeof set_name === 'string' ? set_name : '';
  const cardNumber = typeof card_number === 'string' ? card_number : '';
  const cardsightId = typeof cardsight_id === 'string' ? cardsight_id : '';

  if (cardsightId && !is_uuid(cardsightId)) {
    res.status(400).json({ error: 'Invalid cardsight_id.' });
    return;
  }

  try {
    let marketData: MarketData | null = null;
    switch (marketplace.toLowerCase()) {
      case 'tcgplayer':
        marketData = await get_tcgPlayer_market_data(card_name, game_name);
        break;
      case 'ebay':
        marketData = await get_ebay_market_data_cached({ cardsightId, cardName: card_name, game: game_name, setName, cardNumber });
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
