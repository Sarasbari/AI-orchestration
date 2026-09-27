import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { query, queryOne, withTransaction } from '../models/db';
import { createApiError } from '../middleware/error.middleware';
import { getPublishedWorkflowVersion, getWorkflow } from './workflow.service';
import { startWebhookRun } from './execution.service';
import type { WorkflowVersion } from '@ai-orchestration/shared';

type Endpoint = { id: string; workflow_id: string; workflow_version_id: string; secret_hash: string; enabled: boolean };

function hash(secret: string): string { return createHash('sha256').update(secret).digest('hex'); }
function secureEqual(left: string, right: string): boolean {
  const a = Buffer.from(left); const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function createWebhook(userId: string, workflowId: string): Promise<{ id: string; secret: string; version: number }> {
  await getWorkflow(userId, workflowId);
  const version = await getPublishedWorkflowVersion(userId, workflowId);
  const secret = randomBytes(32).toString('base64url');
  const row = await queryOne<{ id: string }>(
    `INSERT INTO webhook_endpoints (workflow_id,workflow_version_id,secret_hash,enabled)
     VALUES ($1,$2,$3,TRUE)
     ON CONFLICT (workflow_id) DO UPDATE SET workflow_version_id=EXCLUDED.workflow_version_id,secret_hash=EXCLUDED.secret_hash,enabled=TRUE
     RETURNING id`, [workflowId, version.id, hash(secret)],
  );
  if (!row) throw createApiError('Unable to create webhook endpoint', 500);
  return { id: row.id, secret, version: version.version };
}

export async function receiveWebhook(endpointId: string, signature: string | undefined, idempotencyKey: string | undefined, input: unknown): Promise<{ runId: string; duplicate: boolean }> {
  if (!idempotencyKey || idempotencyKey.length > 255) throw createApiError('An Idempotency-Key header is required', 400);
  const endpoint = await queryOne<Endpoint>('SELECT * FROM webhook_endpoints WHERE id=$1 AND enabled=TRUE', [endpointId]);
  if (!endpoint) throw createApiError('Webhook endpoint not found', 404);
  // The endpoint secret is supplied by the sender as an HMAC key. We first
  // authenticate the key by hash, then verify its signature over the canonical
  // JSON body. This avoids storing a plaintext webhook secret.
  const suppliedSecret = signature?.match(/^sha256=([^:]+):([A-Za-z0-9_-]+)$/);
  if (!suppliedSecret || !secureEqual(hash(suppliedSecret[2]), endpoint.secret_hash)) throw createApiError('Invalid webhook signature', 401);
  const expected = createHmac('sha256', suppliedSecret[2]).update(JSON.stringify(input)).digest('hex');
  if (!secureEqual(expected, suppliedSecret[1])) throw createApiError('Invalid webhook signature', 401);
  const existing = await queryOne<{ dag_run_id: string | null }>('SELECT dag_run_id FROM webhook_deliveries WHERE endpoint_id=$1 AND idempotency_key=$2', [endpointId, idempotencyKey]);
  if (existing?.dag_run_id) return { runId: existing.dag_run_id, duplicate: true };
  const version = await queryOne<WorkflowVersion>('SELECT * FROM workflow_versions WHERE id=$1', [endpoint.workflow_version_id]);
  if (!version) throw createApiError('Webhook workflow version is unavailable', 409);
  const placeholder = await withTransaction(async client => {
    const insert = await client.query<{ id: string }>(
      `INSERT INTO webhook_deliveries (endpoint_id,idempotency_key) VALUES ($1,$2)
       ON CONFLICT (endpoint_id,idempotency_key) DO NOTHING RETURNING id`, [endpointId, idempotencyKey],
    );
    return insert.rows[0]?.id || null;
  });
  if (!placeholder) {
    const duplicate = await queryOne<{ dag_run_id: string | null }>('SELECT dag_run_id FROM webhook_deliveries WHERE endpoint_id=$1 AND idempotency_key=$2', [endpointId, idempotencyKey]);
    if (duplicate?.dag_run_id) return { runId: duplicate.dag_run_id, duplicate: true };
    throw createApiError('Webhook delivery is already being processed', 409);
  }
  const run = await startWebhookRun(endpoint.workflow_id, version, input, endpointId);
  await query('UPDATE webhook_deliveries SET dag_run_id=$1 WHERE id=$2', [run.id, placeholder]);
  return { runId: run.id, duplicate: false };
}
