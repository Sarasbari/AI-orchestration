# Local Kubernetes with Docker Desktop

This guide runs the complete application only on your computer. It is not a
public deployment and never uses DigitalOcean or any cloud account. PostgreSQL
data is retained through Pod restarts in a local Kubernetes volume. Deleting
the local namespace deliberately removes that data.

## Before starting

In PowerShell, from the repository root, confirm the Docker Desktop cluster is
ready:

```powershell
kubectl get nodes
```

The `docker-desktop` node must be `Ready`. Docker Desktop needs at least 6 GB
of memory available to run this application and its local data services.

## Create local-only secrets

Do this once for a fresh local namespace. The sample passwords are deliberately
local-only; never reuse them on the internet. You may leave either LLM key
empty, but LLM workflow nodes need a valid key to run.

```powershell
kubectl create namespace ai-orchestration-local --dry-run=client -o yaml | kubectl apply -f -
kubectl -n ai-orchestration-local create secret generic ai-orch-secrets `
  --from-literal=POSTGRES_PASSWORD=local-postgres-password `
  --from-literal=REDIS_PASSWORD=local-redis-password `
  --from-literal=DATABASE_URL='postgresql://postgres:local-postgres-password@postgres-svc:5432/ai_orchestration' `
  --from-literal=REDIS_URL='redis://:local-redis-password@redis-svc:6379' `
  --from-literal=JWT_SECRET='local-jwt-secret-change-me' `
  --from-literal=JWT_REFRESH_SECRET='local-refresh-secret-change-me' `
  --from-literal=INTERNAL_API_SECRET='local-internal-secret-change-me' `
  --from-literal=ENCRYPTION_KEY='local-encryption-key-change-me' `
  --from-literal=GROQ_API_KEY='' `
  --from-literal=GEMINI_API_KEY='' `
  --dry-run=client -o yaml | kubectl apply -f -
```

## Deploy

Run one command. It creates a new unique image tag each time, waits for local
PostgreSQL and Redis, runs the migration, deploys the API/worker/frontend, and
stops at the first failure with safe diagnostic commands.

```powershell
cd C:\coding\AI-orchestration
powershell -ExecutionPolicy Bypass -File .\scripts\Deploy-LocalKubernetes.ps1
```

The script uses development-mode settings only for the local cluster. It does
not alter production Kubernetes manifests or secret values.

## Open the application

Keep two PowerShell windows open:

```powershell
kubectl -n ai-orchestration-local port-forward service/api-svc 3000:3000
```

```powershell
kubectl -n ai-orchestration-local port-forward service/frontend-svc 8080:80
```

Then open `http://localhost:8080`. Register a new local account and test a
workflow. Confirm the API is ready at `http://localhost:3000/api/ready`.

## Stop or reset

To stop using the app, press `Ctrl+C` in both port-forward windows. To remove
the entire local app and its temporary database data:

```powershell
kubectl delete namespace ai-orchestration-local
```
