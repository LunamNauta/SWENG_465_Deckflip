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

// An exact card in the Editor's number field. Picking one gives the draft its tcgplayerId,
// and its cardName and setName fill in those fields if the user picked the number first
export interface CardVersion {
  tcgplayerId: number;
  cardName: string;
  setName: string;
  cardNumber: string | null;
  variant: string | null;
  rarity: string | null;
  printings: string[];
  imageUrl: string | null;
  fullName: string;
}

// The Editor's name, set and number fields can be filled in any order. Each search below takes whatever the user
// already picked in the other fields as optional filters (null = not picked yet), so its options always fit them.

// \ % and _ escaped, so ILIKE matches what the user typed literally
function like_prefix(text: string): string {
  return `${text.replace(/[\\%_]/g, '\\$&')}%`;
}

// Name field: card names. text = what the user typed (fuzzy, `<%` uses the 0.4 threshold set in db.ts), up to 50,
// names that start with the typed text first. Without text (only a set is picked), up to 300 names in the set A-Z
export async function db_search_card_names(game: ExistingCard['game'], text: string | null, setName: string | null): Promise<string[]> {
  const rows = await query<{ card_name: string }>(
    `SELECT card_name FROM existing_cards
     WHERE game = $1 AND ($2::text IS NULL OR $2 <% card_name) AND ($4::text IS NULL OR set_name = $4)
     GROUP BY card_name
     ORDER BY coalesce(card_name ILIKE $3, false) DESC, similarity(coalesce($2, ''), card_name) DESC, card_name
     LIMIT $5`,
    [game, text, text === null ? null : like_prefix(text), setName, text === null ? 300 : 50]
  );
  return rows.map((row) => row.card_name);
}

// Set field: up to 50 sets, newest first. Narrowed by the picked card name and/or what the user typed
// (fuzzy on the name, or an exact set code like 'obf')
export async function db_get_card_sets(game: ExistingCard['game'], cardName: string | null, text: string | null): Promise<CardSet[]> {
  return await query<CardSet>(
    `SELECT set_name AS "setName", set_code AS "setCode", count(*)::int AS versions
     FROM existing_cards
     WHERE game = $1 AND ($2::text IS NULL OR card_name = $2)
      AND ($3::text IS NULL OR $3 <% set_name OR lower(set_code) = lower($3))
     GROUP BY set_name, set_code
     -- Typing a set code exactly ('obf') puts that set first. TCGplayer ids go up over time, so a higher id = newer set
     ORDER BY coalesce(lower(set_code) = lower($3), false) DESC, word_similarity(coalesce($3, ''), set_name) DESC,
              max(tcgplayer_id) DESC
     LIMIT 50`,
    [game, cardName, text]
  );
}

// One card in the Inventory catalog search, before live prices are attached
export interface CatalogCard {
  tcgplayerId: number;
  cardName: string;
  setName: string;
  cardNumber: string | null;
  variant: string | null;
  rarity: string | null;
  printings: string[];
  imageUrl: string | null;
  fullName: string;
}

// Name, set name, set code, or collector number. $2 is the typed text, $3 is a contains pattern, $4 is a number prefix.
// Once a set is picked ($5), the text has to match the card. Otherwise "pikachu" matches the set
// Detective Pikachu and every card in it, including Machamp, comes back.
const CATALOG_MATCH = `
  (
    card_name ILIKE $3
    OR ltrim(coalesce(card_number, ''), '0') ILIKE $4
    OR lower(coalesce(set_code, '')) = lower($2)
    OR ($5::text IS NULL AND set_name ILIKE $3)
  )
`;

// \ % and _ escaped, so ILIKE matches the typed text anywhere in the name or set
function like_contains(text: string): string {
  return `%${text.replace(/[\\%_]/g, '\\$&')}%`;
}

// Names searched when the Search page is empty. The newest printing of each name is shown.
export const POPULAR_CARD_NAMES: Record<ExistingCard['game'], string[]> = {
  Pokemon: ['Charizard', 'Pikachu', 'Umbreon', 'Mew'],
  Magic: ['Sol Ring', 'Sheoldred', 'Ragavan', 'Lightning Bolt'],
};

// Two newest printings of each popular name. setName narrows the cards only.
// sets is the newest sets that include one of those names, so the filter can list them.
export async function db_popular_cards(
  game: ExistingCard['game'],
  names: string[],
  setName: string | null,
): Promise<{ cards: CatalogCard[]; sets: string[] }> {
  const prefixes = names.map((name) => like_prefix(name));
  const [cards, sets] = await Promise.all([
    query<CatalogCard>(
      `SELECT tcgplayer_id AS "tcgplayerId", "cardName", "setName", "cardNumber", variant, rarity, printings, "imageUrl", "fullName"
       FROM (
         SELECT c.tcgplayer_id, c.card_name AS "cardName", c.set_name AS "setName", c.card_number AS "cardNumber",
             c.variant, c.rarity, c.printings, c.image_url AS "imageUrl", c.full_name AS "fullName",
             popular.ord,
             row_number() OVER (PARTITION BY popular.ord ORDER BY c.tcgplayer_id DESC) AS rn
         FROM unnest($2::text[]) WITH ORDINALITY AS popular(prefix, ord)
         JOIN existing_cards c
           ON c.game = $1 AND c.card_name ILIKE popular.prefix
          AND ($3::text IS NULL OR c.set_name = $3)
       ) ranked
       WHERE rn <= 2
       ORDER BY ord, rn`,
      [game, prefixes, setName]
    ),
    query<{ setName: string }>(
      `SELECT c.set_name AS "setName"
       FROM existing_cards c
       WHERE c.game = $1
         AND EXISTS (
           SELECT 1 FROM unnest($2::text[]) AS popular(prefix)
           WHERE c.card_name ILIKE popular.prefix
         )
       GROUP BY c.set_name
       ORDER BY max(c.tcgplayer_id) DESC, c.set_name
       LIMIT 20`,
      [game, prefixes]
    ),
  ]);

  return { cards, sets: sets.map((row) => row.setName) };
}

