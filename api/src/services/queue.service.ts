import { Queue, QueueEvents } from 'bullmq';
import { createHash } from 'node:crypto';
import { logger } from '../utils/logger';
import { QUEUE_NAME, NodeType } from '@ai-orchestration/shared';

// ==========================================
// Queue Configuration
// ==========================================

const redisUrl = new URL(process.env.REDIS_URL || 'redis://localhost:6379');
const connection = {
  host: redisUrl.hostname,
  port: Number(redisUrl.port || 6379),
  ...(redisUrl.password ? { password: decodeURIComponent(redisUrl.password) } : {}),
  // DigitalOcean Managed Redis uses rediss:// endpoints. BullMQ receives
  // connection options rather than the original URL, so preserve TLS here.
  ...(redisUrl.protocol === 'rediss:' ? { tls: {} } : {}),
};

export const executionQueue = new Queue(QUEUE_NAME, { connection });
const queueEvents = new QueueEvents(QUEUE_NAME, { connection });
let failureHandlerInstalled = false;

/**
 * BullMQ reserves ':' for its Redis key format, so user-controlled node IDs
 * must never be embedded directly in a custom job ID. Hashing preserves a
 * stable one-job-per-run/node identity without imposing extra ID restrictions.
 */
export function createExecutionJobId(runId: string, nodeId: string): string {
  return createHash('sha256').update(`${runId}\u0000${nodeId}`).digest('hex');
}

export async function checkQueueConnection(): Promise<void> {
  const client = await executionQueue.client;
  await (client as unknown as { ping: () => Promise<string> }).ping();
}

export function installQueueFailureHandler(onFinalFailure: (runId: string, nodeId: string, reason: string, attempts: number) => Promise<void>): void {
  if (failureHandlerInstalled) return;
  failureHandlerInstalled = true;
  queueEvents.on('failed', async ({ jobId, failedReason }) => {
    if (!jobId) return;
    const job = await executionQueue.getJob(jobId);
    if (!job || job.attemptsMade < (job.opts.attempts || 1)) return;
    await onFinalFailure(job.data.dagRunId, job.data.nodeId, failedReason || 'Worker job failed', job.attemptsMade);
  });
}

// ==========================================
// Dispatchers
// ==========================================

export async function addNodeTask(
  runId: string,
  workflowId: string,
  nodeId: string,
  nodeType: NodeType,
  payload: any,
): Promise<void> {
  const jobId = createExecutionJobId(runId, nodeId);
  
  await executionQueue.add(
    'process-node',
    {
      dagRunId: runId,
      workflowId,
      nodeId,
      nodeType,
      ...payload
    },
    {
      jobId, // Ensure idempotency per run/node
      attempts: 3,
      backoff: {
        type: 'exponential',
        delay: 2000,
      },
      removeOnComplete: 1000,
      removeOnFail: 1000,
    }
  );
  
  logger.info(`Added ${nodeType} task to queue for run ${runId}, node ${nodeId}`);
}

/** Compatibility name for existing consumers and tests. */
export async function addLlmTask(runId: string, workflowId: string, nodeId: string, payload: any): Promise<void> {
  return addNodeTask(runId, workflowId, nodeId, NodeType.LLM_TASK, payload);
}
