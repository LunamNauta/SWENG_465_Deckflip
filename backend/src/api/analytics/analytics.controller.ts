// Analytics screen totals: how many cards the user has saved, and sales volume (0 until sales are stored)
import type { Request, Response } from 'express';
import { query } from '../../core/db.ts';

// GET /api/analytics/summary
// Counts and payouts for the logged-in user. Price appreciation is computed on the client
// from GET /api/market/trends, which already has each saved card's market history.
export async function get_analytics_summary(_req: Request, res: Response): Promise<void> {
  const userId: number = res.locals.userId;

  try {
    // Saved cards are the user's listings. The listings table is only filled by debug SQL,
    // and publishing does not write to it yet.
    const [listings] = await query<{ count: number }>(
      'SELECT COUNT(*)::int AS count FROM drafts WHERE user_id = $1',
      [userId]
    );

    // Orders in the database are shared debug rows with no owner, so they are not this user's sales.
    // Completed payouts will be summed here once a sale is stored for the user.
    res.status(200).json({
      activeListings: listings?.count ?? 0,
      salesVolume: 0,
    });
  }
  catch (err) {
    console.error('Failed to get analytics summary:', err);
    res.status(500).json({ error: 'Failed to get analytics summary.' });
  }
}
