-- Debug data, copied from the in-memory arrays in backend/src/server.ts

INSERT INTO users (username, email) VALUES
  ('johndoe', 'johndoe@example.com'),
  ('janedoe', 'janedoe@example.com');

INSERT INTO drafts (title, card_name, description, price, tcg_game, last_modified) VALUES
  ('Near Mint Charizard', 'Charizard', 'Base set Charizard, lightly played edges.', 250.00, 'Pokemon', '2026-09-20T12:00:00Z'),
  ('Pikachu Promo Draft', 'Pikachu', 'Promo Pikachu listing draft — needs photos.', 40.00, 'Pokemon', '2026-09-20T15:30:00Z');

INSERT INTO listings (card_id, user_id, price) VALUES
  (100, 1, 100),
  (200, 2, 400);

INSERT INTO inventories (user_id, cards) VALUES
  (1, '{100, 300}'),
  (2, '{200, 400}');

INSERT INTO orders (id, card_name, buyer_name, buyer_note, marketplace, status, net_payout) VALUES
  ('39204-TCG', 'Monkey D. Luffy Manga', 'Sarah Connor', 'Verified Collector', 'TCGplayer Direct', 'Paid', 3180),
  ('10924-EB', 'Black Lotus (BGS 8.5)', 'Marcus Vance', 'Verified Collector', 'eBay Store', 'Awaiting Shipment', 22400),
  ('29402-CM', 'Charizard ex 199/165', 'Nils Probst', 'Verified Collector', 'CardMarket EU', 'Awaiting Verification', 184),
  ('49201-DP', 'Arceus XY Promo', 'Jessica Alba', 'Verified Collector', 'Depop Social', 'Cancelled', 0);
