import type { Request, Response } from 'express';
import express from 'express';

import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { query } from './db.ts';

import { register_tcgapi_dev_search } from './externalApis/tcgapi-dev.ts'
import { register_cardsight_ai_identify_card } from './externalApis/cardsight-ai.ts';
import { register_openapi } from './docs/openapi.ts';

// Setup server
const app = express();
const PORT = Number(process.env.PORT) || 5000;

// Middleware to handle requests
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
register_tcgapi_dev_search(app);
register_cardsight_ai_identify_card(app);
register_openapi(app);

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

server.listen(PORT, () => {
  console.log(`Server is running on http://localhost:${PORT}`);
});
