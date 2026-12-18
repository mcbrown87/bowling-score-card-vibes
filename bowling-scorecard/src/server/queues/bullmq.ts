import type { Job, Worker } from 'bullmq';

import { logger } from '@/server/utils/logger';

export const getQueueConnectionOptions = (
  redisUrl = process.env.REDIS_URL ?? 'redis://127.0.0.1:6379'
) => ({
  connection: { url: redisUrl }
});

export const logWorkerLifecycle = <Payload>(
  worker: Worker<Payload>,
  getJobContext: (job: Job<Payload>) => Record<string, unknown>
) => {
  const context = { queueName: worker.name };

  worker.on('ready', () => logger.info('Queue worker ready', context));
  worker.on('active', (job) => {
    logger.info('Queue job active', { ...context, jobId: job.id, ...getJobContext(job) });
  });
  worker.on('completed', (job) => {
    logger.info('Queue job completed', { ...context, jobId: job.id, ...getJobContext(job) });
  });
  worker.on('failed', (job, error) => {
    logger.error('Queue job failed', error, {
      ...context,
      jobId: job?.id,
      ...(job && getJobContext(job))
    });
  });
  worker.on('error', (error) => logger.error('Queue worker error', error, context));
};
