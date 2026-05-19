import { NextFunction, Request, Response } from 'express';

import { logger } from './logger';

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  void _next;
  const message = err instanceof Error ? err.message : 'Internal server error';

  logger.error('Unhandled request error', {
    method: req.method,
    path: req.originalUrl,
    error: message,
  });

  res.status(500).json({ message: 'Internal server error' });
}
