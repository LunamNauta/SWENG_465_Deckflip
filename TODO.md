# TODO

## Card catalog

- [ ] Import Japanese Pokémon (TCGCSV's Pokémon Japan category). `addDraft` only accepts English Pokémon for now.
- [ ] Decide how often to re-run the import when new sets come out (manual, or a scheduled job).

## Auth and security

- [ ] `GET /api/users` and `GET /api/inventory` need a sign-in, but any signed-in user can see everyone's emails and inventories, and anyone can sign up. Remove them, or limit them to the user's own data.
- [ ] Add a minimum password length to `POST /api/users`. Only the Sign Up screen checks it (8 characters).

## API

- [ ] **`GET /api/market/recommend`** still answers 501. Build it (see the comments in `market.controller.ts`), or remove it from the code and docs.
- [ ] **`GET /api/orders`:** the Overview screen calls it, but it doesn't exist, so the screen shows its mock orders. Add the route, controller and repo. The `orders` table needs an owner (`user_id`) first.
- [ ] **Listings:** the `listings` table has no endpoints. `card_id` also has no foreign key.
- [ ] Add a way to edit a draft, not just add or delete one.
- [ ] Run a Stripe test key through **Create Checkout** and **Send Invoice** in Postman. Their success responses have only been checked by reading the code.

## Payments and messages

Built: sellers connect Stripe (Connect, Express accounts), buyers pay accepted offers on Stripe's page, the webhook records it, and each negotiation has a chat. Not built:

- [ ] **Paid doesn't change inventory.** A paid card isn't marked sold, and an eBay listing of it isn't ended. The seller has to do both, and the Offers card tells them to.
- [ ] Refunds and disputes. They happen in the Stripe Dashboard and Deckflip doesn't hear about them. Handle `charge.refunded` and `charge.dispute.created` in the webhook, and show them on the offer.
- [ ] Update a seller's readiness when Stripe says their account changed. It's only checked when they open Integrations or a buyer pays. Stripe sends these as "thin" account events to a separate webhook endpoint.
- [ ] Sellers outside the US. Stripe can pay out across borders only in some setups (`SELLER_COUNTRY` in `stripe-connect.ts`).
- [ ] Shipping: tracking numbers, a "shipped" step, and holding the money until delivery.
- [ ] Email or push when a message arrives. They only show in the sidebar count and on the Offers screen.
- [ ] Block or report a person in the chat. A declined buyer can still send messages on that offer.
- [ ] Run the new Payments requests in Postman with a Stripe test key, and pay an offer all the way through. The Stripe calls were written from Stripe's docs and tested only against a fake Stripe, since the backend's packages couldn't be installed where it was built.

## Inventory

- [ ] Decide what an inventory is. The `inventories` columns planned in commit `f850c18` (`card_id`, `card_name`, `game`, `price`, ...) were never connected to any code, and broke `db:reset`, so the table is back to `cards INTEGER[]`.
- [ ] `cards` has no foreign key. Consider an `inventory_cards` table that references drafts or `existing_cards`.
- [ ] Nothing stops two `POST /api/inventory` requests at the same moment from both creating one. Add a `UNIQUE` on `user_id`.
- [ ] Connect the Inventory screen. It lists drafts for now.

## eBay

Built: connect, policies, ship-from address, list a card, end a listing, account deletion notices. Not built:

- [ ] **Try it against eBay's sandbox.** The code was checked against a fake eBay, not the real one. The first real run may turn up an item specific eBay wants for card games (the error says which; add it in `build_aspects` in `integrations/ebay/listing.ts`), or an image address it won't take.
- [ ] **Photos.** Listings use TCGplayer's stock image. Let the seller upload their own (eBay's Media API, or the Scanner's photo), especially for graded cards. `POST /api/ebay/publish` already takes `imageUrls`.
- [ ] **Verify the signature on account deletion notices** (`X-EBAY-SIGNATURE`, checked against a public key from eBay's Notification API). They're accepted without it for now.
- [ ] **Know when a card sells.** Nothing reads eBay orders yet, so a sold card stays "Live" in Deckflip. Poll or subscribe to orders (Fulfillment API), mark the listing and inventory sold, and end the card's other listings.
- [ ] **Keep prices in step.** Changing a card's price in Deckflip doesn't change a live listing. `update_offer` in `inventory-api.ts` can already do it.
- [ ] **Create default policies** for sellers who have none, instead of sending them to Seller Hub (Account API `createFulfillmentPolicy` and friends).
- [ ] Quantity is always 1, so a seller with three copies makes three drafts. Decide whether to list one offer with a quantity.
- [ ] Changing the ship-from address makes a new location on the seller's eBay account, because eBay can't edit a saved address. The old ones are left there. Disable them (Inventory API `disableInventoryLocation`) once no offer uses them.
- [ ] Only the US marketplace (`EBAY_US`, dollars) is supported.
- [ ] Sandbox connections are not carried over to production, by design. Sellers connect again.

## Database commands

The SQL in `backend/db/init/` only runs on a fresh volume, and `db:reset` wipes everything (including the ~7 min card import). `initDatabase()` in `core/db.ts` adds tables and columns to existing databases, but has to be edited by hand.

- [ ] **Migrations.** Options:
  - A `db:migrate` script that runs numbered files from a `backend/db/migrations/` folder and records which have run in a `schema_migrations` table.
  - Or a migration tool like `node-pg-migrate`.
- [ ] **View the tables.** Add scripts so people don't need to know psql commands:
  - `db:tables`: list all tables (`\dt`).
  - `db:describe -- <table>`: show a table's columns (`\d <table>`).
  - Maybe add pgAdmin or Adminer to `docker-compose.yml` for a browser view.
- [ ] Add `db:dump` / `db:restore` scripts (or one for `existing_cards` only) so a reset doesn't mean re-running the card import.
- [ ] Add the new commands to the README npm scripts table.
- [ ] `pool.on('connect')` in `core/db.ts` logs a `pg` deprecation warning, because its `SET` runs alongside the first query. `pg` will remove this in version 9.

## Tests

- [x] Unit and integration tests for the backend (`npm test`, `npm run test:integration`). `npm run api:test` still covers the endpoints end to end.
- [ ] Run `npm test`, `npm run typecheck`, `npm run build` and `npm run api:check` on every pull request (and `npm run test:integration` too, with a Postgres service).
- [ ] Fix the two problems the tests found (todo tests in `backend/test/integration/users.test.ts`): sign in picks whichever of `username = $1 OR email = $1` matches first, so a pre-registered email can lock someone out of their username; sign up does not check that an email is an email.
- [ ] Map a Postgres deadlock (`40P01`) to a 409 in `offers.service.ts`: two sellers' accepts racing for one card can stop one request with a 500. The data stays correct.
- [ ] `GET /api/users` lists every user's email to any signed-in user. Decide whether it should exist.
- [ ] `core/db.ts` creates `users` with `VARCHAR(50)` and `VARCHAR(100)`, but `db/init/01_schema.sql` uses `TEXT`. A Docker-made database accepts longer names than one made by `initDatabase()` alone.
- [ ] Tests not written: the frontend (no test setup yet), the eBay OAuth and listing calls that talk to eBay, the TCGAPI and CardSight clients, card search SQL, and the OpenCV.js step of the scanner (`isolate-card.ts`; finding the cards on a real photo). The scanner's layout, grid and request logic are tested.

## Loading indicators

Right now loading is shown as plain text ("Loading drafts…", "Saving…") or not at all.

- [ ] Make a shared `Spinner` component (in `components/`) and CSS in `app.css`, so every screen looks the same.
- [ ] **App start:** `RequireAuth` renders nothing while it checks the saved token. Show a full-page spinner instead of a blank screen.
- [ ] **Drafts:** swap "Loading drafts…" for the spinner. The delete button has no loading state, so disable it and show a spinner while the request runs.
- [ ] **Editor:** add a spinner to the Save Draft button, and in `SearchField`'s dropdown while it's "Searching…".
- [ ] **Sign in / Sign up:** add a spinner to the submit button next to "Signing In..." / "Creating Account...".
- [ ] **Pricing:** no loading state while market data is fetched. Add one (skeleton rows would fit the price tables).
- [ ] **Overview:** no loading state for the orders request.
- [ ] Add one to each placeholder screen below as it gets wired to the API.

## Frontend screens still on placeholder data

Search for `MOCK DATA:` to find most of it.

- [ ] **Overview:** wire it up once `/api/orders` exists. The numbers at the top are hardcoded too.
- [ ] **Publisher:** ranks marketplaces by payout after fees and links to the card on each one. Only eBay is really listed on; the others only record the site. CardMarket and Depop have no prices, and their fees in `frontend/src/util/marketplaces.ts` are placeholders. eBay's price is for the base card only, so it's left out for foil, reverse holo and 1st edition printings.
- [ ] **Fulfillment:** placeholder shipping and delisting data.
- [ ] **Integrations:** eBay is real. TCGplayer, CardMarket and Depop are "Coming soon" cards.
