import type { PoolClient } from 'pg';
import { query, queryOne, queryMany, withTransaction } from '../models/db';
import { createApiError } from '../middleware/error.middleware';
import { getWorkflow, getPublishedWorkflowVersion } from './workflow.service';
import { addNodeTask } from './queue.service';
import { DagRun, NodeRun, NodeStatus, NodeType, RunDetailResponse, RunStatus, Workflow, WorkflowDefinition, WorkflowVersion, RunSummary } from '@ai-orchestration/shared';
import { emitNodeOutputReady, emitNodeStatusChanged, emitRunStatusChanged } from '../socket/socket.service';
import { logger } from '../utils/logger';

type ExecutionContext = Record<string, unknown>;

async function recordEvent(runId: string, eventType: string, nodeId: string | null = null, data: Record<string, unknown> = {}): Promise<void> {
  await query(`INSERT INTO execution_events (dag_run_id,node_id,event_type,data) VALUES ($1,$2,$3,$4)`, [runId, nodeId, eventType, data]);
}

// Keep the enum cast on every use of $3. PostgreSQL otherwise attempts to
// infer it as both node_status (the assignment) and text (the CASE check).
// That made every new run fail before its first job was queued.
// Lock only the dag_runs row (OF r) — PostgreSQL cannot lock a NULL row from
// the LEFT JOIN workflow_versions side, which caused scheduler crashes for
// published runs.
export const DISPATCH_READY_SQL = `SELECT COALESCE(v.definition,w.definition) AS definition,r.context,r.workflow_id
       FROM dag_runs r JOIN workflows w ON w.id=r.workflow_id
       LEFT JOIN workflow_versions v ON v.id=r.workflow_version_id
       WHERE r.id=$1 FOR UPDATE OF r`;

export const NODE_STATUS_UPDATE_SQL = `UPDATE node_runs SET status=$3::node_status, error=COALESCE($4,error), output=COALESCE($5,output),
       started_at=CASE WHEN $3::node_status='running' THEN COALESCE(started_at, NOW()) ELSE started_at END,
       finished_at=CASE WHEN $3::node_status IN ('success'::node_status,'failed'::node_status,'skipped'::node_status) THEN NOW() ELSE finished_at END
     WHERE dag_run_id=$1 AND node_id=$2 AND status NOT IN ('success'::node_status,'failed'::node_status,'skipped'::node_status,'cancelled'::node_status) RETURNING *`;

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
      DISPATCH_READY_SQL, [runId]);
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
          if ([NodeType.LLM_TASK, NodeType.AGENT_TASK, NodeType.HTTP_TOOL].includes(node.type)) {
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
      if ([NodeType.LLM_TASK, NodeType.AGENT_TASK, NodeType.HTTP_TOOL].includes(node.type)) await flushExecutionJobs(runId);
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
  const pending = await queryMany<{ dag_run_id: string; node_id: string; workflow_id: string; node_type: NodeType; payload: { config: unknown; context: ExecutionContext } }>(
    `SELECT j.dag_run_id,j.node_id,j.workflow_id,n.node_type,j.payload FROM execution_jobs j
     JOIN node_runs n ON n.dag_run_id=j.dag_run_id AND n.node_id=j.node_id
     WHERE j.delivered_at IS NULL AND n.status='running' ${runId ? 'AND j.dag_run_id=$1' : ''}
     ORDER BY j.created_at`, runId ? [runId] : [],
  );
  for (const job of pending) {
    await addNodeTask(job.dag_run_id, job.workflow_id, job.node_id, job.node_type, job.payload);
    await query('UPDATE execution_jobs SET delivered_at=NOW() WHERE dag_run_id=$1 AND node_id=$2 AND delivered_at IS NULL', [job.dag_run_id, job.node_id]);
  }
}

