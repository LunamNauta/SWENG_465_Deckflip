// Public storefronts: anyone, signed in or not, can browse the sellers on Deckflip and the cards each one has published.
// Data flow: Sellers and Storefront screens -> GET /api/storefronts[/:username] -> here -> storefronts.repo.ts -> users, inventories
// No route here uses requireAuth, so nothing may depend on res.locals.userId

import type { Request, Response } from 'express';
import { logger } from '../../core/logger.ts';
import { is_filled } from '../../core/validation.ts';
import { db_get_storefront, db_list_sellers } from './storefronts.repo.ts';

const log = logger('storefronts');

// GET /api/storefronts - Every seller with at least one published card, most cards first
export async function get_sellers(_req: Request, res: Response): Promise<void> {
  try {
    res.status(200).json({ sellers: await db_list_sellers() });
  }
  catch (err) {
    log.error('Failed to list sellers', err);
    res.status(500).json({ error: 'Failed to list sellers.' });
  }
}

// GET /api/storefronts/:username - One seller and every card they've published, newest first.
// 404 when no user has that username. A seller with nothing published still answers 200, with cards: []
export async function get_storefront(req: Request, res: Response): Promise<void> {
  const { username } = req.params;

  // Sign up trims usernames before saving them, so a padded one could never match
  if (!is_filled(username)) {
    res.status(400).json({ error: 'Missing or invalid username.' });
    return;
  }

  try {
    const storefront = await db_get_storefront(username.trim());
    if (storefront === null) {
      res.status(404).json({ error: `No seller is named ${username.trim()}.` });
      return;
    }
    res.status(200).json(storefront);
  }
  catch (err) {
    log.error('Failed to load a storefront', err);
    res.status(500).json({ error: 'Failed to load the storefront.' });
  }
}
