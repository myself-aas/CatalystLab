# Agent Platform 08: Deployment control plane — adapter contract (master WS-09) Implementation Plan

**Goal:** Deliver WS-09 as an executable mock core (roadmap Plan 08): the §8 deployment adapter contract (`describeCapabilities → preflight → plan (immutable hash) → apply → verify → rollback → reconcile`) behind a D1-style ledger (A9 tables adapted to the existing Postgres migration directory), with the website-widget, REST/webhook, and Docker adapters first. No `Active` without external verification (VERIFY gate): apply produces a deterministic mock artifact, verify independently re-derives and probes it, and failed verification compensates via rollback. Everything is simulation-labelled — mock adapters contact nothing; the webhook probe is an injected, default-simulated function.

**Architecture:** Migration `012_deployments.sql` + drizzle mirror in `agentSchema.ts`: `deployment_jobs` (state machine `planned → applying → verifying → active | failed`, plus `rolled_back`, `uninstalled`, `superseded`; `UNIQUE(workspace_id, idempotency_key)`), `deployment_steps` (per-job DAG rows with attempt/result), `deployment_approvals` (decision binding `scope_hash = plan_hash`, 24h expiry via injected clock), `deployment_installations` (external id, artifact + digest, health, one active per agent+target enforced transactionally), `deployment_outbox` (A10 event catalog rows written in the same tx as state changes; consumer deferred, rows are the audit). Service `server/agents/deployments.ts`: `planDeployment` (resolve published agent version or profile version → manifest digest via the existing canonical `manifestDigest` → adapter preflight → immutable plan hash over canonical plan → job+steps in one tx; idempotent replay by key), `approveDeployment`, `applyDeployment` (approval gate → adapter apply → installation → adapter verify → activate + supersede prior, or compensate on failure), `rollbackDeployment` (compensate + reactivate prior superseded installation), `uninstallDeployment`, `reconcileDeployment` (desired vs observed digest drift report). Adapters `server/agents/deploymentAdapters.ts`: one interface, three deterministic mock implementations — website widget (embed-snippet artifact), REST/webhook (endpoint descriptor; URL validated with the Plan 04 SSRF validator; apply/verify probe via injected `probe`), Docker (compose descriptor artifact). External ids and artifact digests are content-derived, so apply is idempotent and verify is an independent re-derivation. Routes in the agents router under `/:id/deployments…` + `/:id/installations`, tenant resolution identical to sibling routes (cross-workspace 404, viewer read-only, mutations editor+). Panel `DeployPanel` mounts in the editor below `ProfilePanel`.

**Tech Stack:** TypeScript 6, Express (existing agents router), drizzle-orm over PGlite/Postgres, zod strict bodies. No new dependencies; webhook probing is an injected dependency (default simulated-ok, labelled).

**Spec:** `docs/CatalystLab Technical Specification.md` §8 (adapter contract), §9 gates DEPLOY/VERIFY/ROLLBACK, §12 (approval binds immutable plan hash; rollback rehearsed), A9 (ledger tables — illustrative, adapted not verbatim), A10 (DeploymentPlan/Release contracts, event catalog `deployment.*`), A13 DEPLOY-01…04. Roadmap Plan 08 row (exit gate: install/verify/update/rollback/uninstall for the first three adapters — in staging; here: mock-core equivalents with the staging leg recorded as blocked on a real target). Checklist WS-09 (3 items) + DEPLOY/VERIFY/ROLLBACK gate rows.

**Depends on:** Plans 01–07 merged (published versions, profile versions + canonical digest, SSRF validator, membership/outcome patterns). Flag: everything behind `AGENT_STUDIO_ENABLED` + auth like sibling agent routes.

**Exit gate:** migration applies twice cleanly (test harness does this); adapter contract tests (capabilities/preflight rejections incl. SSRF-bad webhook URL, deterministic apply ids, verify re-derivation); service tests (idempotent plan replay → one job; apply without approval refused; expired approval refused; happy path reaches `active` only after verify; verify failure compensates and never activates; update supersedes prior active; rollback reactivates prior; uninstall removes; reconcile reports drift on tampered artifact; cross-tenant 404s; viewer mutation 403); route tests (flag/auth/body matrices mirroring siblings); panel tests; browser leg in CI. Real external installs explicitly **not** claimed.

## Global Constraints

- No Active without verification: `active` is reachable only through the verify step of the same job; API/apply success alone never activates (VERIFY).
- Approval binds the plan: apply requires the latest approval to be `approved`, unexpired (injected clock), and `scope_hash` equal to the job's immutable `plan_hash` (DEPLOY-02).
- Idempotency everywhere it matters: plan creation by `(workspace, idempotency_key)` returns the existing job; apply on a settled job is a no-op return; adapter external ids are content-derived (DEPLOY-01).
- Compensation, never assumption: failed verification runs adapter rollback inside the same operation and records it as a step; rollback of an active installation reactivates the prior superseded release when one exists (DEPLOY-03/04).
- Tenant isolation identical to siblings: membership resolution via `getAgent`; cross-workspace reads/writes 404, viewer mutations 403, audits/outbox rows carry workspace ids.
- Honest simulation labelling: mock adapters, simulated probe by default; artifacts are descriptors/snippets, never claimed live installs. Secrets never enter job rows (credential refs only — none needed by mock adapters).
- Outbox rows are written in the same transaction as the state change they describe (A10 catalog event types); no publisher exists in the mock core and none is claimed.

## Review Focus

