-- Debug data so a new database has something to look at. Runs after the tables exist (see 01_schema.sql)

INSERT INTO users (username, email) VALUES
  ('johndoe', 'johndoe@example.com'),
  ('janedoe', 'janedoe@example.com');

INSERT INTO drafts (user_id, game, card_name, set_name, card_number, printing, condition, grading_authority, grade, cert_number) VALUES
  (1, 'Pokemon', 'Charizard', 'Base Set', '4/102', 'Unlimited Holofoil', 'Lightly Played', NULL, NULL, NULL),
  (1, 'Pokemon', 'Pikachu', 'Base Set', '58/102', 'Unlimited', 'Near Mint', 'PSA', '9', '9284710492'),
  (2, 'Magic', 'Sol Ring', 'Commander Masters', '400', 'Normal', 'Near Mint', NULL, NULL, NULL);

INSERT INTO listings (card_id, user_id, price) VALUES
  (100, 1, 100),
  (200, 2, 400);

/*
INSERT INTO inventories (user_id, cards) VALUES
  (1, '{100, 300}'),
  (2, '{200, 400}');
*/
INSERT INTO orders (id, card_name, buyer_name, buyer_note, marketplace, status, net_payout) VALUES
  ('39204-TCG', 'Monkey D. Luffy Manga', 'Sarah Connor', 'Verified Collector', 'TCGplayer Direct', 'Paid', 3180),
  ('10924-EB', 'Black Lotus (BGS 8.5)', 'Marcus Vance', 'Verified Collector', 'eBay Store', 'Awaiting Shipment', 22400),
  ('29402-CM', 'Charizard ex 199/165', 'Nils Probst', 'Verified Collector', 'CardMarket EU', 'Awaiting Verification', 184),
  ('49201-DP', 'Arceus XY Promo', 'Jessica Alba', 'Verified Collector', 'Depop Social', 'Cancelled', 0);
