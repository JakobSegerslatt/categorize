import express from 'express';
import multer from 'multer';
import * as path from 'path';
import { z } from 'zod';

import { signAccessToken } from './auth';
import { AuthenticatedRequest, requireAuth } from './auth-middleware';
import {
  CategorizationOutputError,
  CategorizationUnavailableError,
  CategorizationTaxonomyEntry,
  OpenRouterCategorizationAdapter,
} from './categorization';
import { AppConfig } from './config';
import {
  buildDashboardResponse,
  parseDashboardRequestQuery,
} from './dashboard-data';
import { errorHandler, notFoundHandler } from './errors';
import { logger } from './logger';
import {
  GoogleDocumentAiOcrAdapter,
  OcrOutputError,
  OcrUnavailableError,
} from './ocr';
import { persistCategorizedReceipt } from './persist-categorization';
import { isDatabaseHealthy, prisma } from './prisma';

const MAX_UPLOAD_SIZE_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_SIZE_BYTES },
});
const OcrStatusSchema = z.enum([
  'ocr_processing_client',
  'ocr_done',
  'ocr_failed',
]);
const UpdateReceiptOcrSchema = z.object({
  status: OcrStatusSchema,
  rawOcrText: z.string().min(1).optional(),
  ocrConfidence: z.number().min(0).max(100).optional(),
  ocrMetadata: z.record(z.string(), z.unknown()).optional(),
});

function decimalToNumber(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (
    value != null &&
    typeof value === 'object' &&
    'toNumber' in value &&
    typeof (value as { toNumber: () => number }).toNumber === 'function'
  ) {
    return (value as { toNumber(): number }).toNumber();
  }
  const n = Number(value);
  if (Number.isFinite(n)) {
    return n;
  }
  return Number.NaN;
}

function jsonReceiptFromPrismaGet(receipt: {
  id: string;
  status: string;
  merchantName: string | null;
  purchasedAt: Date | null;
  totalAmount: unknown;
  currency: string;
  rawOcrText: string | null;
  ocrConfidence: unknown;
  ocrMetadata: unknown;
  createdAt: Date;
  updatedAt: Date;
  expenseItems?: Array<{
    id: string;
    description: string;
    quantity: unknown;
    unitPrice: unknown;
    totalPrice: unknown;
    categories?: Array<{
      confidence: unknown;
      category: { key: string; displayNameSv: string };
    }>;
  }>;
}): Record<string, unknown> {
  const expenseRows = receipt.expenseItems ?? [];
  const lineItems = expenseRows.map((row) => ({
    id: row.id,
    name: row.description,
    description: row.description,
    quantity: decimalToNumber(row.quantity),
    unitPrice: decimalToNumber(row.unitPrice),
    totalPrice: decimalToNumber(row.totalPrice),
    categories: (row.categories ?? []).map((joinRow) => ({
      key: joinRow.category.key,
      displayNameSv: joinRow.category.displayNameSv,
      confidence: decimalToNumber(joinRow.confidence),
    })),
  }));

  return {
    id: receipt.id,
    status: receipt.status,
    merchantName: receipt.merchantName,
    purchasedAt: receipt.purchasedAt?.toISOString() ?? null,
    totalAmount:
      receipt.totalAmount == null ? null : decimalToNumber(receipt.totalAmount),
    currency: receipt.currency,
    rawOcrText: receipt.rawOcrText,
    ocrConfidence:
      receipt.ocrConfidence == null
        ? null
        : decimalToNumber(receipt.ocrConfidence),
    ocrMetadata: receipt.ocrMetadata,
    createdAt: receipt.createdAt.toISOString(),
    updatedAt: receipt.updatedAt.toISOString(),
    items: lineItems,
    expenseItems: lineItems,
  };
}

async function loadCategorizationTaxonomy(): Promise<
  CategorizationTaxonomyEntry[]
> {
  const rows = await prisma.category.findMany({
    select: {
      key: true,
      displayNameSv: true,
      parent: { select: { key: true } },
    },
    orderBy: [{ parentCategoryId: 'asc' }, { key: 'asc' }],
  });
  return rows.map((row) => ({
    key: row.key,
    displayNameSv: row.displayNameSv,
    parentKey: row.parent?.key ?? null,
  }));
}

