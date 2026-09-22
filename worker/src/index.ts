import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
import http from 'http';

import { Worker, Job } from 'bullmq';
import IORedis from 'ioredis';
import { QUEUE_NAME, NodeType } from '@ai-orchestration/shared';
import { NodeJobData } from '@ai-orchestration/shared';
import { processLlmTask } from './processors/llm.processor';
import { processApproval } from './processors/approval.processor';
import { processConditional } from './processors/conditional.processor';
import { processAgentTask } from './processors/agent.processor';
import { processHttpTool } from './processors/tool.processor';
import { setupGracefulShutdown } from './lifecycle/graceful-shutdown';
import { logger } from './utils/logger';

if (process.env.NODE_ENV === 'production') {
  const required = ['REDIS_URL', 'API_URL', 'INTERNAL_API_SECRET'];
  const missing = required.filter(name => !process.env[name]);
  if (missing.length) throw new Error(`Missing required production environment variables: ${missing.join(', ')}`);
}

// ==========================================
// Redis Connection
// ==========================================
const redis = new IORedis(process.env.REDIS_URL || 'redis://localhost:6379', {
  maxRetriesPerRequest: null, // Required for BullMQ
});

// ==========================================
// Job Processor Router
// ==========================================
async function processJob(job: Job<NodeJobData>): Promise<Record<string, unknown>> {
  const { nodeType, dagRunId, nodeId } = job.data;
  logger.info(`Processing job: ${nodeType} — run:${dagRunId} node:${nodeId}`);

  switch (nodeType) {
    case NodeType.LLM_TASK:
      return (await processLlmTask(job as any)) as unknown as Record<string, unknown>;
    case NodeType.AGENT_TASK:
      return processAgentTask(job as any);
    case NodeType.HTTP_TOOL:
      return processHttpTool(job as any);
    case NodeType.APPROVAL:

      return processApproval(job);
    case NodeType.CONDITIONAL:
      return processConditional(job);
    default:
      throw new Error(`Unknown node type: ${nodeType}`);
  }
}

// ==========================================
// Worker Instance
// ==========================================
const worker = new Worker<NodeJobData>(
  QUEUE_NAME,
  processJob,
  {
    connection: redis,
    concurrency: 5,
    limiter: {
      max: 10,
      duration: 1000,
    },
    lockDuration: 120_000,
    stalledInterval: 60_000,
    maxStalledCount: 1,
  },
);

const healthPort = Number(process.env.WORKER_HEALTH_PORT || 3001);
const healthServer = http.createServer((_req, res) => {
  res.statusCode = worker.isRunning() ? 200 : 503;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ status: worker.isRunning() ? 'ok' : 'starting' }));
});
healthServer.listen(healthPort, () => logger.info(`Worker health endpoint listening on ${healthPort}`));

worker.on('completed', (job) => {
  logger.info(`Job completed: ${job.id} — node:${job.data.nodeId}`);
});

worker.on('failed', (job, err) => {
  logger.error(`Job failed: ${job?.id} — ${err.message}`);
});

worker.on('error', (err) => {
  logger.error('Worker error', err);
});

// ==========================================
// Graceful Shutdown
// ==========================================
setupGracefulShutdown(worker, redis, healthServer);

logger.info(`Worker started — listening on queue: ${QUEUE_NAME}`);
