-- eBay publishing. Runs on a fresh database only. The server also creates these on startup (initDatabase() in
-- src/core/db.ts), so an existing database gets them without db:reset. Keep the two in sync.

-- A seller's connection to their eBay account: one row per user. Tokens are encrypted (src/core/crypto.ts), never plain text.
-- The row is deleted when the seller disconnects, when eBay says the token is no longer valid, or when eBay reports the
-- eBay account was deleted (the account deletion notifications)
CREATE TABLE IF NOT EXISTS ebay_accounts (
  user_id                  INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  environment              TEXT NOT NULL CHECK (environment IN ('sandbox', 'production')), -- Sandbox tokens don't work in production
  ebay_user_id             TEXT,          -- eBay's id for the seller. The account deletion notifications name accounts by it
  ebay_username            TEXT,
  refresh_token_enc        TEXT NOT NULL, -- Lasts about 18 months. Trades for access tokens
  refresh_token_expires_at TIMESTAMPTZ NOT NULL,
  access_token_enc         TEXT,          -- Lasts 2 hours. Kept so most requests don't need a refresh
  access_token_expires_at  TIMESTAMPTZ,
  scopes                   TEXT NOT NULL, -- Space separated, what the seller agreed to

  -- What every listing from this seller uses. All must be set before a card can be published
  fulfillment_policy_id    TEXT,          -- eBay business policies: shipping, payment and returns, made in Seller Hub
  payment_policy_id        TEXT,
  return_policy_id         TEXT,
  merchant_location_key    TEXT,          -- Our name for the seller's ship-from address, saved on eBay
  ship_country             TEXT,          -- The ship-from address as typed, so the screen can show it
  ship_postal_code         TEXT,
  ship_city                TEXT,
  ship_state               TEXT,

  connected_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Remembers who started a sign-in with eBay. eBay sends the seller's browser back to /api/ebay/callback without our
-- Authorization header, so the random 'state' we sent is the only way to know which user it was. Each is used once
CREATE TABLE IF NOT EXISTS ebay_oauth_states (
  state      TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One row per card listed (or being listed) on eBay
CREATE TABLE IF NOT EXISTS ebay_listings (
  id           SERIAL PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  draft_id     INTEGER,         -- No foreign key: deleting a draft must not erase the record of a listing that may still be live
  tcgplayer_id INTEGER NOT NULL,
  printing     TEXT NOT NULL,
  card_name    TEXT NOT NULL,
  sku          TEXT NOT NULL,   -- Our id for the item on eBay, 'DF' + the draft id. Publishing the same draft twice reuses it
  offer_id     TEXT,            -- eBay's id for the priced offer
  listing_id   TEXT,            -- eBay's item number once it's live. The listing page is ebay.com/itm/<listing_id>
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'published', 'ended')),
  title        TEXT NOT NULL,
  price        NUMERIC(12, 2) NOT NULL,
  environment  TEXT NOT NULL CHECK (environment IN ('sandbox', 'production')),
  last_error   TEXT,            -- Why the last attempt failed, for a 'pending' row
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ,
  ended_at     TIMESTAMPTZ,
  UNIQUE (user_id, sku)
);
CREATE INDEX IF NOT EXISTS ebay_listings_user_status ON ebay_listings (user_id, status);
