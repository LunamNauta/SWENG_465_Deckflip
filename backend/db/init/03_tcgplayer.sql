-- TCGplayer market prices, synced daily from https://tcgcsv.com
-- Holds every Pokemon and Magic card TCGplayer has, one row per card per printing
-- (e.g. Sprigatito 'Normal' and Sprigatito 'Reverse Holofoil' are two rows)
-- This table is overwritten by the sync job, so don't store our own data in it

CREATE TABLE tcgplayer_prices (
  product_id        INTEGER NOT NULL,   -- TCGplayer's ID for the card, e.g. 475417
  sub_type_name     TEXT NOT NULL,      -- printing: 'Normal', 'Holofoil', 'Reverse Holofoil', 'Foil', ...

  -- Card info
  game              TEXT NOT NULL CHECK (game IN ('Pokemon', 'Magic')),
  set_name          TEXT NOT NULL,      -- 'SV01: Scarlet & Violet Base Set'
  set_code          TEXT,               -- 'SVI'
  name              TEXT NOT NULL,      -- 'Sprigatito'
  clean_name        TEXT NOT NULL,      -- name with punctuation removed, used for search
  number            TEXT,               -- '013/198', NULL for sealed products (booster packs, boxes, ...)
  rarity            TEXT,               -- 'Common'
  image_url         TEXT,
  url               TEXT,               -- link to the card's TCGplayer page
  extended_data     JSONB NOT NULL DEFAULT '{}',  -- game-specific fields, e.g. {"HP": "70", "Stage": "Basic"}

  -- Prices in USD for Near Mint copies. NULL means TCGplayer has no data, not $0
  market_price      NUMERIC(12, 2),     -- based on recent sales, the "what it's worth" price
  low_price         NUMERIC(12, 2),     -- cheapest current listing
  mid_price         NUMERIC(12, 2),
  high_price        NUMERIC(12, 2),
  direct_low_price  NUMERIC(12, 2),     -- cheapest TCGplayer Direct listing

  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),  -- when the sync last wrote this row

  -- One row per card per printing. The sync upserts on this, ON CONFLICT (product_id, sub_type_name)
  PRIMARY KEY (product_id, sub_type_name)
);

-- Exact lookups by game + set + name, e.g. WHERE game = 'Pokemon' AND set_name = '...' AND clean_name = 'Sprigatito'
-- Also covers lookups by just game, or game + set (the leftmost columns of the index)
CREATE INDEX tcgplayer_prices_lookup ON tcgplayer_prices (game, set_name, clean_name);
