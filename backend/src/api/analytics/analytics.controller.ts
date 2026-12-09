// Analytics screen totals: how many cards the user has published, and what their sold cards sold for
import type { Request, Response } from 'express';
import { db_count_published, db_sum_sold } from '../inventories/inventories.repo.ts';
import { logger } from '../../core/logger.ts';

const log = logger('analytics');

// GET /api/analytics/summary
// Counts and payouts for the logged-in user. Price appreciation is computed on the client
// from GET /api/market/trends, which already has each saved card's market history.
export async function get_analytics_summary(_req: Request, res: Response): Promise<void> {
  const userId: number = res.locals.userId;

  try {
    // Published cards are the user's active listings, the same cards the Overview shows.
    // (The listings table is only filled by debug SQL, so it isn't used.)
    const activeListings = await db_count_published(userId);

    // Cards the user marked sold on the card page, at the price they sold for.
    // (Orders in the database are shared debug rows with no owner, so they aren't used.)
    const salesVolume = await db_sum_sold(userId);

    res.status(200).json({
      activeListings,
      salesVolume,
    });
  }
  catch (err) {
    log.error('Failed to get analytics summary', err);
    res.status(500).json({ error: 'Failed to get analytics summary.' });
  }
}
