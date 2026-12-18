import { Queue, Worker } from 'bullmq';

import { getQueueConnectionOptions, logWorkerLifecycle } from '@/server/queues/bullmq';
import {
  type ScoreEstimatorJobPayload,
  processScoreEstimatorJob
} from '@/server/services/scoreEstimator';

type ScoreEstimatorQueueOptions = {
  queueName?: string;
  redisUrl?: string;
};

type ScoreEstimatorWorkerOptions = ScoreEstimatorQueueOptions & {
  processor?: (payload: ScoreEstimatorJobPayload) => Promise<unknown>;
};

type QueueGlobals = typeof globalThis & {
  scoreEstimatorQueue?: Queue<ScoreEstimatorJobPayload>;
};

const globalQueue = globalThis as QueueGlobals;

const getQueueName = (options: ScoreEstimatorQueueOptions) =>
  options.queueName ?? process.env.SCORE_ESTIMATE_QUEUE ?? 'score-estimates';

export const createScoreEstimatorQueue = (options: ScoreEstimatorQueueOptions = {}) =>
  new Queue<ScoreEstimatorJobPayload>(
    getQueueName(options),
    getQueueConnectionOptions(options.redisUrl)
  );

export const getScoreEstimatorQueue = () => {
  if (!globalQueue.scoreEstimatorQueue) {
    globalQueue.scoreEstimatorQueue = createScoreEstimatorQueue();
  }

  return globalQueue.scoreEstimatorQueue;
};

export const enqueueScoreEstimatorJob = async (payload: ScoreEstimatorJobPayload) => {
  const queue = getScoreEstimatorQueue();
  return queue.add('score-estimate', payload, {
    removeOnComplete: 250,
    removeOnFail: 1000
  });
};

export const createScoreEstimatorWorker = (options: ScoreEstimatorWorkerOptions = {}) => {
  const processor = options.processor ?? processScoreEstimatorJob;
  const worker = new Worker<ScoreEstimatorJobPayload>(
    getQueueName(options),
    async (job) => {
      await processor(job.data);
    },
    getQueueConnectionOptions(options.redisUrl)
  );

  logWorkerLifecycle(worker, (job) => ({
    storedImageId: job.data.storedImageId,
    llmRequestId: job.data.llmRequestId
  }));

  return worker;
};
