import { Job } from 'bullmq';
import { logger } from '../utils/logger';
import { executeLlmCall } from '../services/llm.service';
import { LLMTaskConfig, LLMProvider, NodeJobData } from '@ai-orchestration/shared';

// Using NodeJobData from shared, but we expect workflowId and context in payload
interface LlmJobData extends NodeJobData {
  workflowId: string;
  context: Record<string, any>;
}

const API_URL = process.env.API_URL || 'http://localhost:3000/api';

/**
 * Replace template variables like {{upstreamNode.field}} or {{input.userPrompt}}
 * with values from the context.
 */
function hydratePrompt(template: string, context: Record<string, any>): string {
  return template.replace(/\{\{([^}]+)\}\}/g, (match, path) => {
    const keys = path.trim().split('.');
    let current: any = context;
    for (const key of keys) {
      if (current === undefined || current === null) break;
      current = current[key];
    }
    return current !== undefined
      ? `<<UNTRUSTED_UPSTREAM_DATA path="${path.trim()}">>\n${String(current)}\n<<END_UNTRUSTED_UPSTREAM_DATA>>`
      : match;
  });
}

/**
 * Notify the API that a node has completed successfully.
 */
async function reportNodeComplete(dagRunId: string, workflowId: string, nodeId: string, output: any, attemptsMade: number): Promise<void> {
  try {
    const response = await fetch(`${API_URL}/runs/${dagRunId}/nodes/${nodeId}/complete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-api-secret': process.env.INTERNAL_API_SECRET || '',
      },
      body: JSON.stringify({ workflowId, output, attemptsMade })
    });
    
    if (!response.ok) {
      throw new Error(`API responded with ${response.status}: ${await response.text()}`);
    }
  } catch (error: any) {
    logger.error(`Failed to report node completion for run ${dagRunId} node ${nodeId}: ${error.message}`);
    throw error;
  }
}

/**
 * Notify the API that a node failed.
 */
async function reportNodeFailed(dagRunId: string, nodeId: string, errorMsg: string, attemptsMade: number): Promise<void> {
  try {
    await fetch(`${API_URL}/runs/${dagRunId}/nodes/${nodeId}/fail`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-api-secret': process.env.INTERNAL_API_SECRET || '',
      },
      body: JSON.stringify({ error: errorMsg, attemptsMade })
    });
  } catch (error: any) {
    logger.error(`Failed to report node failure for run ${dagRunId} node ${nodeId}: ${error.message}`);
  }
}

/**
 * BullMQ processor function for LLM tasks.
 */
export async function processLlmTask(job: Job<LlmJobData>) {
  const { dagRunId, workflowId, nodeId, config, context } = job.data;
  
  logger.info(`Processing LLM Job ${job.id} (Run: ${dagRunId}, Node: ${nodeId})`);
  
  try {
    // 1. Hydrate prompt
    // config here is the specific LLMTaskConfig type
    const llmConfig = config as LLMTaskConfig;
    const prompt = hydratePrompt(llmConfig.promptTemplate, context);
    
    // 2. Execute LLM Call
    const result = await executeLlmCall({
      provider: llmConfig.provider as LLMProvider,
      model: llmConfig.model,
      prompt,
      temperature: llmConfig.temperature,
      maxTokens: llmConfig.maxTokens,
    });
    
    logger.info(`LLM call succeeded for job ${job.id}`);
    
    // 3. Update job progress
    await job.updateProgress(100);
    
    // 4. Report back to API
    await reportNodeComplete(dagRunId, workflowId, nodeId, { text: result.text, usage: result.usage }, job.attemptsMade);
    
    return result;
    
  } catch (error: any) {
    logger.error(`LLM Job ${job.id} failed: ${error.message}`);
    // We only report failure to the API on the LAST attempt, otherwise we just let BullMQ retry it
    if (job.attemptsMade >= (job.opts.attempts || 1) - 1) {
      await reportNodeFailed(dagRunId, nodeId, error.message, job.attemptsMade);
    }
    throw error; // Throwing tells BullMQ the job failed
  }
}
