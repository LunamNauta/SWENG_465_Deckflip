// SQL for existing_cards: every Pokemon and Magic card on TCGplayer, copied in by scripts/import-cards.ts.
// The Editor's name -> set -> number fields search it, and drafts copy their card details from it
import { query } from '../../core/db.ts';
import type { Game } from '../../core/games.ts';

// One row in the existing_cards table (see db/init/02_existing_cards.sql). updated_at is left out because the database sets it
export interface ExistingCard {
  tcgplayer_id: number;
  game: Game;
  card_name: string;
  full_name: string;
  variant: string | null;
  set_name: string;
  set_code: string | null;
  card_number: string | null;
  rarity: string | null;
  printings: string[];
  image_url: string | null;
}

const COLUMNS = ['tcgplayer_id', 'game', 'card_name', 'full_name', 'variant', 'set_name', 'set_code',
  'card_number', 'rarity', 'printings', 'image_url'] as const;

// Postgres allows 65,535 parameters per query. 500 cards x 11 columns stays well under that
const BATCH_SIZE = 500;

// Save cards from the import. A card that's already saved (same tcgplayer_id) gets updated instead
export async function db_upsert_existing_cards(cards: ExistingCard[]): Promise<void> {
  for (let start = 0; start < cards.length; start += BATCH_SIZE) {
    const batch = cards.slice(start, start + BATCH_SIZE);

    // One ($1, $2, ...) group per card, e.g. ($1, ..., $11), ($12, ..., $22)
    const rows = batch.map((_, i) => `(${COLUMNS.map((_, j) => `$${i * COLUMNS.length + j + 1}`).join(', ')})`);
    const params = batch.flatMap((card) => COLUMNS.map((column) => card[column]));

    await query(
      `INSERT INTO existing_cards (${COLUMNS.join(', ')})
       VALUES ${rows.join(', ')}
       ON CONFLICT (tcgplayer_id) DO UPDATE SET
         ${COLUMNS.filter((column) => column !== 'tcgplayer_id').map((column) => `${column} = EXCLUDED.${column}`).join(', ')},
         updated_at = now()`,
      params
    );
  }
}

// One card from the catalog, or null if there's no card with that id. Drafts use it to check the card is real before saving
export async function db_get_existing_card(tcgplayerId: number): Promise<ExistingCard | null> {
  const rows = await query<ExistingCard>(
    `SELECT ${COLUMNS.join(', ')} FROM existing_cards WHERE tcgplayer_id = $1`,
    [tcgplayerId]
  );
  return rows[0] ?? null;
}

// A set in the Editor's set field, e.g. { setName: 'SV03: Obsidian Flames', setCode: 'OBF', versions: 4 }
export interface CardSet {
  setName: string;
  setCode: string | null;
  versions: number; // How many versions of the card the set has
}

// An exact card in the Editor's number field. Picking one gives the draft its tcgplayerId
export interface CardVersion {
  tcgplayerId: number;
  cardNumber: string | null;
  variant: string | null;
  rarity: string | null;
  printings: string[];
  imageUrl: string | null;
  fullName: string;
}

// Name field: up to 20 card names that fuzzy match what the user typed. `<%` uses the 0.4 threshold set in db.ts
export async function db_search_card_names(game: ExistingCard['game'], text: string): Promise<string[]> {
  // Names that start with the typed text come first, then the closest overall matches.
  // \ % and _ are escaped so ILIKE matches them literally
  const startsWith = `${text.replace(/[\\%_]/g, '\\$&')}%`;

  const rows = await query<{ card_name: string }>(
    `SELECT card_name FROM existing_cards
     WHERE game = $1 AND $2 <% card_name
     GROUP BY card_name
     ORDER BY card_name ILIKE $3 DESC, similarity($2, card_name) DESC, card_name
     LIMIT 20`,
    [game, text, startsWith]
  );
  return rows.map((row) => row.card_name);
}

// Set field: the sets that have this card, newest first. text (what the user typed, or null) narrows them down
export async function db_get_card_sets(game: ExistingCard['game'], cardName: string, text: string | null): Promise<CardSet[]> {
  return await query<CardSet>(
    `SELECT set_name AS "setName", set_code AS "setCode", count(*)::int AS versions
     FROM existing_cards
     WHERE game = $1 AND card_name = $2 AND ($3::text IS NULL OR $3 <% set_name OR lower(set_code) = lower($3))
     GROUP BY set_name, set_code
     -- Typing a set code exactly ('obf') puts that set first. TCGplayer ids go up over time, so a higher id = newer set
     ORDER BY coalesce(lower(set_code) = lower($3), false) DESC, word_similarity(coalesce($3, ''), set_name) DESC,
              max(tcgplayer_id) DESC
     LIMIT 50`,
    [game, cardName, text]
  );
}

// Number field: every version of the card in one set, in collector number order
export async function db_get_card_versions(game: ExistingCard['game'], cardName: string, setName: string): Promise<CardVersion[]> {
  return await query<CardVersion>(
    `SELECT tcgplayer_id AS "tcgplayerId", card_number AS "cardNumber", variant, rarity, printings,
            image_url AS "imageUrl", full_name AS "fullName"
     FROM existing_cards
     WHERE game = $1 AND card_name = $2 AND set_name = $3
     -- length() first so '36' comes before '183'. Cards without a number go last
     ORDER BY card_number IS NULL, length(card_number), card_number, variant NULLS FIRST`,
    [game, cardName, setName]
  );
}
