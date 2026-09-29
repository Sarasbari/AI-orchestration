# PRD — AI Agent Orchestration Platform

## 1. Overview
Kubernetes-native distributed system for multi-step LLM workflow automation via a visual DAG builder. Solo build, Sem5 Web Technology mini project, 1-month timeline.

## 2. Problem Statement
Chaining multiple LLM calls (agents) into a workflow today means hand-writing glue code per workflow — no reusable execution engine, no retry/failure isolation, no visibility into intermediate steps. This project builds a control plane that lets a user compose LLM agent steps as a DAG, run them reliably on a worker pool, pause for human approval where needed, and inspect every step's output.

## 3. Goals
- Visual DAG builder (React) to compose multi-step LLM workflows
- Reliable distributed execution via queue-backed workers
- Node-level human-in-the-loop approval gates
- Full observability: per-node structured output, status, timing
- Runs on real cloud Kubernetes (GKE), not local Minikube/Kind

## 4. Non-Goals / Scope Exclusions
- Arbitrary code execution / sandboxing
- Multi-cloud deployment
- Billing system

## 5. Users
Single persona: workflow author (the same user who defines the DAG and reviews approval gates). No multi-tenant requirement.

## 6. Core Features

### 6.1 DAG Builder (Frontend)
- React Flow canvas: add/connect nodes, configure per-node type + config JSON
- Save/load workflow definitions

### 6.2 Node Types
- **LLM task** — calls configured LLM provider (Groq, Gemini, other free APIs) with prompt template
- **Approval gate** — pauses DAG execution; resumes only on external API call (approve/reject)
- **Conditional branch** — edge carries optional `condition` field evaluated against upstream node's output; branch taken only if condition passes

### 6.3 Execution Engine
- Orchestrator schedules ready nodes (all upstream deps satisfied) onto the queue
- Agent workers pull jobs, execute, persist structured JSON output per node
- Failed nodes retry per policy; DAG run marked failed after retry exhaustion on a blocking node

### 6.4 Worker Lifecycle
- Workers handle SIGTERM gracefully: stop accepting new jobs, finish in-flight job, exit clean
- Required for zero-dropped-work K8s rolling deploys

### 6.5 Observability Dashboard
- Per-DAG-run view: node status (pending/running/success/failed/awaiting-approval), structured JSON output per node, timing
- Nothing intermediate is discarded — every node's output persisted

## 7. Non-Functional Requirements (mapped to subject rubric)
| NFR | Approach |
|---|---|
| Performance | Async job queue (BullMQ/Redis), non-blocking orchestrator API |
| Scalability | Horizontally scaled worker pods, KEDA autoscaling on queue depth |
| Security | JWT access+refresh auth, see SECURITY.md |
| Availability | Graceful SIGTERM worker draining, K8s rolling deploys, health checks |
| Usability | Visual DAG builder, real-time run status in dashboard |
| Maintainability | Clear API/worker/frontend separation, documented schema |

## 8. Deployment Target
GKE (Google Kubernetes Engine) — actual cloud cluster, not local.

## 9. Timeline
Solo, 1 month. (See FEATURE_TICKETS.md for weekly breakdown — needs re-check against this PRD before reuse.)
