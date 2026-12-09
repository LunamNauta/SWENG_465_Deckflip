-- Schema for DB. Will run automatically the first time DB container starts with empty volume
-- To run this again use npm run db:reset

-- These files are run alphabetically in db/init so we prefix with 01, 02, etc...
CREATE TABLE users (
  id            SERIAL PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT,  -- nullable until auth is implemented
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  display_name  TEXT,  -- What the app shows for this person. Null = show the username (the sign-in name and storefront address)
  avatar        BYTEA, -- The profile picture's image file (a small JPEG, PNG or WebP). Null = no picture
  avatar_type   TEXT,  -- Its content type, e.g. 'image/jpeg'
  avatar_updated_at TIMESTAMPTZ -- Changes with the picture, so the browser's cached copy is replaced
);

-- One row per signed-in device. The raw token stays in the browser; only its hash is stored.
-- A remembered sign-in lasts 30 days. A session sign-in lasts until the browser closes, and at most 12 hours.
CREATE TABLE refresh_tokens (
  id         SERIAL PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A card the user entered in the Editor. Every card starts as a draft, then can be published.
-- Columns match the Editor form (DraftInput in frontend/src/types/drafts.ts). The card itself (name, set, number, image)
-- is copied from existing_cards when the draft is saved.
CREATE TABLE drafts (
  id                SERIAL PRIMARY KEY,
  user_id           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, -- Whose card this is

  -- Identifies which card this is
  game              TEXT NOT NULL CHECK (game IN ('Pokemon', 'Magic')),
  card_name         TEXT NOT NULL,             -- e.g. 'Charizard ex'
  set_name          TEXT NOT NULL,             -- e.g. 'Obsidian Flames'
  card_number       TEXT,                      -- e.g. '125/197'. Null for cards printed without one (Alpha-era Magic, some promos)
  printing          TEXT NOT NULL DEFAULT 'Normal', -- e.g. 'Normal', 'Holofoil', 'Foil'
  tcgplayer_id      INTEGER,                   -- The exact card picked in the Editor (existing_cards.tcgplayer_id). Null on mock drafts
  cardsight_id      TEXT,                      -- CardSight's id for the card, from the scanner. Prices eBay without a search
  image_url         TEXT,                      -- The card's TCGplayer image, copied from existing_cards

  -- Describes the card
  condition         TEXT NOT NULL DEFAULT 'Near Mint'
                    CHECK (condition IN ('Near Mint', 'Lightly Played', 'Moderately Played', 'Heavily Played', 'Damaged')),
  language          TEXT NOT NULL DEFAULT 'English',
  grading_authority TEXT CHECK (grading_authority IN ('PSA', 'BGS', 'CGC')), -- Null = not graded
  grade             TEXT,                      -- e.g. '10'. Only for graded cards
  cert_number       TEXT                       -- Grading certificate serial. Only for graded cards
);

CREATE TABLE listings (
  id      SERIAL PRIMARY KEY,
  card_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  price   NUMERIC(12, 2) NOT NULL
);

CREATE TABLE inventories (
  id      SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  card_id   INTEGER[] NOT NULL DEFAULT '{}',
  card_name TEXT[] NOT NULL DEFAULT '{}',
  set_name TEXT[] NOT NULL DEFAULT '{}',
  card_number TEXT[] NOT NULL DEFAULT '{}',
  printing TEXT[] NOT NULL DEFAULT '{}',
  card_image TEXT[] NOT NULL DEFAULT '{}',
  game TEXT[] NOT NULL DEFAULT '{}',
  grade TEXT[] NOT NULL DEFAULT '{}',
  price NUMERIC(12, 2)[] NOT NULL DEFAULT '{}',
  card_status TEXT[] NOT NULL DEFAULT '{}',
  sites TEXT[][] DEFAULT '{}'
);


-- One row per day of a card's market price. The server also creates these on startup (db.ts),
-- so an existing database gets them without db:reset.
CREATE TABLE IF NOT EXISTS card_price_days (
  tcgplayer_id INTEGER NOT NULL,
  printing     TEXT NOT NULL,
  price_date   TEXT NOT NULL, -- YYYY-MM-DD
  market_price NUMERIC(12, 2) NOT NULL,
  PRIMARY KEY (tcgplayer_id, printing, price_date)
);

-- The UTC day we last asked TCGAPI for this card. Same day means the saved points are reused.
CREATE TABLE IF NOT EXISTS card_price_fetches (
  tcgplayer_id INTEGER NOT NULL,
  printing     TEXT NOT NULL,
  tcgapi_id    INTEGER, -- Saved so the next refresh can skip the id lookup
  fetched_on   TEXT NOT NULL, -- YYYY-MM-DD UTC
  PRIMARY KEY (tcgplayer_id, printing)
);

CREATE TABLE orders (
  id          TEXT PRIMARY KEY,
  card_name   TEXT NOT NULL,
  buyer_name  TEXT NOT NULL,
  buyer_note  TEXT NOT NULL,
  marketplace TEXT NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('Paid', 'Awaiting Shipment', 'Awaiting Verification', 'Cancelled')),
  net_payout  NUMERIC(12, 2) NOT NULL
);

-- Market data saved from paid APIs, so the same card isn't looked up twice in a day.
-- data is null when the API had nothing for the card, so misses are saved too
CREATE TABLE market_data_cache (
  cache_key  TEXT PRIMARY KEY,               -- e.g. 'ebay:card:<cardsight id>'
  data       JSONB,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
