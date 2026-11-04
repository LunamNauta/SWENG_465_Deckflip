# DeckFlip — Project Status Checkpoint 1

**Project Name:** DeckFlip — a seller workspace for Pokémon and Magic cards: look a card up, save it, scan it, and see what the collection is worth

**Team Members:** Wi Ya Lin, Mark Collins, Ayden Kranz, Angel (GitHub author `lobo`)

## Summary Update

The app is a React frontend and an Express backend, with Postgres in Docker. A seller can sign in, search the Pokémon and Magic catalog, save a card, scan a photo of one, and see that collection's market value. This checkpoint's newest work is real analytics, a file upload on the scanner, cached price history, and a card detail page on inventory.

**Portfolio analytics.** The Analytics page used to show made-up numbers (4 listings, $27,004 in sales, $1,256 of appreciation, and sample cards such as Black Lotus). Those figures now come from the signed-in user's saved cards. Active listings is the count of their drafts. Sales volume is completed payouts stored for that user, which is $0 until a sale is recorded. Card appreciation is the dollar and percent change in the sum of those cards' TCGplayer market prices over the last 7 days. Top movers is the same histories, ranked by the largest price swing.

**Upload a card photo.** The scanner already captured a frame from the camera and sent it to CardSight. Upload card images only toasted a message and opened the editor. It now accepts an image file, converts it to JPEG, shows it in the camera area, and runs the same identify call. CardSight errors are printed in the server terminal. The key has to be `CARDSIGHT_AI_KEY` in `backend/.env`, and the server has to be restarted after that file changes.

**Cached price history.** Each chart used to ask TCGAPI again. The free key is 100 requests a day and 7 days of history. `card_price_days` stores each day's market price, and `card_price_fetches` records the last day we asked. A card is fetched at most once per UTC day. Two charts opened at once share one in-flight request.

**Inventory card detail.** Opening a saved card shows its cached TCGplayer prices instead of fetching them on every click.

## Who worked on what

| Team member | Work this checkpoint |
| --- | --- |
| Wi Ya Lin | Analytics from real saved-card prices, scanner file upload, price-history cache, eBay market quotes, refresh-token sign-in, seller profile, light mode, profile photos, inventory card detail |
| Mark Collins | Docker Postgres, card catalog import from tcgcsv, fuzzy card search, drafts API, TCGAPI market prices on Pricing, backend layout, editor field order, passing a scan into the editor |
| Ayden Kranz | Camera capture, CardSight identify API, sign-in accounts and route guards, OpenAPI for users, splitting frontend and backend, isolating the card in a photo before identify |
| Angel | Sign-in and sign-up screens, password checks, inventory list, search, filters, hover, and the inventory table in Postgres |

## Code Changes

Commits are on `main` of `LunamNauta/SWENG_465_Deckflip`, September 20 through October 30, 2026. The stack is React (Vite), Express, and Postgres 18 in Docker. External prices come from TCGAPI.dev. Card photos go to CardSight's REST identify endpoint (`POST https://api.cardsight.ai/v1/identify/card`), not an SDK. eBay quotes use the Browse API.

## Real analytics

`GET /api/market/trends` loads every saved card that has a TCGplayer id, reads that card's daily prices, then returns both the portfolio total and the top movers. The percent change is the last saved day compared with the first:

```ts
const change = ((last.marketPrice - first.marketPrice) / first.marketPrice) * 100;
return movers.sort((a, b) => Math.abs(b.change) - Math.abs(a.change)).slice(0, limit);
```

The same request builds the market-value chart by adding every card's price on each date, so one fetch fills the chart and the Top movers list.

## Price history cache

TCGAPI is called only when that card has not been fetched yet today. Otherwise the chart reads `card_price_days`:

```ts
const saved = await db_get_saved_prices(tcgplayerId, printing);
if (saved && saved.fetchedOn === today) return saved.points;

const fresh = await fetch_price_history(tcgplayerId, printing, saved?.tcgapiId ?? null);
await db_save_prices(tcgplayerId, printing, fresh.tcgapiId, today, fresh.points);
```

The free TCGAPI plan only returns 7 days. A longer window is a paid plan (Hobby is $9.99/month for 30 days). The app also keeps only the last 7 days before drawing the chart.

## Scanner upload

The identify route accepts a raw JPEG body. A PNG or other browser-readable file is drawn to a canvas and encoded as JPEG, then posted to `/api/external/cardsight-identify-card`. The backend forwards that buffer to CardSight with the `X-Api-Key` header. If CardSight rejects the image, the status and response body are logged with `console.error`. They were previously discarded, which is why a bad key produced only "Failed to identify the scanned card" in the UI and nothing in the terminal.

## Fuzzy catalog search

Mark's card import fills `existing_cards` from tcgcsv (Pokémon and Magic; the import takes about 7 minutes). Search uses Postgres `pg_trgm`. A name counts as a match from 40% similar, so a typo such as "charzard" still finds Charizard. Names that start with the typed text are ranked first:

```sql
WHERE game = $1 AND ($2::text IS NULL OR $2 <% card_name)
ORDER BY coalesce(card_name ILIKE $3, false) DESC,
         similarity(coalesce($2, ''), card_name) DESC
```

