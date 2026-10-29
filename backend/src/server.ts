// Starts the backend: one Express app that serves every /api route and, in production, the built frontend.
//
// Folders (see README.md, "Project structure"):
//   api/<resource>/   every resource, the same shape:
//       <resource>.routes.ts      URL + method -> controller, and whether a login is needed (core/auth.middleware.ts)
//       <resource>.controller.ts  checks req, sends res
//       <resource>.service.ts     logic worth keeping apart, e.g. caching (only market has one so far)
//       <resource>.repo.ts        SQL, through core/db.ts
//   core/             support code every resource uses: config, database, login check, shared types and checks
//   integrations/     clients for other companies' APIs. No routes
//   scripts/          run from the command line, not by requests (npm run cards:import)

import type { Request, Response } from 'express';
import express from 'express';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { config } from './core/config.ts';
import { initDatabase, query } from './core/db.ts';
import { register_openapi } from './core/openapi.ts';
import { register_users_api } from './api/users/users.routes.ts';
import { register_cards_api } from './api/cards/cards.routes.ts';
import { register_drafts_api } from './api/drafts/drafts.routes.ts';
import { register_inventories_api } from './api/inventories/inventories.routes.ts';
import { register_market_api } from './api/market/market.routes.ts';
import { register_scanner_api } from './api/scanner/scanner.routes.ts';
import { register_analytics_api } from './api/analytics/analytics.routes.ts';
import { post_stripe_webhook } from './api/stripe/stripe.controller.ts';
import { register_stripe_api } from './api/stripe/stripe.routes.ts';

const app = express();

// Stripe signs the raw request bytes, so its webhook has to read the body before express.json() turns it into JSON
app.post('/api/stripe/webhook', express.raw({ type: 'application/json' }), post_stripe_webhook);

// Read JSON request bodies into req.body. The scanner's image upload reads its own raw body instead
app.use(express.json());

// GET /api/health - Report whether the server can reach the database
app.get('/api/health', async (_req: Request, res: Response) => {
  try {
    const [row] = await query<{ version: string }>('SELECT version()');
    res.status(200).json({ status: 'ok', database: row?.version });
  } catch (err) {
    res.status(503).json({ status: 'error', database: (err as Error).message });
  }
});

// Every resource's routes
register_users_api(app);        // /api/users/*        accounts and sign in
register_cards_api(app);        // /api/cards/*        Editor's card search
register_drafts_api(app);       // /api/drafts/*       saved cards
register_inventories_api(app);  // /api/inventory/*    owned cards
register_market_api(app);       // /api/market/*       TCGplayer and eBay prices, price trends
register_analytics_api(app);    // /api/analytics/*    Analytics screen totals
register_stripe_api(app);       // /api/stripe/*       checkout and invoices (webhook is above)
register_scanner_api(app);      // /api/external/cardsight-identify-card   card scanning
register_openapi(app);          // /api/docs           Swagger UI

// The frontend. In development Vite serves it (port 3000) and forwards /api here.
// In production the built files in frontend/dist are served from here, and any other GET gets index.html
// so React Router can show the right screen
if (config.isProduction) {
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

// Make sure the tables exist before taking requests
const server = createServer(app);

initDatabase()
  .then(() => {
    server.listen(config.port, () => {
      console.log(`Server is running on http://localhost:${config.port}`);
    });
  })
  .catch((err) => {
    console.error('Server failed to start due to database error:', err);
    process.exit(1);
  });
