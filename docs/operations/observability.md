# Observability and governance (Plan 09, WS-10 mock core)

How traces, metrics, alerts, audit, retention, export and erasure work
in the Agent Studio control plane, and the SLO registry they are
measured against. Decision record:
`docs/architecture/observability-decision.md`.

## Principles

- **Derivation, not pipelines.** Every surface below is computed on
  read from ledgers the control plane already writes (runs, run events,
  tool calls, approvals, audit events, deployment jobs, evaluation
  runs). There is no telemetry agent, no collector, and metrics
  pipeline to operate in the mock core.
- **No fabricated metrics (WS-10 gate).** Empty windows report
  `sampled: 0` next to zeros. Percentiles cover finished runs only.
  Token usage is reported as tokens — never dressed up as currency.
- **Redact by default.** Trace attributes pass an allowlist; detail
  payloads are scrubbed for secret-shaped keys/values. Exports never
  query connections or secret material at all.
- **Simulation is labelled.** Runs in this control plane are
  simulation-mode executions; metrics describe those runs honestly
  rather than implying live provider behaviour.

## SLO registry (proposed gates, not measured baselines)

Reproduced from spec Appendix 9 §6. These are *proposed initial
release gates* to validate against real deployment topology — none of
them is measured yet. Evidence rows land in Plan 10 (§7 load/soak) and
the `[!]` notes in the checklist.

| Area | Proposed gate | Intended measurement |
| --- | --- | --- |
| Web vitals | LCP ≤ 2.5 s; INP ≤ 200 ms; CLS ≤ 0.1 at p75 | Real-user monitoring by device and route |
| Studio interaction | p95 click-to-feedback ≤ 150 ms for local UI actions | Playwright traces / Performance API |
| Canvas navigation | ≥ 50 fps at 100 nodes on reference laptop; no stall > 200 ms | Chrome performance trace (`[!]` — needs the named laptop) |
| Autosave | p95 acknowledgement ≤ 1 s at nominal load; no lost edits | Browser + API traces |
| Core API | p95 ≤ 500 ms, p99 ≤ 1 s excluding model calls | k6 + OpenTelemetry (Plan 10) |
| Agent orchestration | p95 overhead ≤ 300 ms before provider response | Server traces, provider spans separated |
| Streaming | First streamed event p95 ≤ 2 s excluding model startup | Synthetic streaming tests |
| Availability | ≥ 99.9% monthly for the control plane after production hardening | SLO dashboard + incident records |
| Error rate | < 1% 5xx under nominal load; zero data-integrity failures | Load test + audit verification |
| Deployment | ≥ 99% successful verified installs in supported test environments | Adapter E2E runs (staging leg `[!]`) |

Tracked operationally today (spec §11), from ledger reads: agent task
completion (run status mix), tool error rate, approval frequency and
staleness, response latency p50/p95, tokens per run, deployment success
and failed installations, rollback counts. Rollback *time* needs a
deployment-step timing source and is tracked as step counts until then.

## Traces

`GET /:id/observability/traces/:runId` derives an OTLP/JSON-shaped
trace from the run ledger: one root span (`agent.run`), one span per
run event, per tool call, and per approval, with deterministic ids
(content-hashed from run/span identity), parentage to the root, and
allowlisted attributes. Status codes follow OTel (0 unset, 1 ok,
2 error). This is a per-run replay export (spec §11), not a collector
stream — delivery to a real OTLP endpoint is a deferred slice.

Redaction: attribute keys are allowlisted per span kind; free-form
detail entries pass `redactDetail`, which replaces values under
secret-shaped keys (`secret`, `token`, `password`, `apiKey`,
`authorization`, `cookie`, …) and credential-shaped strings
(`sk-…`, `sb_…`, JWT-prefixed, `Bearer …`) with `[redacted]`.

## Metrics

`GET /:id/observability/metrics?windowHours=24` (default 24, clamped
1–720) returns windowed RED + saturation proxies for one agent:

- **Rate/errors:** runs started in window by status; error rate over
  terminal runs; tools called/failed and tool failure rate.
- **Duration:** p50/p95 run duration over finished runs in window.
- **Saturation:** currently queued runs, running runs with expired
  leases (stuck), waiting-approval runs and how long the oldest has
  waited (approval queue is the mock core's backpressure signal).
- **Usage:** tokens used in window and per finished run.
- **Deployments:** jobs by state in window; verified-success share.
- **Evaluation:** latest completed pass rate and run counts.

`now` is injectable in tests and service calls; every cutoff uses it.

## Alerts

Six rules, evaluated on demand (`POST /:id/observability/alerts/evaluate`,
editor+). Each firing rule persists an `alert_occurrences` row
(migration 013) carrying the metric evidence; re-evaluation never
duplicates an open occurrence and resolves rows whose condition
cleared. Operators acknowledge with `POST …/alerts/:id/ack`.

| Rule | Severity | Fires when |
| --- | --- | --- |
| `run_error_rate_high` | critical | ≥4 sampled terminal runs in window and error rate > 25% |
| `run_duration_p95_high` | warning | ≥3 finished runs and p95 duration > 30 s |
| `runs_stuck` | critical | any running run past its lease, or queued > 1 h |
| `approvals_stale` | warning | any run waiting on approval > 1 h |
| `tool_failure_rate_high` | warning | ≥5 tool calls in window and failure rate > 30% |
| `deployment_failures` | critical | ≥2 failed deployment jobs in window |

Thresholds are starting points for the simulation control plane, not
the Appendix-9 SLOs; tightening them belongs with Plan 10 evidence.
Runbooks: `docs/operations/runbooks/`.

Notifications (PagerDuty/Slack/email) are out of scope for the mock
core — occurrences are the record; routing is a deferred slice.

## Audit view

`GET /:id/observability/audit?limit=50` lists audit events for the
agent (targeted at the agent or carrying its id in detail), newest
first, clamped to 200. Every mutation surface writes these rows;
deployment transitions additionally write outbox events (Plan 08).

## Retention, export, erasure

- **Retention purge** (`POST …/retention/purge`, editor+): deletes
  leaf detail rows — `run_events`, `run_tool_calls`, `approvals` — for
  terminal runs finished before the cutoff (default 90 days). Run
  summaries, evaluations, deployments and immutable version snapshots
  survive. Counts are returned and the purge itself is audited.
- **Export** (`GET …/export`): one JSON bundle — agent identity and
  draft, published versions with manifests, deployment jobs +
  installations, run summaries, evaluation runs, audit tail.
  Connections and secret material are never queried, so they cannot
  leak into the bundle.
- **Erasure** (`POST …/erase`, owner-only, body `{confirm: "ERASE"}`):
  purges operational ledgers in FK order (deployments, alerts,
  evaluations, knowledge/memory data where present, run ledgers),
  then archives the agent. Immutable published versions and profile
  snapshots are retained by design (append-only trigger, Plan 01) —
  the agent row stays but is inaccessible. A residual audit row
  records the erasure counts.

## Dashboard

The editor's Observability panel (below Deployments) renders the
metrics above, the alert list with evaluate/acknowledge, the audit
tail, a per-run trace viewer, and the retention/export/erasure
controls. Viewer role is read-only throughout; the server enforces it
regardless of what the panel shows.
