# DevOps Engineer Assessment Tasks Report

**Project:** CatalystLab — isolated DevOps assessment implementation
**Assessment scope:** `devops-assessment/`, `scripts/system_health.sh`, associated CI workflow, and delivery documentation
**Report date:** 2026-12-17
**Evidence boundary:** This report describes repository artifacts and validation recorded in the project runbook. It does not claim cloud deployment, registry publication, or local container/cluster execution where those were not performed.

## Executive summary

The assessment deliverables have been implemented as an isolated subproject so the existing CatalystLab application and production contract remain unchanged. The assessment service provides the requested HTTP endpoints, container and Compose assets, CI quality/security checks, Terraform configuration, Kubernetes manifests, a local observability stack, and a Linux health collector.

The checked-in configuration and automated/static tests provide substantial evidence of implementation. Some environment-dependent acceptance evidence remains outstanding: Docker/Compose image execution, live dashboard and alert verification, Kubernetes rollout/rollback, Terraform CLI validation against the selected tool version, GitHub Actions execution on this commit, GHCR publication, and any AWS deployment. No AWS resources were created, and no cloud spend or production readiness is asserted.

## Task report

| Assessment area | Status | Deliverables and evidence | Remaining validation / notes |
|---|---|---|---|
| **1. Application and containerization** | **Implemented; runtime validation pending** | Isolated HTTP service in `devops-assessment/src/` with `/`, `/health`, and `/metrics`; structured logging, configuration and graceful shutdown; endpoint/config/shutdown tests; multi-stage non-root image in `devops-assessment/Dockerfile`; `.dockerignore`; Compose definition and container tests. | Docker is unavailable in the validation environment. Image build, actual image size, container health transition, resource-limit behavior and runtime smoke checks were not observed. |
| **2. GitHub Actions CI/CD** | **Implemented; hosted run dependent** | `.github/workflows/devops-assessment.yml` contains assessment CI, test/typecheck/build/coverage gates, container and workflow checks, plus a Trivy JSON finding policy/reporting script at `scripts/check-trivy-results.mjs`. GHCR publishing is opt-in via workflow dispatch and restricted to trusted main context. | No claim is made that every hosted action completed successfully for this report. Trivy has previously reported CRITICAL findings in a CI run; the exact underlying finding was not retrieved. The gate was retained rather than weakened. GHCR publication was not requested/performed. |
| **3. Terraform / AWS** | **Configuration implemented; cloud validation not performed** | Terraform modules and examples under `devops-assessment/terraform/` cover network, compute, IAM, logging, environment inputs and backend guidance. | Terraform CLI validation/plan/apply were not performed here. No AWS resources, S3 backend, EC2 deployment, CloudWatch logs, cost estimate, or successful apply are claimed. AWS actions may incur charges and require explicit authorization. |
| **4. Kubernetes** | **Manifests implemented; cluster execution pending** | Kustomize base and local overlay under `devops-assessment/k8s/` include workload/service/configuration, probes, security context, resources, autoscaling and operator instructions. | Docker/Kubernetes tooling and a cluster were unavailable. Apply, readiness, HPA operation, rollout and rollback were not exercised. HPA requires metrics-server. |
| **5. Observability** | **Configuration implemented; live-stack validation pending** | `devops-assessment/observability/` contains Compose and configuration for Prometheus, Grafana, Loki, Grafana Alloy, Node Exporter and cAdvisor, plus provisioned dashboards/alerts and explanatory documentation. Static observability tests and `scripts/test-observability.mjs` are part of the validation commands. | No Docker runtime was available to verify scraping, log ingestion, dashboards, alert firing or the error-investigation walkthrough. The Docker socket mount is a sensitive host boundary; see the observability README. |
| **6. Linux automation** | **Implemented; host-specific installation not exercised** | `scripts/system_health.sh` supports text/JSON output, thresholds, logging and rotation; `scripts/system-health/` contains tests, cron and systemd examples. ShellCheck is included in the documented checks. | Collector tests and ShellCheck can be run locally; systemd/cron installation depends on the target host and was not performed as a production service. |
| **7. Documentation and evidence** | **Implemented** | `docs/DEVOPS_ASSESSMENT_RUNBOOK.md` provides architecture, prerequisites, commands, deployment/rollback procedures, security boundaries and validation limits. `devops-assessment/k8s/README.md`, `devops-assessment/observability/README.md`, and the architecture diagram provide subsystem detail. | No fabricated screenshots, measured image size, AWS pricing, cloud apply evidence or live service results are included. |

## Security and operational notes

- The assessment is isolated under `devops-assessment/`; its endpoints and infrastructure do not replace the primary CatalystLab app.
- Image scanning is configured to enforce the CRITICAL policy. Historical scan failures must be triaged from the actual scanner output; they are not evidence that the policy should be relaxed.
- GHCR publication is opt-in. Fork/untrusted pull-request code must not receive deployment credentials.
- Terraform deployment is optional and potentially billable. Review costs and get explicit approval before provisioning anything.
- Kubernetes secrets, Terraform state, environment files and cloud credentials must not be committed.
- Grafana is documented as loopback-bound by default. Prometheus, Loki and other monitoring services should remain internal unless a reviewed access-control design is added.
- Local configurations and static checks are not substitutes for runtime, hosted CI, cloud or production validation.

## Validation summary

Recorded root-project validation includes `npm run ci` passing after the recent application CSP change. Assessment validation commands are documented in `docs/DEVOPS_ASSESSMENT_RUNBOOK.md`; run them in the relevant environment before treating the corresponding runtime/deployment criteria as verified:

```sh
cd devops-assessment
npm ci
npm test
npm run test:observability
npm run typecheck
npm run build
cd ..
bash scripts/system-health/test_system_health.sh
shellcheck -x -P scripts/system-health scripts/system_health.sh scripts/system-health/test_system_health.sh
```

Docker/Compose, Terraform CLI, Kubernetes cluster, hosted GitHub Actions, GHCR and AWS validations remain environment-dependent and are not represented as successful in this report.

## Overall assessment

**Repository implementation: strong coverage across all seven task areas.**
**End-to-end operational proof: incomplete for environment-dependent tasks.**

The next evidence-producing steps are to run Docker/Compose smoke tests, exercise the local Kubernetes rollout and rollback, validate Terraform with the prescribed CLI in backend-disabled mode, and review the latest Trivy report. Any GHCR publication or AWS apply should remain separately authorized and explicitly cost-reviewed.
