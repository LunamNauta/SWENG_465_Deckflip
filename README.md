# Deckflip

A seller workspace for trading card listings. React + Vite frontend, Express backend, Postgres database running in Docker.

## Prerequisites

- **Node.js 24+** — `node -v` to check
- **Docker** — [Docker Desktop](https://www.docker.com/products/docker-desktop/) on Windows/Mac, Docker Engine on Linux. `docker compose version` to check.

Make sure Docker is running (Docker Desktop open, or the `docker` service started on Linux) before any `db:*` command.

## First-time setup

1. **Install dependencies** (from the repo root — this installs both frontend and backend):
   ```bash
   npm install
   ```

2. **Create your env file** from the template:
   ```bash
   cp backend/.env.example backend/.env
   ```
   On Windows Command Prompt use `copy backend\.env.example backend\.env`.

3. **Fill in `backend/.env`.** Every key is explained in `backend/.env.example`:
   ```env
   POSTGRES_USER=deckflip
   POSTGRES_PASSWORD=anything-you-want
   POSTGRES_DB=deckflip
   POSTGRES_PORT=5432

   JWT_SECRET=any-long-random-string   # required, the server won't start without it
   TCGAPI_DEV_KEY=your-key-here        # TCGplayer prices
   CARDSIGHT_AI_KEY=your-key-here      # card scanning and eBay prices
   ```
   Scanning several cards at once has two optional settings, `CARDSIGHT_MULTI_MODE` and `CARDSIGHT_GRID_MAX`: see [Scanning several cards](#scanning-several-cards).
   `backend/.env` is gitignored — never commit it. Listing cards on eBay needs a few more values, which are optional: see [eBay](#ebay).

4. **Start the database:**
   ```bash
   npm run db:up
   ```
   The first run downloads the Postgres image, creates your user and database, then runs the SQL in `backend/db/init/` to create the tables and load mock data.

5. **Import the card catalog** (with the database running):
   ```bash
   npm run cards:import
   ```
   This copies every Pokémon and Magic card from [TCGCSV](https://tcgcsv.com) into the `existing_cards` table, so the Editor's card search works. It takes about 7–10 minutes. Use `npm run cards:import -- Pokemon` or `-- Magic` to import just one game. It's safe to re-run, for example when new sets come out.

6. **Start the app:**
   ```bash
   npm run dev
   ```
   Open **http://localhost:3000**. Check the backend can reach the database at http://localhost:3000/api/health.

## Day-to-day

```bash
npm run db:up    # start the database (if it isn't already running)
npm run dev      # start backend + frontend
```

The database container keeps running in the background until you stop it or shut down your computer, and your data is kept between restarts.

## npm scripts

| Command | What it does |
|---|---|
| `npm run dev` | Run backend (port 5050) and frontend (port 3000) together, with auto-reload |
| `npm run dev:backend` / `dev:frontend` | Run just one of them |
| `npm run build` | Build the frontend into `frontend/dist` |
| `npm run typecheck` | Check the TypeScript in the backend (server and tests) and frontend |
| `npm test` | Run the backend's unit tests (about 320, a few seconds, no database needed). See [Tests](#tests) |
| `npm run test:integration` | Run the database tests against a throwaway `deckflip_test` database. Needs `npm run db:up` first |
| `npm start` | Build, then serve everything from the backend in production mode on port 5050 |
| `npm run db:up` | Start the database and wait until it's ready |
| `npm run db:down` | Stop the database. **Data is kept.** |
| `npm run db:reset` | **Delete all data** (including the card catalog) and recreate the database from `backend/db/init/`. Run `cards:import` again afterwards |
| `npm run cards:import` | Fill `existing_cards` with every Pokémon and Magic card from TCGCSV (~7–10 min). Add `-- Pokemon` or `-- Magic` for one game |
| `npm run db:psql` | Open a SQL prompt in the database |
| `npm run db:logs` | Follow the database logs (Ctrl+C to exit) |
| `npm run api:check` | Check `openapi.yaml` and the Postman collection match the backend's routes. Needs no server |
| `npm run api:test` | Run the Postman collection against a running backend. Spends no API quota |
| `npm run logs` | Print today's backend log. Add `-- --follow` to keep watching, `-- --request <id>` for one request. See [Logs](#logs) |

## Tests

```sh
npm test                    # unit tests, backend and frontend: no database, no network, no Stripe
npm run db:up               # once, for the next one
npm run test:integration    # the real SQL, in its own deckflip_test database
```

The unit tests cover sign-in and sessions, every offer rule, paying (including the Stripe webhook, with hand-signed requests), the chat, which routes need a login, the eBay and market maths, and the exact requests sent to Stripe. For scanning: which outlines count as cards, the grid sent to CardSight, how a photo of several cards turns into requests (and when it falls back to one per card), and the frontend's matching of a scanned card to the catalog (`frontend/test/`). The integration tests build the tables from `backend/db/init/` and check the SQL, the unique rules that stop a double payment, and two requests racing.

The integration tests never touch your real database: they use `deckflip_test` (the name must end in `_test`) on the same server. How they work and how to add one: [backend/test/README.md](backend/test/README.md).

## Trying the API

Most endpoints need a sign-in. The backend runs on **http://localhost:5050** (`npm run dev`).

### Swagger

Open **http://localhost:5050/api/Docs** (capital D) to read every endpoint and try them in the browser.

1. Run `POST /api/users` (sign up) or `POST /api/users/login`, and copy `token` from the response.
2. Click **Authorize** at the top of the page and paste the token in, without the word Bearer.

Access tokens last 15 minutes. Swagger reads `backend/openapi.yaml`, so restart the backend after editing it. The page sends "Try it out" requests to whatever address it was opened from (localhost:5050 in development, your real address once deployed), so open it on the backend's own port, 5050, and not the Vite port (3000).

### Postman

1. **Import** `backend/postman/Deckflip.postman_collection.json`.
2. Run **Users > Sign Up**. It makes a new user and saves the tokens, and every other request uses them.
3. Run **Users > Refresh Token** or **Sign In** when requests start answering 401.

Run the whole collection with the Collection Runner, or with `npm run api:test` while the backend and database are running. Every request has tests. **Error Examples** shows what the failures look like. Each run adds a `postman_...` user to your local database.

Some requests spend something, and say so in their name: TCGAPI allows 100 requests a day, CardSight 750 a month, and Stripe requests create real objects in the account of `STRIPE_SECRET_KEY` (so use a test key). `api:test` skips all of those. You can also import `http://localhost:5050/api/Docs/openapi.json` for a plain copy with no tests.

### Changing an endpoint

Update `backend/openapi.yaml` and the Postman collection in the same change, then run `npm run api:check`. It fails if a route is missing from either one, if they list a route that doesn't exist, or if they disagree with the code about needing a login. It compares routes, not request and response shapes, so check those by hand.

All `/api` errors are JSON in the shape `{ "error": "..." }`, including unknown URLs and malformed bodies.

## Scanning several cards

The Scanner screen can read a photo of many cards at once (`POST /api/external/cardsight-identify-cards`). The backend finds each card in the photo, straightens it and puts the cards in reading order. Then:

- **`CARDSIGHT_MULTI_MODE=grid`** (default). The cards are laid out on one grey sheet and sent to CardSight as one picture. CardSight finds multiple cards in a picture on its own, so this costs **1 request for up to `CARDSIGHT_GRID_MAX` cards** (default 9; more cards are split into even sheets). Each card's preview is matched to CardSight's answer **by position**, and only when CardSight found exactly as many cards as were put on the sheet. If the counts differ, no previews are shown for that sheet.
- **`CARDSIGHT_MULTI_MODE=individual`**. One request per card. It costs more of the monthly 750, but each answer belongs to its card for certain.
- If CardSight refuses a grid (HTTP 402, 403, 413 or 422, for example if a plan did not allow it), the backend sends the cards one by one by itself. A rate limit (429) or a bad key is reported instead, not retried.

CardSight does not document the order it lists the cards of one picture in. Reading order is the likely one but is **not confirmed**. To check on a real photo: scan three clearly different cards laid out in a row, and see that each preview sits next to the right name. If they ever come out shuffled, set `CARDSIGHT_MULTI_MODE=individual`.

## eBay

Sellers can connect their eBay account on the **Integrations** screen and list cards on eBay from **Publisher**. Without the eBay keys the server still runs, and the Integrations screen says eBay isn't set up.

### One-time setup (you, the developer)

Start in eBay's **sandbox**, a test copy of eBay where nothing is real.

1. Sign up at [developer.ebay.com](https://developer.ebay.com) and create an application keyset under **Application Keys**. Copy the sandbox **App ID (Client ID)** and **Cert ID (Client Secret)**.
2. Under **User Tokens** for that keyset, choose **Get a Token from eBay via Your Application** and add a redirect. This makes the **RuName**, eBay's name for your redirect settings:
   - **Auth accepted URL:** `http://localhost:5050/api/ebay/callback` (the backend, not the frontend). If eBay refuses `http`, point an HTTPS tunnel such as ngrok at the backend and use its address.
   - **Auth declined URL:** `http://localhost:3000/integrations`
3. Put the three values in `backend/.env`, then restart the backend:
   ```env
   EBAY_ENVIRONMENT=sandbox
   EBAY_CLIENT_ID=...
   EBAY_CLIENT_SECRET=...
   EBAY_RU_NAME=...
   ```
   `EBAY_TOKEN_KEY` encrypts the sellers' eBay tokens in the database. It falls back to `JWT_SECRET`, but a separate key means changing `JWT_SECRET` doesn't disconnect everyone's eBay.
4. Make a **sandbox test seller** (developer.ebay.com, under Sandbox, Create a test user). That's the account you sign in with when you press Connect.
5. The seller needs a **shipping, payment and return policy**. In the real eBay they make them in Seller Hub (Account, then Business policies). If your sandbox seller can't, create them through eBay's Account API instead (`createFulfillmentPolicy`, `createPaymentPolicy`, `createReturnPolicy`).

### Using it

1. **Integrations**, then **Connect eBay account**. Sign in on eBay's page and agree. You land back on Integrations.
2. Choose the three policies and enter the city, state and postal code you ship from, then **Save settings**. It says **Ready to publish** when that's done.
3. **Publisher**: eBay is now a toggle. When it's on, an eBay box shows the title (you can change it), the condition, and anything that would stop the listing. **Publish** lists the card live on eBay first, and only saves it as published if eBay accepted it.
4. **Integrations** lists your eBay listings, with **View on eBay** and **End listing**. Deleting a draft that's live on eBay takes the listing down first.

### What gets sent to eBay

All of it is built in `integrations/ebay/listing.ts`, which has no network calls, so it's easy to test.

- **Category:** Collectible Card Games, CCG Individual Cards (`183454`).
- **Condition:** eBay treats cards as *graded* or *ungraded*. A graded card sends its grader (PSA, BGS or CGC), grade and certification number. An ungraded card sends one of eBay's card conditions: Near Mint → Near Mint or Better, Lightly Played, Moderately Played, Heavily Played. eBay has no "Damaged", so it's sent as Heavily Played and the description says so. A grade eBay doesn't have (it takes 1 to 10 in halves, and Authentic) stops the listing with a message. The ids are from eBay's trading card condition descriptor table, linked in `listing.ts`.
- **Title:** at most 80 characters, built from the card's name, number, set, finish, language, game and condition, most important first. The seller can change it.
- **Photo:** the TCGplayer catalog image, enlarged. The Publisher box warns that it's a stock photo. Uploading the seller's own photos isn't built yet (see `TODO.md`); the API already takes `imageUrls`.
- **Price:** the same price Publisher shows for the card, from $0.99 to $99,999.99. One copy, fixed price, good until cancelled.

### Before using real eBay

- Change `EBAY_ENVIRONMENT=production` and use the **production** keyset and RuName. A connection made in one environment doesn't count in the other, so sellers connect again.
- eBay requires every developer to subscribe to **marketplace account deletion notifications** before production keys work (developer portal, Alerts and Notifications). Set `EBAY_VERIFICATION_TOKEN` (32 to 80 letters, numbers, `_` or `-`, you invent it) and `EBAY_NOTIFICATION_ENDPOINT` (the public HTTPS address of `/api/ebay/account-deletion`), and type the same two values into the portal. eBay then calls that endpoint, and Deckflip deletes the eBay data it keeps for a closed account.

### If a publish fails

The error on screen is eBay's own reason. Every step is safe to repeat, so after fixing the cause, press **Publish** again: it continues the half-made listing instead of making a second one. Integrations shows a listing that failed part way as **Not finished**, with the reason. `npm run logs -- --category ebay` shows each call to eBay.

## Payments and messages

Sellers can get paid inside Deckflip, and a buyer and seller can message each other about an accepted offer. Without the Stripe keys the server still runs: the Integrations screen says card payments aren't set up, and the two people use the chat to agree on another way to pay.

### How a payment works

It uses **Stripe Connect**, so Deckflip never touches card numbers or bank details.

1. **Integrations**, then **Get paid in Deckflip**, then **Set up payments**. The seller fills in Stripe's own form (identity and bank account) and Stripe sends them back to Integrations. The panel asks Stripe whether the account is ready, since coming back from the form doesn't prove they finished it.
2. A buyer makes an offer, and the seller accepts it (see **Offers**). If the seller's account is ready, the buyer gets a **Pay** button on that offer.
3. **Pay** opens Stripe's payment page for the accepted amount. The price is read from the offer on the server, so the browser can't change it. The buyer pays there, and Stripe sends them back to **Offers**.
4. The money lands on Deckflip's Stripe account and Stripe moves it to the seller's connected account straight away (a "destination charge"). Deckflip keeps `PLATFORM_FEE_PERCENT` of the sale, **0 unless you set it**. The seller's bank gets it on Stripe's usual payout schedule.
5. A payment counts as paid when Stripe says so: the webhook records it, and the Offers screen also asks Stripe when the buyer comes back, so it shows **Paid** without waiting. Both are safe to repeat.

Money from a sale is **not** linked to inventory yet: a paid card isn't marked sold, and an eBay listing of it isn't ended. The seller's card says so after payment. See `TODO.md`.

### One-time setup (you, the developer)

Use Stripe's **test mode** first: nothing is real, and no approval is needed.

1. Make a Stripe account, and switch to a **sandbox** or test mode.
2. In the Dashboard, turn on **Connect** and pick the platform option (a marketplace that pays sellers). Accept the platform terms. Sellers' accounts are Express accounts, so Stripe hosts their forms and dashboard.
3. Put your **test secret key** (`sk_test_...`) in `backend/.env` as `STRIPE_SECRET_KEY`.
4. Add a webhook endpoint at `https://<your public backend address>/api/stripe/webhook` with these events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`. Put its signing secret in `.env` as `STRIPE_WEBHOOK_SECRET`. While developing, the Stripe CLI can forward events: `stripe listen --forward-to localhost:5050/api/stripe/webhook`. It prints the secret to use.
5. Restart the backend. The Integrations panel now says **Not connected**. Connect a test seller: Stripe's form accepts test data (it shows you what to type, and a test bank account number is offered).
6. Pay an offer with the test card `4242 4242 4242 4242`, any future date and any CVC.

Optional: `PLATFORM_FEE_PERCENT` (0 to 30) is the share of each sale Deckflip keeps. **With 0, Deckflip pays Stripe's card fee out of its own balance**, because the charge is made on Deckflip's account. Set a percentage that covers it before going live.

Before going live: use live keys, finish Stripe's platform review (they check how the marketplace works and what it sells), and read their rules for marketplaces. Sellers are US-only for now (`SELLER_COUNTRY` in `integrations/stripe-connect.ts`).

### What can go wrong

- **The buyer closes Stripe's page without paying.** Nothing is charged. The offer shows **Continue to pay**, which opens the same page again, or a new one if Stripe's expired (after 24 hours).
- **A bank payment that takes days.** Stripe says the session is done but unpaid. The offer stays waiting until the webhook says it was paid or failed.
- **The same offer paid twice.** The database allows one paid payment per offer. If Stripe somehow takes a second one, the log says `DUPLICATE PAYMENT` and it has to be refunded by hand in the Stripe Dashboard.
- **A seller's account gets restricted after connecting.** Checking out asks Stripe again, so the buyer sees "hasn't finished setting up payments" instead of a charge that can't be paid out.
- Refunds and disputes are handled in the Stripe Dashboard. Deckflip doesn't show or record them yet.

### Messages

Each negotiation (the buyer, the seller and their back-and-forth on one card) has a chat on the Offers screen. A **Messages** button on each offer opens it. Messages are plain text, up to 1500 characters, and a person can send 20 every 5 minutes. **Share shipping address** sends a form's fields as one set-apart message, so the seller can copy it onto a package. The chat reloads every few seconds while it's open, and the Offers count in the sidebar includes unread messages. The Offers screen says not to share card numbers or passwords in it.

Only the buyer and seller of a negotiation can read or write its chat. Anyone else gets a 404, the same as for an offer that doesn't exist. The code is in `api/messages/`, and the payment rules are in `api/payments/payments.service.ts`.

## Logs

The backend logs what it does: which endpoints were called, which SQL queries and outside APIs each one used, and what the data looked like at each step. Logs go to two places:

- **The terminal running `npm run dev`**, as readable lines.
- **`backend/logs/<date>.jsonl`**: the same lines as JSON, one per line, with a new file each day. Git ignores the folder. Read it with `npm run logs`.

Here's one sign-up as it shows in the terminal:

```
16:57:00.534 DEBUG http        57977dd7 → POST /api/users
16:57:00.606 DEBUG db          57977dd7 INSERT INTO users (username, email, password_hash) VALUES ($1, $2, $3) RETURNING id, username, email, created_at → 1 row in 8.7 ms
                                        params: ["ash","ash@example.com","[60 chars]"]
                                        rows: { id: number, username: string, email: string, created_at: Date }[1]
16:57:00.618 DEBUG db          57977dd7 INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3) → 1 row in 10 ms
                                        params: [5,"[64 chars]","2026-11-09T09:57:00.606Z"]
16:57:00.618 INFO  http        57977dd7 ← POST /api/users 201 in 84 ms
                                        body: {"username":"ash","email":"ash@example.com","password":"[hidden]"}
                                        response: { token: string, refreshToken: string, user: { id: number, username: string, email: string } }
```

Each line shows the time, level, category, request id, and what happened. The indented lines under it are its data. `→` is a request arriving and `←` is its response. Everything in between with the same id (`57977dd7`) is what that request caused. The browser gets the id too, as the `X-Request-Id` response header in the Network tab.

### What gets logged

All of this happens automatically, so a new endpoint doesn't need any logging code of its own.

| Category | What | Written by |
|---|---|---|
| `http` | Every `/api` request: method, URL, status, time taken, the logged-in user. At debug, also the request body and the shape of the response. On a 4xx or 5xx, the error sent back | `core/logging.middleware.ts` |
| `db` | Every `query()`: the SQL, its params, how many rows, time taken, the shape of the rows. Queries over 500 ms are warnings | `core/db.ts` |
| `tcgapi`, `cardsight`, `tcgcsv` | Every call to an outside API: URL, status, time taken. At debug, also the shape of the JSON that came back. When the API refuses, its answer | `core/logged-fetch.ts` |
| `server`, `users`, `drafts`, … | Startup, crashes, and the errors each controller catches | `server.ts`, each controller |

**Inputs are logged as values, outputs as shapes.** A shape is an outline like `{ id: number, cardName: string }[12]` (an array of 12 of those). It shows what a query returned or what a response contained without pages of data.

**Never logged:**
- Values under keys like `password`, `token`, `refreshToken`, `authorization`, `apiKey`, `secret` or `*_hash`. These show as `[hidden]`.
- SQL params longer than 40 characters, like bcrypt and token hashes. Only their length is shown.
- Request headers, where API keys and sign-in tokens go.

### Levels

Set `LOG_LEVEL` in `backend/.env` to write that level and every level louder than it. If you leave it out, it's `debug` in development and `info` in production.

| Level | Used for |
|---|---|
| `debug` | Following the data: SQL queries, request bodies, response shapes |
| `info` | One line per request, outside API calls, startup |
| `warn` | Problems that were handled: 4xx answers, failed or slow queries, fallbacks |
| `error` | Failures: 5xx answers, crashes, a lost database connection |

### Reading the logs

```bash
npm run logs                          # today's log
npm run logs -- --follow              # keep printing new lines (Ctrl+C to stop)
npm run logs -- --request 57977dd7    # everything one request did
npm run logs -- --level warn          # only warnings and errors
npm run logs -- --category db         # one category
npm run logs -- --search charizard    # lines containing this text
npm run logs -- --date 2026-11-07     # another day
npm run logs -- --tail 50             # only the last 50 matching lines
```

You can combine options. For example, `npm run logs -- --category tcgapi --follow` lets you watch API quota being spent. `--full` stops long values from being cut short. Each `.jsonl` line is plain JSON, so other tools can search it too.

### Logging something yourself

```ts
import { logger } from '../../core/logger.ts';

const log = logger('drafts');              // the category: the resource or integration's name

log.info('Saved draft', { draftId: 4 });   // data is optional, any object
log.warn('No printing given, using Normal');
log.error('Failed to save draft', err);    // pass a caught error as it is: its message, stack and Postgres code are kept
```

To see the shape of a value while debugging, log it: `log.debug('Market data', { result: shape(result) })`. `shape` also comes from `core/logger.ts`.

## Project structure

### How a request flows

```
 React screen              Express backend                                      Data
 (frontend/src/screens)    (backend/src)

 Pricing.tsx ── apiRequest ──▶ market.routes ─▶ market.controller ─▶ market.service ─▶ market.repo ─▶ Postgres
   │  (api/apiHelper.ts)       (URL + login)    (check req,         (logic, e.g.        (SQL)
   │                                             send res)           caching)
   │                                                    │
   │                                                    └──────────▶ integrations/ ─────▶ TCGAPI, CardSight
   ◀──────────── JSON in the shape of core/market-data.ts ──────────┘
```

Every resource in `api/` follows the same path. Not every one needs every layer: most have no service, and only market and scanner call integrations.

### Backend (`backend/src/`)

Four folders, each holding one kind of code:

```
server.ts             starts Express, registers every resource's routes, serves the built frontend in production

api/                  every resource. Each folder has the same files: routes, controller, (service), repo
  users/                accounts, sign in, refresh and logout          /api/users/*
  cards/                Editor's card search over existing_cards       /api/cards/*
  drafts/               cards saved from the Editor                    /api/drafts/*
  ebay/                 connect eBay, list cards on it, end listings   /api/ebay/*
                          ebay.service.ts: tokens, setup status, the publish steps
  inventories/          cards a user owns                              /api/inventory/*
  market/               TCGplayer and eBay prices, price trends        /api/market/*
                          market.service.ts: eBay caching, portfolio totals and top movers
                          price-history.ts: daily TCGplayer prices, fetched at most once a day per card
  analytics/            Analytics screen totals                        /api/analytics/*
  stripe/               checkout, invoices, payment webhook            /api/stripe/*
  payments/             seller Stripe accounts, paying an accepted offer  /api/payments/*
                          payments.service.ts: the payment rules
  messages/             chat between a buyer and seller about a sale   /api/messages/*
  scanner/              identify one card, or every card in a photo    /api/external/cardsight-identify-card(s)

core/                 support code every resource uses
  config.ts             every backend/.env value, loaded once. Import config, never read process.env
  db.ts                 Postgres pool + query(), which logs every query. initDatabase() adds tables/columns db/init/*.sql may not have
  logger.ts             logger('category') for writing log lines, plus shape() and preview(). See "Logs" above
  logging.middleware.ts log_requests: logs every /api request and gives it the id its other log lines share
  logged-fetch.ts       logged_fetch(): fetch() with a log line, used by every integration
  crypto.ts             encrypt_text / decrypt_text for secrets kept in the database (eBay tokens)
  auth.middleware.ts    requireAuth: checks 'Authorization: Bearer <token>', sets res.locals.userId
  openapi.ts            Swagger UI at /api/Docs and the spec at /api/Docs/openapi.json, from backend/openapi.yaml
  request-origin.ts     The public address a request came to, so the API docs point at the server serving them
  games.ts              GAMES list and Game type ('Pokemon' | 'Magic')
  validation.ts         is_db_id, is_uuid, is_filled, query_text for checking req.query / req.body
  market-data.ts        MarketData, the one shape every marketplace's prices are turned into

integrations/         clients for other companies' APIs. Plain functions, no routes
  tcgapi-dev.ts         TCGplayer prices             100 requests / day
  tcgcsv.ts             TCGplayer's full catalog     used only by scripts/import-cards.ts
  cardsight/            CardSight AI                 750 requests / month
    client.ts             shared request helper and API key
    identify.ts           card scanning: one card, or every card in a photo (grid or one by one)
    isolate-card.ts       finds each card in a photo and straightens it (OpenCV.js)
    scan-layout.ts        which outlines are cards, reading order, grid shape (pure, tested)
    card-grid.ts          lays the cards out on one sheet for CardSight, and makes the small previews (sharp)
    ebay.ts               eBay prices
  stripe.ts             Stripe payments client
  stripe-connect.ts     Stripe Connect: seller accounts, sign-up links, Checkout for a sale. The one place that knows Connect's API
  ebay/                 eBay's own APIs (not CardSight's eBay prices above)
    listing.ts            turns a draft into an eBay title, condition and payloads. Pure, no network
    oauth.ts              sign a seller in and refresh their tokens
    inventory-api.ts      create, publish and end listings
    account-api.ts        the seller's shipping, payment and return policies
    client.ts             the one request helper, and EbayApiError
    notifications.ts      account deletion notices

scripts/              run from the command line, not by requests
  import-cards.ts       npm run cards:import, fills existing_cards from tcgcsv.com
  check-api-docs.ts     npm run api:check, compares the routes to the API docs
  view-logs.ts          npm run logs, prints and filters backend/logs/
```

Next to `src/`: `openapi.yaml` (the API description), `postman/` (the Postman collection), and `db/init/` (the SQL that creates the database).

To find something: **a URL** → `api/`. **Something every resource uses** → `core/`. **A call to another company** → `integrations/`. **A one-off command** → `scripts/`.

#### What goes in each file

| File | Job | Knows about `req`/`res`? | Talks to the database? |
|---|---|---|---|
| `<resource>.routes.ts` | URLs for the resource, which controller handles each, and `requireAuth` where a login is needed. No logic | No | No |
| `<resource>.controller.ts` | Checks input, calls the service/repo/external API, picks the status code and response | **Yes** | Only through a repo |
| `<resource>.service.ts` | Logic worth keeping out of the controller (combining sources, caching). Optional | No | Only through a repo |
| `<resource>.repo.ts` | One function per query, using `query()` from `db.ts`. Returns plain typed data | No | **Yes** |
| `integrations/*.ts` | Calls one outside API and returns typed data. Never registers routes | No | No |

### Where the data lives

| Data | Where | Written by | Read by |
|---|---|---|---|
| Users, refresh tokens | `users`, `refresh_tokens` tables | `api/users/` | `api/users/`, `core/auth.middleware.ts` |
| Card catalog | `existing_cards` table | `npm run cards:import` | Editor search (`api/cards/`), drafts |
| Drafts | `drafts` table | Editor → `api/drafts/` | Drafts screen |
| Inventories | `inventories` table | `api/inventories/` | not used by a screen yet (the Inventory screen lists drafts) |
| eBay connection, policies, ship-from address | `ebay_accounts` table (tokens encrypted) | `api/ebay/` | `api/ebay/` |
| Cards listed on eBay | `ebay_listings` table | `api/ebay/` | Integrations screen, `api/drafts/` (before a delete) |
| Saved eBay prices | `market_data_cache` table | `api/market/market.service.ts` | same, kept 1 day |
| Daily TCGplayer prices | `card_price_days`, `card_price_fetches` tables | `api/market/price-history.ts` | Analytics and Inventory charts |
| TCGplayer prices | TCGAPI.dev, live | — | `api/market/` |
| Seller payment accounts | `payment_accounts` table (Stripe account id only) | `api/payments/` | `api/payments/`, `api/offers/` |
| Payments for accepted offers | `payments` table, and Stripe | `api/payments/`, the Stripe webhook | `api/offers/` (Paid, Pay button) |
| Chat messages | `order_messages` table | `api/messages/` | `api/messages/`, `api/offers/` (unread counts) |
| Pricing screen payments | Stripe, live | — | `api/stripe/` |
| Live eBay listings | eBay's Inventory API, live | `api/ebay/` | eBay |
| eBay prices, card scans | CardSight AI, live | — | `api/market/`, `api/scanner/` |
| Session tokens | browser storage (`frontend/src/auth/session.ts`) | sign in | every API request |
| Theme, profile photo | browser localStorage (`frontend/src/util/`) | Profile, theme toggle | same browser only |

### Frontend (`frontend/src/`)

```
main.tsx, App.tsx   entry point; App lists every route
api/apiHelper.ts    apiRequest(): every backend call. Adds the token, refreshes it on a 401, throws ApiError
auth/               session.ts (where tokens are kept), AuthContext (signed in?), RequireAuth (route guard)
components/         shared UI: AppLayout, Sidebar, PageHeader, ThemeToggle, UiContext (toasts), TrendChart
screens/<Name>/     one folder per screen, with its own components/ if it needs them
types/              shapes the backend sends and receives. Each says which backend file it mirrors
util/               small helpers: money(), errorMessage(), theme, profile photo
styles/app.css      all styles
```

Hardcoded placeholder data is marked with `MOCK DATA:` comments. Search for it to see what isn't wired to the backend yet.

### Rules of thumb

- **Name files `<resource>.<role>.ts`** (for example `users.repo.ts`, not `repo.ts`). Then editor tabs and file search stay readable.
- **Backend functions are `snake_case`** (`get_drafts`, `db_create_draft`); **frontend functions are `camelCase`** (`readCard`, `apiRequest`). Database columns are `snake_case`, JSON sent to the frontend is `camelCase`, and controllers convert between them.
- **Always use parameterized queries** (`$1`, `$2`, …) in repos. Never build SQL by concatenating user input.
- **Sharing between resources:** a controller or service may import another resource's **repo** (for example, `drafts.controller.ts` calls `db_get_existing_card` from `cards.repo.ts`). Don't import another resource's controller or routes. Code several resources need goes in `core/`.
- **The resource that owns a table owns its queries.** If a query joins several tables, it goes in the resource whose data it mainly returns.
- **Other companies' APIs** live in `integrations/` as plain functions. Their routes go in the resource that uses them (prices in `api/market/`, scanning in `api/scanner/`). Paid or limited APIs should be cached; see `api/market/market.service.ts`.
- **Command-line jobs** go in `scripts/` with an npm script in `backend/package.json`, like `cards:import`.
- **Settings** come from `core/config.ts`. To add one, add it to `core/config.ts` and `backend/.env.example`.
- **Log with `logger()` from `core/logger.ts`, not `console.log`**, so lines get a time, level and request id and end up in the log file. Command-line scripts' own progress output (`cards:import`) is the exception.
- **Call other companies' APIs with `logged_fetch()`** (`core/logged-fetch.ts`) instead of `fetch()`, so every request that uses up quota shows in the logs.
- **Every file starts with a comment** saying what it's for and where its data comes from and goes.
- **Shapes shared with the frontend** (`MarketData`, drafts) are copied in `frontend/src/types/`. Change both together.
- **Every endpoint is documented** in `openapi.yaml` and the Postman collection. See [Changing an endpoint](#changing-an-endpoint).

## How the database works

- `docker-compose.yml` (repo root) defines one container, `deckflip-db`, running Postgres 18.
- Credentials come from `backend/.env`. The npm `db:*` scripts pass that file to Docker with `--env-file`, and the backend reads the same file.
- Data lives in a Docker volume ending in `deckflip-pgdata` (see `docker volume ls`), so it survives restarts.
- The database is only reachable from your own machine (`127.0.0.1`).
- Each developer has their own separate local database.

### Changing the schema or mock data

SQL files in `backend/db/init/` run **only when the database is first created**, in **alphabetical order** — that's why they're numbered (`01_schema.sql` creates the tables before `02_existing_cards.sql` and `99_mockData.sql` use them). Name new files with the next number.

After editing them, rebuild your database. This wipes your local data, including the card catalog, so run `npm run cards:import` again afterwards:

```bash
npm run db:reset
npm run cards:import
```

To add a table or column without a reset, also add it to `initDatabase()` in `core/db.ts`, which runs on every server start.

The same applies if you change `POSTGRES_USER`, `POSTGRES_PASSWORD` or `POSTGRES_DB` in `.env` — they're only applied when the database is created.

## Useful psql commands

Run `npm run db:psql`, then:

| Command | What it does |
|---|---|
| `\dt` | List tables |
| `\d users` | Show a table's columns |
| `SELECT * FROM drafts;` | Run any SQL (end with `;`) |
| `\x` | Toggle expanded display for wide rows |
| `\q` | Quit |

## Useful Docker commands

If you run `docker compose` directly instead of through npm, add `--env-file backend/.env` or it will error about missing variables.

| Command | What it does |
|---|---|
| `docker ps` | List running containers |
| `docker ps -a` | List all containers, including stopped ones |
| `docker compose --env-file backend/.env ps` | Status of this project's containers |
| `docker logs deckflip-db` | Show the database logs |
| `docker stop deckflip-db` / `docker start deckflip-db` | Stop / start the container |
| `docker volume ls` | List volumes (data storage) |
| `docker exec -it deckflip-db sh` | Open a shell inside the container |
| `docker system df` | See how much disk space Docker is using |
