import type { Request, Response } from 'express';
import express from 'express';

import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { initDatabase, query } from './db.ts';

import { register_users_api } from './users/users.routes.ts';
import { register_market_api } from './market/market.routes.ts';
import { register_drafts_api } from './drafts/drafts.routes.ts';
import { register_inventories_api } from './inventories/inventories.routes.ts';
import { register_cards_api } from './cards/cards.routes.ts';
//import { register_tcgapi_dev_search } from './external/tcgapi-dev.ts'
import { register_cardsight_ai_identify_card } from './external/cardsight-ai.ts';
import { register_openapi } from './docs/openapi.ts';
import { register_ebay_account_deletion } from './external/ebay-deletion.ts';
import { post_stripe_webhook } from './stripe/stripe.controller.ts';
import { register_stripe_api } from './stripe/stripe.routes.ts';
import { register_analytics_api } from './analytics/analytics.routes.ts';

// Setup server
const app = express();
const PORT = Number(process.env.PORT) || 5050;

// Middleware to handle requests
// Stripe signs the raw request bytes. This route has to run before express.json().
app.post('/api/stripe/webhook', express.raw({ type: 'application/json' }), post_stripe_webhook);

app.use(express.json());

// GET /api/health
// Report whether the server can reach the database
app.get('/api/health', async (_req: Request, res: Response) => {
  try {
    const [row] = await query<{ version: string }>('SELECT version()');
    res.status(200).json({ status: 'ok', database: row?.version });
  } catch (err) {
    res.status(503).json({ status: 'error', database: (err as Error).message });
  }
});

// Register API endpoints
register_users_api(app);
register_stripe_api(app);
register_market_api(app);
register_drafts_api(app);
register_analytics_api(app);
register_inventories_api(app);
register_cards_api(app);
//register_tcgapi_dev_search(app);
register_cardsight_ai_identify_card(app);
register_openapi(app);
register_ebay_account_deletion(app);

// Seller workspace UI. Development serves the React app through Vite.
// Production serves the Vite build from frontend/dist.
const server = createServer(app);

if (process.env.NODE_ENV === 'production') {
  const clientDir = fileURLToPath(new URL('../../frontend/dist', import.meta.url));
  app.use(express.static(clientDir));
  app.use((req: Request, res: Response, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) {
      next();
      return;
    }
    res.sendFile(path.join(clientDir, 'index.html'));
  });
}

initDatabase()
  .then(() => {
    server.listen(PORT, () => {
      console.log(`Server is running on http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Server failed to start due to database error:', err);
    process.exit(1);
  });
