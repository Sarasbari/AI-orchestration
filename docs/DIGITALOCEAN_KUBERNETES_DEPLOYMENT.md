# DigitalOcean Kubernetes deployment

This runbook deploys the application to DigitalOcean Kubernetes (DOKS) using
managed PostgreSQL and Redis. It deliberately does not deploy the repository's
old PostgreSQL, Redis, or KEDA manifests: durable data and automatic scaling
are not part of this first cluster release.

## 1. Prerequisites

Install and authenticate `doctl`, `kubectl`, and Helm. You also need a GitHub
repository environment named `production`; require a reviewer for it before
the first real release. Never put credentials in a file under this repository.

Create the following DigitalOcean resources in the same region:

1. A small DOKS cluster (three nodes is the safer starting point).
2. A container registry and attach it to the cluster with
   `doctl kubernetes cluster registry add <cluster-name>`.
3. Managed PostgreSQL with daily backups enabled.
4. Managed Redis with TLS enabled.

Use a DigitalOcean API token restricted to the project that owns these
resources. Add the cluster egress addresses to the managed database and Redis
trusted-source rules, then verify both services are reachable from a temporary
Pod before the first application release.

## 2. Cluster bootstrap

Install ingress-nginx, cert-manager, and metrics-server from their official
Helm charts. Wait for each controller deployment to become ready. Get the
ingress controller external IP:

```bash
kubectl -n ingress-nginx get service ingress-nginx-controller
```

Set the temporary hostname to `<external-ip>.nip.io`. Replace
`REPLACE_WITH_ACME_EMAIL` in `k8s/bootstrap/cluster-issuer.yaml`, review the
file, then apply it once:

```bash
kubectl apply -f k8s/bootstrap/cluster-issuer.yaml
kubectl get clusterissuer letsencrypt-prod
```

Do not trigger the deployment until the hostname resolves publicly to the
ingress IP; Let's Encrypt HTTP-01 must reach the cluster over port 80.

## 3. GitHub environment secrets

Create these secrets in the protected `production` environment:

| Secret | Value |
| --- | --- |
| `DO_API_TOKEN` | Restricted DigitalOcean deployer token |
| `DO_REGISTRY_NAME` | DigitalOcean registry name, not its URL |
| `DOKS_CLUSTER_NAME` | Target DOKS cluster name |
| `DEPLOY_HOST` | `<external-ip>.nip.io`, without `https://` |
| `DATABASE_URL` | Managed PostgreSQL TLS connection URL |
| `REDIS_URL` | Managed Redis `rediss://` connection URL |
| `JWT_SECRET`, `JWT_REFRESH_SECRET`, `INTERNAL_API_SECRET`, `ENCRYPTION_KEY` | Distinct long random values |
| `GROQ_API_KEY`, `GEMINI_API_KEY` | Provider keys; either may be empty only if unused |

Generate each internal secret with a cryptographically secure password manager
or `openssl rand -base64 48`. Keep `PG_SSL_REJECT_UNAUTHORIZED=true`; do not
disable certificate verification to work around connectivity problems.

## 4. First release and verification

Push the deployment changes to `main`, approve the GitHub Actions environment,
and follow the **Deploy production** workflow. It tests the workspaces, builds
SHA-tagged images, creates/updates the in-cluster secret, runs the migration
Job, and only then rolls out workloads.

After a successful workflow:

```bash
kubectl -n ai-orchestration get pods,svc,ingress,certificate
kubectl -n ai-orchestration logs deploy/ai-orch-api --tail=100
kubectl -n ai-orchestration logs deploy/ai-orch-worker --tail=100
curl -fsS https://<external-ip>.nip.io/api/health
curl -fsS https://<external-ip>.nip.io/api/ready
```

Open the HTTPS URL, refresh a non-root frontend route, sign in, create and run
a workflow, and confirm the worker completion reaches the browser via Socket.IO.
Check that cert-manager reports the `ai-orch-tls` certificate as ready.

## 5. Rollback and routine operations

To roll back code, re-run the workflow for a previously successful commit. It
uses immutable image SHA tags and rolls deployments forward only after a
successful migration. Do not roll back across an incompatible database schema;
take and verify a managed-database backup first.

For a failed rollout, inspect `kubectl -n ai-orchestration get events --sort-by=.lastTimestamp`, deployment logs,
and the migration Job logs. Restarting a workload for a recovery check is safe:

```bash
kubectl -n ai-orchestration rollout restart deployment/ai-orch-api
kubectl -n ai-orchestration rollout restart deployment/ai-orch-worker
```

Keep managed database backups enabled. This initial release intentionally
defers KEDA, distributed Socket.IO, metrics dashboards, tracing, GitOps, and
external secret synchronization until actual workload and operational needs are
understood.
