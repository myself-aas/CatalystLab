# Agent Platform 09: Observability and governance — traces, RED/USE metrics, alerts (master WS-10, mock core) Implementation Plan

**Goal:** Deliver WS-10's remaining slice as an executable mock core (roadmap Plan 09): OpenTelemetry-compatible trace derivation from the durable run ledger, RED/USE metrics computed on read from real ledger rows (WS-10 gate: no fabricated metrics), threshold alerts with persisted occurrences proven by synthetic incidents, an audit view, retention purge of leaf ledgers, agent export, and owner-confirmed operational erasure — plus `docs/operations/observability.md` with the Appendix-9 SLO registry and eight scenario runbooks. Everything stays inside the control plane: derivation and evaluation are pure reads over tables Plans 01–08 already write; the only new table is `alert_occurrences` (migration 013). No telemetry leaves the system; there is no collector and none is claimed.

**Architecture:** New service `server/agents/observability.ts` (agent-scoped like every sibling panel surface; tenant resolution identical: membership via agent, cross-workspace 404, viewer read-only, mutations editor+, erasure owner-only). `buildRunTrace` derives OTLP/JSON-shaped spans (root run span + event/tool/approval spans, deterministic ids, allowlist-redacted attributes) from `execution_runs`/`run_events`/`run_tool_calls`/`approvals`. `getAgentMetrics` computes windowed RED (rate, error rate, p50/p95 duration, tokens) and saturation proxies (queued/stuck/stale-approval counts) plus deployment success and latest evaluation pass rate — all from rows, empty windows reporting explicit sampled counts of zero. `evaluateAlerts` runs six threshold rules over the same metrics inputs and persists/resolves `alert_occurrences` (migration 013) in one tx; `acknowledgeAlert` tracks operator response. Retention purge deletes leaf detail rows (`run_events`, `run_tool_calls`, `approvals`) for terminal runs past cutoff — run summaries survive, immutable version snapshots are never touched (the agent_versions immutability trigger is a design constraint, recorded in the ADR). Export assembles a redacted JSON bundle (agent, versions, deployments, run summaries, evaluation summaries, audit tail; connections/secrets are never queried). Erasure is owner-only with typed confirmation, FK-ordered purge of operational ledgers, then archive + a residual audit row. Routes under `/:id/observability…`; `ObservabilityPanel` (lazy, bundle-budget lesson from Plan 08) mounts below `DeployPanel`.

**Tech Stack:** TypeScript 6, Express (existing agents router), drizzle-orm over PGlite/Postgres, zod strict bodies. No new dependencies; no OTLP SDK — the export shape is derived in-process.

**Spec:** `docs/CatalystLab Technical Specification.md` WS-10 (gate: no fabricated metrics, no cross-tenant leakage), §11 (track completion/error/latency/cost/deployment success; OTel-compatible traces, redact by default, per-run replay), §12/§16.7 (dashboards, regression alerts), Appendix 9 §6 (proposed SLO gates — reproduced as proposed, not measured), A13/roadmap Plan 09 row (exit gate: synthetic incidents fire each alert; redaction tests pass). Checklist WS-10 + PRIVACY gate row (analytics minimization lands here).

**Depends on:** Plans 01–08 merged (run ledger + events + tool calls, audit events, deployment ledger/outbox, evaluation runs). Flag: everything behind `AGENT_STUDIO_ENABLED` + auth like sibling agent routes.

**Exit gate:** migration 013 applies twice cleanly (harness); trace tests (span derivation, parentage, deterministic ids, redaction corpus incl. secret-shaped keys/values); metrics tests (window math from seeded rows, empty-window honesty, injected clock); alert tests (each of the six rules fires on its synthetic incident and stays silent on healthy data; ack/resolve lifecycle; no duplicate open occurrence per rule); retention/export/erasure tests (counts returned, FK-safe ordering, cross-agent rows untouched, owner-only + confirmation, archive residual); route tests (flag/auth/body matrices); panel tests; browser leg in CI (metrics visible, evaluate alerts runs); eight runbooks + observability.md; registers flipped. Real collector/export pipelines and organization-admin UI explicitly **not** claimed.

## `[!]` disposition inventory (whole-roadmap, audited 2026-12-31)

Every blocked item in the registers, with its disposition under Plan 09. "Still blocked" means a person/host/credential/device is genuinely required; nothing below is re-labelled done without evidence.

