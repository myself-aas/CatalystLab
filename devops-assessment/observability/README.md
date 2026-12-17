# Local observability stack

The isolated stack builds and runs the assessment app alongside Prometheus, Grafana, Loki, Grafana Alloy, Node Exporter, and cAdvisor. Docker Compose is optional; it neither changes the root application's startup nor contacts a cloud service.

```sh
cd devops-assessment
export GRAFANA_ADMIN_USER=admin
read -rsp 'Grafana password: ' GRAFANA_ADMIN_PASSWORD; export GRAFANA_ADMIN_PASSWORD; echo
# Optional: set GRAFANA_BIND_ADDRESS (defaults to 127.0.0.1).
docker compose -f observability/compose.yaml config
docker compose -f observability/compose.yaml up --build -d
```

Visit `http://127.0.0.1:3001`. Prometheus, Loki, Alloy, Node Exporter and cAdvisor are reachable only over the Compose network; the only published endpoint is Grafana, bound to loopback by default. Do not change `GRAFANA_BIND_ADDRESS` to a public interface without a TLS reverse proxy and access controls. On shutdown: `docker compose -f observability/compose.yaml down`; named data volumes remain unless explicitly removed.

## Pinning and updates

Service images use explicit release tags to keep local setup understandable. Tags can be retargeted; no verified digest metadata is available in this workspace, so they are not claimed as immutable pins. Before relying on this stack in a controlled environment, resolve and commit each image's registry digest. For updates, check upstream release/security notes, update one compatible version at a time, run `docker compose ... config`, test startup and dashboards, then retain the known-good tags until verified. The assessment environment has no Docker Compose, so no image pull or live validation is performed here.

## Access and data notes

- Grafana admin credentials are mandatory Compose interpolations; the stack fails configuration when unset. Supply them through the shell or a protected local env file excluded from version control. Never commit credentials.
- The monitoring bridge is internal: containers have no external network egress from that network.
- Node Exporter mounts host `/proc`, `/sys` and root read-only; cAdvisor mounts host runtime and Docker metadata read-only and runs without `privileged`. Confirm compatibility with your host's container runtime.
- Alloy requires Docker socket discovery. A read-only socket mount prevents filesystem writes to the socket, **but does not remove Docker API authority**: clients can request privileged operations through the daemon. Run this only on a trusted local machine, and remove Alloy/socket access if container log collection is not required.
- Loki retains seven days and Prometheus fifteen days; both use named local volumes. Data is local and unencrypted at rest by default.
- Alert thresholds are starter examples for a single local host. Low traffic makes error ratios noisy; the rule includes a request-rate floor. Disk alert considers filesystems exported by Node Exporter, and container memory alert is meaningful only when a hard memory limit is configured.
- Logs index only the bounded `service` and `level` fields. Route is structured metadata, and request paths, query strings, IDs, and messages remain log content. Avoid putting secrets or personal data in application logs.

## Dashboards and alerts

Provisioning loads Application (request rate, 5xx ratio, p50/p95/p99 latency and Loki logs), Host (CPU, memory, disk, network) and Containers (CPU, memory, memory/limit) dashboards. Four Prometheus rules cover app scrape absence, high error ratio, high host disk, and container memory near limit. Panel queries are aligned to this assessment app's `http_requests_total` and `http_request_duration_seconds` metric names; verify against live data when Docker is available.