async function createVersionedRun(workflowId: string, version: WorkflowVersion, input: unknown, trigger: 'manual' | 'webhook', metadata: Record<string, unknown> = {}): Promise<DagRun> {
  if (!version.definition.nodes.length) throw createApiError('Workflow must contain at least one node', 400);
  const run = await withTransaction(async client => {
    const created = await client.query<DagRun>(`INSERT INTO dag_runs (workflow_id,workflow_version_id,status,context,trigger_type,trigger_metadata,started_at) VALUES ($1,$2,'running',$3,$4,$5,NOW()) RETURNING *`, [workflowId, version.id, { input }, trigger, metadata]);
    for (const node of version.definition.nodes) await client.query(`INSERT INTO node_runs (dag_run_id,node_id,node_type,config) VALUES ($1,$2,$3,$4)`, [created.rows[0].id,node.id,node.type,node.config]);
    return created.rows[0];
  });
  await recordEvent(run.id, 'run.started', null, { trigger, workflowVersion: version.version, ...metadata });
  emitRunStatusChanged(run.id, { status: RunStatus.RUNNING }); await dispatchReady(run.id); return run;
}

export async function startRun(userId: string, workflowId: string, input: unknown): Promise<DagRun> {
  await getWorkflow(userId, workflowId);
  return createVersionedRun(workflowId, await getPublishedWorkflowVersion(userId, workflowId), input, 'manual');
}

export async function startWebhookRun(workflowId: string, version: WorkflowVersion, input: unknown, endpointId: string): Promise<DagRun> {
  return createVersionedRun(workflowId, version, input, 'webhook', { endpointId });
}

export async function cancelRun(userId: string, runId: string): Promise<void> {
  const cancelled = await withTransaction(async client => {
    const run = await client.query<{ id: string }>(
      `SELECT r.id FROM dag_runs r JOIN workflows w ON w.id=r.workflow_id
       WHERE r.id=$1 AND w.user_id=$2 AND r.status IN ('pending','running') FOR UPDATE`, [runId, userId],
    );
    if (!run.rows[0]) return false;
    await client.query(`UPDATE node_runs SET status='cancelled',finished_at=NOW(),error=COALESCE(error,'Cancelled by author')
                        WHERE dag_run_id=$1 AND status IN ('pending','running','awaiting_approval')`, [runId]);
    await client.query(`UPDATE dag_runs SET status='cancelled',finished_at=NOW(),updated_at=NOW() WHERE id=$1`, [runId]);
    return true;
  });
  if (!cancelled) throw createApiError('Run is not active or was not found', 409);
  await recordEvent(runId, 'run.cancelled');
  emitRunStatusChanged(runId, { status: RunStatus.CANCELLED, finishedAt: new Date().toISOString() });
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
  await recordEvent(runId, 'node.completed', nodeId, { attemptsMade });
  await dispatchReady(runId);
}

export async function onNodeFailed(runId: string, nodeId: string, error: string, attemptsMade = 0): Promise<void> {
  // A worker can finish (or exhaust retries) after an author cancels its run.
  // Only publish a failure when this callback actually transitioned a live
  // node. Otherwise a stale queue event would make the UI show "failed" for
  // a run that is correctly persisted as cancelled.
  const failed = await withTransaction(async client => {
    if (!await updateNode(client, runId, nodeId, NodeStatus.FAILED, error)) return false;
    await client.query('UPDATE node_runs SET retry_count=$3 WHERE dag_run_id=$1 AND node_id=$2', [runId, nodeId, attemptsMade]);
    await client.query(`UPDATE dag_runs SET status='failed',finished_at=NOW(),updated_at=NOW() WHERE id=$1 AND status='running'`, [runId]);
    return true;
  });
  if (!failed) return;
  emitRunStatusChanged(runId, { status: RunStatus.FAILED, finishedAt: new Date().toISOString() });
  await recordEvent(runId, 'node.failed', nodeId, { attemptsMade, error });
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
  const workflow = await queryOne<Pick<Workflow,'id'|'name'|'definition'>>(
    `SELECT w.id,w.name,COALESCE(v.definition,w.definition) AS definition FROM workflows w
     LEFT JOIN workflow_versions v ON v.id=$2 WHERE w.id=$1`, [run.workflow_id, run.workflow_version_id || null],
  );
  const events = await queryMany<any>('SELECT * FROM execution_events WHERE dag_run_id=$1 ORDER BY created_at', [runId]);
  if (!workflow) throw createApiError('Workflow not found',404); return { run,nodes,workflow,events };
}

export async function listRuns(userId: string): Promise<RunSummary[]> {
  return queryMany<RunSummary>(
    `SELECT r.*,w.name AS workflow_name FROM dag_runs r JOIN workflows w ON w.id=r.workflow_id
     WHERE w.user_id=$1 ORDER BY r.created_at DESC LIMIT 50`, [userId],
  );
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
