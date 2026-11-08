// Copies every Pokemon and Magic card from tcgcsv.com into the existing_cards table, so the Editor can search them
// Run it from the repo root with `npm run cards:import` (about 10 minutes), or `npm run cards:import -- Pokemon` for one game.

import { config } from '../core/config.ts';
import { pool } from '../core/db.ts';
import { set_log_level } from '../core/logger.ts';
import { CATEGORY_IDS, get_groups, get_set_cards } from '../integrations/tcgcsv.ts';
import { db_upsert_existing_cards } from '../api/cards/cards.repo.ts';
import type { ExistingCard } from '../api/cards/cards.repo.ts';

// The import makes thousands of queries and tcgcsv requests. Log only warnings and errors, unless LOG_LEVEL asks for more,
// so the progress lines below stay readable
if (!config.logLevel) set_log_level('warn');

const GAMES = Object.keys(CATEGORY_IDS) as ExistingCard['game'][];

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function import_cards(games: ExistingCard['game'][]): Promise<void> {
  const started = Date.now();

  const failed: string[] = [];
  let total = 0;
  let unpriced = 0;

  // For each card game, magic / pokemon for now
  for (const game of games) {
    const groups = await get_groups(CATEGORY_IDS[game]);
    let gameTotal = 0;

    for (const [i, group] of groups.entries()) {
      const progress = `${game} [${i + 1}/${groups.length}] ${group.name}`;
      try {
        const cards = await get_set_cards(game, group);
        await db_upsert_existing_cards(cards);
        gameTotal += cards.length;
        unpriced += cards.filter((card) => card.printings.length === 0).length;
        console.log(`${progress}: ${cards.length} cards`);
      }
      catch (err) {
        // Keep going so one bad set doesn't stop the whole import. Running it again retries the set
        failed.push(`${game}: ${group.name}`);
        console.error(`${progress}: FAILED - ${(err as Error).message}`);
      }
      await wait(250); // tcgcsv's docs pause between requests
    }

    total += gameTotal;
    console.log(`${game}: ${gameTotal} cards from ${groups.length} sets\n`);
  }

  const minutes = ((Date.now() - started) / 60_000).toFixed(1);
  console.log(`Done in ${minutes} min. Saved ${total} cards (${unpriced} have no printings yet, because TCGplayer hasn't priced them)`);

  if (failed.length > 0) {
    console.error(`${failed.length} sets failed. Run the import again to retry them:\n  ${failed.join('\n  ')}`);
    process.exitCode = 1;
  }
}

// `npm run cards:import -- Pokemon` imports one game. No argument imports all of them
const only = process.argv[2];
if (only !== undefined && !GAMES.includes(only as ExistingCard['game'])) {
  console.error(`Unknown game '${only}'. Use one of: ${GAMES.join(', ')}`);
  process.exit(1);
}

try {
  await import_cards(only === undefined ? GAMES : [only as ExistingCard['game']]);
}
finally {
  await pool.end(); // Close the database connection so the script can exit
}
