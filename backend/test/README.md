# Deckflip backend tests

Two kinds, both written with Node's built-in test runner (`node:test`). Nothing new to install.

| Command (from the repo root) | What it runs | Needs |
| --- | --- | --- |
| `npm test` | Unit tests, about 320, in 3 seconds | Nothing. No database, no network, no Stripe |
| `npm run test:integration` | Integration tests against a real Postgres, about 70 | The database from `npm run db:up` |
| `npm run typecheck` | The server's types, then the tests' types | |

`npm run test:all` (inside `backend/`) runs both.

## What is covered

**Unit tests** (`test/unit/`) check the rules with the database and Stripe replaced by in-memory stand-ins:

| File | Covers |
| --- | --- |
| `auth.test.ts` | `requireAuth` (missing, malformed, forged and expired tokens), sign up, sign in, refresh-token rotation, logout |
| `offers.test.ts` | Every offer rule: who can answer, counter, withdraw and pay; one open offer per card; accepting declines the rest |
| `payments.test.ts` | Paying: the price comes from the offer, one payment per offer, fee rounding, paid only when Stripe says so, the same event twice does nothing twice |
| `stripe-webhook.test.ts` | The webhook with hand-computed signatures: forged, altered, replayed and missing signatures are refused; the Pricing screen's checkout and invoices |
| `stripe-connect.test.ts` | Exactly what we send Stripe for seller accounts, onboarding, dashboard links and Checkout (the requests we had to fix by hand) |
| `messages.test.ts` | Chat access, shared chat across counter-offers, rate limit, read marks |
| `routes.test.ts` | Every route needs sign-in unless it is on a short, explained public list. A new route is protected by default |
| `profile.test.ts` | The signed-in user's account: display name, email, picture, and the password change (current password required, wrong guesses limited, other devices signed out) |
| `ebay-inventory-draft.test.ts` | Making the draft eBay lists from a card that is only in the inventory (Search and Collector add cards without one) |
| `inventories.test.ts` | Creating an inventory: one per user, so a second `POST /api/inventory` answers 409 and makes nothing |
| `market.test.ts`, `ebay-*.test.ts`, `tcgcsv-split-name.test.ts` | Portfolio and price math, eBay listing and notification rules, eBay error parsing, card-name parsing |
| `validation`, `crypto`, `config`, `logger` | The small shared modules |

**Integration tests** (`test/integration/`) run the real SQL:

| File | Covers |
| --- | --- |
| `schema.test.ts` | The tables build from `db/init/*.sql` plus `initDatabase()`; every CHECK, UNIQUE and cascade the app relies on |
| `offers.test.ts` | A negotiation end to end, accepting declining the rest, two answers racing |
| `payments.test.ts` | Paying with Stripe scripted: one page per offer, paid exactly once, duplicate payment logged, late bank transfers |
| `users.test.ts` | Sign up, sign in, refresh tokens in the database, with real bcrypt and jsonwebtoken |
| `messages.test.ts` | The chat across a chain of counters, unread counts, the rate-limit window |
| `profile.test.ts` | The same account changes against the real SQL and over real HTTP: unique emails, picture bytes and size limit, other sessions revoked, older databases getting the new columns |
| `display-names.test.ts` | A display name and picture reach the Sellers page, storefront, card search, offers and chat; the username still identifies the person |
| `ebay-publish-draft.test.ts` | eBay finds or makes the draft for an inventory card, and still refuses one that is live |

## Running the integration tests

They create and empty their own database. **They never touch the one the app uses.**

* The database is `deckflip_test` unless you set `TEST_POSTGRES_DB`. Its name must end in `_test`, or the tests refuse to start.
* Host, port, user and password come from `TEST_POSTGRES_HOST`, `_PORT`, `_USER`, `_PASSWORD`, or else from `POSTGRES_*` in `backend/.env`. `POSTGRES_DB` is never read.
* The database is created if missing, so the user must be allowed to `CREATE DATABASE` (the Docker one is).
* Files run one at a time (`--test-concurrency=1`) because they share that database.

```sh
npm run db:up
npm run test:integration
```

## How the unit tests work

The code imports its neighbours by path (config, database, Stripe), so a test replaces the neighbours **before** importing the code under test:

```ts
const logs = await quiet_app();                       // fake config, silent logger that remembers what it was told
mock_src('api/offers/offers.repo.ts', { ... });       // an in-memory stand-in for a repo
const service = await import('../../src/api/offers/offers.service.ts');   // loaded after, so it sees the stand-ins
```

* `helpers/mocks.ts`: `quiet_app()`, `mock_src()`, `mocked_config()`, `test_config()`.
* `helpers/http.ts`: `fake_req()` and `fake_res()`, so a controller can be called without Express.
* `helpers/offers-store.ts`: an in-memory copy of the offers, messages and payments SQL, shared by the offers tests.
* `helpers/db.ts`: the integration tests' database (see above).

Node needs `--experimental-test-module-mocks` for this. The npm scripts pass it.

## Adding a test

1. Put it next to its relatives: `test/unit/<module>.test.ts`, or `test/integration/` if it is about SQL.
2. Copy the top of a similar file, mock what the module imports, import the module last.
3. A bug you find and do not fix yet can go in as a **todo** test: `it('name', { todo: 'why' }, ...)`. It reports as not passing, and does not fail the run. See `users.test.ts`.

## Known problems the tests found

These are todo tests in `test/integration/users.test.ts`:

* Sign in looks up `username = $1 OR email = $1` and takes whichever row comes first. Someone can sign up with the email `bob` before `bob` registers, and `bob` then cannot sign in with his username.
* Sign up checks that the email is not blank, not that it is an email.

Also worth knowing (no test fails, see the notes in `integration/offers.test.ts`): if a seller accepts two different buyers' offers on the same card at the very same moment, Postgres can stop one of them with a deadlock. The data stays correct (exactly one is accepted), but the loser gets a 500 and not a 409.
