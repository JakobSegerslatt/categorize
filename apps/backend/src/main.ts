import { loadConfig } from './config';
import { logger } from './logger';
import { createApp } from './app';
import { connectDatabase, disconnectDatabase } from './prisma';

async function bootstrap(): Promise<void> {
  const config = loadConfig();
  await connectDatabase();

  const app = createApp(config);
  const server = app.listen(config.PORT, () => {
    logger.info('Backend listening', {
      port: config.PORT,
      api: '/api',
      health: '/health',
    });
  });

  const shutdown = async (): Promise<void> => {
    logger.info('Shutdown signal received');
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  server.on('error', (error) => {
    logger.error('Server runtime error', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  });
}

bootstrap().catch((error: unknown) => {
  logger.error('Failed to bootstrap backend', {
    error: error instanceof Error ? error.message : 'Unknown error',
  });
  process.exit(1);
});