The editor can fill name, set, or number in any order. A successful scan is passed into the editor and the pricing page instead of opening a blank form.

## Before & After

Screenshots for Canvas, same idea as the OnMyWay checkpoint: one pair per feature, taken in the browser against a signed-in account.

| Feature | Before | After |
| --- | --- | --- |
| Analytics | Hardcoded 4 listings, $27,004 sales, $1,256 appreciation, and Black Lotus / Luffy / Charizard | The signed-in user's draft count, $0.00 until a sale exists, the 7-day portfolio move, and that user's own cards (for the test account, Pichu and Pikachu) |
| Scanner | Upload card images skipped the scan and opened the editor | The chosen file is shown and sent to CardSight. Without `CARDSIGHT_AI_KEY` loaded, the scan fails and the terminal prints the CardSight error |
| Card entry | Name, then set, then number, in that order | Any of those fields can be filled first. Typos still match the catalog |
| Sign in | No account | Angel's sign-in and sign-up screens, Ayden's user API and route guard, Wi's refresh token and "stay signed in" |

**Video uploaded to Canvas**

## Change Log

**Checkpoint 1 — through October 30, 2026.** Newest first. Angel's commits are under the GitHub name `lobo`. Mark's are under `markanthony5500`.

| Date | Who | Item worked on | Code changes |
| --- | --- | --- | --- |
| Oct 30 | Wi Ya Lin | Inventory card detail with cached TCGplayer prices | Detail page reads prices already stored for that card |
| Oct 29 | Mark Collins | Scan result reaches the editor | Reorganized frontend; scanned card is passed into Editor and Pricing. Editor accepts name, set, or number in any order |
| Oct 29 | Ayden Kranz | Cleaner photo for CardSight | Isolate the card in the image before the identify request |
| Oct 28 | Wi Ya Lin | Analytics uses saved cards | Removed hardcoded listing, sales, appreciation, and top-mover numbers. Movers ranked from each draft's price history. Scanner accepts an image file |
| Oct 23 | Wi Ya Lin | Price history cache | `card_price_days` and `card_price_fetches`. TCGAPI at most once a day per card |
| Oct 23 | Wi Ya Lin | Home logo | Updated the home logo asset |
| Oct 22 | Mark Collins | Backend layout and eBay prices | Split backend into api, core, integrations, and scripts. eBay prices through CardSight |
| Oct 22 | Angel | Inventory table | Updated the inventory table structure in Postgres |
| Oct 21 | Wi Ya Lin | Portfolio trend line | Daily portfolio chart. Caching came in the Oct 23 commit |
| Oct 15 | Wi Ya Lin | Session, theme, profile photo | Light mode, JWT on API calls, profile pictures, cross-browser layout. Fixed the draft save bug |
| Oct 9 | Angel | Inventory screen | Search filter, hover, column styling, condition filters, status column |
| Oct 8 | Mark Collins | Full card catalog and fuzzy find | `cards:import` from tcgcsv. Trigram search so drafts must be real cards. Cards API |
| Oct 8 | Ayden Kranz | Camera capture | Card capture from the scanner camera |
| Oct 8 | Angel | Inventory membership | Add and remove card ids. Route renamed to `/api/inventory/me` |
| Oct 7 | Wi Ya Lin | Stay signed in | Seller profile, logout confirmation, refresh tokens instead of a 24-hour JWT |
| Oct 7 | Mark Collins | Drafts and pricing | Delete draft. TCGAPI prices on the pricing page with a flat 5% fee. Frontend folders cleaned up. Inventory routes require auth |
| Oct 6 | Mark Collins | Drafts API | Auth middleware, create and list drafts, Swagger, market-price route for TCGplayer |
| Oct 6 | Angel | Password rules | Minimum length on sign-in and sign-up |
| Oct 5 | Ayden Kranz | Accounts | Create user, sign in, block private pages when signed out, user routes split into their own folders, OpenAPI updated. Swagger and the CardSight identify route |
| Oct 5 | Wi Ya Lin | Marketplace quotes | eBay market price, low price, listing count, and URL. Shared shape for each marketplace. Backend on port 5050 |
| Oct 2 | Mark Collins | Database and backend shape | `docker-compose.yml`, Postgres connection, README. Resource folders. TCGAPI client moved under external APIs |
| Oct 2 | Angel | Sign-in and sign-up warnings | Empty-field warnings on sign in. Early sign-up checks |
| Oct 1 | Ayden Kranz | Split the app | Frontend and backend separated. TCGAPI search endpoint registered |
| Sep 30 | Angel | Sign-in page | First sign-in screen and styling |
| Sep 30 | Mark Collins | Workspaces | npm workspaces so one `npm install` covers frontend and backend. Initial Express and React layout |
| Sep 30 | Wi Ya Lin | Seller UI in React | Static HTML moved into React components. Orders feed and base seller screens |
| Sep 20 | Mark Collins | Listings API | Listings resource and GET/POST |
| Sep 20 | Angel | Inventory API | Inventory resource and first get/post routes |
| Sep 20 | Wi Ya Lin | Drafts API | Draft resource and get/post |
| Sep 20 | Ayden Kranz | Repo | Initial commit |
