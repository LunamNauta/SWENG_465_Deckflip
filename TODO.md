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

## Inventory

- [ ] Decide what an inventory is. The `inventories` columns planned in commit `f850c18` (`card_id`, `card_name`, `game`, `price`, ...) were never connected to any code, and broke `db:reset`, so the table is back to `cards INTEGER[]`.
- [ ] `cards` has no foreign key. Consider an `inventory_cards` table that references drafts or `existing_cards`.
- [ ] Nothing stops two `POST /api/inventory` requests at the same moment from both creating one. Add a `UNIQUE` on `user_id`.
- [ ] Connect the Inventory screen. It lists drafts for now.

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

- [ ] Set up unit tests (`backend` `npm test` is a placeholder). `npm run api:test` covers the endpoints.
- [ ] Run `npm run typecheck`, `npm run build` and `npm run api:check` on every pull request.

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
- [ ] **Pricing:** replace the hardcoded `SALES` list with real recent sales. Use real TCGplayer fees (10.75% + 2.5% + $0.30) instead of the flat 5%.
- [ ] **Publisher:** ranks marketplaces by payout after fees and links to the card on each one, but doesn't list the card for the user yet. CardMarket and Depop have no prices, and their fees in `frontend/src/util/marketplaces.ts` are placeholders. eBay's price is for the base card only, so it's left out for foil, reverse holo and 1st edition printings.
- [ ] **Fulfillment:** placeholder shipping and delisting data.
- [ ] **Integrations:** hidden in `App.tsx`. Decide whether to keep it.
