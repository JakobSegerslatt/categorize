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

2. Start PostgreSQL:

```bash
docker compose up -d
```

3. Apply migrations + generate client:

```bash
npm run db:migrate
npm run db:generate
```

4. Seed Swedish category taxonomy:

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

Example:

```bash
curl http://localhost:3333/health
```

## CI-friendly commands

```bash
npm run lint
npm run build
npm run test
```
