import { NodeType, NodeStatus, RunStatus, LLMProvider } from './constants';

// ==========================================
// Workflow Definition (stored as JSONB)
// ==========================================

export interface DagNodeDefinition {
  id: string;
  type: NodeType;
  label: string;
  position: { x: number; y: number }; // React Flow position
  config: NodeConfig;
}

export interface DagEdgeDefinition {
  id: string;
  source: string; // from node id
  target: string; // to node id
  condition?: ConditionExpression; // only traversed if condition passes (null = always)
}

export interface WorkflowDefinition {
  nodes: DagNodeDefinition[];
  edges: DagEdgeDefinition[];
}

// ==========================================
// Node Config Types
// ==========================================

export type NodeConfig = LLMTaskConfig | AgentTaskConfig | HttpToolConfig | ApprovalConfig | ConditionalConfig;

export interface LLMTaskConfig {
  provider: LLMProvider;
  model: string;
  promptTemplate: string; // Supports {{upstream.nodeId.field}} interpolation
  temperature?: number;
  maxTokens?: number;
}

/** A role-based LLM task that may make bounded calls to user-owned API tools. */
export interface AgentTaskConfig extends LLMTaskConfig {
  systemPrompt: string;
  toolIds?: string[];
  maxSteps?: number;
  responseFormat?: 'text' | 'json';
}

/** Deterministic invocation of an approved API tool from the DAG. */
export interface HttpToolConfig {
  toolId: string;
  inputTemplate?: string;
}

export interface ApprovalConfig {
  message: string; // Message shown to approver
  instructions?: string;
  timeoutMinutes?: number;
}

export interface ConditionalConfig {
  description?: string; // Human-readable description of the branch logic
  expression?: any; // To store condition structure
}

export interface ConditionExpression {
  field: string;       // JSONPath into upstream node output, e.g. "sentiment"
  operator: 'eq' | 'neq' | 'gt' | 'lt' | 'gte' | 'lte' | 'contains' | 'exists';
  value?: string | number | boolean;
}

// ==========================================
// Database Row Types
// ==========================================

export interface Workflow {
  id: string;
  name: string;
  description?: string;
  definition: WorkflowDefinition;
  user_id: string;
  created_at: string;
  updated_at: string;
  draft_version?: number;
  published_version?: number | null;
}

export interface WorkflowVersion {
  id: string;
  workflow_id: string;
  version: number;
  definition: WorkflowDefinition;
  created_at: string;
  published_at: string | null;
}

export interface ApiTool {
  id: string;
  name: string;
  description: string;
  url: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  input_schema: Record<string, unknown>;
  credential_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Credential {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
}

export interface DagRun {
  id: string;
  workflow_id: string;
  status: RunStatus;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
  workflow_version_id?: string | null;
  trigger_type?: 'manual' | 'webhook';
  trigger_metadata?: Record<string, unknown>;
}

export interface RunSummary extends DagRun {
  workflow_name: string;
}

export interface NodeRun {
  id: string;
  dag_run_id: string;
  node_id: string;
  node_type: NodeType;
  config: NodeConfig;
  status: NodeStatus;
  output: Record<string, unknown> | null;
  error: string | null;
  started_at: string | null;
  finished_at: string | null;
  retry_count: number;
}

export interface User {
  id: string;
  email: string;
  password_hash: string;
  created_at: string;
}

// ==========================================
// API Request/Response DTOs
// ==========================================

export interface CreateWorkflowRequest {
  name: string;
  description?: string;
  definition: WorkflowDefinition;
}

export interface UpdateWorkflowRequest {
  name?: string;
  description?: string;
  definition?: WorkflowDefinition;
}

export interface StartRunResponse {
  runId: string;
  status: RunStatus;
}

export interface RunDetailResponse {
  run: DagRun;
  nodes: NodeRun[];
  workflow: Pick<Workflow, 'id' | 'name' | 'definition'>;
  events?: ExecutionEvent[];
}

export interface ExecutionEvent {
  id: string;
  dag_run_id: string;
  node_id: string | null;
  event_type: string;
  data: Record<string, unknown>;
  created_at: string;
}

export interface NodeOutputResponse {
  nodeRun: NodeRun;
}

export interface AuthLoginRequest {
  email: string;
  password: string;
}

export interface AuthRegisterRequest {
  email: string;
  password: string;
}

export interface AuthTokenResponse {
  accessToken: string;
  refreshToken: string;
  user: Pick<User, 'id' | 'email'>;
}

// ==========================================
// Socket.IO Event Payloads
// ==========================================

export interface NodeStatusChangedPayload {
  dagRunId: string;
  nodeId: string;
  status: NodeStatus;
  startedAt?: string;
  finishedAt?: string;
  error?: string | null;
}

export interface RunStatusChangedPayload {
  dagRunId: string;
  status: RunStatus;
  finishedAt?: string;
}

export interface NodeOutputReadyPayload {
  dagRunId: string;
  nodeId: string;
  output: Record<string, unknown>;
}

// ==========================================
// BullMQ Job Data
// ==========================================

export interface NodeJobData {
  dagRunId: string;
  nodeId: string;
  nodeType: NodeType;
  config: NodeConfig;
  upstreamOutputs: Record<string, Record<string, unknown>>; // nodeId → output
}
