import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { query, queryMany, queryOne } from '../models/db';
import { createApiError } from '../middleware/error.middleware';
import type { ApiTool, Credential } from '@ai-orchestration/shared';
import { NodeType, WorkflowDefinition } from '@ai-orchestration/shared';

type StoredCredential = Credential & { encrypted_value: string; user_id: string };
type StoredTool = ApiTool & { user_id: string };

function key(): Buffer {
  const secret = process.env.ENCRYPTION_KEY || process.env.INTERNAL_API_SECRET;
  if (!secret) throw createApiError('Credential encryption is not configured', 503);
  return createHash('sha256').update(secret).digest();
}

function encrypt(value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return `${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${encrypted.toString('base64url')}`;
}

function decrypt(value: string): string {
  const [ivText, tagText, ciphertext] = value.split('.');
  if (!ivText || !tagText || !ciphertext) throw createApiError('Stored credential is invalid', 500);
  const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(ivText, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagText, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64url')), decipher.final()]).toString('utf8');
}

export function blockedAddress(address: string): boolean {
  // URL.hostname retains brackets around IPv6 literals, while dns.lookup()
  // does not. Normalise both forms before classifying the address.
  const normalized = address.replace(/^\[|\]$/g, '').toLowerCase();
  if (normalized === '::' || normalized === '::1' || normalized === '0.0.0.0') return true;
  if (normalized.includes(':')) {
    // IPv4-mapped IPv6 addresses (for example ::ffff:7f00:1) must receive
    // the same private-network checks as their IPv4 counterpart.
    if (normalized.startsWith('::ffff:')) {
      const parts = normalized.slice('::ffff:'.length).split(':');
      if (parts.length === 2 && parts.every(part => /^[0-9a-f]{1,4}$/.test(part))) {
        const ipv4 = `${parseInt(parts[0], 16) >>> 8}.${parseInt(parts[0], 16) & 0xff}.${parseInt(parts[1], 16) >>> 8}.${parseInt(parts[1], 16) & 0xff}`;
        return blockedAddress(ipv4);
      }
    }
    return normalized.startsWith('fc') || normalized.startsWith('fd') || normalized.startsWith('fe80');
  }
  const octets = normalized.split('.').map(Number);
  return octets[0] === 10 || octets[0] === 127 || octets[0] === 0 || (octets[0] === 169 && octets[1] === 254)
    || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) || (octets[0] === 192 && octets[1] === 168);
}

/** Reject localhost/private targets before every API-tool call to prevent SSRF. */
export async function assertSafeToolUrl(value: string): Promise<URL> {
  let url: URL;
  try { url = new URL(value); } catch { throw createApiError('Tool URL is invalid', 400); }
  if (url.protocol !== 'https:') throw createApiError('Tool URLs must use HTTPS', 400);
  if (url.username || url.password || url.port) throw createApiError('Tool URL must not include credentials or a custom port', 400);
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const address = isIP(hostname) ? hostname : (await lookup(hostname, { family: 0 })).address;
  if (blockedAddress(address)) throw createApiError('Tool URL resolves to a private or unsafe network address', 400);
  return url;
}

export async function listCredentials(userId: string): Promise<Credential[]> {
  return queryMany<Credential>('SELECT id,name,created_at,updated_at FROM credentials WHERE user_id=$1 ORDER BY name', [userId]);
}

export async function createCredential(userId: string, data: { name: string; value: string }): Promise<Credential> {
  const row = await queryOne<Credential>(
    `INSERT INTO credentials (user_id,name,encrypted_value) VALUES ($1,$2,$3)
     RETURNING id,name,created_at,updated_at`, [userId, data.name, encrypt(data.value)],
  );
  if (!row) throw createApiError('Unable to create credential', 500);
  return row;
}

export async function deleteCredential(userId: string, id: string): Promise<void> {
  const result = await query('DELETE FROM credentials WHERE id=$1 AND user_id=$2', [id, userId]);
  if (!result.rowCount) throw createApiError('Credential not found', 404);
}

export async function listTools(userId: string): Promise<ApiTool[]> {
  return queryMany<ApiTool>('SELECT id,name,description,url,method,input_schema,credential_id,created_at,updated_at FROM api_tools WHERE user_id=$1 ORDER BY name', [userId]);
}

export async function createTool(userId: string, data: { name: string; description: string; url: string; method: ApiTool['method']; inputSchema: Record<string, unknown>; credentialId?: string | null }): Promise<ApiTool> {
  const url = await assertSafeToolUrl(data.url);
  if (data.credentialId) {
    const credential = await queryOne<Credential>('SELECT id FROM credentials WHERE id=$1 AND user_id=$2', [data.credentialId, userId]);
    if (!credential) throw createApiError('Credential not found', 404);
  }
  const tool = await queryOne<ApiTool>(
    `INSERT INTO api_tools (user_id,name,description,url,method,input_schema,credential_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     RETURNING id,name,description,url,method,input_schema,credential_id,created_at,updated_at`,
    [userId, data.name, data.description, url.toString(), data.method, data.inputSchema, data.credentialId || null],
  );
  if (!tool) throw createApiError('Unable to create API tool', 500);
  return tool;
}

