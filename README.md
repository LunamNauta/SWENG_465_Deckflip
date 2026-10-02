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

5. **Start the app:**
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
| `npm run dev` | Run backend (port 5000) and frontend (port 3000) together, with auto-reload |
| `npm run dev:backend` / `dev:frontend` | Run just one of them |
| `npm run build` | Build the frontend into `frontend/dist` |
| `npm start` | Build, then serve everything from the backend in production mode on port 5000 |
| `npm run db:up` | Start the database and wait until it's ready |
| `npm run db:down` | Stop the database. **Data is kept.** |
| `npm run db:reset` | **Delete all data** and recreate the database from `backend/db/init/` |
| `npm run db:psql` | Open a SQL prompt in the database |
| `npm run db:logs` | Follow the database logs (Ctrl+C to exit) |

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


