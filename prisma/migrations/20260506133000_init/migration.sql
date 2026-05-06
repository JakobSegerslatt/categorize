CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE "users" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "email" TEXT NOT NULL UNIQUE,
  "authProviderId" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE "receipts" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "userId" UUID NOT NULL,
  "imageUrl" TEXT,
  "merchantName" TEXT,
  "purchasedAt" TIMESTAMPTZ,
  "totalAmount" DECIMAL(12, 2),
  "currency" TEXT NOT NULL DEFAULT 'SEK',
  "rawOcrText" TEXT,
  "status" TEXT NOT NULL DEFAULT 'uploaded',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT "receipts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE
);

CREATE INDEX "receipts_userId_idx" ON "receipts" ("userId");
CREATE INDEX "receipts_purchasedAt_idx" ON "receipts" ("purchasedAt");

CREATE TABLE "expense_items" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "receiptId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "description" TEXT NOT NULL,
  "quantity" DECIMAL(12, 3) NOT NULL DEFAULT 1,
  "unitPrice" DECIMAL(12, 2) NOT NULL,
  "totalPrice" DECIMAL(12, 2) NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT "expense_items_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "receipts" ("id") ON DELETE CASCADE,
  CONSTRAINT "expense_items_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE
);

CREATE INDEX "expense_items_receiptId_idx" ON "expense_items" ("receiptId");
CREATE INDEX "expense_items_userId_idx" ON "expense_items" ("userId");

CREATE TABLE "categories" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "key" TEXT NOT NULL UNIQUE,
  "displayNameSv" TEXT NOT NULL,
  "parentCategoryId" UUID,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT "categories_parentCategoryId_fkey" FOREIGN KEY ("parentCategoryId") REFERENCES "categories" ("id") ON DELETE SET NULL
);

CREATE INDEX "categories_parentCategoryId_idx" ON "categories" ("parentCategoryId");

CREATE TABLE "expense_item_categories" (
  "expenseItemId" UUID NOT NULL,
  "categoryId" UUID NOT NULL,
  "confidence" DECIMAL(5, 4) NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT "expense_item_categories_expenseItemId_fkey" FOREIGN KEY ("expenseItemId") REFERENCES "expense_items" ("id") ON DELETE CASCADE,
  CONSTRAINT "expense_item_categories_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "categories" ("id") ON DELETE CASCADE,
  PRIMARY KEY ("expenseItemId", "categoryId")
);

CREATE INDEX "expense_item_categories_categoryId_idx" ON "expense_item_categories" ("categoryId");
