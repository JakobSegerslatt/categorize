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