| Item (register) | Disposition |
| --- | --- |
| WS-10 live-model evaluation, embeddings/vector retrieval (Plan 05) | Still blocked [!] — needs provider credentials + API host outside the sandbox allowlist |
| WS-10 PDF/DOCX ingestion (Plan 05) | Not blocked on credentials; parser deps are the work — scheduled as its own slice after Plan 09, not folded in |
| WS-10 literal 1 GB ingestion load test (Plan 05) | Still blocked [!] — host/storage; quota rules already enforced + tested at mock scale |
| WS-09 real staging installs (Plan 08) | Still blocked [!] — needs a destination host; Supabase Edge Functions *could* host a webhook target, but creating functions in the live project + a real probe implementation is a separate explicit go-ahead |
| Live model streaming (Plan 06), live genui generation (Plan 07), live MCP remainder (Plan 04) | Still blocked [!] — provider registrations/host |
| Independent pentest + retest (WS-11) | Still blocked [!] — hosted staging + external testers |
| Manual AT sessions NVDA/VoiceOver/TalkBack (WS-12) | Still blocked [!] — devices/people |
| ≥50 fps @100 nodes on reference laptop (WS-02) | Still blocked [!] — named hardware; in-container numbers would be fabricated evidence |
| Staging canary, SBOM/signing, named sign-offs (WS-11) | Still blocked [!] — hosted env + named owners |
| Staging generally (checklist line 74) | **Partially unblocked:** the connected Supabase project supports database branching (default branch only today). T6 attempts a reversible branch leg — create branch → apply migrations 001–013 → verify → delete branch. Entitlement failure stops and records; the default branch is never mutated |
| A4 JWT hardening (AUTH gate, WS-08) | Code-only, unblocked — current `getUser()` verification is fail-closed; local JWKS verification with pinned issuer/audience is the delta. Own slice immediately after Plan 09 (WS-08/11 scope, not folded into WS-10) |
| Firefox/WebKit matrices (BROWSER gate) | CI-installable — Plan 10 evidence slice |
| Full offline reconciliation journey (OFFLINE gate) | Code-only follow-on slice |
| Server idempotency keys (IDEMP gate) | Landed for deployments (Plan 08); generic run-creation keys are a follow-on slice |
| Real OTel collector, org-admin UI, workspace-wide aggregation (Plan 09 scope) | Deferred explicitly: derivation/evaluation ship here; collector endpoint + workspace-scoped surfaces need their own slices |

## Global Constraints

- No fabricated metrics (WS-10 gate): every number traces to ledger rows; empty windows report sampled counts of zero rather than estimates.
- Redact by default: trace attributes pass an allowlist; secret-shaped keys/values never leave the server (PRIVACY gate, analytics minimization).
- Alerts are evidence, not vibes: each rule cites the metric values that fired it (`evidence` jsonb), and tests seed synthetic incidents per rule (roadmap exit gate).
- Destructive flows are narrow and audited: retention purge touches leaf detail rows only (summaries + immutable versions survive); erasure is owner-only, typed-confirmation, FK-ordered, and archives rather than hard-deleting the agent row (immutability trigger preserved).
- Tenant isolation identical to siblings: membership resolution via the agent; cross-workspace reads/writes 404, viewer mutations 403, erasure 403 for non-owners.
- Honest labelling: metrics describe simulation runs; traces are derived exports, not collector streams; SLOs in `observability.md` are the Appendix-9 proposed gates, explicitly unmeasured.

## Review Focus

1. Leakage: trace/export/audit payloads carrying detail values, secret-shaped keys, cross-agent rows, or other tenants' data; metrics computed across workspaces.
2. Metric honesty: percentiles/windows computed over the wrong population (queued runs in duration stats, future rows under injected clocks, division by zero dressed as 0% with sampled=0 hidden).
3. Alert lifecycle holes: duplicate open occurrences, resolved alerts resurrecting, ack by viewer, thresholds drifting from the documented rules.
4. Destructive-flow safety: purge/erasure deleting summaries or immutable snapshots, FK-order mistakes (restrict violations mid-tx), erasure without owner role or confirmation.
5. Clock injection: every wall-clock read (window cutoffs, stale thresholds, lease expiry) goes through the injected `now` so tests are deterministic.

## File Structure

