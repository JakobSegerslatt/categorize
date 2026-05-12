import express from 'express';
import multer from 'multer';
import * as path from 'path';
import { z } from 'zod';

import { signAccessToken } from './auth';
import { AuthenticatedRequest, requireAuth } from './auth-middleware';
import {
  CategorizationOutputError,
  CategorizationUnavailableError,
  OpenRouterCategorizationAdapter,
} from './categorization';
import { AppConfig } from './config';
import { buildDashboardResponse, parseDashboardRequestQuery } from './dashboard-data';
import { errorHandler, notFoundHandler } from './errors';
import { logger } from './logger';
import { GoogleDocumentAiOcrAdapter, OcrOutputError, OcrUnavailableError } from './ocr';
import { persistCategorizedReceipt, TotalMismatchError } from './persist-categorization';
import { isDatabaseHealthy, prisma } from './prisma';

const MAX_UPLOAD_SIZE_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_SIZE_BYTES },
});
const OcrStatusSchema = z.enum(['ocr_processing_client', 'ocr_done', 'ocr_failed']);
const UpdateReceiptOcrSchema = z.object({
  status: OcrStatusSchema,
  rawOcrText: z.string().min(1).optional(),
  ocrConfidence: z.number().min(0).max(100).optional(),
  ocrMetadata: z.record(z.string(), z.unknown()).optional(),
});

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
      const { email, password } = req.body as { email?: string; password?: string };
      if (!email || !password) {
        res.status(400).json({ message: 'Email and password are required' });
        return;
      }

      if (email !== config.AUTH_DEMO_EMAIL || password !== config.AUTH_DEMO_PASSWORD) {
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

  app.post('/api/receipts', requireAuth(config), upload.single('receipt'), async (req, res, next) => {
    try {
      const file = req.file;
      if (!file) {
        res.status(400).json({ message: 'Receipt file is required' });
        return;
      }

      if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
        res.status(400).json({ message: 'Unsupported file type. Use JPEG, PNG, or WEBP.' });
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

        const ocrResult = await ocrAdapter.extractText(file.buffer, file.mimetype);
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
          reason: error instanceof Error ? error.message : 'Unknown OCR error',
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
          res.status(502).json({ message: 'OCR provider unavailable, please retry' });
          return;
        }
        throw error;
      }
    } catch (error) {
      next(error);
    }
  });

  app.patch('/api/receipts/:receiptId/ocr', requireAuth(config), async (req, res, next) => {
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
        res.status(400).json({ message: 'rawOcrText is required when status is ocr_done' });
        return;
      }

      const metadataJson = payload.ocrMetadata ? JSON.stringify(payload.ocrMetadata) : null;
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
  });

  app.get('/api/receipts/:receiptId', requireAuth(config), async (req, res, next) => {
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
          status: true,
          merchantName: true,
          purchasedAt: true,
          totalAmount: true,
          currency: true,
          rawOcrText: true,
          ocrConfidence: true,
          ocrMetadata: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      if (!receipt) {
        res.status(404).json({ message: 'Receipt not found' });
        return;
      }

      res.status(200).json({ receipt });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/receipts/:receiptId/categorize', requireAuth(config), async (req, res, next) => {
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
        res.status(400).json({ message: 'Receipt OCR text is required before categorization' });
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
        const categorization = await categorizationAdapter.categorizeFromOcrText(receipt.rawOcrText);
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

        const persistedReceipt = await prisma.receipt.findUnique({
          where: { id: receipt.id },
          select: {
            id: true,
            status: true,
            merchantName: true,
            purchasedAt: true,
            totalAmount: true,
            currency: true,
            expenseItems: {
              select: {
                id: true,
                description: true,
                quantity: true,
                unitPrice: true,
                totalPrice: true,
                categories: {
                  select: {
                    confidence: true,
                    category: {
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

        res.status(200).json({
          receipt: persistedReceipt,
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
        if (error instanceof TotalMismatchError) {
          res.status(422).json({ message: error.message });
          return;
        }
        if (error instanceof CategorizationOutputError) {
          res.status(422).json({ message: error.message });
          return;
        }
        if (error instanceof CategorizationUnavailableError) {
          res.status(502).json({ message: 'Categorization provider unavailable, please retry' });
          return;
        }
        throw error;
      }
    } catch (error) {
      next(error);
    }
  });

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
      const startDate = new Date(Date.UTC(query.year, query.month ? query.month - 1 : 0, 1, 0, 0, 0, 0));
      const endDate =
        query.interval === 'yearly'
          ? new Date(Date.UTC(query.year + 1, 0, 1, 0, 0, 0, 0))
          : new Date(Date.UTC(query.year, (query.month ?? 12), 1, 0, 0, 0, 0));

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
