import { Job } from 'bullmq';
import { AgentTaskConfig, NodeJobData } from '@ai-orchestration/shared';
import { executeAgentCall } from '../services/llm.service';
import { logger } from '../utils/logger';

interface AgentJobData extends NodeJobData { workflowId: string; context: Record<string, unknown>; }
const API_URL = process.env.API_URL || 'http://localhost:3000/api';

function hydrate(template: string, context: Record<string, unknown>): string {
  return template.replace(/\{\{([^}]+)\}\}/g, (whole, path) => {
    const value = path.trim().split('.').reduce((current: any, key: string) => current?.[key], context as any);
    return value === undefined ? whole : `<<UNTRUSTED_WORKFLOW_INPUT>>\n${typeof value === 'string' ? value : JSON.stringify(value)}\n<<END_UNTRUSTED_WORKFLOW_INPUT>>`;
  });
}

async function internal(path: string, init: RequestInit = {}): Promise<any> {
  const response = await fetch(`${API_URL}${path}`, { ...init, headers: { 'content-type': 'application/json', 'x-internal-api-secret': process.env.INTERNAL_API_SECRET || '', ...init.headers } });
  const data: any = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error?.message || `Internal API returned ${response.status}`);
  return data;
}

export async function processAgentTask(job: Job<AgentJobData>): Promise<Record<string, unknown>> {
  const { dagRunId, workflowId, nodeId, config, context } = job.data;
  const agent = config as AgentTaskConfig;
  try {
    const tools = await internal(`/runs/${dagRunId}/nodes/${nodeId}/tools`);
    const result = await executeAgentCall({
      provider: agent.provider, model: agent.model, systemPrompt: agent.systemPrompt, prompt: hydrate(agent.promptTemplate, context),
      temperature: agent.temperature, maxTokens: agent.maxTokens, maxSteps: agent.maxSteps || 4, responseFormat: agent.responseFormat,
      tools,
      invokeTool: async (toolId, input) => internal(`/runs/${dagRunId}/nodes/${nodeId}/tools/${toolId}/execute`, { method: 'POST', body: JSON.stringify(input) }),
    });
    const output = { text: result.text, usage: result.usage, toolCalls: result.toolCalls };
    await internal(`/runs/${dagRunId}/nodes/${nodeId}/complete`, { method: 'POST', body: JSON.stringify({ workflowId, output, attemptsMade: job.attemptsMade }) });
    return output;
  } catch (error: any) {
    logger.error(`Agent job ${job.id} failed: ${error.message}`);
    if (job.attemptsMade >= (job.opts.attempts || 1) - 1) await internal(`/runs/${dagRunId}/nodes/${nodeId}/fail`, { method: 'POST', body: JSON.stringify({ error: error.message, attemptsMade: job.attemptsMade }) });
    throw error;
  }
}
