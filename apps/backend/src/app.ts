import express from 'express';
import * as path from 'path';

import { signAccessToken } from './auth';
import { AuthenticatedRequest, requireAuth } from './auth-middleware';
import { AppConfig } from './config';
import { errorHandler, notFoundHandler } from './errors';
import { isDatabaseHealthy } from './prisma';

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
