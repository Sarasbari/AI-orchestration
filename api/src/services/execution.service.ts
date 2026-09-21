import type { PoolClient } from 'pg';
import { query, queryOne, queryMany, withTransaction } from '../models/db';
import { createApiError } from '../middleware/error.middleware';
import { getWorkflow } from './workflow.service';
import { addLlmTask } from './queue.service';
import { DagRun, NodeRun, NodeStatus, NodeType, RunDetailResponse, RunStatus, Workflow, WorkflowDefinition } from '@ai-orchestration/shared';
import { emitNodeOutputReady, emitNodeStatusChanged, emitRunStatusChanged } from '../socket/socket.service';
import { logger } from '../utils/logger';

type ExecutionContext = Record<string, unknown>;

// Keep the enum cast on every use of $3. PostgreSQL otherwise attempts to
// infer it as both node_status (the assignment) and text (the CASE check).
// That made every new run fail before its first job was queued.
export const NODE_STATUS_UPDATE_SQL = `UPDATE node_runs SET status=$3::node_status, error=COALESCE($4,error), output=COALESCE($5,output),
       started_at=CASE WHEN $3::node_status='running' THEN COALESCE(started_at, NOW()) ELSE started_at END,
       finished_at=CASE WHEN $3::node_status IN ('success'::node_status,'failed'::node_status,'skipped'::node_status) THEN NOW() ELSE finished_at END
     WHERE dag_run_id=$1 AND node_id=$2 AND status NOT IN ('success'::node_status,'failed'::node_status,'skipped'::node_status) RETURNING *`;

function matches(condition: any, context: ExecutionContext): boolean {
  const path = String(condition.field);
  let value = path.split('.').reduce<any>((current, key) => current?.[key], context);
  if (value === undefined && !path.includes('.')) {
    const candidate = Object.values(context).find(item => item && typeof item === 'object' && path in (item as Record<string, unknown>)) as Record<string, unknown> | undefined;
    value = candidate?.[path];
  }
  switch (condition.operator) {
    case 'eq': return value === condition.value; case 'neq': return value !== condition.value;
    case 'gt': return value > condition.value; case 'lt': return value < condition.value;
    case 'gte': return value >= condition.value; case 'lte': return value <= condition.value;
    case 'contains': return (typeof value === 'string' || Array.isArray(value)) && value.includes(condition.value);
    case 'exists': return value !== undefined && value !== null; default: return false;
  }
}

async function updateNode(client: PoolClient, runId: string, nodeId: string, status: NodeStatus, error?: string, output?: unknown) {
  const result = await client.query<NodeRun>(
    NODE_STATUS_UPDATE_SQL,
    [runId, nodeId, status, error ?? null, output ?? null]);
  if (result.rowCount) emitNodeStatusChanged(runId, { nodeId, status, error: error ?? null });
  return result.rows[0] ?? null;
}

async function finishIfDone(runId: string) {
  const result = await queryOne<{ status: RunStatus; remaining: string }>(
    `SELECT r.status, COUNT(n.id) FILTER (WHERE n.status NOT IN ('success','failed','skipped'))::text AS remaining
       FROM dag_runs r JOIN node_runs n ON n.dag_run_id=r.id WHERE r.id=$1 GROUP BY r.id`, [runId]);
  if (result?.status === RunStatus.RUNNING && Number(result.remaining) === 0) {
    await query(`UPDATE dag_runs SET status='success', finished_at=NOW(), updated_at=NOW() WHERE id=$1`, [runId]);
    emitRunStatusChanged(runId, { status: RunStatus.SUCCESS, finishedAt: new Date().toISOString() });
  }
}

