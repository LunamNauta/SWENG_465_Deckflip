// Swagger UI at /api/docs and the raw spec at /api/docs/openapi.json, both from backend/openapi.yaml.
// Postman can import that JSON URL. The YAML is read once, so restart after editing it
import type { Express, Request, Response } from 'express';
import swaggerUi from 'swagger-ui-express';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

// Relative to this file, because npm run dev runs from backend/ and npm start runs from the repo root
const OPENAPI_FILE = fileURLToPath(new URL('../../openapi.yaml', import.meta.url));

export function register_openapi(app: Express): void {
  const swaggerDocument = YAML.parse(fs.readFileSync(OPENAPI_FILE, 'utf8'));

  // GET /api/docs/openapi.json - The spec as JSON
  app.get('/api/docs/openapi.json', (_req: Request, res: Response) => {
    res.status(200).json(swaggerDocument);
  });

  // persistAuthorization keeps the token pasted into Authorize when the page reloads
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument, {
    swaggerOptions: { persistAuthorization: true },
  }));
}
