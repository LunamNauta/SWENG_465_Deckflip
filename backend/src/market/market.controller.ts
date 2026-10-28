// Functions to get all card market data across different marketplaces
// Ideally, we should be able to get the same data from each marketplace returned to our frontend, the way we get that data might be different and be done in /src/external/...

import type { Request, Response } from 'express';
import { portfolio_value, recommend_marketplace, top_movers } from './market.service.ts';
import { get_tcgPlayer_market_data, TcgapiError } from '../external/marketplaces/tcgapi-dev.ts';
import { get_price_history } from './price-history.ts';
import { get_ebay_market_data } from '../external/marketplaces/ebay.ts';
import type { MarketData } from '../external/marketplaces/types.ts';
import { db_get_drafts } from '../drafts/drafts.repo.ts';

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

function history_error(err: unknown, res: Response): void {
  console.error('Failed to get price history:', err);
  if (err instanceof TcgapiError && err.status === 429) {
    res.status(429).json({ error: 'Price history is rate limited. Try again later.' });
    return;
  }
  res.status(502).json({ error: 'Could not load price history.' });
}

// GET /api/market/trends
// Daily portfolio value: the sum of every saved card's market price
// GET /api/market/trends?tcgplayerId=123
// Daily market price for that one saved card
export async function get_price_trends(req: Request, res: Response): Promise<void> {
  const userId: number = res.locals.userId;
  const drafts = await db_get_drafts(userId);
  const owned = drafts.filter((draft) => draft.tcgplayer_id != null);
  const rawId = req.query.tcgplayerId;

  if (rawId === undefined) {
    try {
      const series = await Promise.all(owned.map(async (draft) => ({
        id: draft.id,
        name: draft.card_name,
        setName: draft.set_name,
        points: await get_price_history(draft.tcgplayer_id!, draft.printing),
      })));
      res.status(200).json({
        portfolio: { points: portfolio_value(series.map((card) => card.points)) },
        movers: top_movers(series),
      });
    }
    catch (err) {
      history_error(err, res);
    }
    return;
  }

  const tcgplayerId = Number(rawId);
  if (!Number.isInteger(tcgplayerId) || tcgplayerId < 1) {
    res.status(400).json({ error: 'Missing or invalid tcgplayerId.' });
    return;
  }

  const selected = owned.find((draft) => draft.tcgplayer_id === tcgplayerId);
  if (!selected || selected.tcgplayer_id == null) {
    res.status(404).json({ error: 'That card is not in your inventory.' });
    return;
  }

  try {
    const points = await get_price_history(selected.tcgplayer_id, selected.printing);
    res.status(200).json({
      card: {
        tcgplayerId: selected.tcgplayer_id,
        name: selected.card_name,
        setName: selected.set_name,
        printing: selected.printing,
        points,
      },
    });
  }
  catch (err) {
    history_error(err, res);
  }
}
