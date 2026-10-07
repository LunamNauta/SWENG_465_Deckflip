# TODO

## Card validation for manual input

Make sure every card entered in the Editor is a real Pokémon or Magic card instead of free text.

**Plan:** keep our own copy of the card catalog in Postgres and search that while the user types.
- Don't use tcgapi.dev for this. It only allows 100 requests a day, and typing would use them up in minutes. Keep it for prices.
- Data source: [TCGCSV](https://tcgcsv.com/docs), a free daily copy of TCGplayer's catalog. One source covers both games (Pokémon is category 3), and it uses TCGplayer product ids, so it fills in `tcgplayer_id` on drafts.
- Alternatives if TCGCSV doesn't work out: [Scryfall](https://scryfall.com/docs/api) (Magic only, free) and pokemontcg.io (Pokémon only, free key, but the maintainers have moved to a paid service).

### Steps
- [ ] **1. Look at the data.** Download one Pokémon set and one Magic set from TCGCSV. Check which fields hold name, set, card number and printing.
- [ ] **2. Create a `cards` table.** Columns for game, name, set, number, printing and tcgplayer_id, plus an index for fast name search.
- [ ] **3. Write an import script** that downloads TCGCSV and fills the `cards` table. It should be safe to re-run when new sets come out.
- [ ] **4. Add a search endpoint:** `GET /api/cards/search?game=Pokemon&q=chari` returns the top matches.
  - [ ] Add a Postman request for it.
- [ ] **5. Update the Editor form.**
  - [ ] Autocomplete dropdown for card name (debounced, ~300ms).
  - [ ] Set, number and printing are chosen from the real card's options instead of typed in.
- [ ] **6. Validate on save.** `POST /api/drafts/addDraft` rejects cards that aren't in the `cards` table and stores the real `tcgplayer_id`.
