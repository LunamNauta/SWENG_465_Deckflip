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

import type { NextFunction, Request, Response } from 'express';
import express from 'express';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { config } from './core/config.ts';
import { initDatabase, query } from './core/db.ts';
import { current_log_level, logger } from './core/logger.ts';
import { log_requests } from './core/logging.middleware.ts';
import { register_openapi } from './core/openapi.ts';
import { register_users_api } from './api/users/users.routes.ts';
import { register_cards_api } from './api/cards/cards.routes.ts';
import { register_drafts_api } from './api/drafts/drafts.routes.ts';
import { register_ebay_api } from './api/ebay/ebay.routes.ts';
import { register_inventories_api } from './api/inventories/inventories.routes.ts';
import { register_market_api } from './api/market/market.routes.ts';
import { register_storefronts_api } from './api/storefronts/storefronts.routes.ts';
import { register_offers_api } from './api/offers/offers.routes.ts';
import { register_messages_api } from './api/messages/messages.routes.ts';
import { register_payments_api } from './api/payments/payments.routes.ts';
import { register_scanner_api } from './api/scanner/scanner.routes.ts';
import { register_analytics_api } from './api/analytics/analytics.routes.ts';
import { post_stripe_webhook } from './api/stripe/stripe.controller.ts';
import { register_stripe_api } from './api/stripe/stripe.routes.ts';

const app = express();
const log = logger('server');

// Log every /api request and give it an id (core/logging.middleware.ts). First, so it sees and times everything below
app.use(log_requests);

// Stripe signs the raw request bytes, so its webhook has to read the body before express.json() turns it into JSON
app.post('/api/stripe/webhook', express.raw({ type: 'application/json' }), post_stripe_webhook);

// Read JSON request bodies into req.body. The scanner's image upload reads its own raw body instead
app.use(express.json());

// Express leaves req.body undefined when a request has no JSON body. Make it {} so each controller's own checks
// answer with a 400 instead of crashing on it
app.use((req: Request, _res: Response, next: NextFunction) => {
  req.body ??= {};
  next();
});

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
register_ebay_api(app);         // /api/ebay/*         connect eBay, list cards on it
register_inventories_api(app);  // /api/inventory/*    owned cards
register_market_api(app);       // /api/market/*       TCGplayer and eBay prices, price trends, public movers
register_storefronts_api(app);  // /api/storefronts/*  public seller storefronts
register_offers_api(app);       // /api/offers/*       offers and counters on storefront cards
register_messages_api(app);     // /api/messages/*     chat between buyer and seller about a sale
register_payments_api(app);     // /api/payments/*    seller Stripe accounts, paying an accepted offer
register_analytics_api(app);    // /api/analytics/*    Analytics screen totals
register_stripe_api(app);       // /api/stripe/*       checkout and invoices (webhook is above)
register_scanner_api(app);      // /api/external/cardsight-identify-card   card scanning
register_openapi(app);          // /api/docs           Swagger UI, /api/docs/openapi.json for Postman

// An /api URL no route matched. JSON, so API clients never get an HTML page back
app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'No such API route.' });
});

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

// Anything that reached Express as an error: bad JSON in a body, a body over its size limit, or a controller that threw.
// Needs all four arguments, that's how Express knows it's an error handler
app.use((err: Error & { status?: number }, _req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) {
    next(err);
    return;
  }

  const status = err.status ?? 500;
  if (status >= 500) log.error('Unhandled request error', err);
  res.status(status).json({ error: status >= 500 ? 'Internal server error.' : err.message });
});

// Write a crash to the log file before Node stops. A monitor only watches: Node still prints the error and exits as usual
process.on('uncaughtExceptionMonitor', (err) => {
  log.error('Crashed', err);
});

// Make sure the tables exist before taking requests
const server = createServer(app);

initDatabase()
  .then(() => {
    server.listen(config.port, () => {
      log.info(`Server is running on http://localhost:${config.port}`);
      log.info(`Logging at level ${current_log_level()} to backend/logs/. Read them with npm run logs`);
    });
  })
  .catch((err) => {
    log.error('Server failed to start due to database error', err);
    process.exit(1);
  });