// Every set for one game, newest first. The Search page keeps this list while the user types.
export async function db_list_game_sets(game: ExistingCard['game']): Promise<string[]> {
  const rows = await query<{ setName: string }>(
    `SELECT set_name AS "setName"
     FROM existing_cards
     WHERE game = $1
     GROUP BY set_name
     ORDER BY max(tcgplayer_id) DESC, set_name`,
    [game]
  );
  return rows.map((row) => row.setName);
}

// One set on the Collector page: how many cards it has, and how many of those the user already owns
export interface SetProgress {
  setName: string;
  total: number;
  owned: number;
}

// Every set for one game, newest first, with a collected count. ownedIds are the user's inventory card ids.
// A card owned more than once still counts once.
export async function db_list_set_progress(game: ExistingCard['game'], ownedIds: number[]): Promise<SetProgress[]> {
  return await query<SetProgress>(
    `SELECT set_name AS "setName",
        count(*)::int AS total,
        count(*) FILTER (WHERE tcgplayer_id = ANY($2::int[]))::int AS owned
     FROM existing_cards
     WHERE game = $1
     GROUP BY set_name
     ORDER BY max(tcgplayer_id) DESC, set_name`,
    [game, ownedIds]
  );
}

// Every card in one set, in collector-number order. No row cap: a set checklist has to show the whole set.
export async function db_list_set_cards(game: ExistingCard['game'], setName: string): Promise<CatalogCard[]> {
  return await query<CatalogCard>(
    `SELECT tcgplayer_id AS "tcgplayerId", card_name AS "cardName", set_name AS "setName",
        card_number AS "cardNumber", variant, rarity, printings, image_url AS "imageUrl", full_name AS "fullName"
     FROM existing_cards
     WHERE game = $1 AND set_name = $2
     ORDER BY card_number IS NULL, length(card_number), card_number, card_name, variant NULLS FIRST`,
    [game, setName]
  );
}

// Search page catalog. setName narrows the cards only; sets is every set that matches the text, so the filter can list them
export async function db_search_catalog(
  game: ExistingCard['game'],
  text: string,
  setName: string | null,
): Promise<{ cards: CatalogCard[]; sets: string[] }> {
  const contains = like_contains(text);
  const numberPrefix = like_prefix(text.replace(/^0+(?=\d)/, ''));

  const [cards, sets] = await Promise.all([
    query<CatalogCard>(
      `SELECT tcgplayer_id AS "tcgplayerId", card_name AS "cardName", set_name AS "setName",
          card_number AS "cardNumber", variant, rarity, printings, image_url AS "imageUrl", full_name AS "fullName"
       FROM existing_cards
       WHERE game = $1 AND ${CATALOG_MATCH} AND ($5::text IS NULL OR set_name = $5)
       ORDER BY similarity(card_name, $2) DESC, similarity(set_name, $2) DESC, card_name, set_name, variant NULLS FIRST
       LIMIT 30`,
      [game, text, contains, numberPrefix, setName]
    ),
    query<{ setName: string }>(
      `SELECT set_name AS "setName"
       FROM existing_cards
       WHERE game = $1 AND ${CATALOG_MATCH}
       GROUP BY set_name
       ORDER BY max(similarity(set_name, $2)) DESC, max(similarity(card_name, $2)) DESC, count(*) DESC, set_name
       LIMIT 40`,
      [game, text, contains, numberPrefix, null]
    ),
  ]);

  return { cards, sets: sets.map((row) => row.setName) };
}

// Number field: up to 100 exact cards, narrowed by the picked name and/or set and/or the typed number.
// '4' and '004' both match '004/102', since TCGplayer pads some numbers with zeros
export async function db_get_card_versions(
  game: ExistingCard['game'],
  cardName: string | null,
  setName: string | null,
  numberText: string | null,
): Promise<CardVersion[]> {
  const numberPrefix = numberText === null ? null : like_prefix(numberText.replace(/^0+(?=\d)/, ''));
  return await query<CardVersion>(
    `SELECT tcgplayer_id AS "tcgplayerId", card_name AS "cardName", set_name AS "setName", card_number AS "cardNumber",
        variant, rarity, printings, image_url AS "imageUrl", full_name AS "fullName"
     FROM existing_cards
     WHERE game = $1 AND ($2::text IS NULL OR card_name = $2) AND ($3::text IS NULL OR set_name = $3)
      AND ($4::text IS NULL OR ltrim(card_number, '0') ILIKE $4)
     -- length() first so '36' comes before '183'. Cards without a number go last
     ORDER BY card_number IS NULL, length(card_number), card_number, card_name, set_name, variant NULLS FIRST
     LIMIT 100`,
    [game, cardName, setName, numberPrefix]
  );
}
