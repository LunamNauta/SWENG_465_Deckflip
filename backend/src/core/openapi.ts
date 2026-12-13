// Swagger UI at /api/docs and the raw spec at /api/docs/openapi.json, both from backend/openapi.yaml.
// Postman can import that JSON URL. The YAML is read once, so restart after editing it
import type { Express, Request, Response } from 'express';
import swaggerUi from 'swagger-ui-express';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { request_origin } from './request-origin.ts';

// Relative to this file, because npm run dev runs from backend/ and npm start runs from the repo root
const OPENAPI_FILE = fileURLToPath(new URL('../../openapi.yaml', import.meta.url));

export function register_openapi(app: Express): void {
  const swaggerDocument = YAML.parse(fs.readFileSync(OPENAPI_FILE, 'utf8'));

  // The spec's own server is "/", meaning wherever the page was opened from. Swagger UI sends "Try it out" from the visitor's
  // browser, so a fixed http://localhost:5050 would point at the visitor's own computer and fail on a deployed site
  // GET /api/docs/openapi.json - The spec as JSON. Postman needs a full address, so it gets the one this request came to
  app.get('/api/docs/openapi.json', (req: Request, res: Response) => {
    const origin = request_origin(req);
    res.status(200).json(origin ? { ...swaggerDocument, servers: [{ url: origin, description: 'This server' }] } : swaggerDocument);
  });

  // persistAuthorization keeps the token pasted into Authorize when the page reloads
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument, {
    swaggerOptions: { persistAuthorization: true },
  }));
}
