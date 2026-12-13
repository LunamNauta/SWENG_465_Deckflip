// Card prices from each marketplace, all returned in the same MarketData shape (core/market-data.ts).
// Data flow: Pricing.tsx -> GET /api/market/data -> here -> one marketplace's client -> MarketData -> Pricing.tsx
//   TCGplayer: integrations/tcgapi-dev.ts, asked directly (TCGAPI has a 100 requests a day limit)
//   eBay:      market.service.ts, which checks the saved results before asking CardSight (750 requests a month)
// Also GET /api/market/trends: daily TCGplayer prices of the user's saved cards, for the Analytics charts.
//   Data flow: inventories table -> price-history.ts (saved once a day in card_price_days) -> market.service.ts (totals, movers)

import type { Request, Response } from 'express';
import { get_tcgPlayer_market_data, TcgapiError } from '../../integrations/tcgapi-dev.ts';
import type { MarketData } from '../../core/market-data.ts';
import { is_db_id, is_uuid } from '../../core/validation.ts';
import { db_get_inventory_by_user_id } from '../inventories/inventories.repo.ts';
import {
  ebay_miss,
  ebay_miss_from_error,
  get_ebay_market_data_cached,
  get_tcgPlayer_market_data_by_id_cached,
  portfolio_value,
  load_public_movers,
  top_movers,
} from './market.service.ts';
import { get_price_history } from './price-history.ts';
import { logger } from '../../core/logger.ts';
import type { float } from '@techstark/opencv-js';

const log = logger('market');

