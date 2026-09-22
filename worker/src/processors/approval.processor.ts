import { Job } from 'bullmq';
import { NodeJobData } from '@ai-orchestration/shared';
import { logger } from '../utils/logger';

/**
 * Approval Processor
 * Compatibility processor. Approval state is persisted by the API scheduler
 * before work is dispatched, so this processor never advances downstream work.
 */
export async function processApproval(job: Job<NodeJobData>): Promise<Record<string, unknown>> {
  const { nodeId } = job.data;
  logger.info(`Approval processor — node:${nodeId} — setting to awaiting_approval`);

  return {
    nodeId,
    type: 'approval',
    status: 'awaiting_approval',
  };
}
