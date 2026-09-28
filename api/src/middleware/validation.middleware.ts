import { Request, Response, NextFunction } from 'express';
import { z, ZodSchema } from 'zod';
import { createApiError } from './error.middleware';

/**
 * Creates Express middleware that validates req.body against a Zod schema.
 * On success: replaces req.body with parsed (typed) data, calls next().
 * On failure: passes 400 ApiError with Zod issue details.
 */
export function validateBody(schema: ZodSchema) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.body);

    if (!result.success) {
      const issues = result.error.issues.map((i) => ({
        path: i.path.join('.'),
        message: i.message,
      }));

      return next(
        createApiError('Validation failed', 400, { issues }),
      );
    }

    req.body = result.data;
    next();
  };
}

// ==========================================
// Auth Schemas
// ==========================================

export const loginSchema = z.object({
  email: z.string().email('Invalid email format'),
  password: z.string().min(1, 'Password is required'),
});

export const registerSchema = z.object({
  email: z.string().email('Invalid email format'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password must be at most 128 characters'),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(1, 'Refresh token is required'),
});

// ==========================================
// Workflow Schemas
// ==========================================

const positionSchema = z.object({
  x: z.number(),
  y: z.number(),
}).strict();

const baseNodeSchema = z.object({
  id: z.string().min(1).max(128),
  label: z.string().min(1).max(255),
  position: positionSchema,
}).strict();

const llmConfigSchema = z.object({
  provider: z.enum(['groq', 'gemini']),
  model: z.string().min(1).max(255),
  promptTemplate: z.string().min(1).max(100_000),
  temperature: z.number().min(0).max(2).optional(),
  maxTokens: z.number().int().positive().max(32_768).optional(),
}).strict();

const agentConfigSchema = llmConfigSchema.extend({
  systemPrompt: z.string().min(1).max(100_000),
  toolIds: z.array(z.string().uuid()).max(20).optional(),
  maxSteps: z.number().int().min(1).max(10).optional(),
  responseFormat: z.enum(['text', 'json']).optional(),
}).strict();

const httpToolConfigSchema = z.object({
  toolId: z.string().uuid(),
  inputTemplate: z.string().max(100_000).optional(),
}).strict();

const approvalConfigSchema = z.object({
  message: z.string().min(1).max(10_000),
  instructions: z.string().max(10_000).optional(),
  timeoutMinutes: z.number().int().positive().max(10_080).optional(),
}).strict();

const conditionalConfigSchema = z.object({ description: z.string().max(10_000).optional() }).strict();

const nodeSchema = z.discriminatedUnion('type', [
  baseNodeSchema.extend({ type: z.literal('llm_task'), config: llmConfigSchema }),
  baseNodeSchema.extend({ type: z.literal('agent_task'), config: agentConfigSchema }),
  baseNodeSchema.extend({ type: z.literal('http_tool'), config: httpToolConfigSchema }),
  baseNodeSchema.extend({ type: z.literal('approval'), config: approvalConfigSchema }),
  baseNodeSchema.extend({ type: z.literal('conditional'), config: conditionalConfigSchema }),
]);

const conditionExpressionSchema = z.object({
  field: z.string().min(1).max(512).refine(path => !path.split('.').some(part => ['__proto__', 'prototype', 'constructor'].includes(part)), 'Unsafe path segment'),
  operator: z.enum(['eq', 'neq', 'gt', 'lt', 'gte', 'lte', 'contains', 'exists']),
  value: z.union([z.string(), z.number(), z.boolean()]).optional(),
}).strict();

const edgeSchema = z.object({
  id: z.string().min(1).max(128),
  source: z.string().min(1).max(128),
  target: z.string().min(1).max(128),
  condition: conditionExpressionSchema.optional(),
}).strict();

const workflowDefinitionSchema = z.object({
  nodes: z.array(nodeSchema).min(1).max(500),
  edges: z.array(edgeSchema).max(2_000),
}).strict();

export const createWorkflowSchema = z.object({
  name: z.string().min(1, 'Name is required').max(255),
  description: z.string().max(1000).optional(),
  definition: workflowDefinitionSchema,
});

export const updateWorkflowSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  description: z.string().max(1000).optional(),
  definition: workflowDefinitionSchema.optional(),
});

export const startRunSchema = z.record(z.unknown()).default({});
export const credentialSchema = z.object({ name: z.string().min(1).max(128), value: z.string().min(1).max(20_000) }).strict();
export const apiToolSchema = z.object({
  name: z.string().min(1).max(128),
  description: z.string().min(1).max(2_000),
  url: z.string().url().max(2_000),
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
  inputSchema: z.record(z.unknown()).default({}),
  credentialId: z.string().uuid().nullable().optional(),
}).strict();
export const workerCompleteSchema = z.object({ workflowId: z.string().uuid(), output: z.unknown(), attemptsMade: z.number().int().min(0).max(100).optional() }).strict();
export const workerFailSchema = z.object({ error: z.string().min(1).max(10_000), attemptsMade: z.number().int().min(0).max(100).optional() }).strict();
