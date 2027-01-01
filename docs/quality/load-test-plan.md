# Load test plan (spec §7)

Use k6 or Locust for load generation, Playwright for browser flows, Prometheus/Grafana or
equivalent for saturation, and OpenTelemetry traces for bottlenecks. Prefer a dedicated
staging environment with representative synthetic data and mock LLM/tool providers for
reproducible load. Never load-test third-party services without authorization. Plan 01 is
simulation only: load tests always use the stub model (`docs/superpowers/plans/2026-12-31-agent-platform-roadmap.md`, conflict 2).

Scenarios requiring a hosted staging environment are `Blocked` until one exists (roadmap
conflict 3: the repository records no live Node API host; develop against Docker Compose).

| Scenario | Illustrative load profile | Pass condition / evidence | Status |
| --- | --- | --- | --- |
| Baseline smoke | 10 concurrent users, 5 minutes | No unexpected 5xx; traces and metrics complete | Executed locally 2026-12-30 (in-process): 1000 reads at 20 workers, 0 5xx — see `load-report-2026-12-30.md`. Hosted 5-minute variant still Blocked. |
| Nominal traffic | 100 active users, 30 minutes; mixed 60% reads / 25% edits / 15% runs | Core API p95 <= 500 ms; 5xx < 1%; no lost writes | Blocked — needs hosted staging environment |
| Peak traffic | 500 active users, 15 minutes; 2x expected peak RPS | Graceful throttling, no cascading failure, queue bounded | Blocked — needs hosted staging environment |
| Spike | 0 to 500 active users in 60 seconds, hold 5 minutes | No tenant leak; autoscaling/backpressure recovers | Local ramp executed 2026-12-30 (1→50 concurrent readers, 0 errors, graceful latency growth; run limiter 429s under burst). Hosted 500-user spike Blocked — needs hosted staging environment. |
| Soak | 100 active users, 8 hours | No unbounded memory, queue or connection growth | Local 45 s soak executed 2026-12-30 (35,200 reads, 0 errors, heap oscillates with GC, no unbounded growth). 8-hour hosted soak Blocked — needs hosted staging environment and paid hosting decision. |
| Agent executions | 100 concurrent mock-provider runs; 10% tool failures | Correct retries, idempotency and final statuses | Partially executed locally 2026-12-30: 30 concurrent submissions — 10 accepted, 20 throttled 429, 0 5xx; details readable. 100-run + tool-failure matrix still Blocked on hosted staging. |
| Graph collaboration | 25 concurrent editors per workspace in a controlled test | No silent overwrite; conflicts surfaced/resolved | Partially executed locally 2026-12-30: 10 writers × 10 revision-chasing PUTs — 10 applied, 90 explicit 409s, revision advance equals applied count (no lost writes). 25-editor browser collaboration still Blocked on hosted staging. |
| Deployments | 20 simultaneous sandbox installs/rollbacks | No orphaned resources; correct audit events | Blocked — deployment adapters are Plan 08 |
| Knowledge ingestion | 100 files totaling 1 GB in staging | Queue and storage quotas enforced; jobs recover | Blocked — knowledge ingestion is Plan 05; needs staging |
| Fault injection | Kill worker, expire token, drop DB/queue link, slow provider | Recovery within defined RTO; no duplicate side effects | Partially executed locally 2026-12-30: 7/7 deterministic probes pass (401 unauthenticated, 404 cross-tenant ×2, 400 invalid manifest with agent unchanged, 404 missing/unknown). Worker-kill, SSE-drop, DB-link and slow-provider injections remain Blocked on hosted staging. |

## Execution checklist (spec §7, tracked in final-acceptance)

- Synthetic tenants, agents, templates, manifests, tool connections, documents and trace
  events; isolate test credentials.
- Arrival rates and concurrency measured separately (actual RPS, sessions, queue depth,
  CPU, memory, DB connections, retries, cost).
- Warm-cache and cold-cache runs; feature flags on/off; deployment adapters.
- Inject 429, 5xx, timeouts, malformed tool output, websocket/SSE disconnect, network
  partitions and worker restarts.
- Retry limits, circuit breakers, queue dead-letter handling, cancellation, idempotency
  and human approval expiry validated.
- Tenant isolation, audit completeness and zero duplicate purchases/bookings asserted even
  during retries and failover.
- Machine-readable reports, plots, traces, bottleneck analysis, tuning changes and a
  rerun comparison published.
- RPO/RTO verified through restore drills (proposed initial targets: RPO <= 15 min and
  RTO <= 60 min for control-plane data, subject to architecture approval) — a restore drill
  against a real backup remains Blocked until a hosted backup exists.
