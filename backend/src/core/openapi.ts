// Swagger UI at /api/docs, built from backend/openapi.yaml. The YAML is read once, so restart after editing it
import type { Express } from 'express';
import swaggerUi from 'swagger-ui-express';
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';

export function register_openapi(app: Express): void {
  const file = fs.readFileSync(path.join(process.cwd(), 'openapi.yaml'), 'utf8');
  const swaggerDocument = YAML.parse(file);
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));
}