async function dispatchReady(runId: string): Promise<void> {
  const ready = await withTransaction(async client => {
    const loaded = await client.query<{ definition: WorkflowDefinition; context: ExecutionContext; workflow_id: string }>(
      `SELECT w.definition,r.context,r.workflow_id FROM dag_runs r JOIN workflows w ON w.id=r.workflow_id WHERE r.id=$1 FOR UPDATE`, [runId]);
    const run = loaded.rows[0]; if (!run) return { jobs: [] as any[], skipped: false };
    const states = await client.query<NodeRun>('SELECT * FROM node_runs WHERE dag_run_id=$1 FOR UPDATE', [runId]);
    const byId = new Map(states.rows.map(item => [item.node_id, item])); const result: any[] = []; let skipped = false;
    for (const node of run.definition.nodes) {
      if (byId.get(node.id)?.status !== NodeStatus.PENDING) continue;
      const incoming = run.definition.edges.filter(edge => edge.target === node.id);
      const applicable = incoming.filter(edge => !edge.condition || matches(edge.condition, run.context));
      if (incoming.length && !applicable.length) { await updateNode(client, runId, node.id, NodeStatus.SKIPPED, undefined, { skipped: true }); skipped = true; continue; }
      if (applicable.every(edge => [NodeStatus.SUCCESS, NodeStatus.SKIPPED].includes(byId.get(edge.source)?.status as NodeStatus))) {
        if (await updateNode(client, runId, node.id, NodeStatus.RUNNING)) {
          if (node.type === NodeType.LLM_TASK) {
            await client.query(
              `INSERT INTO execution_jobs (dag_run_id,node_id,workflow_id,payload) VALUES ($1,$2,$3,$4)
               ON CONFLICT (dag_run_id,node_id) DO NOTHING`,
              [runId, node.id, run.workflow_id, { config: node.config, context: run.context }],
            );
          }
          result.push({ ...node, workflowId: run.workflow_id, context: run.context });
        }
      }
    }
    return { jobs: result, skipped };
  });
  for (const node of ready.jobs) {
    try {
      if (node.type === NodeType.LLM_TASK) await flushExecutionJobs(runId);
      else if (node.type === NodeType.APPROVAL) await withTransaction(client => updateNode(client, runId, node.id, NodeStatus.AWAITING_APPROVAL));
      else await onNodeComplete(runId, node.workflowId, node.id, { evaluated: true });
    } catch (error: any) {
      const message = error.message || 'Node dispatch failed';
      logger.error(`Failed to dispatch run ${runId} node ${node.id}: ${message}`, { stack: error.stack });
      await onNodeFailed(runId, node.id, message);
    }
  }
  if (ready.skipped) await dispatchReady(runId);
  await finishIfDone(runId);
}

export async function flushExecutionJobs(runId?: string): Promise<void> {
  const pending = await queryMany<{ dag_run_id: string; node_id: string; workflow_id: string; payload: { config: unknown; context: ExecutionContext } }>(
    `SELECT j.dag_run_id,j.node_id,j.workflow_id,j.payload FROM execution_jobs j
     JOIN node_runs n ON n.dag_run_id=j.dag_run_id AND n.node_id=j.node_id
     WHERE j.delivered_at IS NULL AND n.status='running' ${runId ? 'AND j.dag_run_id=$1' : ''}
     ORDER BY j.created_at`, runId ? [runId] : [],
  );
  for (const job of pending) {
    await addLlmTask(job.dag_run_id, job.workflow_id, job.node_id, job.payload);
    await query('UPDATE execution_jobs SET delivered_at=NOW() WHERE dag_run_id=$1 AND node_id=$2 AND delivered_at IS NULL', [job.dag_run_id, job.node_id]);
  }
}

export async function startRun(userId: string, workflowId: string, input: unknown): Promise<DagRun> {
  const workflow = await getWorkflow(userId, workflowId);
  if (!workflow.definition.nodes.length) throw createApiError('Workflow must contain at least one node', 400);
  const run = await withTransaction(async client => {
    const created = await client.query<DagRun>(`INSERT INTO dag_runs (workflow_id,status,context,started_at) VALUES ($1,'running',$2,NOW()) RETURNING *`, [workflowId, { input }]);
    for (const node of workflow.definition.nodes) await client.query(`INSERT INTO node_runs (dag_run_id,node_id,node_type,config) VALUES ($1,$2,$3,$4)`, [created.rows[0].id,node.id,node.type,node.config]);
    return created.rows[0];
  });
  emitRunStatusChanged(run.id, { status: RunStatus.RUNNING }); await dispatchReady(run.id); return run;
}

export async function onNodeComplete(runId: string, workflowId: string, nodeId: string, output: unknown, attemptsMade = 0): Promise<void> {
  await withTransaction(async client => {
    if (!await updateNode(client, runId, nodeId, NodeStatus.SUCCESS, undefined, output)) return;
    const state = await client.query<{ context: ExecutionContext }>('SELECT context FROM dag_runs WHERE id=$1 FOR UPDATE', [runId]);
    if (!state.rows[0]) throw createApiError('Run not found', 404);
    await client.query('UPDATE dag_runs SET context=$1,updated_at=NOW() WHERE id=$2', [{ ...state.rows[0].context, [nodeId]: output }, runId]);
    await client.query('UPDATE node_runs SET retry_count=$3 WHERE dag_run_id=$1 AND node_id=$2', [runId, nodeId, attemptsMade]);
    emitNodeOutputReady(runId, { nodeId, output: (output || {}) as Record<string, unknown> });
  });
  await dispatchReady(runId);
}

