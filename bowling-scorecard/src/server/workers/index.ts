import { createScoreEstimatorWorker } from '@/server/queues/scoreEstimatorQueue';
import { logger } from '@/server/utils/logger';

const workers = [createScoreEstimatorWorker()];
let shuttingDown = false;

const handleShutdown = async () => {
  if (shuttingDown) return;
  shuttingDown = true;

  logger.info('Shutting down workers');
  const results = await Promise.allSettled(workers.map((worker) => worker.close()));

  let exitCode = 0;
  for (const result of results) {
    if (result.status === 'rejected') {
      logger.error('Failed to close queue worker', result.reason);
      exitCode = 1;
    }
  }

  process.exit(exitCode);
};

process.on('SIGINT', handleShutdown);
process.on('SIGTERM', handleShutdown);