| File | Change |
| --- | --- |
| `docs/architecture/observability-decision.md` | New ADR: derivation-overledgers decision, metric/alert definitions, retention/export/erasure semantics + immutability constraint, `[!]` disposition table, deferred collector/org-admin/workspace-aggregation |
| `docs/operations/observability.md` | New. SLO registry (Appendix 9 proposed gates), trace/metric/alert catalog, redaction + retention policy, dashboard guide |
| `docs/operations/runbooks/*.md` | New ×8. Baseline smoke, nominal traffic, peak traffic, spike, soak, agent executions, deployments, fault injection |
| `server/db/013_alert_occurrences.sql` | New. `alert_occurrences` table (additive + idempotent) |
| `server/db/agentSchema.ts` | Drizzle mirror + alert occurrence types |
| `server/agents/observability.ts` | New. Trace derivation + redaction, metrics, alert rules/evaluation/ack, audit view, retention purge, export bundle, erasure |
| `server/agents/routes.ts` | `/:id/observability…` routes; router dep for clock injection |
| `src/agents/apiTypes.ts` | Trace/metrics/alert/audit/export response types |
| `src/pages/studio/ObservabilityPanel.tsx` | New. Metrics cards, alerts (evaluate/ack), audit list, trace viewer, retention/export/erasure controls |
| `src/pages/studio/AgentEditor.tsx` | Mount `ObservabilityPanel` (lazy) below `DeployPanel` |
| `src/pages/studio/studio.css` | Tokens-only observability styles |
| `src/tests/server/observabilityTraces.test.ts` | New. Span derivation, parentage, determinism, redaction corpus |
| `src/tests/server/observability.test.ts` | New. Metrics windows, each alert rule firing/silent, ack/resolve, audit view, purge/export/erasure, tenant gates |
| `src/tests/server/observabilityRoutes.test.ts` | New. Flag/auth/body matrices + lifecycle over HTTP |
| `src/tests/unit/observabilityPanel.test.tsx` | New. Panel flow with faked API |
| `scripts/studio-browser-checks.ts` | Leg: metrics visible → evaluate alerts (after deploy leg) |
| checklist / current-state | WS-10 items flipped (mock core), PRIVACY gate row, Plan 09 status, `[!]` dispositions |

### Task 1: ADR + migration 013 + observability.md SLO registry
- [ ] ADR `observability-decision.md` (incl. `[!]` disposition table); `013_alert_occurrences.sql`; drizzle mirror; `docs/operations/observability.md` skeleton with Appendix-9 SLO table marked proposed.
- Acceptance: test harness applies all migrations twice (existing suites green); tsc clean.

### Task 2: Trace derivation + redaction
- [ ] RED tests: root/event/tool/approval spans with parentage + deterministic ids from seeded run rows; OTLP shape (resourceSpans/scopeSpans, nano timestamps, status codes); redaction corpus (secret-shaped keys and bearer/sk-prefixed values never appear; benign attributes survive); unknown run → missing; cross-tenant → missing.
- [ ] `buildRunTrace` + `redactDetail` in `observability.ts`.
- Acceptance: trace tests green.

### Task 3: Metrics + alerts
- [ ] RED tests: windowed RED/USE from seeded rows (error rate, p50/p95, tokens, tool failure rate, stuck/stale counts, deployment success, latest eval pass rate); empty-window honesty; each of six rules fires on its synthetic incident and stays silent when healthy; evaluate dedupes open occurrences and resolves cleared ones; ack lifecycle + viewer refusal.
- [ ] `getAgentMetrics`, `evaluateAlerts`, `listAlerts`, `acknowledgeAlert` over migration 013.
- Acceptance: metrics/alert tests green (roadmap exit gate: synthetic incidents fire each alert).

### Task 4: Audit view + retention + export + erasure
- [ ] RED tests: audit list filtering (agent-targeted events only, newest first, limit clamps); purge deletes leaf rows for terminal runs past cutoff and returns counts, summaries survive; export bundle shape + no secret material (connections never queried — assert bundle keys); erasure owner-only + typed confirmation, FK-order purge leaves other agents' rows intact, agent archived+inaccessible, residual audit row present.
- [ ] Services in `observability.ts`.
- Acceptance: service tests green.

### Task 5: Routes + apiTypes + ObservabilityPanel + mount + CSS
- [ ] RED tests: route matrices (flag-off 404 pre-auth, 401, strict bodies 400, viewer 403 on mutations incl. erasure, cross-tenant 404, full lifecycle over HTTP); panel tests (metrics render from faked API, evaluate→firing alert shown, ack, trace spans listed, export/erasure controls present with simulation labelling).
- [ ] Routes in `routes.ts` (deps: `observabilityNow`), types in `apiTypes.ts`, `ObservabilityPanel.tsx` lazy-mounted below `DeployPanel`, tokens CSS.
- Acceptance: route/panel tests green; `check:colors` 0/0; bundle budget holds.

### Task 6: Browser leg + runbooks + `[!]` staging attempt + registers + ship
- [ ] Browser journey leg: observability region visible with metrics; Evaluate alerts runs without error (CI `frontend-browser`; no local Chromium claimed).
- [ ] Eight runbooks in `docs/operations/runbooks/`; observability.md completed (alert catalog ↔ runbook cross-refs).
- [ ] Supabase-branch staging leg (best-effort, reversible): create branch → apply migrations 001–013 via SQL → verify core tables exist → delete branch. Entitlement/creation failure stops the attempt and is recorded verbatim; default branch untouched either way.
- [ ] Checklist WS-10 flipped (mock core; collector/org-admin `[ ]`→deferred), PRIVACY gate row updated, current-state Plan 09 section incl. `[!]` dispositions + branch-leg outcome.
- [ ] Full `npm run ci` + production `verify:deploy`; PR + CI + merge.
- Acceptance: exit gate above; real collector/org-admin explicitly not claimed.
