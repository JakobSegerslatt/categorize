import express from 'express';
import multer from 'multer';
import * as path from 'path';

import { signAccessToken } from './auth';
import { AuthenticatedRequest, requireAuth } from './auth-middleware';
import { AppConfig } from './config';
import { errorHandler, notFoundHandler } from './errors';
import { isDatabaseHealthy, prisma } from './prisma';

const MAX_UPLOAD_SIZE_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_SIZE_BYTES },
});

export function createApp(config: AppConfig): express.Express {
  const app = express();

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

      res.status(201).json({ receipt });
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