export async function onNodeFailed(runId: string, nodeId: string, error: string, attemptsMade = 0): Promise<void> {
  await withTransaction(async client => { if (await updateNode(client, runId, nodeId, NodeStatus.FAILED, error)) { await client.query('UPDATE node_runs SET retry_count=$3 WHERE dag_run_id=$1 AND node_id=$2', [runId, nodeId, attemptsMade]); await client.query(`UPDATE dag_runs SET status='failed',finished_at=NOW(),updated_at=NOW() WHERE id=$1 AND status='running'`, [runId]); } });
  emitRunStatusChanged(runId, { status: RunStatus.FAILED, finishedAt: new Date().toISOString() });
}

export async function resolveApproval(userId: string, runId: string, nodeId: string, approved: boolean): Promise<void> {
  const result = await withTransaction(async client => {
    const node = await client.query<{ workflow_id: string; context: ExecutionContext }>(
      `SELECT r.workflow_id,r.context FROM node_runs n JOIN dag_runs r ON r.id=n.dag_run_id
       JOIN workflows w ON w.id=r.workflow_id
       WHERE n.dag_run_id=$1 AND n.node_id=$2 AND w.user_id=$3 AND n.status='awaiting_approval' FOR UPDATE OF n,r`,
      [runId, nodeId, userId],
    );
    if (!node.rows[0]) return null;
    const status = approved ? NodeStatus.SUCCESS : NodeStatus.FAILED;
    await client.query(`UPDATE node_runs SET status=$3,output=$4,error=$5,finished_at=NOW() WHERE dag_run_id=$1 AND node_id=$2`, [runId, nodeId, status, approved ? { approved: true } : null, approved ? null : 'Rejected by approver']);
    if (approved) await client.query('UPDATE dag_runs SET context=$1,updated_at=NOW() WHERE id=$2', [{ ...node.rows[0].context, [nodeId]: { approved: true } }, runId]);
    else await client.query(`UPDATE dag_runs SET status='failed',finished_at=NOW(),updated_at=NOW() WHERE id=$1 AND status='running'`, [runId]);
    return node.rows[0].workflow_id;
  });
  if (!result) throw createApiError('Approval is not awaiting a decision', 409);
  emitNodeStatusChanged(runId, { nodeId, status: approved ? NodeStatus.SUCCESS : NodeStatus.FAILED });
  if (approved) { emitNodeOutputReady(runId, { nodeId, output: { approved: true } }); await dispatchReady(runId); }
  else emitRunStatusChanged(runId, { status: RunStatus.FAILED, finishedAt: new Date().toISOString() });
}

export async function getRun(userId: string, runId: string): Promise<RunDetailResponse> {
  const run = await queryOne<DagRun>('SELECT r.* FROM dag_runs r JOIN workflows w ON w.id=r.workflow_id WHERE r.id=$1 AND w.user_id=$2', [runId,userId]);
  if (!run) throw createApiError('Run not found', 404);
  const nodes = await queryMany<NodeRun>('SELECT * FROM node_runs WHERE dag_run_id=$1 ORDER BY node_id', [runId]);
  const workflow = await queryOne<Pick<Workflow,'id'|'name'|'definition'>>('SELECT id,name,definition FROM workflows WHERE id=$1', [run.workflow_id]);
  if (!workflow) throw createApiError('Workflow not found',404); return { run,nodes,workflow };
}

export async function getNodeRun(userId: string, runId: string, nodeId: string): Promise<NodeRun> {
  const node = await queryOne<NodeRun>(
    `SELECT n.* FROM node_runs n JOIN dag_runs r ON r.id=n.dag_run_id
     JOIN workflows w ON w.id=r.workflow_id
     WHERE n.dag_run_id=$1 AND n.node_id=$2 AND w.user_id=$3`, [runId, nodeId, userId],
  );
  if (!node) throw createApiError('Node run not found', 404);
  return node;
}
