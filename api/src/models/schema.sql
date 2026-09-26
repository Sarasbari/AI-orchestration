-- ==========================================
-- AI Agent Orchestration Platform
-- Database Schema
-- ==========================================

-- Custom enum types
CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$ BEGIN
  CREATE TYPE node_type AS ENUM ('llm_task', 'agent_task', 'http_tool', 'approval', 'conditional');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE run_status AS ENUM ('pending', 'running', 'success', 'failed', 'cancelled');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE node_status AS ENUM ('pending', 'running', 'success', 'failed', 'skipped', 'awaiting_approval', 'cancelled');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER TYPE node_status ADD VALUE IF NOT EXISTS 'skipped';
ALTER TYPE node_type ADD VALUE IF NOT EXISTS 'agent_task';
ALTER TYPE node_type ADD VALUE IF NOT EXISTS 'http_tool';
ALTER TYPE run_status ADD VALUE IF NOT EXISTS 'cancelled';
ALTER TYPE node_status ADD VALUE IF NOT EXISTS 'cancelled';

-- ==========================================
-- Users
-- ==========================================
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

-- ==========================================
-- Workflows
-- ==========================================
CREATE TABLE IF NOT EXISTS workflows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT,
  definition JSONB NOT NULL, -- { nodes: DagNodeDefinition[], edges: DagEdgeDefinition[] }
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  deleted_at TIMESTAMPTZ -- soft delete
);

CREATE INDEX IF NOT EXISTS idx_workflows_user_id ON workflows(user_id);
CREATE INDEX IF NOT EXISTS idx_workflows_deleted ON workflows(deleted_at) WHERE deleted_at IS NULL;

-- Immutable snapshots are used for every published workflow run.  The mutable
-- workflow row remains the author's draft and keeps backwards compatibility.
CREATE TABLE IF NOT EXISTS workflow_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id UUID NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  version INT NOT NULL,
  definition JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  published_at TIMESTAMPTZ,
  UNIQUE(workflow_id, version)
);
CREATE INDEX IF NOT EXISTS idx_workflow_versions_workflow ON workflow_versions(workflow_id, version DESC);

-- ==========================================
-- DAG Runs
-- ==========================================
CREATE TABLE IF NOT EXISTS dag_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id UUID NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  status run_status NOT NULL DEFAULT 'pending',
  context JSONB NOT NULL DEFAULT '{}'::jsonb,
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE dag_runs ADD COLUMN IF NOT EXISTS context JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE dag_runs ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE dag_runs ADD COLUMN IF NOT EXISTS workflow_version_id UUID REFERENCES workflow_versions(id) ON DELETE SET NULL;
ALTER TABLE dag_runs ADD COLUMN IF NOT EXISTS trigger_type TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE dag_runs ADD COLUMN IF NOT EXISTS trigger_metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_dag_runs_workflow_id ON dag_runs(workflow_id);
CREATE INDEX IF NOT EXISTS idx_dag_runs_workflow_created_at ON dag_runs(workflow_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_dag_runs_status ON dag_runs(status);

-- ==========================================
-- Node Runs (denormalized from workflow definition at run time)
-- ==========================================
CREATE TABLE IF NOT EXISTS node_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dag_run_id UUID NOT NULL REFERENCES dag_runs(id) ON DELETE CASCADE,
  node_id TEXT NOT NULL, -- matches DagNodeDefinition.id
  node_type node_type NOT NULL,
  config JSONB NOT NULL, -- node-specific config (prompt, approval message, etc.)
  status node_status NOT NULL DEFAULT 'pending',
  output JSONB, -- structured output, ALWAYS persisted, never discarded
  error TEXT,
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  retry_count INT DEFAULT 0,

  UNIQUE(dag_run_id, node_id) -- each node appears once per run
);

CREATE INDEX IF NOT EXISTS idx_node_runs_dag_run_id ON node_runs(dag_run_id);
CREATE INDEX IF NOT EXISTS idx_node_runs_status ON node_runs(status);

-- Transactional outbox: guarantees a claimed node is eventually submitted to
-- BullMQ after a crash between the database update and queue submission.
CREATE TABLE IF NOT EXISTS execution_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dag_run_id UUID NOT NULL REFERENCES dag_runs(id) ON DELETE CASCADE,
  node_id TEXT NOT NULL,
  workflow_id UUID NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  payload JSONB NOT NULL,
  delivered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (dag_run_id, node_id)
);
CREATE INDEX IF NOT EXISTS idx_execution_jobs_undelivered ON execution_jobs(created_at) WHERE delivered_at IS NULL;

-- Tool definitions are intentionally declarative. Secrets are encrypted at
-- rest and never sent back to the browser or persisted in workflow JSON.
CREATE TABLE IF NOT EXISTS credentials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  encrypted_value TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, name)
);

CREATE TABLE IF NOT EXISTS api_tools (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  url TEXT NOT NULL,
  method TEXT NOT NULL,
  input_schema JSONB NOT NULL DEFAULT '{}'::jsonb,
  credential_id UUID REFERENCES credentials(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, name)
);
CREATE INDEX IF NOT EXISTS idx_api_tools_user ON api_tools(user_id);

CREATE TABLE IF NOT EXISTS webhook_endpoints (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id UUID NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  workflow_version_id UUID NOT NULL REFERENCES workflow_versions(id) ON DELETE CASCADE,
  secret_hash TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(workflow_id)
);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  endpoint_id UUID NOT NULL REFERENCES webhook_endpoints(id) ON DELETE CASCADE,
  idempotency_key TEXT NOT NULL,
  dag_run_id UUID REFERENCES dag_runs(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(endpoint_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS execution_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dag_run_id UUID NOT NULL REFERENCES dag_runs(id) ON DELETE CASCADE,
  node_id TEXT,
  event_type TEXT NOT NULL,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_execution_events_run ON execution_events(dag_run_id, created_at);

-- ==========================================
-- Refresh Tokens (for JWT rotation)
-- ==========================================
CREATE TABLE IF NOT EXISTS refresh_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_id ON refresh_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_hash ON refresh_tokens(token_hash);
