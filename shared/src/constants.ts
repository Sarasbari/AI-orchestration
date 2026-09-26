// ==========================================
// Node Types
// ==========================================

export enum NodeType {
  LLM_TASK = 'llm_task',
  AGENT_TASK = 'agent_task',
  HTTP_TOOL = 'http_tool',
  APPROVAL = 'approval',
  CONDITIONAL = 'conditional',
}

// ==========================================
// Run & Node Status
// ==========================================

export enum RunStatus {
  PENDING = 'pending',
  RUNNING = 'running',
  SUCCESS = 'success',
  FAILED = 'failed',
  CANCELLED = 'cancelled',
}

export enum NodeStatus {
  PENDING = 'pending',
  RUNNING = 'running',
  SUCCESS = 'success',
  FAILED = 'failed',
  SKIPPED = 'skipped',
  AWAITING_APPROVAL = 'awaiting_approval',
  CANCELLED = 'cancelled',
}

// ==========================================
// LLM Providers
// ==========================================

export enum LLMProvider {
  GROQ = 'groq',
  GEMINI = 'gemini',
}

// ==========================================
// Queue Constants
// ==========================================

export const QUEUE_NAME = 'dag-node-execution';

export const RETRY_CONFIG = {
  MAX_ATTEMPTS: 3,
  BACKOFF_TYPE: 'exponential' as const,
  BACKOFF_DELAY: 1000, // ms
};

// ==========================================
// JWT Config
// ==========================================

export const JWT_CONFIG = {
  ACCESS_EXPIRY: '15m',
  REFRESH_EXPIRY: '7d',
};

// ==========================================
// Socket.IO Events
// ==========================================

export const SOCKET_EVENTS = {
  NODE_STATUS_CHANGED: 'node:status_changed',
  RUN_STATUS_CHANGED: 'run:status_changed',
  NODE_OUTPUT_READY: 'node:output_ready',
  JOIN_RUN_ROOM: 'run:join',
  LEAVE_RUN_ROOM: 'run:leave',
} as const;
