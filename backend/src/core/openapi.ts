// Swagger UI at /api/Docs and the raw spec at /api/Docs/openapi.json, both from backend/openapi.yaml.
// The capital D is on purpose, and the lowercase /api/docs is not served (see the guard below)
// Postman can import that JSON URL. The YAML is read once, so restart after editing it
import type { Express, NextFunction, Request, Response } from 'express';
import swaggerUi from 'swagger-ui-express';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { request_origin } from './request-origin.ts';

// Relative to this file, because npm run dev runs from backend/ and npm start runs from the repo root
const OPENAPI_FILE = fileURLToPath(new URL('../../openapi.yaml', import.meta.url));

export function register_openapi(app: Express): void {
  const swaggerDocument = YAML.parse(fs.readFileSync(OPENAPI_FILE, 'utf8'));

  // Express matches paths without caring about capitals, so /api/docs would quietly reach /api/Docs too. The one address is /api/Docs:
  // any other spelling gets the same JSON 404 as an unknown /api route
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (/^\/api\/docs(\/|$)/i.test(req.path) && !/^\/api\/Docs(\/|$)/.test(req.path)) {
      res.status(404).json({ error: 'No such API route.' });
      return;
    }
    next();
  });

  // The spec's own server is "/", meaning wherever the page was opened from. Swagger UI sends "Try it out" from the visitor's
  // browser, so a fixed http://localhost:5050 would point at the visitor's own computer and fail on a deployed site
  // GET /api/Docs/openapi.json - The spec as JSON. Postman needs a full address, so it gets the one this request came to
  app.get('/api/Docs/openapi.json', (req: Request, res: Response) => {
    const origin = request_origin(req);
    res.status(200).json(origin ? { ...swaggerDocument, servers: [{ url: origin, description: 'This server' }] } : swaggerDocument);
  });

  // persistAuthorization keeps the token pasted into Authorize when the page reloads
  app.use('/api/Docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument, {
    swaggerOptions: { persistAuthorization: true },
  }));
}
