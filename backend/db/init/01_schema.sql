-- Schema for DB. Will run automaticaly the first time DB container starts with empty volume
-- To run this again use npm run db:reset

-- These files are fun alphebetically in db/init so we prefix with 01, 02, ect... 
CREATE TABLE users (
  id            SERIAL PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT,  -- nullable until auth is implemented
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE drafts (
  id            SERIAL PRIMARY KEY,
  title         TEXT NOT NULL,
  card_name     TEXT NOT NULL,
  description   TEXT NOT NULL,
  price         NUMERIC(12, 2) NOT NULL,
  tcg_game      TEXT NOT NULL,
  last_modified TIMESTAMPTZ NOT NULL DEFAULT now()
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
  cards   INTEGER[] NOT NULL DEFAULT '{}'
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
