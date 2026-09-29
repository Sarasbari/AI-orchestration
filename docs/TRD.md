# TRD — AI Agent Orchestration Platform

## 1. Architecture

```
React Frontend (DAG builder + dashboard)
        |
        v
Orchestrator API (Node.js / Express)
        |
        v
Redis Queue (BullMQ)
        |
        v
Agent Workers (Node.js, BullMQ consumers)
        |
        v
Postgres (workflow defs, run state, node output)
```

- **Orchestrator API**: Node.js/Express. Accepts DAG definitions, starts runs, exposes run/node status, exposes approval resume endpoint.
- **Agent Workers**: Node.js processes consuming BullMQ jobs. Call LLM providers (Groq, Gemini, other free APIs), execute node logic, write output back to Postgres.
- **Postgres**: persistence for workflow defs, DAG runs, per-node execution state + output.
- **Redis**: BullMQ job queue backing.

## 2. Data Model

### `workflows`
| column | type |
|---|---|
| id | uuid |
| name | text |
| definition | jsonb (nodes + edges) |
| created_at | timestamptz |

### `dag_nodes` (part of `definition`, denormalized into `node_runs` at run time)
| field | type |
|---|---|
| id | text (unique within workflow) |
| type | enum: `llm_task`, `approval`, `conditional` |
| config | jsonb (prompt template / provider / approval message / condition expr) |

### `edges`
| field | type |
|---|---|
| from_node_id | text |
| to_node_id | text |
| condition | jsonb, nullable — evaluated against `from_node`'s output; edge only traversed if condition passes |

### `dag_runs`
| column | type |
|---|---|
| id | uuid |
| workflow_id | uuid FK |
| status | enum: pending/running/success/failed |
| started_at / finished_at | timestamptz |

### `node_runs`
| column | type |
|---|---|
| id | uuid |
| dag_run_id | uuid FK |
| node_id | text |
| status | enum: pending/running/success/failed/awaiting_approval |
| output | jsonb — structured output, always persisted, never discarded |
| started_at / finished_at | timestamptz |
| retry_count | int |

## 3. Execution Engine Logic

1. On run start: compute nodes with no unsatisfied upstream deps → enqueue as BullMQ jobs.
2. Worker picks job → executes node type logic:
   - `llm_task`: call provider with rendered prompt, store response in `node_runs.output`
   - `approval`: set `node_runs.status = awaiting_approval`, do NOT enqueue downstream nodes; wait for external resume call
   - `conditional`: evaluate `edges.condition` against upstream `node_runs.output`; only enqueue downstream nodes on matching edges
3. On node success: check downstream edges, enqueue any node whose deps are now fully satisfied.
4. On node failure: retry per BullMQ policy; after exhaustion, mark `dag_run.status = failed` if node was blocking.

## 4. Worker Lifecycle (Availability NFR)

- Worker registers `SIGTERM` handler on boot.
- On SIGTERM: stop pulling new jobs from BullMQ, allow in-flight job to finish, then exit.
- K8s rolling deploy sends SIGTERM to old pods — this guarantees no job is dropped mid-execution.
- Required for zero-downtime deploys on GKE.

## 5. Approval Flow

- Orchestrator exposes `POST /api/runs/:runId/nodes/:nodeId/approve` and `.../reject`.
- Call re-validates the `node_runs` row is still `awaiting_approval` before acting (avoid double-resume race).
- On approve: mark node `success`, enqueue downstream nodes.
- On reject: mark node `failed`, propagate to `dag_run.status = failed`.

## 6. API Endpoints (core set)

| Method | Path | Purpose |
|---|---|---|
| POST | /api/workflows | Create workflow definition |
| POST | /api/workflows/:id/runs | Start a DAG run |
| GET | /api/runs/:id | Run status + all node states |
| GET | /api/runs/:id/nodes/:nodeId | Single node output (structured JSON) |
| POST | /api/runs/:runId/nodes/:nodeId/approve | Resume paused approval node |
| POST | /api/runs/:runId/nodes/:nodeId/reject | Reject approval node |
| POST | /api/auth/login | JWT access+refresh issue |
| POST | /api/auth/refresh | Refresh access token |

## 7. Auth

JWT access token (short-lived) + refresh token (long-lived, rotated). Full threat model in SECURITY.md — needs re-check against this TRD before reuse, since node types/endpoints changed.

## 8. Autoscaling

KEDA scales `agent-worker` deployment on BullMQ queue depth (Redis list length metric). Orchestrator API scales on CPU/request count via standard HPA.

## 9. Observability

- Every `node_runs.output` persisted as JSONB — nothing intermediate discarded.
- Dashboard queries `node_runs` per `dag_run_id` to render live per-node status + output inspection.

## 10. Deployment

GKE. Orchestrator API + Agent Workers as separate Deployments. Redis + Postgres as managed services or in-cluster StatefulSets (decide based on free-tier constraints). KEDA ScaledObject on worker deployment.
