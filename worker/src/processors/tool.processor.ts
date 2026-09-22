import { Job } from 'bullmq';
import { HttpToolConfig, NodeJobData } from '@ai-orchestration/shared';
import { logger } from '../utils/logger';

interface ToolJobData extends NodeJobData { workflowId: string; context: Record<string, unknown>; }
const API_URL = process.env.API_URL || 'http://localhost:3000/api';

function resolve(value: unknown, context: Record<string, unknown>): unknown {
  if (typeof value === 'string') {
    return value.replace(/\{\{([^}]+)\}\}/g, (whole, path: string) => {
      const result = path.trim().split('.').reduce((current: any, part: string) => current?.[part], context as any);
      return result === undefined ? whole : typeof result === 'string' ? result : JSON.stringify(result);
    });
  }
  if (Array.isArray(value)) return value.map(item => resolve(item, context));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, resolve(item, context)]));
  return value;
}

async function report(runId: string, workflowId: string, nodeId: string, output?: unknown, error?: string, attemptsMade = 0): Promise<void> {
  const complete = error === undefined;
  const response = await fetch(`${API_URL}/runs/${runId}/nodes/${nodeId}/${complete ? 'complete' : 'fail'}`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-internal-api-secret': process.env.INTERNAL_API_SECRET || '' },
    body: JSON.stringify(complete ? { workflowId, output, attemptsMade } : { error, attemptsMade }),
  });
  if (!response.ok) throw new Error(`API callback failed with ${response.status}`);
}

export async function processHttpTool(job: Job<ToolJobData>): Promise<Record<string, unknown>> {
  const { dagRunId, workflowId, nodeId, config, context } = job.data;
  const toolConfig = config as HttpToolConfig;
  try {
    let input: unknown = {};
    if (toolConfig.inputTemplate?.trim()) {
      try { input = resolve(JSON.parse(toolConfig.inputTemplate), context); }
      catch { throw new Error('HTTP tool input must be valid JSON with optional {{input.*}} references.'); }
    }
    const response = await fetch(`${API_URL}/runs/${dagRunId}/nodes/${nodeId}/tools/${toolConfig.toolId}/execute`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-internal-api-secret': process.env.INTERNAL_API_SECRET || '' }, body: JSON.stringify(input),
    });
    const payload: any = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload?.error?.message || `Tool API returned ${response.status}`);
    await report(dagRunId, workflowId, nodeId, payload, undefined, job.attemptsMade);
    return payload as Record<string, unknown>;
  } catch (error: any) {
    logger.error(`HTTP tool job ${job.id} failed: ${error.message}`);
    if (job.attemptsMade >= (job.opts.attempts || 1) - 1) await report(dagRunId, workflowId, nodeId, undefined, error.message, job.attemptsMade);
    throw error;
  }
}