export async function deleteTool(userId: string, id: string): Promise<void> {
  const result = await query('DELETE FROM api_tools WHERE id=$1 AND user_id=$2', [id, userId]);
  if (!result.rowCount) throw createApiError('API tool not found', 404);
}

/** Prevent a workflow definition from referring to someone else's tool ID. */
export async function validateOwnedTools(userId: string, definition: WorkflowDefinition): Promise<void> {
  const ids = definition.nodes.flatMap(node => {
    if (node.type === NodeType.HTTP_TOOL) return [(node.config as { toolId: string }).toolId];
    if (node.type === NodeType.AGENT_TASK) return (node.config as { toolIds?: string[] }).toolIds || [];
    return [];
  }).filter(Boolean);
  if (!ids.length) return;
  const found = await queryMany<{ id: string }>('SELECT id FROM api_tools WHERE user_id=$1 AND id=ANY($2::uuid[])', [userId, ids]);
  if (found.length !== new Set(ids).size) throw createApiError('A workflow node references an unavailable API tool', 400);
}

export async function getToolsForRun(runId: string, nodeId: string): Promise<Pick<ApiTool, 'id' | 'name' | 'description' | 'input_schema'>[]> {
  const node = await queryOne<{ config: { toolIds?: string[] } }>(
    `SELECT config FROM node_runs WHERE dag_run_id=$1 AND node_id=$2 AND node_type='agent_task'`, [runId, nodeId],
  );
  if (!node) throw createApiError('Agent node is not available', 404);
  const ids = node.config.toolIds || [];
  if (!ids.length) return [];
  return queryMany<Pick<ApiTool, 'id' | 'name' | 'description' | 'input_schema'>>(
    `SELECT t.id,t.name,t.description,t.input_schema FROM api_tools t JOIN dag_runs r ON r.id=$1
     JOIN workflows w ON w.id=r.workflow_id WHERE t.user_id=w.user_id AND t.id=ANY($2::uuid[]) ORDER BY t.name`, [runId, ids],
  );
}

/** Called only by a worker route after run ownership and allowed-tool checks. */
export async function executeToolForRun(runId: string, nodeId: string, toolId: string, input: unknown): Promise<Record<string, unknown>> {
  const node = await queryOne<{ node_type: string; config: { toolId?: string; toolIds?: string[] } }>(
    `SELECT n.node_type,n.config FROM node_runs n JOIN dag_runs r ON r.id=n.dag_run_id
     WHERE n.dag_run_id=$1 AND n.node_id=$2 AND n.status='running' AND r.status='running'`, [runId, nodeId],
  );
  const allowed = node?.node_type === 'http_tool' ? node.config.toolId === toolId : node?.node_type === 'agent_task' && (node.config.toolIds || []).includes(toolId);
  if (!allowed) throw createApiError('This tool is not allowed by the node configuration', 403);
  const tool = await queryOne<StoredTool>(
    `SELECT t.* FROM api_tools t JOIN dag_runs r ON r.id=$1
     JOIN workflows w ON w.id=r.workflow_id WHERE t.id=$2 AND t.user_id=w.user_id LIMIT 1`, [runId, toolId],
  );
  if (!tool) throw createApiError('Tool is unavailable for this workflow run', 404);
  await assertSafeToolUrl(tool.url);
  let token: string | undefined;
  if (tool.credential_id) {
    const credential = await queryOne<StoredCredential>('SELECT * FROM credentials WHERE id=$1 AND user_id=$2', [tool.credential_id, tool.user_id]);
    if (!credential) throw createApiError('Tool credential is unavailable', 409);
    token = decrypt(credential.encrypted_value);
  }
  const method = tool.method;
  const requestUrl = new URL(tool.url);
  const headers: Record<string, string> = { accept: 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  let body: string | undefined;
  if (method === 'GET') {
    if (input && typeof input === 'object' && !Array.isArray(input)) for (const [name, value] of Object.entries(input as Record<string, unknown>)) requestUrl.searchParams.set(name, String(value));
  } else {
    headers['content-type'] = 'application/json'; body = JSON.stringify(input || {});
  }
  const response = await fetch(requestUrl, { method, headers, body, redirect: 'error', signal: AbortSignal.timeout(15_000) });
  const text = await response.text();
  if (text.length > 1_000_000) throw createApiError('Tool response exceeded the 1 MB limit', 502);
  if (!response.ok) throw createApiError(`Tool request failed with HTTP ${response.status}`, 502);
  let output: unknown = text;
  try { output = text ? JSON.parse(text) : {}; } catch { /* text response is a supported tool result */ }
  await query(`INSERT INTO execution_events (dag_run_id,node_id,event_type,data) VALUES ($1,$2,'tool.completed',$3)`, [runId, nodeId, { toolId, status: response.status }]);
  return { output: output as Record<string, unknown>, status: response.status };
}
