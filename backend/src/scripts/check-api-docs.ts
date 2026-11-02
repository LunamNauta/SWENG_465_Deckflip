// Checks backend/openapi.yaml and the Postman collection against the routes the backend really has, so the docs can't
// quietly fall behind the code. Run it from the repo root with `npm run api:check`. Needs no server or database.
// Compares every route's method, URL and whether it needs a login, and exits with an error if anything doesn't match.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

const BACKEND_DIR = fileURLToPath(new URL('../../', import.meta.url));
const SRC_DIR = path.join(BACKEND_DIR, 'src');
const OPENAPI_FILE = path.join(BACKEND_DIR, 'openapi.yaml');
const POSTMAN_FILE = path.join(BACKEND_DIR, 'postman/Deckflip.postman_collection.json');

// Requests that show failure cases on purpose, so they don't match a route one to one
const POSTMAN_EXAMPLES_FOLDER = 'Error Examples';

// 'GET /api/drafts/deleteDraft/{}' -> does this route need a login? Url params are written {} so all three formats compare
type Routes = Map<string, boolean>;

type PostmanItem = {
  name: string;
  item?: PostmanItem[];
  request?: { method: string; auth?: { type: string }; url: { path: string[] } };
};

// Replace a URL's params with {}, whichever way they're written: Express :id, OpenAPI {id} or Postman {{draftId}}
function normalize_path(url: string): string {
  return url.split('/').map((part) => (/^(:.+|\{.+\})$/.test(part) ? '{}' : part)).join('/');
}

function route_key(method: string, url: string): string {
  return `${method.toUpperCase()} ${normalize_path(url)}`;
}

function typescript_files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return typescript_files(file);
    return entry.name.endsWith('.ts') ? [file] : [];
  });
}

// Every app.get('/api/...') and so on in src/. A route needs a login if requireAuth is in its app.get(...) call
function code_routes(): Routes {
  const routes: Routes = new Map();
  for (const file of typescript_files(SRC_DIR)) {
    if (file === fileURLToPath(import.meta.url)) continue;

    // Without the comment lines, some of which show example routes
    const source = fs.readFileSync(file, 'utf8').replace(/^\s*\/\/.*$/gm, '');
    for (const [, method, url, rest] of source.matchAll(/\bapp\.(get|post|put|patch|delete)\(\s*'(\/api[^']*)'([^;]*);/g)) {
      routes.set(route_key(method!, url!), rest!.includes('requireAuth'));
    }
  }
  return routes;
}

function openapi_routes(): Routes {
  const routes: Routes = new Map();
  const spec = YAML.parse(fs.readFileSync(OPENAPI_FILE, 'utf8'));
  for (const [url, operations] of Object.entries<Record<string, { security?: unknown[] }>>(spec.paths)) {
    for (const [method, operation] of Object.entries(operations)) {
      routes.set(route_key(method, url), (operation.security ?? []).length > 0);
    }
  }
  return routes;
}

// Requests inherit the collection's bearer token unless they say noauth
function postman_routes(): Routes {
  const routes: Routes = new Map();
  const collection = JSON.parse(fs.readFileSync(POSTMAN_FILE, 'utf8')) as { item: PostmanItem[] };

  function walk(items: PostmanItem[]): void {
    for (const item of items) {
      if (item.name === POSTMAN_EXAMPLES_FOLDER) continue;
      if (item.item) walk(item.item);
      if (item.request) {
        const url = `/${item.request.url.path.join('/')}`;
        routes.set(route_key(item.request.method, url), item.request.auth?.type !== 'noauth');
      }
    }
  }
  walk(collection.item);

  return routes;
}

// What's wrong with one document, compared to the code
function compare(name: string, code: Routes, documented: Routes): string[] {
  const problems: string[] = [];
  for (const [route, needsLogin] of code) {
    if (!documented.has(route)) problems.push(`${name} is missing ${route}`);
    else if (documented.get(route) !== needsLogin) {
      problems.push(`${name} has the wrong auth for ${route}: the code ${needsLogin ? 'needs a login' : 'does not need a login'}`);
    }
  }
  for (const route of documented.keys()) {
    if (!code.has(route)) problems.push(`${name} documents ${route}, which isn't a route in the code`);
  }
  return problems;
}

const routes = code_routes();
const problems = [
  ...compare('openapi.yaml', routes, openapi_routes()),
  ...compare('Postman collection', routes, postman_routes()),
];

if (problems.length > 0) {
  console.error(`${problems.length} problems:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}

console.log(`OK: openapi.yaml and the Postman collection match all ${routes.size} routes.`);
