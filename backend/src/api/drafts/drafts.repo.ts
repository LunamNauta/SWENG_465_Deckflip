// SQL for the drafts table (db/init/01_schema.sql). Columns are snake_case; drafts.controller.ts converts for the frontend
import { query } from '../../core/db.ts';
import type { Game } from '../../core/games.ts';

// One row in the drafts table
export interface Draft {
  id: number;
  user_id: number;

  // Identifies which card this is
  game: Game;
  card_name: string;
  set_name: string;
  card_number: string | null; // Null for cards printed without a number (Alpha-era Magic, some promos)
  printing: string;
  tcgplayer_id: number | null; // The exact card picked in the Editor. Null on mock drafts
  cardsight_id: string | null; // CardSight's id, from the scanner. Null when the card was typed in
  image_url: string | null; // The card's TCGplayer image, copied from existing_cards

  // Describes the card
  condition: string;
  language: string;
  grading_authority: 'PSA' | 'BGS' | 'CGC' | null; // Null = not graded
  grade: string | null;
  cert_number: string | null;
}

// Everything needed to create a draft. The database creates the id
export type NewDraft = Omit<Draft, 'id'>;

const DRAFT_COLUMNS = `id, user_id, game, card_name, set_name, card_number, printing, tcgplayer_id, cardsight_id, image_url,
  condition, language, grading_authority, grade, cert_number`;

// Add a card to the user's drafts and return the saved row (including its new id)
export async function db_create_draft(draft: NewDraft): Promise<Draft> {
  const rows = await query<Draft>(
    `INSERT INTO drafts (user_id, game, card_name, set_name, card_number, printing, tcgplayer_id, cardsight_id, image_url,
       condition, language, grading_authority, grade, cert_number)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
     RETURNING ${DRAFT_COLUMNS}`,
    [
      draft.user_id, draft.game, draft.card_name, draft.set_name, draft.card_number, draft.printing, draft.tcgplayer_id,
      draft.cardsight_id, draft.image_url, draft.condition, draft.language, draft.grading_authority, draft.grade, draft.cert_number,
    ]
  );
  return rows[0]!;
}

// Get every draft belonging to one user, newest first
export async function db_get_drafts(userId: number): Promise<Draft[]> {
  return await query<Draft>(
    `SELECT ${DRAFT_COLUMNS} FROM drafts WHERE user_id = $1 ORDER BY id DESC`,
    [userId]
  );
}

// How many drafts one user has
export async function db_count_drafts(userId: number): Promise<number> {
  const rows = await query<{ count: number }>(
    'SELECT COUNT(*)::int AS count FROM drafts WHERE user_id = $1',
    [userId]
  );
  return rows[0]?.count ?? 0;
}

// Delete one of the user's drafts and return it, or null if no draft with that id belongs to this user.
// Checking user_id too means a user can never delete someone else's draft
export async function db_delete_draft(draftId: number, userId: number): Promise<Draft | null> {
  const rows = await query<Draft>(
    `DELETE FROM drafts WHERE id = $1 AND user_id = $2 RETURNING ${DRAFT_COLUMNS}`,
    [draftId, userId]
  );
  return rows[0] ?? null;
}

// Delete the newest draft for one card (matched by TCGplayer id and printing) once that card is removed from the inventory,
// so a removed card does not leave an orphaned draft behind. A draft with a live eBay listing is never deleted,
// because the listing record needs it. Returns how many drafts were deleted (0 or 1)
export async function db_delete_unlisted_draft_for_card(userId: number, tcgplayerId: number, printing: string): Promise<number> {
  const rows = await query<{ id: number }>(
    `DELETE FROM drafts WHERE id = (
       SELECT d.id FROM drafts d
       WHERE d.user_id = $1 AND d.tcgplayer_id = $2 AND d.printing = $3
         AND NOT EXISTS (SELECT 1 FROM ebay_listings l WHERE l.user_id = d.user_id AND l.draft_id = d.id AND l.status = 'published')
       ORDER BY d.id DESC LIMIT 1
     ) RETURNING id`,
    [userId, tcgplayerId, printing]
  );
  return rows.length;
}
