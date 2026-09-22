import { Worker } from 'bullmq';
import IORedis from 'ioredis';
import type { Server } from 'http';
import { logger } from '../utils/logger';

/**
 * Sets up graceful shutdown for K8s rolling deploys.
 * On SIGTERM:
 * 1. Stop accepting new BullMQ jobs
 * 2. Wait for in-flight job to complete
 * 3. Close Redis connection
 * 4. Exit cleanly
 */
export function setupGracefulShutdown(worker: Worker, redis: IORedis, healthServer?: Server): void {
  let isShuttingDown = false;

  const shutdown = async (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;

    logger.info(`Received ${signal} — starting graceful shutdown...`);

    try {
      // Stop accepting new jobs, wait for current job to finish
      logger.info('Closing worker (waiting for in-flight jobs)...');
      await worker.close();
      logger.info('Worker closed');

      // Close Redis connection
      logger.info('Closing Redis connection...');
      await redis.quit();
      await new Promise<void>((resolve, reject) => healthServer ? healthServer.close(error => error ? reject(error) : resolve()) : resolve());
      logger.info('Redis connection closed');

      logger.info('Graceful shutdown complete');
      process.exit(0);
    } catch (err) {
      logger.error('Error during graceful shutdown', err);
      process.exit(1);
    }
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  logger.info('Graceful shutdown handler registered');
}
