# DevOps assessment delivery and runbook

This work is isolated under `devops-assessment/` and `scripts/system_health.sh`; the CatalystLab app contract and normal development workflow remain unchanged. The assessment service is a small HTTP app on port 3000 with `/`, `/health`, `/metrics`, structured Pino JSON request logs, and version metadata.

## Architecture and status

Solid paths below are implemented locally. Dashed paths are optional and have not been applied or published.

```mermaid
flowchart LR
  Dev[Developer] --> PR[Pull request CI]
  PR --> Checks[Tests / lint / coverage / image scan]
  Checks --> Image[OCI image build]
  Image --> Compose[Optional local Compose]
  Compose --> App[Assessment app :3000]
  App --> Prom[Prometheus]
  Node[Node Exporter] --> Prom
  Cadvisor[cAdvisor] --> Prom
  App -. JSON container logs .-> Alloy[Grafana Alloy]
  Alloy --> Loki[Loki]
  Prom --> Grafana[Grafana :3001 loopback]
  Loki --> Grafana
  App -. local image / rollout .-> K8s[Optional local Kubernetes]
  Image -. opt-in GHCR publish .-> GHCR[GHCR]
  GHCR -. optional, billable infrastructure .-> EC2[AWS EC2]
```

| Path | Evidence in this checkout | Limit |
| --- | --- | --- |
| Service and CI contracts | Typecheck/build/tests and static workflow checks | GitHub Actions itself has not run here |
| Docker image and Compose observability | Dockerfile, Compose, dashboards and YAML/policy tests | No Docker/Compose installed; image, dashboards, logs and runtime are unverified |
| Terraform | Static policies and HCL parser checks | Terraform CLI unavailable; no cloud init/plan/apply |
| Kubernetes | Manifest policy tests | No `kubectl`, `kind`, or cluster; no rollout/undo proof |
| GHCR/AWS | Opt-in CI configuration only | Not published or deployed; credentials/funding intentionally not assumed |

No measured container image size, live dashboard screenshot, target-health result, or end-to-end error-investigation evidence is available. Do not treat configuration tests as runtime proof.

## Prerequisites and local service

- Node.js 24.24.0 is used by CI and the assessment image; Node.js 20 or newer is declared by the assessment package.
- Docker Engine and Docker Compose v2 are needed for image/Compose procedures.
- Optional local Kubernetes: kind, minikube or another cluster with `kubectl`; metrics-server is needed for HPA.
- Terraform CLI version is constrained by `devops-assessment/terraform/versions.tf`; Terraform commands below are validation-only and make no AWS resources.

```sh
cd devops-assessment
npm ci
npm test
npm run test:observability
npm run typecheck
npm run build
npm run dev          # http://localhost:3000; Ctrl-C to stop
```

The application routes and metric names are covered in `devops-assessment/src/` and tests. A test server does not publish any endpoint to the internet.

## Container image

Build and run the assessment image without publishing it:

```sh
cd devops-assessment
docker build -t devops-assessment:local .
docker run --rm --name assessment-app -p 127.0.0.1:3000:3000 devops-assessment:local
# In another shell: curl -fsS http://127.0.0.1:3000/health
# Stop with Ctrl-C, or: docker stop assessment-app
```

The image uses a Debian slim Node runtime rather than distroless: the smaller distroless footprint was traded for familiar CA/runtime behavior and easier local diagnosis. Runtime is non-root, multi-stage and health checked. CI scans the built image and fails on fixable CRITICAL findings; the scan has not run locally because Docker is unavailable.

## Local observability

See [`devops-assessment/observability/README.md`](../devops-assessment/observability/README.md) for network boundaries, data retention, update procedure and the Docker socket authority warning.

```sh
cd devops-assessment
export GRAFANA_ADMIN_USER=admin
read -rsp 'Grafana password: ' GRAFANA_ADMIN_PASSWORD; export GRAFANA_ADMIN_PASSWORD; echo
docker compose -f observability/compose.yaml config
docker compose -f observability/compose.yaml up --build -d
# Grafana only: http://127.0.0.1:3001
# Shut down containers, keep named data volumes:
docker compose -f observability/compose.yaml down
```

Grafana is loopback-bound by default; Prometheus, Loki, Alloy, Node Exporter and cAdvisor have no host-published ports. Application, Host and Containers dashboards are provisioned automatically. The stack's service tags are versioned but mutable; the README describes digest pinning before controlled use. Do not publicly expose Grafana or mount the Docker socket on an untrusted host. Loki and Prometheus data are local and unencrypted at rest by default.

## Health collector

