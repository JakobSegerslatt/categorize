# Expense Categorization App - Plan (Iteration v0)

## 1. Purpose and Product Vision

Build a Swedish-first expense categorization app where users can:

1. Scan a receipt.
2. Run OCR to extract text.
3. Send parsed data to an LLM (OpenRouter) for granular multi-category classification.
4. Persist categorized expense rows to the database.
5. Get a success confirmation with quick fanfare.
6. View dashboards by receipt and by time intervals (month/year), in both amount and percentage modes.

Primary locale: Swedish (`sv-SE`).
Currency: Swedish krona (`SEK`).

---

## 2. Monorepo Architecture (Nx Guidelines)

## 2.1 Stack

- Monorepo: Nx
- Frontend app: Angular
- Backend app: Node.js + Express
- Database: PostgreSQL (recommended)
- OCR provider: Tesseract.js clientside
- LLM provider: OpenRouter (configurable model)

## 2.2 Proposed Nx structure (high-level)

```text
apps/
  web-angular/                 # Angular app
  api-express/                 # Express app

libs/
  web/
    feature-auth/              # Login/logout/profile UI flows
    feature-upload-receipt/    # Receipt upload/scan flow
    feature-dashboard/         # Dashboard pages and charts
    ui/                        # Shared presentational UI components
    data-access/               # API clients, state/query integration

  api/
    feature-auth/              # Auth endpoints/middleware integration
    feature-receipts/          # Receipt ingestion and lifecycle
    feature-expenses/          # Expense retrieval/aggregation endpoints
    feature-dashboard/         # Dashboard projection endpoints
    data-access/               # Repositories/ORM/db abstractions

  domain/
    receipt/                   # Domain models + rules
    expense/                   # Domain models + rules
    categorization/            # Category taxonomy and constraints
    user/                      # User domain models

  shared/
    util/                      # Generic utilities
    types/                     # Cross-app DTOs and schema types
    i18n/                      # Localization resources (sv-SE)
    config/                    # Runtime/env config contracts
```

## 2.3 Boundary principles

- Keep business logic in domain/api libs, not in app bootstrap files.
- Keep reusable UI in web libs, not in page-level feature libs.
- Share contracts (`DTO`, schema, enums) via `libs/shared/types`.
- Enforce boundaries using Nx tags and `depConstraints`.
- Feature libs should depend on domain/shared libs, not sideways into unrelated features.

## 2.4 Nx tagging + dependency constraints (target state)

Suggested tags:

- `type:app`
- `type:feature`
- `type:data-access`
- `type:domain`
- `type:ui`
- `type:util`
- `scope:web`
- `scope:api`
- `scope:shared`

Constraint goals:

- `scope:web` should not import from `scope:api`.
- `type:feature` may depend on `type:domain`, `type:data-access`, `type:ui`, `type:util` in same scope.
- `type:domain` should remain framework-lean and avoid direct app/runtime adapters.
- `scope:shared` libs should be dependency-light and reusable by both apps.

Implementation note:

- Enforce with the `@nx/enforce-module-boundaries` ESLint rule and keep rules in version control.
- If we later need language-agnostic enforcement, evaluate Nx conformance boundary rules.

---

## 3. Core User Flow (MVP)

## 3.1 Receipt ingestion flow

1. User logs in.
2. User uploads/takes a receipt image.
3. Frontend performs OCR.
4. Backend stores image metadata and OCR output (raw text + optional detected fields) is normalized.
5. Normalized payload is sent to LLM categorization prompt via OpenRouter.
6. LLM returns JSON following strict schema.
7. Backend validates JSON schema.
8. Valid rows are persisted as expenses linked to user + receipt + purchase date.
9. Frontend shows success message with celebratory UI (quick fanfare animation).
10. User is redirected to Dashboard.

## 3.2 Dashboard flow

- User views dashboard with default values:
  - Monthly
  - Amount (`SEK`)
  - Aggregated by category/subcategory

User can switch between the options:

- Interval:
  - Monthly
  - Yearly
- Mode:
  - Amount (`SEK`)
  - Percentage (`%`)
- View:
  - Per receipt breakdown
  - Aggregated by category/subcategory
  - Trend over time