async function fetchReceiptForGetResponse(
  receiptId: string,
  userId: string,
): Promise<Record<string, unknown> | null> {
  const receipt = await prisma.receipt.findFirst({
    where: { id: receiptId, userId },
  });
  if (!receipt) {
    return null;
  }

  // Load lines in a separate query so the payload matches dashboard aggregation
  // (`expenseItem` scoped by `userId`) and nested includes are not tied to `findUnique`.
  const expenseRows = await prisma.expenseItem.findMany({
    where: { receiptId: receipt.id, userId },
    orderBy: { createdAt: 'asc' },
    include: {
      categories: {
        include: {
          category: {
            select: { key: true, displayNameSv: true },
          },
        },
      },
    },
  });

  return jsonReceiptFromPrismaGet({ ...receipt, expenseItems: expenseRows });
}

export function createApp(config: AppConfig): express.Express {
  const app = express();
  const categorizationAdapter = new OpenRouterCategorizationAdapter(config);
  const ocrAdapter = new GoogleDocumentAiOcrAdapter(config);

  app.use(express.json());
  app.use('/assets', express.static(path.join(__dirname, 'assets')));

  app.get('/api', (_req, res) => {
    res.send({ message: 'Welcome to backend!' });
  });

  app.post('/api/auth/login', async (req, res, next) => {
    try {
      const { email, password } = req.body as {
        email?: string;
        password?: string;
      };
      if (!email || !password) {
        res.status(400).json({ message: 'Email and password are required' });
        return;
      }

      if (
        email !== config.AUTH_DEMO_EMAIL ||
        password !== config.AUTH_DEMO_PASSWORD
      ) {
        res.status(401).json({ message: 'Invalid credentials' });
        return;
      }

      const user = {
        userId: `demo-${email}`,
        email,
        roles: ['user'],
      };

      const accessToken = await signAccessToken(user, config);
      res.status(200).json({ accessToken, user });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/auth/me', requireAuth(config), (req, res) => {
    res.status(200).json({ user: (req as AuthenticatedRequest).user });
  });

  app.get('/api/protected', requireAuth(config), (req, res) => {
    res.status(200).json({
      message: 'You are authenticated',
      user: (req as AuthenticatedRequest).user,
    });
  });

  app.post(
    '/api/receipts',
    requireAuth(config),
    upload.single('receipt'),
    async (req, res, next) => {
      try {
        const file = req.file;
        if (!file) {
          res.status(400).json({ message: 'Receipt file is required' });
          return;
        }

        if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
          res.status(400).json({
            message: 'Unsupported file type. Use JPEG, PNG, WEBP, or PDF.',
          });
          return;
        }

        const authUser = (req as AuthenticatedRequest).user;
        if (!authUser?.email) {
          res.status(401).json({ message: 'Unauthorized' });
          return;
        }

        const dbUser = await prisma.user.findUnique({
          where: { email: authUser.email },
          select: { id: true },
        });
        if (!dbUser) {
          res.status(401).json({ message: 'Unknown user' });
          return;
        }

        const receipt = await prisma.receipt.create({
          data: {
            userId: dbUser.id,
            imageUrl: file.originalname,
            status: 'uploaded',
          },
          select: {
            id: true,
            status: true,
            imageUrl: true,
            createdAt: true,
          },
        });
        logger.info('Ingestion stage completed', {
          stage: 'upload',
          receiptId: receipt.id,
          userId: dbUser.id,
          status: receipt.status,
        });
        try {
          logger.info('Ingestion stage started', {
            stage: 'ocr',
            receiptId: receipt.id,
            userId: dbUser.id,
            provider: 'google_document_ai',
          });

          const ocrResult = await ocrAdapter.extractText(
            file.buffer,
            file.mimetype,
          );
          const metadataJson = JSON.stringify(ocrResult.metadata);
          await prisma.$executeRaw`
          UPDATE "receipts"
          SET
            "status" = 'ocr_done',
            "rawOcrText" = ${ocrResult.rawText},
            "ocrConfidence" = ${ocrResult.confidence},
            "ocrMetadata" = ${metadataJson}::jsonb
          WHERE "id" = ${receipt.id}
        `;

          const ocrReceipt = await prisma.receipt.findUnique({
            where: { id: receipt.id },
            select: {
              id: true,
              status: true,
              imageUrl: true,
              createdAt: true,
            },
          });
          logger.info('Ingestion stage completed', {
            stage: 'ocr',
            receiptId: receipt.id,
            userId: dbUser.id,
            status: 'ocr_done',
            provider: 'google_document_ai',
          });

          res.status(201).json({ receipt: ocrReceipt });
        } catch (error) {
          const metadataJson = JSON.stringify({
            provider: 'google_document_ai',
            reason:
              error instanceof Error ? error.message : 'Unknown OCR error',
          });
          await prisma.$executeRaw`
          UPDATE "receipts"
          SET
            "status" = 'ocr_failed',
            "ocrMetadata" = ${metadataJson}::jsonb
          WHERE "id" = ${receipt.id}
        `;
          logger.warn('Ingestion stage failed', {
            stage: 'ocr',
            receiptId: receipt.id,
            userId: dbUser.id,
            provider: 'google_document_ai',
            error: error instanceof Error ? error.message : 'Unknown OCR error',
          });
          if (error instanceof OcrOutputError) {
            res.status(422).json({ message: error.message });
            return;
          }
          if (error instanceof OcrUnavailableError) {
            res
              .status(502)
              .json({ message: 'OCR provider unavailable, please retry' });
            return;
          }
          throw error;
        }
      } catch (error) {
        next(error);
      }
    },
  );

  /**
   * Re-run Document AI OCR for an existing receipt (multipart body, field `receipt`).
   * Clears derived receipt header fields and expense rows so the dashboard matches the new OCR text.
   */
  app.post(
    '/api/receipts/:receiptId/ocr',
    requireAuth(config),
    upload.single('receipt'),
    async (req, res, next) => {
      try {
        const file = req.file;
        if (!file) {
          res.status(400).json({ message: 'Receipt file is required' });
          return;
        }

        if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
          res.status(400).json({
            message: 'Unsupported file type. Use JPEG, PNG, WEBP, or PDF.',
          });
          return;
        }

        const authUser = (req as AuthenticatedRequest).user;
        if (!authUser?.email) {
          res.status(401).json({ message: 'Unauthorized' });
          return;
        }

        const dbUser = await prisma.user.findUnique({
          where: { email: authUser.email },
          select: { id: true },
        });
        if (!dbUser) {
          res.status(401).json({ message: 'Unauthorized' });
          return;
        }

        const receipt = await prisma.receipt.findFirst({
          where: {
            id: req.params.receiptId,
            userId: dbUser.id,
          },
          select: { id: true },
        });

        if (!receipt) {
          res.status(404).json({ message: 'Receipt not found' });
          return;
        }

        logger.info('Ingestion stage started', {
          stage: 'ocr',
          receiptId: receipt.id,
          userId: dbUser.id,
          provider: 'google_document_ai',
          source: 'receipt_ocr_retry',
        });

        try {
          const ocrResult = await ocrAdapter.extractText(
            file.buffer,
            file.mimetype,
          );
          const metadataJson = JSON.stringify(ocrResult.metadata);

          await prisma.$transaction(async (tx) => {
            await tx.expenseItem.deleteMany({
              where: { receiptId: receipt.id, userId: dbUser.id },
            });
            await tx.$executeRaw`
              UPDATE "receipts"
              SET
                "status" = 'ocr_done',
                "imageUrl" = ${file.originalname},
                "rawOcrText" = ${ocrResult.rawText},
                "ocrConfidence" = ${ocrResult.confidence},
                "ocrMetadata" = ${metadataJson}::jsonb,
                "merchantName" = NULL,
                "purchasedAt" = NULL,
                "totalAmount" = NULL
              WHERE "id" = ${receipt.id}
            `;
          });

          const ocrReceipt = await prisma.receipt.findUnique({
            where: { id: receipt.id },
            select: {
              id: true,
              status: true,
              rawOcrText: true,
              updatedAt: true,
            },
          });
          logger.info('Ingestion stage completed', {
            stage: 'ocr',
            receiptId: receipt.id,
            userId: dbUser.id,
            status: 'ocr_done',
            provider: 'google_document_ai',
            source: 'receipt_ocr_retry',
          });

          res.status(200).json({ receipt: ocrReceipt });
        } catch (error) {
          const metadataJson = JSON.stringify({
            provider: 'google_document_ai',
            reason:
              error instanceof Error ? error.message : 'Unknown OCR error',
          });
          await prisma.$executeRaw`
            UPDATE "receipts"
            SET
              "status" = 'ocr_failed',
              "ocrMetadata" = ${metadataJson}::jsonb
            WHERE "id" = ${receipt.id}
          `;
          logger.warn('Ingestion stage failed', {
            stage: 'ocr',
            receiptId: receipt.id,
            userId: dbUser.id,
            provider: 'google_document_ai',
            source: 'receipt_ocr_retry',
            error: error instanceof Error ? error.message : 'Unknown OCR error',
          });
          if (error instanceof OcrOutputError) {
            res.status(422).json({ message: error.message });
            return;
          }
          if (error instanceof OcrUnavailableError) {
            res
              .status(502)
              .json({ message: 'OCR provider unavailable, please retry' });
            return;
          }
          throw error;
        }
      } catch (error) {
        next(error);
      }
    },
  );

  app.patch(
    '/api/receipts/:receiptId/ocr',
    requireAuth(config),
    async (req, res, next) => {
      try {
        const authUser = (req as AuthenticatedRequest).user;
        if (!authUser?.email) {
          res.status(401).json({ message: 'Unauthorized' });
          return;
        }

        const parsedBody = UpdateReceiptOcrSchema.safeParse(req.body);
        if (!parsedBody.success) {
          res.status(400).json({ message: 'Invalid OCR update payload' });
          return;
        }

        const dbUser = await prisma.user.findUnique({
          where: { email: authUser.email },
          select: { id: true },
        });
        if (!dbUser) {
          res.status(401).json({ message: 'Unknown user' });
          return;
        }

        const receipt = await prisma.receipt.findFirst({
          where: {
            id: req.params.receiptId,
            userId: dbUser.id,
          },
          select: { id: true },
        });

        if (!receipt) {
          res.status(404).json({ message: 'Receipt not found' });
          return;
        }

        const payload = parsedBody.data;
        if (payload.status === 'ocr_done' && !payload.rawOcrText) {
          res.status(400).json({
            message: 'rawOcrText is required when status is ocr_done',
          });
          return;
        }

        const metadataJson = payload.ocrMetadata
          ? JSON.stringify(payload.ocrMetadata)
          : null;
        await prisma.$executeRaw`
        UPDATE "receipts"
        SET
          "status" = ${payload.status},
          "rawOcrText" = ${payload.rawOcrText ?? null},
          "ocrConfidence" = ${payload.ocrConfidence ?? null},
          "ocrMetadata" = ${metadataJson}::jsonb
        WHERE "id" = ${receipt.id}
      `;

        const updatedReceipt = await prisma.receipt.findUnique({
          where: { id: receipt.id },
          select: {
            id: true,
            status: true,
            rawOcrText: true,
            updatedAt: true,
          },
        });
        logger.info('Ingestion stage completed', {
          stage: 'ocr',
          receiptId: receipt.id,
          userId: dbUser.id,
          status: payload.status,
        });

        res.status(200).json({ receipt: updatedReceipt });
      } catch (error) {
        next(error);
      }
    },
  );

  app.get(
    '/api/receipts/:receiptId',
    requireAuth(config),
    async (req, res, next) => {
      try {
        const authUser = (req as AuthenticatedRequest).user;
        if (!authUser?.email) {
          res.status(401).json({ message: 'Unauthorized' });
          return;
        }

        const dbUser = await prisma.user.findUnique({
          where: { email: authUser.email },
          select: { id: true },
        });
        if (!dbUser) {
          res.status(401).json({ message: 'Unknown user' });
          return;
        }

        const payload = await fetchReceiptForGetResponse(
          req.params.receiptId,
          dbUser.id,
        );

        if (!payload) {
          res.status(404).json({ message: 'Receipt not found' });
          return;
        }

        res.status(200).json({
          receipt: payload,
        });
      } catch (error) {
        next(error);
      }
    },
  );

  app.delete(
    '/api/receipts/:receiptId/items/:itemId/categories/:categoryKey',
    requireAuth(config),
    async (req, res, next) => {
      try {
        const authUser = (req as AuthenticatedRequest).user;
        if (!authUser?.email) {
          res.status(401).json({ message: 'Unauthorized' });
          return;
        }

        const dbUser = await prisma.user.findUnique({
          where: { email: authUser.email },
          select: { id: true },
        });
        if (!dbUser) {
          res.status(401).json({ message: 'Unknown user' });
          return;
        }

        const { receiptId, itemId, categoryKey } = req.params;

        const expenseItem = await prisma.expenseItem.findFirst({
          where: {
            id: itemId,
            receiptId,
            userId: dbUser.id,
          },
          select: { id: true },
        });
        if (!expenseItem) {
          res.status(404).json({ message: 'Line item not found' });
          return;
        }

        const category = await prisma.category.findUnique({
          where: { key: categoryKey },
          select: { id: true },
        });
        if (!category) {
          res.status(404).json({ message: 'Category not found' });
          return;
        }

        const deleted = await prisma.expenseItemCategory.deleteMany({
          where: {
            expenseItemId: expenseItem.id,
            categoryId: category.id,
          },
        });

        if (deleted.count === 0) {
          res.status(404).json({ message: 'Category assignment not found' });
          return;
        }

        logger.info('Expense item category removed', {
          receiptId,
          expenseItemId: itemId,
          categoryKey,
          userId: dbUser.id,
        });

        res.status(204).send();
      } catch (error) {
        next(error);
      }
    },
  );

  app.delete(
    '/api/receipts/:receiptId',
    requireAuth(config),
    async (req, res, next) => {
      try {
        const authUser = (req as AuthenticatedRequest).user;
        if (!authUser?.email) {
          res.status(401).json({ message: 'Unauthorized' });
          return;
        }

        const dbUser = await prisma.user.findUnique({
          where: { email: authUser.email },
          select: { id: true },
        });
        if (!dbUser) {
          res.status(401).json({ message: 'Unknown user' });
          return;
        }

        const result = await prisma.receipt.deleteMany({
          where: {
            id: req.params.receiptId,
            userId: dbUser.id,
          },
        });

        if (result.count === 0) {
          res.status(404).json({ message: 'Receipt not found' });
          return;
        }

        logger.info('Receipt deleted', {
          receiptId: req.params.receiptId,
          userId: dbUser.id,
        });

        res.status(204).send();
      } catch (error) {
        next(error);
      }
    },
  );

  app.post(
    '/api/receipts/:receiptId/categorize',
    requireAuth(config),
    async (req, res, next) => {
      try {
        const authUser = (req as AuthenticatedRequest).user;
        if (!authUser?.email) {
          res.status(401).json({ message: 'Unauthorized' });
          return;
        }

        const dbUser = await prisma.user.findUnique({
          where: { email: authUser.email },
          select: { id: true },
        });
        if (!dbUser) {
          res.status(401).json({ message: 'Unknown user' });
          return;
        }

        const receipt = await prisma.receipt.findFirst({
          where: {
            id: req.params.receiptId,
            userId: dbUser.id,
          },
          select: {
            id: true,
            rawOcrText: true,
          },
        });
        if (!receipt) {
          res.status(404).json({ message: 'Receipt not found' });
          return;
        }

        if (!receipt.rawOcrText?.trim()) {
          res.status(400).json({
            message: 'Receipt OCR text is required before categorization',
          });
          return;
        }

        await prisma.receipt.update({
          where: { id: receipt.id },
          data: { status: 'categorization_processing' },
        });
        logger.info('Ingestion stage started', {
          stage: 'categorization',
          receiptId: receipt.id,
          userId: dbUser.id,
        });

        try {
          const taxonomy = await loadCategorizationTaxonomy();
          const categorization =
            await categorizationAdapter.categorizeFromOcrText(
              receipt.rawOcrText,
              taxonomy,
            );
          logger.info('Ingestion stage completed', {
            stage: 'validation',
            receiptId: receipt.id,
            userId: dbUser.id,
            items: categorization.items.length,
          });
          await persistCategorizedReceipt(prisma, {
            receiptId: receipt.id,
            userId: dbUser.id,
            categorization,
          });
          logger.info('Ingestion stage completed', {
            stage: 'persist',
            receiptId: receipt.id,
            userId: dbUser.id,
          });

          const payload = await fetchReceiptForGetResponse(
            receipt.id,
            dbUser.id,
          );
          if (!payload) {
            logger.error('Receipt missing after successful categorization', {
              receiptId: receipt.id,
              userId: dbUser.id,
            });
            res.status(500).json({
              message: 'Receipt could not be reloaded after categorization',
            });
            return;
          }

          res.status(200).json({
            receipt: payload,
          });
        } catch (error) {
          await prisma.receipt.update({
            where: { id: receipt.id },
            data: { status: 'categorization_failed' },
          });
          logger.warn('Ingestion stage failed', {
            stage: 'categorization_or_persist',
            receiptId: receipt.id,
            userId: dbUser.id,
            error: error instanceof Error ? error.message : 'Unknown error',
          });
          if (error instanceof CategorizationOutputError) {
            res.status(422).json({ message: error.message });
            return;
          }
          if (error instanceof CategorizationUnavailableError) {
            res.status(502).json({
              message: 'Categorization provider unavailable, please retry',
            });
            return;
          }
          throw error;
        }
      } catch (error) {
        next(error);
      }
    },
  );

  app.get('/api/dashboard', requireAuth(config), async (req, res, next) => {
    try {
      const authUser = (req as AuthenticatedRequest).user;
      if (!authUser?.email) {
        res.status(401).json({ message: 'Unauthorized' });
        return;
      }

      const dbUser = await prisma.user.findUnique({
        where: { email: authUser.email },
        select: { id: true },
      });
      if (!dbUser) {
        res.status(401).json({ message: 'Unknown user' });
        return;
      }

      const query = parseDashboardRequestQuery(req.query);
      const startDate = new Date(
        Date.UTC(query.year, query.month ? query.month - 1 : 0, 1, 0, 0, 0, 0),
      );
      const endDate =
        query.interval === 'yearly'
          ? new Date(Date.UTC(query.year + 1, 0, 1, 0, 0, 0, 0))
          : new Date(Date.UTC(query.year, query.month ?? 12, 1, 0, 0, 0, 0));

      const rows = await prisma.expenseItem.findMany({
        where: {
          userId: dbUser.id,
          receipt: {
            purchasedAt: {
              gte: startDate,
              lt: endDate,
            },
          },
        },
        select: {
          id: true,
          totalPrice: true,
          receipt: {
            select: {
              id: true,
              merchantName: true,
              purchasedAt: true,
            },
          },
          categories: {
            select: {
              confidence: true,
              category: {
                select: {
                  key: true,
                  displayNameSv: true,
                  parent: {
                    select: {
                      key: true,
                      displayNameSv: true,
                    },
                  },
                },
              },
            },
          },
        },
      });

      res.status(200).json(buildDashboardResponse(rows, query));
    } catch (error) {
      next(error);
    }
  });

  app.get('/health', async (_req, res, next) => {
    try {
      const dbReady = await isDatabaseHealthy();
      const statusCode = dbReady ? 200 : 503;

      res.status(statusCode).json({
        status: dbReady ? 'ok' : 'degraded',
        app: 'ready',
        database: dbReady ? 'ready' : 'unreachable',
        env: config.NODE_ENV,
      });
    } catch (error) {
      next(error);
    }
  });

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
