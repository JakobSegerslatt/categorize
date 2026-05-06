import express from 'express';
import * as path from 'path';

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