1. State-machine holes: apply skipping approval/expiry/scope checks; verify-failure paths leaving `active` residue or double-active installations.
2. Idempotency races: duplicate jobs under one key, double-apply creating two installations, supersede/reactivate mistakes on rollback.
3. Plan-hash integrity: config/version changes after approval silently applying (hash must cover kind, adapter version, version/profile, digest, config, steps).
4. Tenant leakage: job/installation reads crossing workspaces; outbox payloads carrying config secrets or manifest content.
5. Probe honesty: webhook verify claiming external contact when the default probe is simulated; SSRF validation bypass via config.
6. Auditability: every transition emitting its outbox event in-tx; steps recording attempt/result_digest/external_id.

## File Structure

| File | Change |
| --- | --- |
| `docs/architecture/deployment-decision.md` | New ADR: adapter contract, ledger adaptation (A9→Postgres), state machines, approval binding, mock-adapter honesty, deferred staging/external installs. |
| `server/db/012_deployments.sql` | New. Five tables (jobs/steps/approvals/installations/outbox), additive + idempotent. |
| `server/db/agentSchema.ts` | Drizzle mirror of the five tables + state/kind types. |
| `server/agents/deploymentAdapters.ts` | New. Adapter interface, three mock adapters, config validation (SSRF for webhook), plan-step derivation, artifact/external-id derivation. |
| `server/agents/deployments.ts` | New. Plan/approve/apply(+verify+compensate)/rollback/uninstall/reconcile/list/get service + outbox writes. |
| `server/agents/routes.ts` | `/:id/deployments` CRUD + action routes, `/:id/installations`; router deps for adapters/probe/clock injection. |
| `src/agents/apiTypes.ts` | Deployment job/step/installation/approval response types. |
| `src/pages/studio/DeployPanel.tsx` | New. Plan → approve → apply → verify state UI, rollback/uninstall/reconcile, simulation labelling. |
| `src/pages/studio/AgentEditor.tsx` | Mount `DeployPanel` in `belowPanels` after `ProfilePanel`. |
| `src/pages/studio/studio.css` | Tokens-only deployment panel styles. |
| `src/tests/server/deploymentAdapters.test.ts` | New. Contract: capabilities, preflight, deterministic apply/verify/reconcile per adapter. |
| `src/tests/server/agentDeployments.test.ts` | New. Service + route lifecycle incl. gates (approval/expiry/idempotency/compensate/supersede/rollback/reconcile/tenant). |
| `src/tests/unit/deployPanel.test.tsx` | New. Panel flow with faked API (plan→approve→apply→active; rollback). |
| `scripts/studio-browser-checks.ts` | Leg: create widget plan → approve → apply → Active visible (after publish in journey). |
| checklist / current-state | WS-09 items done (mock core), DEPLOY/VERIFY/ROLLBACK rows, Plan 08 status. |

### Task 1: ADR + migration 012 + drizzle schema
- [ ] ADR `deployment-decision.md`; `012_deployments.sql` (5 tables, FKs, unique keys, indexes, CHECK-constrained states/kinds); drizzle mirror in `agentSchema.ts`.
- Acceptance: test harness applies all migrations twice (existing suites green); tsc clean.

### Task 2: Adapter contract + three mock adapters
- [ ] RED tests: capabilities per kind; preflight rejects SSRF-bad webhook URLs and missing docker image name, accepts valid configs; apply ids/artifacts deterministic (same input → same external id + digest; different digest → different id); verify re-derives artifact digest (tampered artifact → unhealthy); reconcile drift messages.
- [ ] `deploymentAdapters.ts`: interface, plan-step derivation, widget/webhook/docker adapters, canonical plan-hash helper shared with service.
- Acceptance: adapter tests green.

### Task 3: Deployment service (ledger lifecycle)
- [ ] RED tests: idempotent plan replay (one job, same hash); apply refused without approval / with expired approval / after rejection; happy path widget+webhook(probe ok): planned→active with installation active+healthy, prior superseded on second deploy; probe failure → failed + compensated, nothing active; rollback reactivates prior; uninstall clears; reconcile flags tampered artifact; cross-tenant + viewer outcomes; outbox events per transition.
- [ ] `deployments.ts` service over drizzle txs as designed above.
- Acceptance: service tests green.

### Task 4: Routes + apiTypes
- [ ] RED route tests mirroring siblings (flag-off 404 pre-auth, 401, strict-body 400, viewer 403 on mutations, unknown job/installation 404, full lifecycle over HTTP).
- [ ] Routes in `routes.ts`; dep injection (`adapters`, `probe`, `now`); response types in `apiTypes.ts`.
- Acceptance: route tests green; adjacent route suites unaffected.

### Task 5: DeployPanel + mount + CSS
- [ ] RED panel tests: no published versions → guidance, not broken controls; create plan → hash/steps shown; approve → apply → Active; rollback button on active installation; webhook URL field only for REST/webhook target.
- [ ] `DeployPanel.tsx`, mount in `AgentEditor` belowPanels, tokens-only CSS.
- Acceptance: panel tests green; `check:colors` 0/0.

### Task 6: Browser leg + registers + ship
- [ ] Browser journey leg: after publish, create widget plan → approve → apply → `Active` visible. (CI `frontend-browser`; no local Chromium claimed.)
- [ ] Checklist WS-09 ×3 done (mock core; staging leg `[!]`), DEPLOY/VERIFY/ROLLBACK rows updated, current-state Plan 08 section.
- [ ] Full `npm run ci` + production `verify:deploy`; PR + CI + merge.
- Acceptance: exit gate above; real external installs explicitly not claimed.
