import { query, queryOne, queryMany } from '../models/db';
import { createApiError } from '../middleware/error.middleware';
import type { Workflow, WorkflowDefinition, CreateWorkflowRequest, UpdateWorkflowRequest } from '@ai-orchestration/shared';
import { logger } from '../utils/logger';

// ==========================================
// DAG Validation
// ==========================================

export function validateDag(definition: WorkflowDefinition): void {
  const { nodes, edges } = definition;

  // 1. Check for duplicate node IDs
  const nodeIds = new Set<string>();
  for (const node of nodes) {
    if (nodeIds.has(node.id)) {
      throw createApiError(`Duplicate node ID found: ${node.id}`, 400);
    }
    nodeIds.add(node.id);
  }

  // 2. Check edge references
  for (const edge of edges) {
    if (!nodeIds.has(edge.source)) {
      throw createApiError(`Edge source node not found: ${edge.source}`, 400);
    }
    if (!nodeIds.has(edge.target)) {
      throw createApiError(`Edge target node not found: ${edge.target}`, 400);
    }
    if (edge.source === edge.target) {
      throw createApiError(`Self-loop detected on node: ${edge.source}`, 400);
    }
  }

  // 3. Cycle Detection (Topological Sort / DFS)
  const adjacencyList = new Map<string, string[]>();
  for (const node of nodes) {
    adjacencyList.set(node.id, []);
  }
  for (const edge of edges) {
    adjacencyList.get(edge.source)!.push(edge.target);
  }

  const visited = new Set<string>();
  const recStack = new Set<string>();

  function hasCycle(nodeId: string): boolean {
    if (recStack.has(nodeId)) return true;
    if (visited.has(nodeId)) return false;

    visited.add(nodeId);
    recStack.add(nodeId);

    const neighbors = adjacencyList.get(nodeId) || [];
    for (const neighbor of neighbors) {
      if (hasCycle(neighbor)) return true;
    }

    recStack.delete(nodeId);
    return false;
  }

  for (const node of nodes) {
    if (!visited.has(node.id)) {
      if (hasCycle(node.id)) {
        throw createApiError('Cyclic dependency detected in DAG', 400);
      }
    }
  }
}

// ==========================================
// Workflow CRUD
// ==========================================

export async function createWorkflow(
  userId: string,
  data: CreateWorkflowRequest,
): Promise<Workflow> {
  validateDag(data.definition);

  const workflow = await queryOne<Workflow>(
    `INSERT INTO workflows (name, description, definition, user_id)
     VALUES ($1, $2, $3, $4)
     RETURNING *`,
    [data.name, data.description || null, data.definition, userId],
  );

  if (!workflow) {
    throw createApiError('Failed to create workflow', 500);
  }

  logger.info(`Workflow created: ${workflow.id} by user: ${userId}`);
  return workflow;
}

export async function listWorkflows(userId: string): Promise<Workflow[]> {
  const workflows = await queryMany<Workflow>(
    `SELECT id, name, description, created_at, updated_at 
     FROM workflows 
     WHERE user_id = $1 AND deleted_at IS NULL
     ORDER BY created_at DESC`,
    [userId],
  );

  return workflows;
}

export async function getWorkflow(userId: string, workflowId: string): Promise<Workflow> {
  const workflow = await queryOne<Workflow>(
    `SELECT * FROM workflows 
     WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
    [workflowId, userId],
  );

  if (!workflow) {
    throw createApiError('Workflow not found', 404);
  }

  return workflow;
}

export async function updateWorkflow(
  userId: string,
  workflowId: string,
  data: UpdateWorkflowRequest,
): Promise<Workflow> {
  // Check if exists
  await getWorkflow(userId, workflowId);

  if (data.definition) {
    validateDag(data.definition);
  }

  const updates: string[] = [];
  const values: any[] = [];
  let paramIdx = 1;

  if (data.name !== undefined) {
    updates.push(`name = $${paramIdx++}`);
    values.push(data.name);
  }
  if (data.description !== undefined) {
    updates.push(`description = $${paramIdx++}`);
    values.push(data.description);
  }
  if (data.definition !== undefined) {
    updates.push(`definition = $${paramIdx++}`);
    values.push(data.definition);
  }

  if (updates.length === 0) {
    throw createApiError('No data provided to update', 400);
  }

  updates.push(`updated_at = NOW()`);
  values.push(workflowId, userId);

  const workflow = await queryOne<Workflow>(
    `UPDATE workflows 
     SET ${updates.join(', ')}
     WHERE id = $${paramIdx} AND user_id = $${paramIdx + 1} AND deleted_at IS NULL
     RETURNING *`,
    values,
  );

  if (!workflow) {
    throw createApiError('Failed to update workflow', 500);
  }

  logger.info(`Workflow updated: ${workflow.id}`);
  return workflow;
}

export async function deleteWorkflow(userId: string, workflowId: string): Promise<void> {
  const result = await query(
    `UPDATE workflows 
     SET deleted_at = NOW() 
     WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
    [workflowId, userId],
  );

  if (result.rowCount === 0) {
    throw createApiError('Workflow not found', 404);
  }

  logger.info(`Workflow deleted (soft): ${workflowId}`);
}
