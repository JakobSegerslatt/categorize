# Expense Categorization Workspace

This repository is an Nx workspace with:

- `client`: Angular frontend app
- `backend`: Express backend app

## Prerequisites

- Node.js 20+
- npm

## Install

```bash
npm install
```

## Local PostgreSQL + Prisma

1. Copy env file:

```bash
cp .env.example .env
```

1. Start PostgreSQL:

```bash
docker compose up -d
```

1. Apply migrations + generate client:

```bash
npm run db:migrate
npm run db:generate
```

1. Seed Swedish category taxonomy:

```bash
npm run db:seed
```

## Authentication (Step 6 MVP)

Current auth uses a demo login endpoint and signed JWTs for protected API routes.

Demo credentials (override via `.env`):

- `AUTH_DEMO_EMAIL=demo@categorize.local`
- `AUTH_DEMO_PASSWORD=demo123`

API endpoints:

- `POST /api/auth/login` (returns `accessToken` + user profile)
- `GET /api/auth/me` (requires `Authorization: Bearer <token>`)
- `GET /api/protected` (requires token)

## Run apps

```bash
npm run start:web
npm run start:api
```

Angular app runs on `http://localhost:4200`.
Express app runs on `http://localhost:3333`.

## Useful endpoints

- API placeholder: `GET /api`
- Health check: `GET /health`
- Dashboard data: `GET /api/dashboard` (requires bearer auth)

Example:

```bash
curl http://localhost:3333/health
```

## CI-friendly commands

```bash
npm run verify
```

Runs formatting check and **affected** lint, test, and build (same as CI). Use `npm run lint`, `npm run test`, or `npm run build` for a single task; use `*:all` variants (e.g. `build:all`) to run against `client` and `backend` regardless of changes.

Locally, `nx affected` compares to your default branch (e.g. `origin/main`). Set `NX_BASE` and `NX_HEAD` to match CI, or run `npx nx-set-shas` after installing the [nx-set-shas](https://github.com/nrwl/nx-set-shas) action locally.

## Deploy on Railway

This repo ships Dockerfiles for **two services** plus **Postgres**. The web service serves the Angular app and proxies `/api` and `/health` to the API over Railway private networking (same origin in the browser).

Config files: [`deploy/railway/railway.api.json`](deploy/railway/railway.api.json), [`deploy/railway/railway.web.json`](deploy/railway/railway.web.json).

### 1. Create the Railway project

1. [railway.app](https://railway.app) → **New project** → **Deploy from GitHub repo** (this repository).
2. Add **PostgreSQL** (plugin). Copy its `DATABASE_URL` (or reference it from services).

### 2. API service (`categorize-api`)

1. **New service** → same repo → name it `categorize-api`.
2. **Settings → Config file path:** `deploy/railway/railway.api.json`  
   (or set variable `RAILWAY_DOCKERFILE_PATH=deploy/railway/Dockerfile.api`).
3. **Watch paths** (optional): `apps/backend/**`, `libs/**`, `prisma/**`, `deploy/railway/Dockerfile.api`
4. **Variables** (required):

| Variable | Notes |
|----------|--------|
| `DATABASE_URL` | Reference from Postgres service |
| `AUTH_JWT_SECRET` | Long random string (≥ 16 chars) |
| `AUTH_TOKEN_ISSUER` | e.g. `categorize-api` |
| `AUTH_TOKEN_AUDIENCE` | e.g. `categorize-client` |
| `AUTH_DEMO_EMAIL` / `AUTH_DEMO_PASSWORD` | Demo login (disable or change in prod) |
| `OPENROUTER_API_KEY` | Optional; needed for server categorization |
| `OPENROUTER_MODEL` | Optional |

Migrations run on each deploy via `deploy/railway/start-api.sh` (`prisma migrate deploy`).

5. **Networking:** you can leave this service **without a public URL** if only the web service talks to it.

### 3. Web service (`categorize-web`)

1. **New service** → same repo → name it `categorize-web`.
2. **Config file path:** `deploy/railway/railway.web.json`
3. **Watch paths** (optional): `apps/client/**`, `libs/web/**`, `deploy/railway/Dockerfile.web`
4. **Variables:**

| Variable | Value |
|----------|--------|
| `API_UPSTREAM` | `http://${{categorize-api.RAILWAY_PRIVATE_DOMAIN}}:${{categorize-api.PORT}}` |

Replace `categorize-api` with your API service name if different.

5. **Networking → Generate domain** for this service. This is the URL users open.

### 4. Seed (once)

From the API service shell (Railway → service → **Shell**):

```bash
npm run db:seed
```

Or locally against production `DATABASE_URL` (careful).

### 5. Smoke test

- `GET https://<your-web-domain>/health`
- Open the app, log in with demo credentials, load the dashboard.

### Local Docker smoke test (optional)

```bash
docker build -f deploy/railway/Dockerfile.api -t categorize-api .
docker build -f deploy/railway/Dockerfile.web -t categorize-web .
docker run --rm -p 8080:8080 -e API_UPSTREAM=http://host.docker.internal:3333 categorize-web
```

## Production environment notes

Set these environment variables in production:

- `DATABASE_URL`
- `AUTH_JWT_SECRET` (long random secret)
- `AUTH_TOKEN_ISSUER`
- `AUTH_TOKEN_AUDIENCE`
- `AUTH_DEMO_EMAIL`
- `AUTH_DEMO_PASSWORD`
- `OPENROUTER_API_KEY`
- `OPENROUTER_MODEL` (must support structured outputs)

Deployment checklist:

1. Build and deploy backend + frontend artifacts.
2. Run `npm run db:migrate:deploy` in the target environment.
3. Run `npm run db:seed` for category taxonomy + demo user (if needed).
4. Verify `/health` and a protected API call (for example `/api/dashboard` with a valid token).
5. Verify ingestion logs for stages: upload, ocr, categorization, validation, persist.

## Backlog notes

- Manual review flow:
  - Add a UI/API path to let users edit OCR/categorization when confidence is low.
  - Introduce a status such as `manual_review_required` for uncertain receipts.
- OCR backend migration triggers:
  - p95 client OCR latency above UX threshold.
  - frequent client memory/performance issues on large images.
  - need centralized retries/queueing and deterministic OCR output.
