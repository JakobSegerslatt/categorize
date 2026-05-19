import { NextFunction, Request, Response } from 'express';

import { AppConfig } from './config';
import { logger } from './logger';
import { AuthUser, verifyAccessToken } from './auth';

export type AuthenticatedRequest = Request & {
  user?: AuthUser;
};

export function requireAuth(config: AppConfig) {
  return async function authMiddleware(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const header = req.headers.authorization;
      if (!header || !header.startsWith('Bearer ')) {
        res.status(401).json({ message: 'Missing bearer token' });
        return;
      }

      const token = header.slice('Bearer '.length).trim();
      const user = await verifyAccessToken(token, config);
      if (!user.userId || !user.email) {
        res.status(401).json({ message: 'Invalid token payload' });
        return;
      }

      (req as AuthenticatedRequest).user = user;
      next();
    } catch (error) {
      logger.warn('Auth verification failed', {
        path: req.originalUrl,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      res.status(401).json({ message: 'Unauthorized' });
    }
  };
}
