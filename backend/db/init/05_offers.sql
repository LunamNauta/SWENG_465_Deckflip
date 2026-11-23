-- Offers buyers make on published cards, and the counters that answer them.
-- Runs on a fresh database only. The server also creates this on startup (initDatabase() in src/core/db.ts),
-- so an existing database gets it without db:reset. Keep the two in sync.
--
-- One row per offer. A counter is a new row whose parent_id is the offer it answers, so one negotiation is a chain:
--   buyer offers $40 (countered) -> seller counters $46 (countered) -> buyer counters $43 (pending)
-- Only the newest offer in a chain can be pending, and only the person who didn't make it can accept, decline or counter it
CREATE TABLE IF NOT EXISTS offers (
  id           SERIAL PRIMARY KEY,
  seller_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  buyer_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,

  -- The card, as the seller's inventory names it. Inventory has no id per card, so it's the TCGplayer id and printing
  tcgplayer_id INTEGER NOT NULL,
  printing     TEXT NOT NULL,
  -- Copied from the inventory when the first offer is made, so the offer still reads right if the card changes later
  card_name    TEXT NOT NULL,
  card_image   TEXT,
  asking_price NUMERIC(12, 2),              -- Null when the seller published the card without a price

  amount       NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  note         TEXT,                        -- Optional message with the offer, e.g. 'Can pick up Saturday'
  made_by      TEXT NOT NULL CHECK (made_by IN ('buyer', 'seller')),
  status       TEXT NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending', 'accepted', 'declined', 'countered', 'withdrawn')),
  parent_id    INTEGER REFERENCES offers(id) ON DELETE CASCADE, -- The offer this one counters. Null for the first offer

  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  responded_at TIMESTAMPTZ,                 -- When it stopped being pending

  CHECK (seller_id <> buyer_id)
);

CREATE INDEX IF NOT EXISTS offers_seller ON offers (seller_id, created_at);
CREATE INDEX IF NOT EXISTS offers_buyer ON offers (buyer_id, created_at);
-- One open negotiation per buyer per card. Two quick clicks can't open two
CREATE UNIQUE INDEX IF NOT EXISTS offers_one_pending ON offers (buyer_id, seller_id, tcgplayer_id, printing) WHERE status = 'pending';
