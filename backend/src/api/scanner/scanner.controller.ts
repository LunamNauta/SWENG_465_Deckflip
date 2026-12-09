// Card scanning. The Scanner screen sends a photo; CardSight AI says which card it is.
// Data flow: Scanner.tsx (JPEG) -> here -> integrations/cardsight/identify.ts -> CardSight -> back to Scanner.tsx unchanged

import type { Request, Response } from 'express';
import { CardsightError } from '../../integrations/cardsight/client.ts';
import { cardsight_identify_card, cardsight_scan_cards } from '../../integrations/cardsight/identify.ts';
import { logger } from '../../core/logger.ts';

const log = logger('scanner');

// POST /api/external/cardsight-identify-card?segment=pokemon - Identify the card in a JPEG photo
export async function post_identify_card(req: Request, res: Response): Promise<void> {
  const segment = typeof req.query.segment === 'string' ? req.query.segment : undefined;
  const imageBuffer = req.body as Buffer; // Set by express.raw in scanner.routes.ts

  if (!imageBuffer || !Buffer.isBuffer(imageBuffer) || imageBuffer.length === 0) {
    res.status(400).json({ error: 'Missing or invalid image binary data in request body.' });
    return;
  }

  try {
    res.status(200).json(await cardsight_identify_card(imageBuffer, segment));
  }
  catch (err) {
    log.error('Failed to identify card image', err);
    res.status(500).json({ error: 'Failed to identify card image' });
  }
}

// POST /api/external/cardsight-identify-cards?segment=pokemon - Identify every card in a photo of one or several cards
export async function post_identify_cards(req: Request, res: Response): Promise<void> {
  const segment = typeof req.query.segment === 'string' ? req.query.segment : undefined;
  const imageBuffer = req.body as Buffer; // Set by express.raw in scanner.routes.ts

  if (!imageBuffer || !Buffer.isBuffer(imageBuffer) || imageBuffer.length === 0) {
    res.status(400).json({ error: 'Missing or invalid image binary data in request body.' });
    return;
  }

  try {
    res.status(200).json(await cardsight_scan_cards(imageBuffer, segment));
  }
  catch (err) {
    log.error('Failed to identify card images', err);
    // Pass a rate limit on so the Scanner can say "try again shortly". Anything else is CardSight (or our setup) failing
    if (err instanceof CardsightError && err.status === 429) {
      res.status(429).json({ error: 'CardSight is busy, try again in a moment' });
      return;
    }
    res.status(502).json({ error: 'Failed to identify card images' });
  }
}
