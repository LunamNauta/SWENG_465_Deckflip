-- Every Pokemon and Magic card TCGplayer sells, copied from tcgcsv.com. Only used to look cards up (the Editor's search fields)
-- Runs automatically the first time the DB container starts with an empty volume. To run this again use npm run db:reset
-- The table starts empty. Fill it with `npm run cards:import`

-- Fuzzy text matching: similarity() for ranking and trigram indexes so typos like 'charzard' still match
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS existing_cards (
  tcgplayer_id INTEGER PRIMARY KEY,           -- TCGplayer's product id for this exact card (same id drafts.tcgplayer_id stores)
  game         TEXT NOT NULL CHECK (game IN ('Pokemon', 'Magic')),

  -- The name field searches card_name. TCGplayer's product name adds suffixes when a set has several versions of a card,
  -- e.g. 'Charizard ex - 223/197' or 'Lumra, Bellow of the Woods (Borderless) (0342)'. card_name leaves those off
  card_name    TEXT NOT NULL,                 -- e.g. 'Charizard ex'
  full_name    TEXT NOT NULL,                 -- TCGplayer's product name as-is
  variant      TEXT,                          -- e.g. 'Borderless', 'Black Dot Error'. Null for the regular version

  set_name     TEXT NOT NULL,                 -- TCGplayer's set name, e.g. 'SV03: Obsidian Flames'
  set_code     TEXT,                          -- e.g. 'OBF'
  card_number  TEXT,                          -- e.g. '125/197' (Pokemon) or '183' (Magic). Null for cards printed without one (Alpha-era Magic, some promos)
  rarity       TEXT,                          -- e.g. 'Double Rare', 'M'
  printings    TEXT[] NOT NULL DEFAULT '{}',  -- e.g. {Normal,Reverse Holofoil}. Same names as the Editor's PRINTING options
  image_url    TEXT,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now() -- When the import last saw this card
);

-- Name field: fuzzy search over card names
CREATE INDEX IF NOT EXISTS existing_cards_card_name_trgm ON existing_cards USING GIN (card_name gin_trgm_ops);
-- Set search when no card name is picked yet (the Editor's fields can be filled in any order)
CREATE INDEX IF NOT EXISTS existing_cards_set_name_trgm ON existing_cards USING GIN (set_name gin_trgm_ops);

-- Set and number fields: every version of a picked card, then every card in a picked set
CREATE INDEX IF NOT EXISTS existing_cards_lookup ON existing_cards (game, card_name, set_name);
