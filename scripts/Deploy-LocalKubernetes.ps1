[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$Namespace = 'ai-orchestration-local'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$Tag = "local-$(Get-Date -Format 'yyyyMMddHHmmss')"

trap {
  Write-Host "`nLocal deployment stopped: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host "Useful diagnostics (these do not expose secret values):"
  Write-Host "  kubectl -n $Namespace get pods,jobs"
  Write-Host "  kubectl -n $Namespace get events --sort-by=.lastTimestamp"
  Write-Host "  kubectl -n $Namespace logs job/ai-orch-db-migrate"
  Write-Host "  kubectl -n $Namespace logs deploy/ai-orch-api --tail=100"
  break
}

function Invoke-Checked {
  param(
    [Parameter(Mandatory)] [string] $Description,
    [Parameter(Mandatory)] [scriptblock] $Action
  )

  Write-Host "`n==> $Description" -ForegroundColor Cyan
  & $Action
  if ($LASTEXITCODE -ne 0) {
    throw "$Description failed with exit code $LASTEXITCODE."
  }
}

Set-Location $ProjectRoot

Invoke-Checked 'Checking Docker Desktop' { docker info --format '{{.ServerVersion}}' | Out-Null }
$ContextOutput = & kubectl config current-context
if ($LASTEXITCODE -ne 0) {
  throw 'Cannot read the Kubernetes context. Open Docker Desktop, enable Kubernetes, and wait for it to start.'
}

$Context = ($ContextOutput | Out-String).Trim()
if ($Context -ne 'docker-desktop') {
  throw "Expected Kubernetes context 'docker-desktop', but found '$Context'. Open Docker Desktop and enable Kubernetes."
}

$NodeOutput = & kubectl get node docker-desktop -o name
if ($LASTEXITCODE -ne 0) {
  throw "Cannot reach the Docker Desktop Kubernetes API. In Docker Desktop, confirm Kubernetes is enabled and wait until its status is Running. Then run 'kubectl get nodes' before retrying."
}

& kubectl wait --for=condition=Ready node/docker-desktop --timeout=5s | Out-Null
if ($LASTEXITCODE -ne 0) {
  throw "The docker-desktop Kubernetes node is not Ready."
}

& kubectl get namespace $Namespace -o name 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
  throw "Namespace '$Namespace' is missing. Create the local secret first using docs/LOCAL_KUBERNETES.md."
}

& kubectl -n $Namespace get secret ai-orch-secrets -o name 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
  throw "Secret '$Namespace/ai-orch-secrets' is missing. Create it first using docs/LOCAL_KUBERNETES.md."
}

Invoke-Checked 'Building API image' { docker build --pull -f api/Dockerfile -t "ai-orch-api:$Tag" . }
Invoke-Checked 'Building worker image' { docker build --pull -f worker/Dockerfile -t "ai-orch-worker:$Tag" . }
Invoke-Checked 'Building frontend image' {
  docker build --pull -f frontend/Dockerfile -t "ai-orch-frontend:$Tag" `
    --build-arg VITE_API_URL=http://localhost:3000 `
    --build-arg VITE_WS_URL=http://localhost:3000 .
}

foreach ($Image in @("ai-orch-api:$Tag", "ai-orch-worker:$Tag")) {
  $User = (& docker image inspect $Image --format '{{.Config.User}}').Trim()
  if ($LASTEXITCODE -ne 0 -or $User -ne '1000') {
    throw "Expected $Image to run as numeric user 1000, but Docker reports '$User'."
  }
}

Invoke-Checked 'Applying PostgreSQL and Redis' {
  kubectl -n $Namespace apply -f k8s/overlays/local/data-services.yaml
}
Invoke-Checked 'Waiting for PostgreSQL readiness' {
  kubectl -n $Namespace rollout status deployment/postgres --timeout=180s
}
Invoke-Checked 'Waiting for Redis readiness' {
  kubectl -n $Namespace rollout status deployment/redis --timeout=180s
}

& kubectl -n $Namespace delete job ai-orch-db-migrate --ignore-not-found
if ($LASTEXITCODE -ne 0) { throw 'Unable to remove the previous migration Job.' }

$Migration = Get-Content k8s/overlays/local/migration-job.yaml -Raw
$Migration = $Migration.Replace('ai-orch-api:local-v2', "ai-orch-api:$Tag")
$Migration | kubectl -n $Namespace apply -f -
if ($LASTEXITCODE -ne 0) { throw 'Unable to create the migration Job.' }

Invoke-Checked 'Waiting for database migration' {
  kubectl -n $Namespace wait --for=condition=complete job/ai-orch-db-migrate --timeout=180s
}

$MigrationLogLines = & kubectl -n $Namespace logs job/ai-orch-db-migrate
$MigrationLogExitCode = $LASTEXITCODE
# Native-command output is an array when the Job writes multiple lines. Join it
# before matching so one unrelated line cannot make a successful migration look
# like a failure.
$MigrationLogs = $MigrationLogLines | Out-String
if ($MigrationLogExitCode -ne 0 -or $MigrationLogs -notmatch 'Database migration completed successfully') {
  throw "Migration completed but did not report success. Inspect it with: kubectl -n $Namespace logs job/ai-orch-db-migrate"
}

$Rendered = (& kubectl kustomize k8s/overlays/local) -replace 'local-v2', $Tag
$Rendered | kubectl apply -f -
if ($LASTEXITCODE -ne 0) { throw 'Unable to apply local application resources.' }

Invoke-Checked 'Waiting for API rollout' {
  kubectl -n $Namespace rollout status deployment/ai-orch-api --timeout=180s
}
Invoke-Checked 'Waiting for worker rollout' {
  kubectl -n $Namespace rollout status deployment/ai-orch-worker --timeout=180s
}
Invoke-Checked 'Waiting for frontend rollout' {
  kubectl -n $Namespace rollout status deployment/ai-orch-frontend --timeout=180s
}

Write-Host "`nLocal deployment succeeded with image tag: $Tag" -ForegroundColor Green
Write-Host "Open two PowerShell windows and run:"
Write-Host "  kubectl -n $Namespace port-forward service/api-svc 3000:3000"
Write-Host "  kubectl -n $Namespace port-forward service/frontend-svc 8080:80"
Write-Host "Then open http://localhost:8080 and verify http://localhost:3000/api/ready"