---

## 4. Data Model (Draft)

## 4.1 Main entities

- `User`
- `Receipt`
- `ExpenseItem`
- `Category`
- `ExpenseItemCategory` (join table for many-to-many category mapping)

Rationale: a single item can map to multiple categories (example: zucchini => food + vegetable).

## 4.2 Suggested schema sketch

- `users`: id, email, authProviderId, createdAt
- `receipts`: id, userId, imageUrl, merchantName, purchasedAt, totalAmount, currency, rawOcrText, createdAt, purchasedAt
- `expense_items`: id, receiptId, userId, description, quantity, unitPrice, totalPrice
- `categories`: id, key, displayNameSv, parentCategoryId (nullable)
- `expense_item_categories`: expenseItemId, categoryId, confidence

Note: `purchasedAt` should be parsed from receipt text and/or OCR field extraction. If uncertain, store confidence and fallback rules.

---

## 5. OCR + LLM Categorization Design

## 5.1 OCR strategy

- Primary approach: local OCR with `tesseract.js` (npm).
- Keep an OCR adapter interface so we can swap provider later if needed.
- Target language packs for MVP: Swedish + English (`swe`, `eng`) to handle mixed receipt text.
- Run OCR client-side in Angular first for faster iteration and simpler backend.
- Keep backend migration path ready if OCR latency or device performance becomes a problem.

### 5.1.1 Local OCR implementation notes (tesseract.js)

- Preprocess images before OCR for better quality:
  - grayscale
  - contrast boost
  - resize/upscale for small text
  - optional rotation correction
- Use browser Web Workers to avoid blocking the UI thread.
- Persist OCR processing status per receipt (`uploaded`, `ocr_processing_client`, `ocr_done`, `ocr_failed`).
- Capture OCR confidence and raw text for troubleshooting and re-processing.
- Define fallback path for low-confidence OCR (manual review/edit before final save).

### 5.1.2 Backend migration triggers (if needed later)

- Move OCR to backend when one or more triggers are true:
  - p95 OCR time on common user devices is above accepted UX threshold
  - frequent browser memory or crash issues on large images
  - need for centralized OCR scaling/queueing and retries
  - need for consistent OCR output across heterogeneous client devices

## 5.2 OpenRouter categorization

- Use structured prompting with:
  - strict schema
  - taxonomy context
  - confidence scoring
  - validation constraints
- Enforce JSON-only output and reject malformed responses.
- Add retry with lower temperature for invalid JSON.

## 5.3 JSON schema draft for LLM response

```json
{
  "receipt": {
    "merchant_name": "string",
    "purchase_date": "YYYY-MM-DD",
    "currency": "SEK",
    "total_amount": 0,
    "location": "string"
  },
  "items": [
    {
      "name": "string",
      "quantity": 1,
      "unit_price": 0,
      "total_price": 0,
      "categories": [
        {
          "key": "food",
          "confidence": 0.0
        },
        {
          "key": "vegetable",
          "confidence": 0.0
        }
      ]
    }
  ]
}
```

Validation rule examples:

- `currency` must be `SEK` for Swedish receipts in MVP.
- `categories` must have at least 1 entry per item.
- Sum of `item.total_price` should approximately match receipt total (allow tolerance).

---

## 6. Localization and Currency

- Language: Swedish UI text only in MVP.
- Number/date formatting: `sv-SE`.
- Currency formatting: `SEK` with Swedish locale (`kr`).
- Category labels should have Swedish display names.

---

## 7. Authentication + Backend Hosting Suggestions

You asked for services that can provide both authentication and backend hosting for the Node.js app.

## Option A: Firebase (Google Cloud)

- Auth: Firebase Authentication
- Hosting backend: Cloud Run (Node/Express) or Cloud Functions
- Pros: fast setup, strong auth SDK ecosystem
- Cons: can become fragmented between Firebase and GCP services

## Option B: Supabase + Render/Railway/Fly.io

- Auth: Supabase Auth
- Hosting backend: Node/Express on Render, Railway, or Fly.io
- Pros: developer-friendly Postgres + auth, good DX
- Cons: split vendors unless using Supabase Edge Functions instead of Express

