-- Paying a seller for an accepted offer through Stripe Connect, and the messages a buyer and seller send about the sale.
-- Runs on a fresh database only. The server also creates this on startup (initDatabase() in src/core/db.ts),
-- so an existing database gets it without db:reset. Keep the two in sync.

-- A seller's Stripe account, where their sales are paid. One per user. Only the account id and whether it's ready are kept:
-- everything else (name, bank, identity checks) stays with Stripe, so Deckflip never holds it
CREATE TABLE IF NOT EXISTS payment_accounts (
  user_id           INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  stripe_account_id TEXT NOT NULL UNIQUE,
  ready             BOOLEAN NOT NULL DEFAULT false, -- Last time Stripe was asked, the account could receive payments
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One row per Stripe Checkout page a buyer was sent to. offer_id is the accepted offer (the newest one in the negotiation).
-- amount_cents is copied from the offer when the page is made, and is what the webhook checks the payment against
CREATE TABLE IF NOT EXISTS payments (
  id                       SERIAL PRIMARY KEY,
  offer_id                 INTEGER NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
  seller_id                INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  buyer_id                 INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount_cents             INTEGER NOT NULL CHECK (amount_cents >= 50),
  fee_cents                INTEGER NOT NULL DEFAULT 0 CHECK (fee_cents >= 0),
  currency                 TEXT NOT NULL DEFAULT 'usd',
  status                   TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'expired', 'failed')),
  stripe_session_id        TEXT UNIQUE,
  stripe_payment_intent_id TEXT,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at                  TIMESTAMPTZ
);
-- An offer is paid for once, and has one open Checkout page at a time, so a double click can't make two
CREATE UNIQUE INDEX IF NOT EXISTS payments_one_paid ON payments (offer_id) WHERE status = 'paid';
CREATE UNIQUE INDEX IF NOT EXISTS payments_one_pending ON payments (offer_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS payments_offer ON payments (offer_id);

-- Messages between the buyer and seller of one negotiation. offer_id is the FIRST offer in the negotiation, which never
-- changes (counters point back at it), so the thread stays together through every counter.
-- kind 'address' is a shipping address the sender chose to share. Both kinds are shown as plain text
CREATE TABLE IF NOT EXISTS order_messages (
  id         SERIAL PRIMARY KEY,
  offer_id   INTEGER NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
  sender_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'address')),
  body       TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at    TIMESTAMPTZ                      -- When the other person opened it. Null until then
);
CREATE INDEX IF NOT EXISTS order_messages_thread ON order_messages (offer_id, id);
CREATE INDEX IF NOT EXISTS order_messages_sender ON order_messages (sender_id, created_at);
