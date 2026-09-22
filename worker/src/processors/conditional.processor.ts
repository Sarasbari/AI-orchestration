import { Job } from 'bullmq';
import { NodeJobData } from '@ai-orchestration/shared';
import { logger } from '../utils/logger';

/**
 * Conditional Processor
 * Compatibility processor. Conditional edge evaluation and DAG synchronization
 * are performed atomically by the API scheduler.
 */
export async function processConditional(job: Job<NodeJobData>): Promise<Record<string, unknown>> {
  const { nodeId, upstreamOutputs } = job.data;
  logger.info(`Conditional processor — node:${nodeId}`);

  return {
    nodeId,
    type: 'conditional',
    status: 'evaluated',
    upstreamOutputs,
  };
}