## Option C: AWS (Cognito + App Runner/ECS)

- Auth: Amazon Cognito
- Hosting backend: AWS App Runner or ECS Fargate
- Pros: scalable, enterprise-ready
- Cons: higher setup complexity

## Option D: Azure (Entra External ID/B2C + Azure App Service)

- Auth: Microsoft Entra External ID (B2C scenarios)
- Hosting backend: Azure App Service (Node/Express)
- Pros: integrated Microsoft ecosystem
- Cons: auth configuration can be complex initially

## Recommendation for MVP

1. Supabase (Auth + Postgres) + Render (Express hosting), or
2. Firebase Auth + Cloud Run.

Reason: fastest path to production with manageable ops overhead.

---

## 8. Security and Compliance (MVP level)

- Authenticate every API request.
- Scope data access by `userId` at query layer.
- Encrypt sensitive secrets in env/secret manager.
- Avoid storing full receipt images indefinitely unless needed.
- Keep audit trail for ingestion errors and model outputs.

---

## 9. Observability and Quality

- Structured logs for each pipeline step: upload, OCR, LLM, validation, DB persist.
- Capture categorization confidence and validation failures.
- Add end-to-end test for full ingestion happy path.
- Add contract tests for LLM response schema validation.

---

## 10. MVP Milestones

1. Nx workspace scaffold with Angular + Express apps.
2. Auth integration and protected routes.
3. Receipt upload + OCR pipeline.
4. OpenRouter categorization + schema validation.
5. Persist expenses with multi-category support.
6. Dashboard views (monthly/yearly, amount/percentage).
7. Swedish localization + SEK formatting polish.
8. Basic quick fanfare success interaction.

---

## 11. Nx MCP Integration

Goal: enable Nx MCP tooling in development workflows for architecture visibility, docs lookup, and CI insights.

Planned usage:

- Query Nx docs directly from MCP for up-to-date guidance.
- Inspect project graph and dependencies while refactoring libs.
- Inspect targets and task execution patterns from MCP.

During implementation phase, we should explicitly define:

- naming conventions for projects/libs
- mandatory tags and dependency constraints
- CI target matrix (affected builds/tests/lints)

MCP operating checklist:

1. Use Nx MCP docs lookup before deciding on workspace configuration changes.
2. Use Nx MCP project/dependency graph inspection before moving libraries.
3. Use Nx MCP target/task inspection to standardize run/build/test naming.
4. Use Nx MCP CI visibility to optimize affected-only pipelines over time.

---

## 12. Open Questions for Next Iteration

1. Should users be able to manually edit OCR/LLM parsed items before final save?
2. Do we require support for mixed-language receipts early?
3. Should category taxonomy be fixed or user-customizable?
4. What confidence threshold should trigger manual review?
5. Do we keep original receipt images, and for how long?

---

## 13. Next Planning Artifact Candidates

- Detailed API contract (`/receipts/upload`, `/expenses`, `/dashboard`).
- Category taxonomy v1 in Swedish.
- Prompt engineering spec for OpenRouter.
- Non-functional requirements (performance, cost, privacy).
- Sprint-1 implementation breakdown with estimates.

---

## 14. Implementation Plan for Iterative Commit History

Goal: sequence the work so each commit leaves the repository in a runnable, testable state and unlocks the next slice without large rebases or hidden integration risk.

Working rule:

- Prefer one meaningful change per commit.
- Each step should end with passing local validation for the touched surface.
- Avoid mixing scaffolding, domain modeling, backend integration, and UI polish in the same commit.
- Land contracts before implementations that depend on them.

### Step 1. Initialize the Nx workspace and baseline tooling

Scope:

- Create the Nx workspace.
- Add Angular app (`web-angular`) and Express app (`api-express`).
- Set up TypeScript, linting, formatting, and a basic CI-friendly task layout.
- Add workspace README with run commands.

Commit outcome:

- Repository bootstraps cleanly.
- Both apps can start with placeholder routes/pages.

Validation:

- Run lint/build for both apps.
- Verify default Angular page and Express health endpoint.

Suggested commit:

- `chore(nx): scaffold workspace with Angular and Express apps`

### Step 2. Establish library structure, tags, and boundary enforcement