// GET /api/market/recommend?tcgplayer_id=...&printing=...&card_name=...&game_name=...[&set_name=...][&card_number=...][&cardsight_id=...]
// A listing price for the card: the average of its TCGplayer and eBay prices, or whichever one there is
export async function get_market_recommend(req: Request, res: Response): Promise<void> {
  const { tcgplayer_id, printing, card_name, game_name, set_name, card_number, cardsight_id } = req.query;

  // 1. Check the query. TCGplayer looks up the exact card by id; eBay searches by name, set and number
  const tcgplayerId = typeof tcgplayer_id === 'string' ? Number(tcgplayer_id) : NaN;
  if (!is_db_id(tcgplayerId)) {
    res.status(400).json({ error: 'Missing or invalid tcgplayer_id.' });
    return;
  }
  if (!printing || typeof printing !== 'string') {
    res.status(400).json({ error: 'Missing or invalid printing.' });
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
  const cardsightId = typeof cardsight_id === 'string' ? cardsight_id : '';
  if (cardsightId && !is_uuid(cardsightId)) {
    res.status(400).json({ error: 'Invalid cardsight_id.' });
    return;
  }

  // 2. TCGplayer first. Its price is the roughPrice the eBay lookup compares sales to: only sales within 20% of it count,
  //    so a different card's sales (same name and number, another set) are left out.
  //    allSettled never throws, so if one marketplace fails we can still recommend from the other
  const [tcgResult] = await Promise.allSettled([get_tcgPlayer_market_data_by_id_cached(tcgplayerId, printing)]);
  const roughPrice = tcgResult.status === 'fulfilled' ? tcgResult.value?.marketPrice ?? null : null;

  // Without a TCGplayer price there's nothing to compare eBay's sales to, so don't spend a CardSight request on it
  const [ebayResult] = await Promise.allSettled([
    roughPrice === null
      ? Promise.resolve({ data: null, miss: ebay_miss('no_tcgplayer_price') })
      : get_ebay_market_data_cached({
        cardsightId,
        cardName: card_name,
        game: game_name,
        setName: typeof set_name === 'string' ? set_name : '',
        cardNumber: typeof card_number === 'string' ? card_number : '',
      }, roughPrice),
  ]);

  if (tcgResult.status === 'rejected' && ebayResult.status === 'rejected') {
    log.error('Both marketplaces failed', { tcgplayer: tcgResult.reason, ebay: ebayResult.reason });
    res.status(502).json({ error: 'Could not get prices from TCGplayer or eBay.' });
    return;
  }
  if (tcgResult.status === 'rejected') log.warn('TCGplayer price failed, recommending from eBay only', tcgResult.reason);
  if (ebayResult.status === 'rejected') log.warn('eBay price failed, recommending from TCGplayer only', ebayResult.reason);

  const tcgplayer = tcgResult.status === 'fulfilled' ? tcgResult.value : null;
  const ebay = ebayResult.status === 'fulfilled' ? ebayResult.value.data : null;

  // Why there's no eBay price, sent so Pricing and Publisher can say why. Logged so `npm run logs` shows which reason is most common
  const ebayMiss = ebayResult.status === 'fulfilled' ? ebayResult.value.miss : ebay_miss_from_error(ebayResult.reason);
  if (ebayMiss) {
    log.info('No eBay price', { code: ebayMiss.code, cardName: card_name, setName: set_name, cardNumber: card_number, printing, roughPrice });
  }

  // Call recomended price
  const price = recomended_price(tcgplayer, ebay);
  log.debug('Recommendation', { tcgplayer: tcgplayer?.marketPrice, ebay: ebay?.marketPrice, price });

  if (price === null) {
    res.status(404).json({ error: 'Not enough sales data to recommend a price.' });
    return;
  }

  // Send the marketplace data too, so Pricing can show where the price came from without asking again
  res.status(200).json({ price, tcgplayer, ebay, ebayMiss });
}



// GET /api/market/data?marketplace=tcgplayer&tcgplayer_id=...&printing=...
// GET /api/market/data?marketplace=ebay&card_name=...&game_name=...
// eBay also takes &set_name=...&card_number=...&cardsight_id=... to find the right printing
// Returns everything we know about a card on one marketplace (prices, listings, card details)
export async function get_market_data(req: Request, res: Response): Promise<void> {
  const { marketplace, card_name, game_name, set_name, card_number, cardsight_id, tcgplayer_id, printing, roughPrice } = req.query;

  // Required for every marketplace
  if (!marketplace || typeof marketplace !== 'string') {
    res.status(400).json({ error: 'Missing or invalid marketplace.' });
    return;
  }

  try {
    let marketData: MarketData | null = null;
    switch (marketplace.toLowerCase()) {
      case 'tcgplayer': {
        // Inventory and Pricing pass tcgplayer_id so we price the exact saved product, not a cheap wrong match
        const printingName = typeof printing === 'string' ? printing : '';
        const tcgplayerId = typeof tcgplayer_id === 'string' ? Number(tcgplayer_id) : NaN;
        if (is_db_id(tcgplayerId)) {
          if (!printingName) {
            res.status(400).json({ error: 'Missing or invalid printing.' });
            return;
          }
          marketData = await get_tcgPlayer_market_data_by_id_cached(tcgplayerId, printingName);
          break;
        }
        if (!card_name || typeof card_name !== 'string') {
          res.status(400).json({ error: 'Missing or invalid card_name.' });
          return;
        }
        if (!game_name || typeof game_name !== 'string') {
          res.status(400).json({ error: 'Missing or invalid game_name.' });
          return;
        }
        marketData = await get_tcgPlayer_market_data(card_name, game_name);
        break;
      }
      case 'ebay': {
        if (!card_name || typeof card_name !== 'string') {
          res.status(400).json({ error: 'Missing or invalid card_name.' });
          return;
        }
        if (!game_name || typeof game_name !== 'string') {
          res.status(400).json({ error: 'Missing or invalid game_name.' });
          return;
        }
        if (!roughPrice || typeof roughPrice !== 'number') {
          res.status(400).json({ error: 'Missing or invalid roughPrice.' });
          return;
        }

        // Optional. cardsight_id comes from the scanner and skips the card search
        const setName = typeof set_name === 'string' ? set_name : '';
        const cardNumber = typeof card_number === 'string' ? card_number : '';
        const cardsightId = typeof cardsight_id === 'string' ? cardsight_id : '';

        if (cardsightId && !is_uuid(cardsightId)) {
          res.status(400).json({ error: 'Invalid cardsight_id.' });
          return;
        }

        marketData = (await get_ebay_market_data_cached({ cardsightId, cardName: card_name, game: game_name, setName, cardNumber }, roughPrice)).data;
        break;
      }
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
    log.error('Failed to get market data', err);
    res.status(500).json({ error: 'Failed to get market data from the marketplace.' });
  }
}

// Price history failures: 429 when TCGAPI's daily limit is used up, 502 for anything else it got wrong
function history_error(err: unknown, res: Response): void {
  log.error('Failed to get price history', err);
  if (err instanceof TcgapiError && err.status === 429) {
    res.status(429).json({ error: 'Price history is rate limited. Try again later.' });
    return;
  }
  res.status(502).json({ error: 'Could not load price history.' });
}

// GET /api/market/movers
// Chase cards ranked by their weekly TCGplayer market move. Public, so the sign-in page can show it.
export async function get_public_movers(_req: Request, res: Response): Promise<void> {
  try {
    res.status(200).json({ movers: await load_public_movers() });
  }
  catch (err) {
    history_error(err, res);
  }
}

// One card in the user's inventory, with what the price history needs
interface OwnedCard {
  id: number; // Its position in the inventory, so two copies of the same card stay apart
  tcgplayerId: number;
  name: string;
  setName: string;
  printing: string;
}

// Every card in the user's inventory. Read from the inventory, not the drafts table: cards added from Search or
// Collector go straight into the inventory and never get a draft. Empty if the user has no inventory yet
async function owned_cards(userId: number): Promise<OwnedCard[]> {
  const inventory = await db_get_inventory_by_user_id(userId);
  if (!inventory) return [];
  return inventory.cardId
    .map((cardId, i) => ({
      id: i + 1,
      tcgplayerId: Number(cardId),
      name: inventory.cardName[i] ?? '',
      setName: inventory.setName[i] ?? '',
      printing: inventory.printing[i] ?? '',
    }))
    .filter((card) => is_db_id(card.tcgplayerId));
}

// GET /api/market/trends
// Daily portfolio value: the sum of every saved card's market price
// GET /api/market/trends?tcgplayerId=123
// Daily market price for that one saved card
export async function get_price_trends(req: Request, res: Response): Promise<void> {
  const userId: number = res.locals.userId;
  const owned = await owned_cards(userId);
  const rawId = req.query.tcgplayerId;

  if (rawId === undefined) {
    try {
      const series = await Promise.all(owned.map(async (card) => ({
        id: card.id,
        name: card.name,
        setName: card.setName,
        points: await get_price_history(card.tcgplayerId, card.printing),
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
  if (!is_db_id(tcgplayerId)) {
    res.status(400).json({ error: 'Missing or invalid tcgplayerId.' });
    return;
  }

  // If the user owns two copies, this is the first, the same copy the card page shows
  const selected = owned.find((card) => card.tcgplayerId === tcgplayerId);
  if (!selected) {
    res.status(404).json({ error: 'That card is not in your inventory.' });
    return;
  }

  try {
    const points = await get_price_history(selected.tcgplayerId, selected.printing);
    res.status(200).json({
      card: {
        tcgplayerId: selected.tcgplayerId,
        name: selected.name,
        setName: selected.setName,
        printing: selected.printing,
        points,
      },
    });
  }
  catch (err) {
    history_error(err, res);
  }
}

// Gets the reccomended price for a card
export function recomended_price(tcgplayer: MarketData | null, ebay: MarketData | null) : number | null {
  // See if we have market price for tcg and ebay
  if(tcgplayer?.marketPrice && ebay?.marketPrice){
    // Get average marketprice for both for now
    const average = (tcgplayer.marketPrice + ebay.marketPrice) / 2;
    return Math.round(average * 100) / 100;   // Round to cents
  }

  // If only one market has price, just use that for now
  if(tcgplayer?.marketPrice){ return tcgplayer.marketPrice;}
  if(ebay?.marketPrice){return ebay.marketPrice;}

  // If we have no market price data, then just return null
  return null;
}