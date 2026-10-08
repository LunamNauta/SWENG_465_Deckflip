# Deckflip

A seller workspace for trading card listings. React + Vite frontend, Express backend, Postgres database running in Docker.

## Prerequisites

- **Node.js 24+** — `node -v` to check
- **Docker** — [Docker Desktop](https://www.docker.com/products/docker-desktop/) on Windows/Mac, Docker Engine on Linux. `docker compose version` to check.

Make sure Docker is running (Docker Desktop open, or the `docker` service started on Linux) before any `db:*` command.

## First-time setup

1. **Install dependencies** (from the repo root — this installs both frontend and backend):
   ```bash
   npm install
   ```

2. **Create your env file** from the template:
   ```bash
   cp backend/.env.example backend/.env
   ```
   On Windows Command Prompt use `copy backend\.env.example backend\.env`.

3. **Fill in `backend/.env`.** The values are up to you — they're used to create your own local database:
   ```env
   POSTGRES_USER=deckflip
   POSTGRES_PASSWORD=anything-you-want
   POSTGRES_DB=deckflip
   POSTGRES_PORT=5432

   TCGAPI_DEV_KEY=your-key-here
   ```
   `backend/.env` is gitignored — never commit it.

4. **Start the database:**
   ```bash
   npm run db:up
   ```
   The first run downloads the Postgres image, creates your user and database, then runs the SQL in `backend/db/init/` to create the tables and load mock data.

5. **Import the card catalog** (with the database running):
   ```bash
   npm run cards:import
   ```
   This copies every Pokémon and Magic card from [TCGCSV](https://tcgcsv.com) into the `existing_cards` table, so the Editor's card search works. It takes about 7–10 minutes. Use `npm run cards:import -- Pokemon` or `-- Magic` to import just one game. It's safe to re-run, for example when new sets come out.

6. **Start the app:**
   ```bash
   npm run dev
   ```
   Open **http://localhost:3000**. Check the backend can reach the database at http://localhost:3000/api/health.

## Day-to-day

```bash
npm run db:up    # start the database (if it isn't already running)
npm run dev      # start backend + frontend
```

The database container keeps running in the background until you stop it or shut down your computer, and your data is kept between restarts.

## npm scripts

| Command | What it does |
|---|---|
| `npm run dev` | Run backend (port 5050) and frontend (port 3000) together, with auto-reload |
| `npm run dev:backend` / `dev:frontend` | Run just one of them |
| `npm run build` | Build the frontend into `frontend/dist` |
| `npm start` | Build, then serve everything from the backend in production mode on port 5050 |
| `npm run db:up` | Start the database and wait until it's ready |
| `npm run db:down` | Stop the database. **Data is kept.** |
| `npm run db:reset` | **Delete all data** (including the card catalog) and recreate the database from `backend/db/init/`. Run `cards:import` again afterwards |
| `npm run cards:import` | Fill `existing_cards` with every Pokémon and Magic card from TCGCSV (~7–10 min). Add `-- Pokemon` or `-- Magic` for one game |
| `npm run db:psql` | Open a SQL prompt in the database |
| `npm run db:logs` | Follow the database logs (Ctrl+C to exit) |

## Backend structure

The backend is organized **by resource**: each group of related routes (users, market, storefronts, …) gets its own folder in `backend/src/`, and that folder holds everything for that resource.

```
backend/src/
  server.ts              # creates the Express app and mounts each resource's routes
  db.ts                  # Postgres connection + query() helper, shared by every repo
  users/
    users.routes.ts      # route definitions (URL + HTTP method → controller function)
    users.controller.ts  # request handling: read req, call repo/APIs, send res
    users.repo.ts        # SQL queries for this resource
  market/
    market.routes.ts
    market.controller.ts
    market.repo.ts
  externalApis/
    tcgapi-dev.ts        # client code for third-party APIs (no routes)
```

### What goes in each file

| File | Job | Knows about `req`/`res`? | Talks to the database? |
|---|---|---|---|
| `<resource>.routes.ts` | Defines the URLs for this resource and which controller function handles each one. No logic. | No | No |
| `<resource>.controller.ts` | Validates input, calls repo functions and/or external APIs, decides the status code and response. | **Yes** | Only through the repo |
| `<resource>.repo.ts` | One function per query, using `query()` from `db.ts`. Returns plain typed data. | No | **Yes** |

A request flows **routes → controller → repo → database**, and the result comes back the same way.

Not every resource needs all three files. For example, a resource that only calls external APIs has no repo.

### Example

```ts
// users/users.repo.ts
import { query } from '../db.ts';

export async function findUserById(id: number) {
  const [user] = await query<User>('SELECT id, username, email FROM users WHERE id = $1', [id]);
  return user;
}
```

```ts
// users/users.controller.ts
import type { Request, Response } from 'express';
import { findUserById } from './users.repo.ts';

export async function getUser(req: Request, res: Response) {
  const user = await findUserById(Number(req.params.id));
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  res.status(200).json(user);
}
```

```ts
// users/users.routes.ts
import { Router } from 'express';
import { getUser } from './users.controller.ts';

export const usersRouter = Router();
usersRouter.get('/:id', getUser);
```

```ts
// server.ts
import { usersRouter } from './users/users.routes.ts';

app.use('/api/users', usersRouter);   // → GET /api/users/:id
```

### Rules of thumb

- **Name files `<resource>.<role>.ts`** (for example `users.repo.ts`, not `repo.ts`). Then editor tabs and file search stay readable.
- **Always use parameterized queries** (`$1`, `$2`, …) in repos. Never build SQL by concatenating user input.
- **Sharing between resources:** a controller may import another resource's **repo** (for example, `listings.controller.ts` calling `findUserById` from `users.repo.ts`). Don't import another resource's controller or routes.
- **The resource that owns a table owns its queries.** If a query joins several tables, it goes in the resource whose data it mainly returns. For example, "listings with their seller's username" goes in `listings.repo.ts`.
- **External APIs** live in `externalApis/` as plain functions that fetch and return typed data. Controllers call them the same way they call a repo. Routes for them go in the resource folder that uses them (for example, card price lookups go in `market/`).
- **Code that belongs to no single resource** (DB connection, auth middleware, shared helpers) stays at the top level of `src/` or in its own folder (like `auth/`).

## How the database works

- `docker-compose.yml` (repo root) defines one container, `deckflip-db`, running Postgres 18.
- Credentials come from `backend/.env`. The npm `db:*` scripts pass that file to Docker with `--env-file`, and the backend reads the same file.
- Data lives in a Docker volume ending in `deckflip-pgdata` (see `docker volume ls`), so it survives restarts.
- The database is only reachable from your own machine (`127.0.0.1`).
- Each developer has their own separate local database.

### Changing the schema or mock data

SQL files in `backend/db/init/` run **only when the database is first created**, in **alphabetical order** — that's why they're numbered (`01_schema.sql` must run before `02_mockData.sql`). Name new files with the next number.

After editing them, rebuild your database (this wipes your local data):

```bash
npm run db:reset
```

The same applies if you change `POSTGRES_USER`, `POSTGRES_PASSWORD` or `POSTGRES_DB` in `.env` — they're only applied when the database is created.

## Useful psql commands

Run `npm run db:psql`, then:

| Command | What it does |
|---|---|
| `\dt` | List tables |
| `\d users` | Show a table's columns |
| `SELECT * FROM drafts;` | Run any SQL (end with `;`) |
| `\x` | Toggle expanded display for wide rows |
| `\q` | Quit |

## Useful Docker commands

If you run `docker compose` directly instead of through npm, add `--env-file backend/.env` or it will error about missing variables.

| Command | What it does |
|---|---|
| `docker ps` | List running containers |
| `docker ps -a` | List all containers, including stopped ones |
| `docker compose --env-file backend/.env ps` | Status of this project's containers |
| `docker logs deckflip-db` | Show the database logs |
| `docker stop deckflip-db` / `docker start deckflip-db` | Stop / start the container |
| `docker volume ls` | List volumes (data storage) |
| `docker exec -it deckflip-db sh` | Open a shell inside the container |
| `docker system df` | See how much disk space Docker is using |