The dependency-light Bash collector reads host procfs and `df`, prints text by default, supports `--json` when Python 3 is installed, returns 0 healthy / 1 threshold warning / 2 invalid or collection failure, and rotates its configured log at 1 MiB across five backups.

```sh
bash scripts/system_health.sh --help
bash scripts/system_health.sh --cpu 85 --mem 85 --disk 80 --log /tmp/health_log.txt
bash scripts/system_health.sh --json --log /tmp/health.jsonl
bash scripts/system-health/test_system_health.sh
shellcheck -x -P scripts/system-health scripts/system_health.sh scripts/system-health/test_system_health.sh
```

Install `scripts/system-health/system-health.service` and `.timer` only after adjusting the absolute installation path and reviewing the host's systemd hardening compatibility. Enable with `systemctl enable --now system-health.timer`; inspect `systemctl list-timers` and `journalctl -u system-health.service`. `cron.example` is an alternative five-minute schedule. Set log directory ownership and retention before enabling either scheduler.

## Terraform (validation only)

Terraform EC2 is optional and can incur charges. There is no default apply, credential setup, or remote backend provisioning. Read `devops-assessment/terraform/backend/README.md`, validate the chosen region, ingress and image, then use only:

```sh
terraform -chdir=devops-assessment/terraform fmt -check -recursive
terraform -chdir=devops-assessment/terraform init -backend=false
terraform -chdir=devops-assessment/terraform validate
```

Do not run `plan` or `apply` without explicit authorization, funding and an approved account. No claim of AWS readiness is made until CLI validation and a deliberate review occur. A real instance, volumes, logs and egress may all cost money; Free Tier availability depends on account, region and date. For any approved use, estimate each selected resource using the AWS Pricing Calculator for the target region, usage hours, storage, traffic and retention immediately before provisioning; no dated AWS estimate is asserted here.

## Local Kubernetes

See `devops-assessment/k8s/README.md` for the local overlay, secret guidance, HPA prerequisite and EKS delta. An example lifecycle after installing a cluster and building/loading the local image:

```sh
kubectl apply -k devops-assessment/k8s/overlays/local
kubectl -n devops-assessment rollout status deployment/assessment-app
kubectl -n devops-assessment port-forward service/assessment-app 8080:80
# Verify from another shell: curl -fsS http://127.0.0.1:8080/health
kubectl -n devops-assessment rollout undo deployment/assessment-app
kubectl delete -k devops-assessment/k8s/overlays/local
```

The commands are an operator procedure, not evidence they ran in this environment. HPA needs metrics-server, and local clusters may need an image load command (`kind load docker-image ...` or equivalent). No secret payload is required by this app; never put fake credentials in manifests.

## CI, security and release boundaries

`.github/workflows/devops-assessment.yml` runs PR quality gates with read-only permissions and a CRITICAL image-vulnerability gate. GHCR publication is an explicit workflow dispatch input, requires trusted main context and package permission. OCI tags include commit and semantic version. There is no AWS deploy job. Do not use `pull_request_target` to expose credentials to fork code; use the existing workload/action permissions as the reviewed baseline, and periodically validate pinned action SHAs.

Container Compose uses an internal bridge and read-only host mounts; read-only Docker socket access still grants substantial Docker API authority. Metrics use bounded method/route/status labels; log routes are structured metadata rather than Loki index labels. Avoid putting secrets, request IDs or personal data in metric labels or logs. The alert rules are local single-host starter thresholds, not a paging policy: high error ratio requires minimum request volume; low-traffic ratios are noisy; memory alert only makes sense with hard container limits.

## Cost assumptions and AI disclosure

Local development/testing assumes existing hardware and existing free tools and has **$0 incremental cloud spend**; this is not a claim that hardware, internet, or electricity has no cost. Optional AWS is unpriced and potentially billable; use the dated calculator method above rather than assuming a free tier. No cloud resources were created, no GHCR package was published, and no cloud spend was incurred by this work.

AI assistance was used to implement and review this assessment repository work. All test results and runtime limitations in this runbook are reported as observed; no human-only-work claim is made.

## Final local acceptance commands

```sh
# Root CatalystLab existing behavior
git diff --check
npm run ci
npm run sec:secrets

# Assessment service and contracts
cd devops-assessment
npm ci
npm test
npm run test:observability
node ../scripts/test-observability.mjs
npm run typecheck
npm run build
cd ..
bash scripts/system-health/test_system_health.sh
shellcheck -x -P scripts/system-health scripts/system_health.sh scripts/system-health/test_system_health.sh
```

Docker Compose validation/build/smoke, Terraform CLI validation, Kubernetes schema/rollout validation and actual GH Actions remain environment-dependent and were not executed here.