Scope:

- Generate the initial libs from the proposed structure.
- Add Nx tags for apps/libs.
- Configure `@nx/enforce-module-boundaries` rules.
- Add minimal placeholder exports so boundaries can be validated immediately.

Commit outcome:

- Monorepo layout exists before feature code arrives.
- Import rules are enforced in version control.

Validation:

- Run lint and confirm tags/boundary checks pass.

Suggested commit:

- `chore(nx): add library layout and module boundary constraints`

### Step 3. Define shared contracts and core domain model skeletons

Scope:

- Create shared DTOs, enums, and schema types for receipts, expenses, categories, dashboard queries, and auth context.
- Create domain model skeletons for `receipt`, `expense`, `categorization`, and `user`.
- Add schema validation library choice and initial parsers.

Commit outcome:

- Backend and frontend depend on shared contracts instead of ad hoc shapes.
- Domain vocabulary is fixed early.

Validation:

- Run typecheck/lint.
- Add unit tests for core schema validation.

Suggested commit:

- `feat(shared): add domain contracts and validation schemas`

### Step 4. Add database and persistence foundation

Scope:

- Choose the database access approach (for example Prisma or another ORM/query layer).
- Create PostgreSQL schema for `users`, `receipts`, `expense_items`, `categories`, and `expense_item_categories`.
- Add migrations and local development configuration.
- Seed category taxonomy v1 in Swedish.

Commit outcome:

- Database can be created from source control.
- Core entities exist before feature endpoints are added.

Validation:

- Run migration locally.
- Verify seed inserts categories successfully.

Suggested commit:

- `feat(api): add postgres schema, migrations, and category seed data`

### Step 5. Wire the Express app to infrastructure and health checks

Scope:

- Add environment/config loading.
- Add database connection bootstrap.
- Add structured logging and a `/health` endpoint that checks app readiness.
- Add basic error handling middleware.

Commit outcome:

- API has production-oriented startup structure.
- Infra concerns are solved before business endpoints.

Validation:

- Start the API and verify readiness endpoint.
- Run lint/tests for config and boot code.

Suggested commit:

- `feat(api): add config, logging, and application bootstrap`

### Step 6. Implement authentication end to end

Scope:

- Pick MVP auth provider from the plan recommendation.
- Implement backend auth middleware and current-user context extraction.
- Add Angular login/logout flow and protected route guard.
- Add a minimal authenticated shell page.

Commit outcome:

- Only authenticated users can access upload/dashboard flows.

Validation:

- Verify unauthenticated requests are rejected.
- Verify protected frontend routes redirect correctly.

Suggested commit:

- `feat(auth): add provider integration and protected app shell`

### Step 7. Build receipt upload UI and receipt creation endpoint

Scope:

- Add upload/take-photo UI in Angular.
- Add backend endpoint to create a receipt record and store image metadata.
- Persist receipt lifecycle status (`uploaded` initially).
- Add file validation for size/type.

Commit outcome:

- Users can submit a receipt and create a tracked ingestion record.

Validation:

- Test successful upload and invalid file rejection.
- Confirm receipt row is created for the authenticated user.

Suggested commit:

- `feat(receipts): add upload flow and receipt lifecycle creation`

### Step 8. Add client-side OCR pipeline with observable status

Scope:

- Integrate `tesseract.js` in the Angular receipt feature.
- Add image preprocessing, worker-based OCR execution, confidence capture, and progress UI.
- Send OCR raw text and metadata to backend for persistence.
- Add `ocr_processing_client`, `ocr_done`, and `ocr_failed` transitions.

Commit outcome:

- OCR works for the happy path and receipt state reflects processing status.

Validation:

- Run a manual test with a sample receipt image.
- Verify OCR text is stored and state transitions are correct.

Suggested commit:

- `feat(ocr): add client-side OCR pipeline and receipt status tracking`

### Step 9. Implement categorization adapter and strict schema validation

Scope:

- Add OpenRouter client adapter behind an interface.
- Create prompt builder with taxonomy context and JSON-only instructions.
- Validate model responses against shared schemas.
- Add retry/failure handling for malformed responses.

Commit outcome:

- Categorization is isolated behind a testable boundary.
- Invalid LLM output cannot silently enter persistence.

Validation:

- Add contract tests for valid and invalid LLM payloads.
- Verify retry/failure behavior locally.

Suggested commit:

- `feat(categorization): add OpenRouter adapter and schema validation`

### Step 10. Persist normalized expense items and category mappings

Scope:

- Convert validated categorization output into `receipts`, `expense_items`, and `expense_item_categories` writes.
- Add tolerance checks against receipt totals.
- Record confidence values and error states for failed persistence.

Commit outcome:

- Full ingestion path writes normalized expense data.

Validation:

- Add integration test covering OCR payload to persisted rows.
- Confirm multi-category items persist correctly.

Suggested commit:

- `feat(expenses): persist categorized receipt items and mappings`

### Step 11. Add post-ingestion success flow and redirect

Scope:

- Add frontend success state after completed ingestion.
- Implement quick fanfare animation.
- Redirect users into the dashboard with the new receipt visible.

Commit outcome:

- Ingestion flow feels complete before dashboard expansion.

Validation:

- Verify success UI only appears after confirmed persistence.

Suggested commit:

- `feat(web): add receipt success confirmation and dashboard redirect`

### Step 12. Build dashboard API for monthly and yearly aggregations

Scope:

- Add backend query endpoints for:
  - per receipt breakdown
  - aggregated category/subcategory totals
  - trend over time
- Support interval and mode query parameters.
- Return currency-safe numeric payloads.

Commit outcome:

- Dashboard data is available before charting/UI complexity is added.

Validation:

- Add API tests for month/year filters and amount/percentage modes.

Suggested commit:

- `feat(dashboard): add aggregation endpoints for receipts and categories`

### Step 13. Build the Angular dashboard experience

Scope:

- Add dashboard pages, filters, charts/tables, and loading/error states.
- Support monthly/yearly and amount/percentage toggles.
- Support per-receipt, aggregated, and trend views.

Commit outcome:

- Users can explore categorized expenses end to end.

Validation:

- Verify each dashboard mode against seeded/test data.
- Run frontend tests for filter state and rendering.

Suggested commit:

- `feat(web): add dashboard filters, breakdowns, and trend views`

### Step 14. Apply Swedish localization and SEK formatting polish

Scope:

- Centralize Swedish text resources.
- Add `sv-SE` number/date/currency formatting across UI.
- Ensure category labels use Swedish display names.

Commit outcome:

- MVP aligns with the stated locale requirements.

Validation:

- Verify dates, amounts, and labels render correctly in Swedish.

Suggested commit:

- `feat(i18n): apply Swedish locale and SEK formatting`

### Step 15. Add observability, happy-path E2E coverage, and deployment readiness

Scope:

- Add structured logs around upload, OCR, categorization, validation, and persistence.
- Add end-to-end happy-path test for login to dashboard.
- Add production env documentation and deployment notes.
- Add backlog notes for manual review flow and OCR backend migration triggers.

Commit outcome:

- MVP is testable, diagnosable, and ready for hosted setup work.

Validation:

- Run the happy-path E2E suite.
- Verify logging covers each ingestion stage.

Suggested commit:

- `chore(release): add observability, e2e coverage, and deployment notes`

## 15. Recommended First Delivery Slice

If the goal is to start coding immediately with low integration risk, stop after Step 6 for the first milestone.

Milestone 1 includes:

- runnable Nx workspace
- enforced architecture boundaries
- shared contracts and domain skeletons
- database foundation
- backend bootstrap
- authentication and protected shell

Why this cut:

- It creates a stable foundation before OCR and LLM complexity.
- It gives a clean branch/commit history where infra, auth, and ingestion are not tangled.
- It reduces rework when the upload/categorization pipeline is added.

## 16. Suggested Rule for Branch and Commit Discipline

- Use one branch for the implementation stream unless parallel work becomes necessary.
- Commit at the end of each numbered step.
- Do not start a later step while earlier validation is failing.
- If a step grows too large, split it into `a` and `b` commits, but keep both within the same numbered milestone.
- Tag the first end-to-end usable version after Step 13 or Step 15, depending on release ambition.
