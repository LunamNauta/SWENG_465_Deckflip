-- All card data we get from TCGPlayer stored here
-- Source: TCGCSV (https://tcgcsv.com), a free daily copy of TCGplayer's catalog
-- One row per card. Comments show which TCGCSV field each column comes from.


-- This is almost all of the data tcgcsv will give us. We can edit this down later and remove fields we will not use
-- For now, we take all data in case we need it
CREATE TABLE IF NOT EXISTS tcgplayer_cards (
  -- Card (from /tcgplayer/{categoryId}/{groupId}/products)
  product_id            INTEGER PRIMARY KEY,  -- productId: TCGplayer's id for this card
  name                  TEXT NOT NULL,        -- name, e.g. 'Charizard ex - 199/165'
  clean_name            TEXT NOT NULL,        -- cleanName: name without punctuation, better for searching
  image_url             TEXT,                 -- imageUrl
  image_count           INTEGER,              -- imageCount
  tcgplayer_url         TEXT,                 -- url: the card's page on tcgplayer.com
  is_presale            BOOLEAN NOT NULL DEFAULT false, -- presaleInfo.isPresale
  presale_released_on   TIMESTAMP,            -- presaleInfo.releasedOn
  presale_note          TEXT,                 -- presaleInfo.note
  tcgplayer_modified_on TIMESTAMP,            -- modifiedOn: when TCGplayer last changed this card

  -- Game (from /tcgplayer/categories)
  category_id           INTEGER NOT NULL,     -- categoryId: 1 = Magic, 3 = Pokemon
  category_name         TEXT NOT NULL,        -- displayName, e.g. 'Pokemon'

  -- Set (from /tcgplayer/{categoryId}/groups)
  group_id              INTEGER NOT NULL,     -- groupId
  group_name            TEXT NOT NULL,        -- name, e.g. 'SV: Scarlet & Violet 151'
  group_abbreviation    TEXT,                 -- abbreviation, e.g. 'MEW'
  group_published_on    TIMESTAMP,            -- publishedOn: set release date

  -- Shared details (from extendedData, both games)
  card_number           TEXT,                 -- Number, e.g. '020/086'. Null for sealed products
  rarity                TEXT,                 -- Rarity, e.g. 'Double Rare' or 'U'
  card_text             TEXT,                 -- CardText (Pokemon) or OracleText (Magic). Contains HTML tags
  upc                   TEXT,                 -- UPC: barcode, only on sealed products

  -- Everything else
  extended_data         JSONB NOT NULL DEFAULT '[]', -- extendedData exactly as TCGCSV sent it, in case we need a field later
  prices                JSONB NOT NULL DEFAULT '{}', -- Prices per printing (from /prices), e.g.
                                                     -- {"Normal": {"low": 0.10, "mid": 0.25, "high": 2.00, "market": 0.18, "directLow": null},
                                                     --  "Holofoil": {...}}

  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now() -- When we last saved this row
);

-- Speeds up "show me every card in this set" and name searches
CREATE INDEX IF NOT EXISTS tcgplayer_cards_set_idx ON tcgplayer_cards (category_id, group_id);
CREATE INDEX IF NOT EXISTS tcgplayer_cards_name_idx ON tcgplayer_cards (lower(clean_name));
