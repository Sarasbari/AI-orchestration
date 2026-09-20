import { NodeType, NodeStatus, RunStatus, LLMProvider } from './constants';

// ==========================================
// Workflow Definition (stored as JSONB)
// ==========================================

export interface DagNodeDefinition {
  id: string;
  type: NodeType;
  label: string;
  position: { x: number; y: number }; // React Flow position
  config: LLMTaskConfig | ApprovalConfig | ConditionalConfig;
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

export type NodeConfig = LLMTaskConfig | ApprovalConfig | ConditionalConfig;

export interface LLMTaskConfig {
  provider: LLMProvider;
  model: string;
  promptTemplate: string; // Supports {{upstream.nodeId.field}} interpolation
  temperature?: number;
  maxTokens?: number;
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
}

export interface DagRun {
  id: string;
  workflow_id: string;
  status: RunStatus;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
}

export interface NodeRun {
  id: string;
  dag_run_id: string;
  node_id: string;
  node_type: NodeType;
  config: LLMTaskConfig | ApprovalConfig | ConditionalConfig;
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
  config: LLMTaskConfig | ApprovalConfig | ConditionalConfig;
  upstreamOutputs: Record<string, Record<string, unknown>>; // nodeId → output
}
