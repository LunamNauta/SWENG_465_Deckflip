# TODO

## Card validation for manual input

Make sure every card entered in the Editor is a real Pokémon or Magic card instead of free text.

**Plan:** keep our own copy of the card catalog in Postgres and search that while the user types.
- Don't use tcgapi.dev for this. It only allows 100 requests a day, and typing would use them up in minutes. Keep it for prices.
- Data source: [TCGCSV](https://tcgcsv.com/docs), a free daily copy of TCGplayer's catalog. One source covers both games (Pokémon is category 3), and it uses TCGplayer product ids, so it fills in `tcgplayer_id` on drafts.
- Alternatives if TCGCSV doesn't work out: [Scryfall](https://scryfall.com/docs/api) (Magic only, free) and pokemontcg.io (Pokémon only, free key, but the maintainers have moved to a paid service).

### Steps
- [x] **1. Look at the data.** Download one Pokémon set and one Magic set from TCGCSV. Check which fields hold name, set, card number and printing.
- [x] **2. Create a `cards` table.** Done as `existing_cards`.
- [x] **3. Write an import script** that downloads TCGCSV and fills the table (`npm run cards:import`, ~7 min).
- [x] **4. Add search endpoints.** Split into `GET /api/cards/names`, `/api/cards/sets` and `/api/cards/versions`.
  - [ ] Add Postman requests for the three `/api/cards/*` endpoints.
  - [ ] Add them to `backend/openapi.yaml`.
- [x] **5. Update the Editor form.** Name, set and version are picked from the catalog with `SearchField`.
- [x] **6. Validate on save.** `addDraft` rejects cards that aren't in the catalog and stores the real `tcgplayer_id`.

### Follow-ups
- [ ] Import Japanese Pokémon (TCGCSV's Pokémon Japan category). `addDraft` only accepts English Pokémon for now.
- [ ] Decide how often to re-run the import when new sets come out (manual, or a scheduled job).

## Auth and security

- [ ] `GET /api/users` has no auth and returns every user. Remove it or put it behind `requireAuth`.
- [ ] `GET /api/inventory` and `POST /api/inventory` have no auth. `POST` trusts `userId` from the body. Use `requireAuth` and `res.locals.userId` instead.
- [ ] `GET /api/inventory/:userId` ignores `:userId` and uses the token's user. Rename the route to `GET /api/inventory`.
- [ ] Decide what `backend/src/auth/routes.ts` is for (it's empty). Either move the login/sign-up routes there or delete it.
- [ ] Market routes (`/api/market/*`) have no auth, so anyone can use up our tcgapi.dev quota.

## Setup and docs

- [ ] `backend/.env.example` is missing, but the README tells people to copy it. Add it with every variable the backend reads:
  `POSTGRES_*`, `JWT_SECRET`, `TCGAPI_DEV_KEY`, `CARDSIGHT_AI_KEY`, `EBAY_CLIENT_ID`, `EBAY_CLIENT_SECRET`.
- [x] Add `npm run cards:import` to the README setup steps and npm scripts table.
- [ ] Commit `backend/postman/` (it's untracked right now).
- [ ] Remove `/api/listings` from `openapi.yaml`, or build it. It's documented but the server has no such route.
- [ ] Add inventory endpoints to `openapi.yaml` and Postman.

## Database commands

Right now the only way to get a new table is `db:reset`, which wipes everything (including the ~7 min card import).

- [ ] **Add new tables without a reset.** The SQL in `backend/db/init/` only runs on a fresh volume. Options:
  - A `db:migrate` script that runs numbered files from a `backend/db/migrations/` folder and records which have run in a `schema_migrations` table.
  - Or a migration tool like `node-pg-migrate`.
- [ ] **View the tables.** Add scripts so people don't need to know psql commands:
  - `db:tables`: list all tables (`\dt`).
  - `db:describe -- <table>`: show a table's columns (`\d <table>`).
  - Maybe add pgAdmin or Adminer to `docker-compose.yml` for a browser view.
- [ ] Add `db:dump` / `db:restore` scripts (or one for `existing_cards` only) so a reset doesn't mean re-running the card import.
- [ ] Add the new commands to the README npm scripts table.

## Backend features

- [ ] **Inventory:** finish `db_add_card_to_inventory` (commented-out TODO in `inventories.repo.ts`). Add endpoints to add and remove a card.
- [ ] **Inventory schema:** `inventories.cards` is an `INTEGER[]` with no foreign key. Consider an `inventory_cards` table that references drafts or `existing_cards`.
- [ ] **Orders:** Overview calls `GET /api/orders`, which doesn't exist. Add the route, controller and repo for the `orders` table.
- [ ] **Listings:** the `listings` table has no endpoints. `card_id` also has no foreign key.
- [ ] Add a way to edit a draft, not just add or delete one.
- [ ] Set up tests (`backend` `npm test` is a placeholder).

## Loading indicators

Right now loading is shown as plain text ("Loading drafts…", "Saving…") or not at all.

- [ ] Make a shared `Spinner` component (in `GlobalComponents/`) and CSS in `app.css`, so every screen looks the same.
- [ ] **App start:** `RequireAuth` renders nothing while it checks the saved token. Show a full-page spinner instead of a blank screen.
- [ ] **Drafts:** swap "Loading drafts…" for the spinner. The delete button has no loading state, so disable it and show a spinner while the request runs.
- [ ] **Editor:** add a spinner to the Save Draft button, and in `SearchField`'s dropdown while it's "Searching…".
- [ ] **Sign in / Sign up:** add a spinner to the submit button next to "Signing In..." / "Creating Account...".
- [ ] **Pricing:** no loading state while market data is fetched. Add one (skeleton rows would fit the price tables).
- [ ] **Overview:** no loading state for the orders request.
- [ ] Add one to each placeholder screen below as it gets wired to the API.

## Frontend screens still on placeholder data

- [ ] **Inventory:** load the user's inventory from the API.
- [ ] **Overview:** wire it up once `/api/orders` exists.
- [ ] **Pricing:** replace the hardcoded `SALES` list with real recent sales. Use real TCGplayer fees (10.75% + 2.5% + $0.30) instead of the flat 5%.
- [ ] **Scanner:** hook up the CardSight AI endpoint (`/api/external/cardsight-identify-card`) and send the result to the Editor.
- [ ] **Publisher:** cross-listing isn't wired up.
- [ ] **Fulfillment:** placeholder shipping and delisting data.
- [ ] **Analytics:** placeholder portfolio and sales data.
- [ ] **Integrations:** hidden in `App.tsx`. Decide whether to keep it.
