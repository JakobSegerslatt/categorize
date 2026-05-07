-- AlterTable
ALTER TABLE "receipts"
ADD COLUMN "ocrConfidence" DECIMAL(5, 2),
ADD COLUMN "ocrMetadata" JSONB;
