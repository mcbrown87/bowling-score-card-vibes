import type { Prisma } from '@prisma/client';

import { prisma } from '@/server/db/client';
import { enqueueScoreEstimatorJob } from '@/server/queues/scoreEstimatorQueue';

export const submitScoreEstimate = async (
  input: Pick<
    Prisma.LLMRequestUncheckedCreateInput,
    'storedImageId' | 'provider' | 'model' | 'promptId' | 'rawRequest'
  >
) => {
  const request = await prisma.lLMRequest.create({
    data: { ...input, status: 'queued' }
  });

  try {
    await enqueueScoreEstimatorJob({
      storedImageId: input.storedImageId,
      llmRequestId: request.id
    });
  } catch (error) {
    await prisma.lLMRequest.update({
      where: { id: request.id },
      data: {
        status: 'failed',
        errorMessage:
          error instanceof Error ? error.message : 'Unable to enqueue score estimation request'
      }
    });
    throw error;
  }

  return request;
};
