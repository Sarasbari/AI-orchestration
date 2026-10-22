import { Groq } from 'groq-sdk';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { LLMProvider } from '@ai-orchestration/shared';
import { logger } from '../utils/logger';

// ==========================================
// Config
// ==========================================

const GROQ_API_KEY = process.env.GROQ_API_KEY || '';
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';

const groq = new Groq({ apiKey: GROQ_API_KEY });
const genAI = new GoogleGenerativeAI(GEMINI_API_KEY);

let groqModelCache: { models: Set<string>; expiresAt: number } | null = null;
let geminiModelCache: { models: Set<string>; expiresAt: number } | null = null;

async function getGroqModels(): Promise<Set<string>> {
  if (groqModelCache && groqModelCache.expiresAt > Date.now()) return groqModelCache.models;
  const response = await groq.models.list();
  const models = new Set((response.data || []).map(model => model.id));
  groqModelCache = { models, expiresAt: Date.now() + 5 * 60 * 1000 };
  return models;
}

async function getGeminiModels(): Promise<Set<string>> {
  if (geminiModelCache && geminiModelCache.expiresAt > Date.now()) return geminiModelCache.models;
  const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000', {
    headers: { 'x-goog-api-key': GEMINI_API_KEY },
  });
  if (!response.ok) throw new Error('Unable to load Gemini models. Check GEMINI_API_KEY and try again.');

  const models = new Set<string>();
  let body = await response.json() as { models?: Array<{ name?: string; supportedGenerationMethods?: string[] }>; nextPageToken?: string };
  for (const model of body.models || []) {
    if (model.name && model.supportedGenerationMethods?.includes('generateContent')) models.add(model.name.replace(/^models\//, ''));
  }
  while (body.nextPageToken) {
    const page = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&pageToken=${encodeURIComponent(body.nextPageToken)}`, {
      headers: { 'x-goog-api-key': GEMINI_API_KEY },
    });
    if (!page.ok) throw new Error('Unable to load Gemini models. Check GEMINI_API_KEY and try again.');
    body = await page.json() as typeof body;
    for (const model of body.models || []) {
      if (model.name && model.supportedGenerationMethods?.includes('generateContent')) models.add(model.name.replace(/^models\//, ''));
    }
  }
  geminiModelCache = { models, expiresAt: Date.now() + 5 * 60 * 1000 };
  return models;
}

// ==========================================
// Interface
// ==========================================

export interface LLMRequest {
  provider: LLMProvider;
  model: string;
  prompt: string;
  temperature?: number;
  maxTokens?: number;
}

export interface LLMResponse {
  text: string;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
}

export interface AgentToolDefinition { id: string; name: string; description: string; input_schema: Record<string, unknown>; }
export interface AgentRequest extends Omit<LLMRequest, 'prompt'> {
  systemPrompt: string;
  prompt: string;
  maxSteps: number;
  responseFormat?: 'text' | 'json';
  tools: AgentToolDefinition[];
  invokeTool: (toolId: string, input: unknown) => Promise<unknown>;
}

export interface AgentResponse extends LLMResponse { toolCalls: Array<{ toolId: string; name: string }>; }

// ==========================================
// Provider Implementations
// ==========================================

async function callGroq(request: LLMRequest): Promise<LLMResponse> {
  if (!GROQ_API_KEY) {
    throw new Error('Groq is not configured. Add GROQ_API_KEY to .env and restart the worker.');
  }
  const availableModels = await getGroqModels();
  if (!availableModels.has(request.model)) {
    const suggestions = [...availableModels].filter(model => /compound|gpt-oss|qwen/i.test(model));
    throw new Error(`Groq model "${request.model}" is not enabled for this API key. Choose one of: ${suggestions.join(', ') || 'an enabled Groq chat model from your account'}.`);
  }

  const completion = await groq.chat.completions.create({
    messages: [
      {
        role: 'user',
        content: request.prompt,
      },
    ],
    model: request.model,
    temperature: request.temperature ?? 0.7,
    max_tokens: request.maxTokens,
  });

  return {
    text: completion.choices[0]?.message?.content || '',
    usage: completion.usage ? {
      promptTokens: completion.usage.prompt_tokens,
      completionTokens: completion.usage.completion_tokens,
      totalTokens: completion.usage.total_tokens,
    } : undefined,
  };
}

async function callGemini(request: LLMRequest): Promise<LLMResponse> {
  if (!GEMINI_API_KEY) {
    throw new Error('Gemini is not configured. Add GEMINI_API_KEY to .env and restart the worker.');
  }
  const availableModels = await getGeminiModels();
  if (!availableModels.has(request.model)) {
    throw new Error(`Gemini model "${request.model}" is not available for this API key. Choose one of: ${[...availableModels].join(', ') || 'an enabled Gemini model with generateContent support'}.`);
  }
  const model = genAI.getGenerativeModel({
    model: request.model,
    generationConfig: {
      temperature: request.temperature ?? 0.7,
      maxOutputTokens: request.maxTokens,
    },
  });

  const result = await model.generateContent(request.prompt);
  const response = result.response;
  
  return {
    text: response.text(),
    // Gemini usage metadata can be extracted if needed via response.usageMetadata
    usage: response.usageMetadata ? {
      promptTokens: response.usageMetadata.promptTokenCount,
      completionTokens: response.usageMetadata.candidatesTokenCount,
      totalTokens: response.usageMetadata.totalTokenCount,
    } : undefined,
  };
}

// ==========================================
// Factory
// ==========================================

export async function executeLlmCall(request: LLMRequest): Promise<LLMResponse> {
  logger.info(`Executing LLM call: ${request.provider} / ${request.model}`);
  
  try {
    switch (request.provider) {
      case LLMProvider.GROQ:
        return await callGroq(request);
      case LLMProvider.GEMINI:
        return await callGemini(request);
      default:
        throw new Error(`Unsupported LLM provider: ${request.provider}`);
    }
  } catch (error: any) {
    logger.error(`LLM Call Failed (${request.provider}/${request.model}): ${error.message}`);
    throw error;
  }
}

/**
 * Bounded Groq function-calling loop. The workflow author controls the tool
 * IDs, the API re-checks those IDs per invocation, and maxSteps prevents an
 * agent from looping indefinitely. Gemini agents remain useful for text/JSON
 * roles but must not be configured with tools until Gemini tool calling is
 * added with equivalent server-side validation.
 */
export async function executeAgentCall(request: AgentRequest): Promise<AgentResponse> {
  if (request.provider !== LLMProvider.GROQ && request.tools.length) {
    throw new Error('Tool-using agent tasks currently require the Groq provider. Use Gemini only for agents without tools.');
  }
  if (request.provider === LLMProvider.GEMINI) {
    const result = await executeLlmCall({ ...request, prompt: `${request.systemPrompt}\n\n${request.prompt}` });
    return { ...result, toolCalls: [] };
  }
  if (!GROQ_API_KEY) throw new Error('Groq is not configured. Add GROQ_API_KEY to .env and restart the worker.');
  const models = await getGroqModels();
  if (!models.has(request.model)) throw new Error(`Groq model "${request.model}" is not enabled for this API key.`);
  const tools = request.tools.map(tool => ({
    type: 'function' as const,
    function: { name: `tool_${tool.id.replace(/-/g, '_')}`, description: tool.description, parameters: tool.input_schema || { type: 'object', properties: {} } },
  }));
  const byFunction = new Map(tools.map((tool, index) => [tool.function.name, request.tools[index]]));
  const messages: any[] = [{ role: 'system', content: request.systemPrompt }, { role: 'user', content: request.prompt }];
  const toolCalls: Array<{ toolId: string; name: string }> = [];
  let usage: LLMResponse['usage'];
  for (let step = 0; step < request.maxSteps; step += 1) {
    const completion: any = await groq.chat.completions.create({
      model: request.model, messages, tools: tools.length ? tools : undefined,
      temperature: request.temperature ?? 0.3, max_tokens: request.maxTokens,
      ...(request.responseFormat === 'json' ? { response_format: { type: 'json_object' } } : {}),
    } as any);
    usage = completion.usage ? { promptTokens: completion.usage.prompt_tokens, completionTokens: completion.usage.completion_tokens, totalTokens: completion.usage.total_tokens } : usage;
    const message = completion.choices[0]?.message;
    if (!message) throw new Error('Provider returned no agent response');
    messages.push(message);
    const calls = message.tool_calls || [];
    if (!calls.length) return { text: message.content || '', usage, toolCalls };
    for (const call of calls) {
      const configured = byFunction.get(call.function.name);
      if (!configured) throw new Error('Provider requested an unrecognized tool');
      let argumentsObject: unknown;
      try { argumentsObject = JSON.parse(call.function.arguments || '{}'); } catch { throw new Error(`Provider returned invalid arguments for ${configured.name}`); }
      const output = await request.invokeTool(configured.id, argumentsObject);
      toolCalls.push({ toolId: configured.id, name: configured.name });
      messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(output) });
    }
  }
  throw new Error(`Agent exceeded its maximum of ${request.maxSteps} tool-calling steps`);
}
