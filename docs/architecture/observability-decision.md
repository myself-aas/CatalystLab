# Observability and governance decision (WS-10, mock core)

Date: 2026-12-31 · Status: accepted · Scope: traces, metrics, alerts,
audit views, retention, export and deletion (spec WS-10, §11/§13/§16.7,
Appendix 9 §6–7, roadmap Plan 09).

## Decision

1. **Derivation over pipelines.** Plans 01–08 already write durable
   ledgers (execution runs, run events, tool calls, approvals, audit
   events, deployment jobs/outbox, evaluation runs). Plan 09 adds no
   telemetry pipeline: traces are *derived* from the run ledger into
   OTLP/JSON-shaped payloads, metrics are *computed on read* from the
   same rows, and alerts are threshold rules evaluated over those
   metrics. The only new table is `alert_occurrences` (migration 013) —
   the record of an alert having fired, not a new telemetry stream.
2. **No fabricated metrics (WS-10 gate).** Every number comes from
   ledger rows in the window; empty windows report `sampled: 0`
   alongside zeros instead of estimates. Percentiles are computed over
   finished runs only. Simulation runs are labelled simulation runs —
   tokens are reported as tokens, never converted to currency.
3. **Traces redact by default.** Span attributes pass an allowlist;
   detail payloads are scrubbed for secret-shaped keys and
   credential-shaped values before leaving the server. The export is a
   per-run replay artifact with the same tenant checks as the run
   itself (spec §11: per-run replay with access controls).
4. **Alerts cite their evidence.** Each of the six rules records the
   metric values that fired it. Evaluation is idempotent per open
   occurrence (no duplicates), auto-resolves when the condition clears,
   and requires editor+ to acknowledge. The roadmap exit gate —
   synthetic incidents fire each alert — is met by seeding ledger rows
   in tests, one incident per rule.
5. **Retention and erasure respect immutability.** Published agent
   versions are append-only by trigger (Plan 01); operational ledgers
   are not. Retention purge therefore deletes *leaf detail* rows
   (`run_events`, `run_tool_calls`, `approvals`) for terminal runs past
   cutoff and keeps run summaries. Erasure (owner-only, typed
   confirmation) purges operational ledgers in FK order and archives
   the agent; immutable version snapshots survive by design and the
   agent becomes inaccessible, which the endpoint states plainly.
6. **Agent-scoped, like everything else.** Observability surfaces
   resolve tenancy through the agent exactly like sibling APIs.
   Workspace-wide aggregation and organization-administration UI are
   deferred slices (memberships exist from Plan 01; no admin surface
   ships here). A real OTLP collector endpoint is likewise deferred —
   derived payloads are collector-ready, but nothing is shipped to one.

## SLO registry honesty

`docs/operations/observability.md` reproduces the Appendix 9 §6 gates
as *proposed* targets with their measurement methods. They are not
measured baselines: load, soak, and device rows remain Plan 10 /
staging evidence, and several remain `[!]` below.

## `[!]` disposition inventory (audited 2026-12-31)

Full table in the Plan 09 doc. Headlines: live providers (embeddings,
LLM judge, model streaming, live MCP, genui generation), real install
destinations, pentest, manual AT sessions, reference-laptop fps,
canary/sign-offs, and the literal 1 GB load test stay blocked on
credentials, hosts, devices, or named people. Three moves are recorded
instead of re-labelling: (a) a reversible Supabase-branch staging leg
for migrations 001–013 is attempted in Plan 09 T6 (entitlement failure
stops and records; default branch untouched); (b) A4 JWT JWKS
hardening is code-only and queued as the immediate follow-on slice —
today's `getUser()` verification is fail-closed but makes a provider
call per request with no issuer/audience pinning; (c) PDF/DOCX
parsers, Firefox/WebKit matrices, the offline reconciliation journey,
and generic server idempotency keys are unblocked code slices queued
after Plan 09.

## Deferred / blocked

- OTLP collector delivery, sampling, and trace storage beyond the run
  ledger; metrics2/Timeseries store (DuckDB/Parquet considered by spec
  WS-10 *after baseline* — baseline is these ledger reads). Resolved
  2027-01-01: `analytics-decision.md` keeps ledger reads and records
  the five measured triggers (T1–T5) that would reopen an OLAP pilot.
- Workspace-wide aggregation, organization administration UI/RBAC
  surfaces, billing meters (cost stays token counts).
- Scheduled retention sweeps and alert notification routing (evaluate
  and ack are operator-driven in the mock core; occurrences are the
  record).
- Real Supabase staging installs of agent artifacts (needs destination
  + explicit go-ahead; branch-leg schema evidence only).
