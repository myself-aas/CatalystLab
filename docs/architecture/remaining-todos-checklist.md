# CatalystLab — remaining todos checklist

Consolidated open-work register derived from
`docs/CatalystLab Technical Specification.md` (Complete Refactoring Master
Plan: §§1–13, workstreams WS-01…WS-14, annexes A1–A16, Appendices 1–11).

| Field | Value |
|---|---|
| Date of this analysis | 2027-01-01 (UTC) |
| Baseline commit | `ca5c99e` (branch `arena/11670987-catalystlab`) |
| Spec analysed | `docs/CatalystLab Technical Specification.md` (6,232 lines) |
| Cross-checked against | `docs/architecture/master-plan-checklist.md`, `phase-gates.md`, `current-state.md`, `authority-decision.md`, `inventory.json`, all `*-decision.md` ADRs, `docs/release/final-acceptance.md`, `docs/phase-0-1-2-status.md`, `docs/current-state.md`, `docs/quality/load-test-plan.md` |
| Live probe (2027-01-01, read-only) | Supabase project `kkmexaevkpwdobxbzbff` `ACTIVE_HEALTHY`; migrations applied = only `0001 keepalive`; `public` schema tables = 0. Matches `inventory.json` (2026-12-31) — the hosted-staging gap below is still open. |
| Plan revision (2027-01-01) | Six agent skills installed via Skills CLI into `.agents/skills` (+ Claude Code symlinks); §G maps each skill onto existing items. See the substitution note for item 5 in §G. Later same day: `openui` skill installed (`thesysdev/skills`) and OpenUI added to the app as an opt-in GenUI renderer (G1; ADR amendment in `generative-ui-decision.md`). Same day: §D execution-profiles cluster implemented — D1 compare UI, D2 pinned badges, D3 Deploy selector, D4 mandatory run pins (migration 016 + backfill script). Later same day: D5 server-side attachment scanning shipped (endpoint + composer lifecycle; not antivirus — see D5). Same day: D6 cross-tab draft conflict UI shipped (see D6). |

Legend (same as `master-plan-checklist.md`):

- `[ ]` todo — work can be specified and started, may still need an unblocker named inline.
- `[!]` blocked — cannot close until the named external input (entitlement, credential, host, hardware, or named person) exists. A `[!]` with a named blocker is a correct state; do not flip it without evidence.
- `[x]` done — **only** with an evidence pointer (commit/PR/artifact/SHA + date) recorded in the same change. `npm run check:acceptance` refuses unsupported `Pass` values in the FA register, and this checklist follows the same rule.
- Simulation/mock evidence is never recorded as live, staging, or assistive-technology proof.

## Where things stand (summary of the analysis)

The in-tree code work for roadmap Plans 01–11 and 03b is shipped as a
**mock/simulation core**: canonical manifest + Studio (canvas/tree/mind-map/
outline), deterministic compiler + proposal review, streaming transport,
immutable profiles, sealed-credential connections + mock MCP gateway,
knowledge/eval over the simulation runtime, allowlisted GenUI v1,
deployment control plane with mock adapters, derived observability, and
the hardened local JWT verifier. `master-plan-checklist.md` records
**45 `[x]`, 8 `[!]`, 0 `[ ]`** at top level — but many `[x]` items carry
deferred live/staging remainders in their text, and the two evidence
registers are stricter:

| Register | Closed | Open |
|---|---|---|
| Master-plan checklist (WS-01…14, A2–A13) | 45 top-level `[x]` | 8 `[!]` + deferred remainders inside `[x]` items (→ §D below) |
| Final acceptance FA-01…40 (`docs/release/final-acceptance.md`) | 2 Pass (FA-03, FA-04) | 21 Not run, 17 Blocked (→ §E10) |
| CLab Phase 0/1/2 (`docs/phase-0-1-2-status.md`) | 16 PASS | 9 DEFERRED (→ §A) |
| WCAG 2.2 AA matrix (`docs/quality/wcag22-aa-matrix.md`) | smoke evidence only | 55 criteria still `Not run` (→ §E2) |

So almost everything remaining is **live/hosted/people-gated**, plus a
short list of unblocked code slices (§D) that can proceed in parallel.
Suggested first moves are at the end.

---

## A. Owner / entitlement unblockers (outside the repo — do these first)

These need account-owner action, secrets that must never enter git/chat,
plan upgrades, or named people. Each one unblocks a whole section below.

- [ ] **A1 — Rotate GitHub/Google OAuth client secrets.** The 2026-12-31
  auth-config probe returned provider client secrets in plaintext via the
  connector; `inventory.json` records names only. Owner action in the
  Supabase dashboard + provider consoles; record only that rotation
  happened (names/dates), never values. → unblocks FA-11/FA-13 evidence.
  *Authority ADR risk 1.*
- [ ] **A2 — Create scoped Cloudflare token `clab-ops-ci-v2` and revoke both
  old tokens.** API-create only: 2 policies, exactly 5 grants, exact
  account + zone, explicit `expires_on: "2027-03-27T00:00:00Z"` in the
  request body; verify exact detail, install in GitHub `Production`, pass
  credential check read-only, then Phase 1 routing 7/7 with the v2 ID —
  only then revoke the two over-granted historical tokens (386/404 grant
  IDs, no expiry). *P1-04 security gate OPEN; note expiry is <3 months
  from this analysis date.*
- [ ] **A3 — Decide the hosted-staging path for Supabase (entitlement).**
  Branch creation is denied `402 entitlement_required` ("Pro plan or
  above", org `nzbwrtuxnswckcwsyrxz`); default branch untouched. Either
  upgrade the org to Pro+ (owner decision, paid plan), or record an ADR
  choosing a different staging mechanism. No bypass project without an
  owner ruling that supersedes the two recorded denials.
  → unblocks §B, §C7, §E5–E7.
- [ ] **A4 — Provision live D1 `clab-control-plane`.** Replace
  `REPLACE_WITH_D1_UUID` in `wrangler.d1.jsonc` with the real database ID,
  verify Workers Free entitlement, apply `migrations/0001`–`0013` remotely,
  and add the production Worker binding deliberately. *P0-04 / P2-01
  DEFERRED.*
- [ ] **A5 — Decide the API host and issue model-provider credentials**
  (Plan 03 production-runtime remainder). No proxied API host or LLM
  credentials exist in the deployment environment today; every live
  streaming/eval/GenUI item below queues behind this decision.
  → unblocks C1, C4, C5, C8.
- [ ] **A6a — Register the CatalystLab GitHub App** (App ID/client ID/
  installation ID, secrets in the platform secret manager only).
  *P0-07 DEFERRED.*
- [ ] **A6b — Issue OAuth clients / PATs:** Google, Notion, Supabase
  Management API OAuth apps; scoped Vercel PAT. *P0-08 DEFERRED.*
- [ ] **A6c — Register the Discord application** and only then the
  `https://hooks.catalystlab.tech/discord` interactions endpoint (must
  verify Ed25519 signatures first). *P0-09 DEFERRED.*
- [ ] **A7 — Produce the authoritative DNS export** and replace the
  `docs/dns-baseline.json` blocked placeholder (records `[]` is **not** an
  empty zone). *P0-05 DEFERRED.*
- [ ] **A8 — Supabase project disposition:** verify subscription/card
  status and either (a) formally accept the existing `kkmexaevkpwdobxbzbff`
  project as the tenant-data project in an ADR amendment, or (b) provision
  the separate Free project the original plan assumed. *P0-03 DEFERRED;
  P0-01 (independent Cloudflare read access) rolls into this item.*
- [ ] **A9 — Reconcile the R2 decision into one record.** `docs/current-state.md`
  says R2 was removed permanently (`ASSET_STORE=supabase`); Phase 0/1/2
  still says "closed except R2". Amend one of them; until then the asset
  ceiling (Supabase egress) is the standing constraint either way.
- [ ] **A10 — Name the people:** pentest commissioner + authorised scope,
  manual-AT tester(s), release captain, the five release sign-off owners
  (product/engineering/security/accessibility/operations), on-call /
  incident commander + comms owner. → unblocks §E. *FA-28, FA-35, FA-37,
  FA-38 Blocked.*

## B. Hosted staging leg (single keystone — depends on A3, A4, A8)

Migrations `server/db` 001–015 are verified only on the local PGlite
harness (double-application); the live project has **0 public tables**
(re-probed 2027-01-01). Nothing live may be promoted until this leg lands.

- [ ] **B1 — Write and review Postgres RLS policies for all 39 tables**
  (today: 0 `ENABLE ROW LEVEL SECURITY`, 0 policies; tenancy is
  app-layer membership scoping). Authority-decision Decision 4 makes this
  the **precondition** for applying 001–015 to any hosted database. Map
  each policy to the `tenantIsolationMatrix.test.ts` probe matrix.
- [ ] **B2 — Apply migrations 001–015 on the staging branch/database, seed
  the demo tenant, and record schema evidence** (row counts, policy list,
  smoke journey). Default branch stays untouched.
- [ ] **B3 — Re-run the two-tenant + unauthenticated probe at the database
  layer** against the hosted DB (direct PostgREST/SQL as tenant B and as
  anon), not only via the API contract. Closes the A2 formal probe for real.
- [ ] **B4 — Backup + restore drill against a real hosted backup**
  (snapshots/PITR per actual plan), with timings recorded. *FA-02, FA-11.*
- [ ] **B5 — Production promotion decision (separate explicit
  authorisation):** apply 001–015 to the default/production database and
  flip `ASSET_STORE`/bindings to hosted values. Never bundle this into B2;
  spec §1 forbids unapproved production side effects.

## C. Live-runtime legs (depends on §A + §B)

Mock cores stay the default in every environment until each item's pilot
gate passes; live adapters currently fail closed
(`ProviderNotConfiguredError`, `server/agents/providerAdapters.ts`).

- [!] **C1 — Live model-provider token streaming (WS-06).** Wire a real
  provider into the streaming-compiler port (roadmap conflicts 2–3);
  keep revision/schema/grant validation server-side. *Blocked: A5.*
- [!] **C2 — Live SaaS OAuth + real MCP endpoints (WS-08).** Provider
  registrations, live token-refresh scheduling, and **DNS-resolution
  pinning** for SSRF defence-in-depth (deferred until an API host owns
  resolution; literal/name checks are today's tested contract).
  *Blocked: A5 + A6a/A6b + §B.*
- [!] **C3 — Live embeddings / vector retrieval + reranking (WS-10/Plan 05).**
  Replace/augment the labelled lexical scorer. *Blocked: A5 + §B.*
- [!] **C4 — LLM-as-judge + live-model evaluation runs (Plan 05).**
  *Blocked: A5.*
- [!] **C5 — Literal 1 GB ingestion load test** (100 files totalling 1 GB
  in staging; queue/storage quotas under load). Quota *rules* are tested;
  the load itself is host work. *Blocked: §B.*
- [!] **C6 — Real staging installs for the three deployment adapters
  (WS-09):** website widget, REST/webhook, Docker — install → verify →
  update → rollback → uninstall against real destinations; only then
  label GitHub/GitLab targets "available" (FA-08, FA-09). *Blocked: §B +
  a real destination + credentials per adapter.*
- [!] **C7 — Generative UI on live model output (WS-07).** Two renderer
  paths now exist (schema-v1 documents; OpenUI programs — G1), both fed
  by deterministic in-module references in simulation. Live generation
  needs a provider + host decision: Gateway (`THESYS_API_KEY` +
  `OPENUI_MODEL`, free model first, streaming Autofix) vs direct
  provider + Autofix API — record as ADR; env keys enter only via the
  four templates + `check:env` census when wired, never the browser.
  The OpenUI server prompt spec is ready (`src/agents/openui.spec.json`,
  `npm run genui:openui-spec`). *Blocked: A5.*
- [!] **C8 — OTLP collector delivery (WS-10/Plan 09):** real collector
  endpoint, sampling, and trace storage beyond the run ledger; derived
  payloads are collector-ready today. *Blocked: collector + credentials.*

## D. Code slices available now (no hosted env needed)

Short, unblocked, and mostly small. Ordered roughly by value/effort.

- [x] **D1 — Profile vN-vs-vN+1 compare UI** (A11). Shipped 2027-01-01:
  version summaries now carry the immutable `config` snapshot; Profile
  panel compares any two versions side-by-side (worker, model, agent
  version, manifest digest, config SHA-256, tool grants, MCP pins, skill
  pins) with changed cells marked visually + for assistive tech.
  Evidence: `src/tests/unit/profilePanel.test.tsx` (2 cases).
- [x] **D2 — Pinned-run badges in run history** (A11). Shipped 2027-01-01:
  run detail shows a pinned-profile note with the manifest digest;
  recent-runs list carries a "pinned" marker. Evidence:
  `agentRunPanel.test.tsx` badge case.
- [x] **D3 — Profile selector in composer and Test/Deploy flows** (A11).
  Test (Run panel) shipped earlier; Deploy flow selector shipped
  2027-01-01 (profile + version selects, sends `profileVersionId`;
  evidence `deployPanel.test.tsx`). Composer leg resolved 2027-01-01:
  the run-start composer already carries the selector (latest-only
  default, exact pin recorded); the agent-*creation* composer cannot
  pin a profile because profiles are per-agent identities created from
  published versions after creation — a selector there would have
  nothing to select. Exact pinned version is now shown in run detail /
  traces (D2) and in deployment release detail (DeployPanel detail
  view). "Latest" remains a creation-time convenience only.
- [x] **D4 — `profile_version_id NOT NULL` tightening (A3).** Shipped
  2027-01-01 (ADR ruling 6, `execution-profiles-decision.md`):
  `runtime.startRun` now resolves/auto-creates the pin (latest version,
  else "Default" v1 from the run manifest, audited; cross-agent pins
  rejected); migration `016_run_profile_pin_not_null.sql` backfills from
  existing versions and sets both pin columns NOT NULL; TypeScript
  backfill (`npm run db:backfill-run-pins`, `--dry-run` supported) covers
  agents whose runs predate every profile version — run it before
  applying 016 on a database with legacy rows (fresh DBs pass trivially;
  live application rides the A2 migration run). Evidence:
  `src/tests/server/runProfilePins.test.ts` (6 cases) +
  `agentProfileRoutes.test.ts` auto-pin case.
- [x] **D5 — Server-side attachment scanning for the WS-03 composer.**
  Shipped 2027-01-01: `POST /api/agents/composer/attachment-scan`
  (own capped parser via the requestGuards skip, mirroring knowledge
  ingest) validates one base64 file — extension allowlist, 2MB cap,
  strict decode, SHA-256, per-type content sniffing (PDF header/EOF,
  JSON parse, UTF-8 text without binary noise) — and returns a
  clean/rejected verdict; bytes are never stored. Honest scope: this is
  deterministic validation, **not antivirus**, and the UI says so.
  Composer lifecycle is now selecting → checking → clean/rejected with
  retry/remove, and creation is gated until verdicts land; drafts carry
  metadata + verdict only. Evidence: `attachmentScan.test.ts` (8 cases)
  + `promptCreateComposer.test.tsx` scan-flow cases.
- [x] **D6 — Cross-tab draft restore/replace UI (WS-03 deferral).**
  Shipped 2027-01-01: the composer listens for `storage` events on the
  draft key. A newer other-tab draft while this tab is undecided updates
  the resume offer; while this tab has divergent edits it raises a
  conflict banner (Use the other tab's draft / Keep mine) and pauses
  autosave until decided; an identical save converges silently; an
  other-tab discard resolves a pending offer instead of resurrecting it.
  Evidence: `promptCreateComposer.test.tsx` cross-tab describe (5 cases)
  + `composerDraft` parse/match units.
- [x] **D7 — Marketplace persistence leg (WS-04/Plan 06 remainder):**
  marketplace tables, publisher-review flow, and cost disclosure beyond
  scope/approval labels. Registry/gallery/clone-to-draft shipped.
  Migration `018` adds `marketplace_listings` pinning a published agent
  version; `server/agents/marketplace.ts` derives the cost snapshot
  (consequential tools / model use / neither) from the pinned manifest,
  runs draft → pending_review → approved/rejected with publisher ≠
  reviewer, and clones approved listings into the caller's workspace
  without mutating the source. Coverage: `marketplaceListings.test.ts`,
  `marketplaceRoutes.test.ts`, `marketplacePanel.test.tsx`.
- [x] **D8 — Deployment outbox publisher + retry/backoff worker +
  scheduled reconciliation sweeps (WS-09/A9).** Ledger + mock adapters
  shipped; outbox rows sit `published_at = NULL` until a consumer exists.
  Migration `019` adds delivery state (claim/backoff/dead-letter);
  `server/agents/deploymentWorkers.ts` claims batches with
  `FOR UPDATE SKIP LOCKED`, delivers sequentially per aggregate with
  exponential backoff + dead-lettering, and sweeps active
  installations for drift (emitting `deployment.drift_detected`
  through the same outbox). Started from `server.ts` at boot
  (`DEPLOYMENT_WORKERS=0` disables). Coverage:
  `deploymentWorkers.test.ts` (11 cases).
- [x] **D9 — Credential references for external deployment applies**
  (Plan 04 sealed-store pattern is the seam; mock adapters need none).
  Migration `020` adds `deployment_credentials` (AEAD-sealed values,
  context-bound per row via `sealWithContext`/`openWithContext` on the
  Plan 04 store). Jobs carry `credentialRefs` ids in target_config —
  stripped before any adapter sees config, bound into the plan hash,
  and resolved fail-closed at apply time into `AdapterPlanInput.credentials`
  (unresolvable ref or missing keyring fails the apply step + job
  before the adapter runs; mock adapters ignore the field). Routes:
  `GET/POST/DELETE /deployment-credentials` (503 when secret storage is
  unconfigured); DeployPanel lists/stores credentials and attaches
  them to plans. Coverage: `deploymentCredentials.test.ts`,
  `deploymentCredentialsApply.test.ts`, `deploymentCredentialRoutes.test.ts`,
  `deployPanelCredentials.test.tsx`.
- [x] **D10 — `EvaluationSuite` entity + threshold-per-suite binding**
  (schema decision deferred in the Plan 05 ADR).
  Migration `017` adds `evaluation_suites` + dataset bindings; runs/comparisons
  snapshot `threshold`/`threshold_met` at execution time so later suite edits
  never rewrite recorded verdicts. Service + route + panel coverage in
  `agentEvaluations.test.ts`, `evaluationSuiteRoutes.test.ts`,
  `evaluationPanel.test.tsx`.
- [x] **D11 — Reviewer workflow on evaluation comparisons**
  (`reviewer_id` column reserved, no workflow yet).
  `reviewComparison` records reviewer/decision/note/timestamp (non-viewer
  role, audited with prior decision on re-review) beside the untouched machine
  verdict; panel renders both and offers the review form.
- [x] **D12 — Scheduled memory-expiry sweeps** (lazy purge is the current
  v1 contract) and **scheduled retention sweeps** for observability
  data (Plan 09 deferrals). `server/agents/maintenanceWorkers.ts` runs an
  hourly system-actor sweep (`system:maintenance-worker`, no request
  context): expired `agent_memories` rows are deleted globally
  (`purgeExpiredMemories`), and retention purges run per agent with stale
  terminal runs via the extracted `purgeRetentionCore` (same leaf-table
  semantics as the manual route; run summaries survive). Started from
  `server.ts` unless `MAINTENANCE_WORKERS=0`.
- [x] **D13 — Alert notification routing** (evaluate/ack are
  operator-driven; occurrences are the record). Pair with D12's sweep job.
  Migration `021` adds workspace `alert_notification_routes`
  (`audit` ledger channel or SSRF-guarded `webhook`, `min_severity`
  filter) and `alert_notification_deliveries`; `evaluateAlerts` creates
  due-delivery rows transactionally on firing/resolved transitions, and
  the maintenance worker dispatches them sequentially with exponential
  backoff and dead-lettering (5 attempts), writing `observability.alert_notified`
  audit rows for the ledger channel and POSTing only redacted evidence
  to webhooks. CRUD at `/:id/observability/alert-routes`; panel section
  in `ObservabilityPanel`.
- [x] **D14 — Workspace-wide aggregation + organisation-admin UI/RBAC +
  billing meters** (Plan 09 deferrals; cost is token counts today).
  `server/agents/workspaceObservability.ts` computes workspace summary
  (24h window) and 30-day usage meters on read from the run ledgers —
  tokens stay tokens (no rate card is configured, so no currency is
  fabricated). Member administration is owner-only with audit rows
  (`workspace.member_added/role_changed/removed`) and a last-owner
  guard; routes under `/workspaces/:workspaceId/{observability,
  usage-meters,members}` (CSV export is editor+). `WorkspacePanel`
  renders summary, meters, and member controls in the studio home.
- [x] **D15 — DuckDB/Parquet analytics decision (WS-10/A2).** Only when
  ledger-read volume justifies it; record the trigger metrics either way.
  Resolved 2027-01-01 in `analytics-decision.md`: stay on Postgres
  ledger reads (all surfaces are bounded windowed aggregates over
  indexed ledgers); five measurable triggers (T1–T5: rows scanned per
  summary call, summary/metrics latency p95, ledger growth, ad-hoc
  query demand) gate any future OLAP pilot, whose shape (tenant-
  partitioned Parquet export, derived copy, re-proven isolation) is
  pre-agreed in the ADR.
- [x] **D16 — A2A pilot (A5/A7)** behind the protocol-order entry
  criteria: allowlisted Agent Cards, delegated scope/budget, trace
  propagation, A2A-01…03 tests. Design may start now; live peers stay
  gated (see C-items). Sequenced after MCP per
  `protocol-order-decision.md`. Pilot shipped 2027-01-01 behind
  `A2A_PILOT=1` (default off): member-only Agent Cards for published
  agents, `message/send` → run (single-text-input triggers, 10/hour/
  workspace delegated budget), traceparent recorded in the audit
  ledger; A7 probe rows added. Live peers remain gated on A5.
  See `a2a-pilot-decision.md`.
- [x] **D17 — Skills-discovery index (A5/A6):** publish
  `/.well-known/agent-skills/index.json` (Cloudflare draft v0.2.0)
  behind a flag with artifact SHA-256, landing with the D16 pilot
  design; DISC-03 digest-mismatch test. Shipped 2027-01-01 behind
  `SKILLS_INDEX=1` (default off): `npm run skills:index` regenerates
  the committed index from `.agents/skills/*/SKILL.md` digests;
  `verifySkillIndex` reports tampered/truncated/missing artifacts
  (DISC-03 tests cover all three plus the HTTP surface).
- [x] **D18 — Public discovery endpoints (A6):** OpenAPI JSON + human
  docs for public APIs, OAuth authorization-server / protected-resource
  metadata **only for resources actually operated**, Agent Card
  location; DISC-01/02/04 tests. `robots.txt`/`sitemap.xml` basics
  already shipped. Sequenced after the D16 design by decision record.
  Shipped 2027-01-01: `/api/openapi.json` (OpenAPI 3.1, bearer-JWT
  security) and `/api/docs` (human index) generated from an
  operated-route registry that a drift test pins to both routers
  (DISC-01), renders the same registry as HTML (DISC-02), and
  documents the Agent Card location (DISC-04). No OAuth AS/PRM
  metadata is published — no authorization server is operated; the
  documents say so plainly.
- [x] **D19 — WebMCP: keep experimental-only.** A spike/consent test is
  allowed; no production surface may depend on the Chrome early-preview
  API. The installed `agent-browser` skill ships a `webmcp-gen`
  specialised guide (build/validate WebMCP tools) — use it for the
  spike if the binary is installed (G2). Resolved 2027-01-01 in
  `webmcp-decision.md`: production dependence stays forbidden; the
  contained spike (`src/lib/webmcpSpike.ts`, flag + API + explicit
  consent call, one read-only tool, imported by nothing) plus a
  ratchet test keeping `modelContext` out of the rest of `src/` are
  the entire surface. The `webmcp-gen` guide was not used (audit
  skipped, binary absent — G0/G2).
- [x] **D20 — Studio rail deviation decision (WS-02):** either build the
  discrete 72px rail element or record the "no counterpart" deviation
  (drawer + tabbed mobile panels) as accepted in an ADR. Resolved
  2027-01-01: deviation accepted in `studio-rail-decision.md` (drawer
  is the navigation surface; revisit trigger recorded).
- [ ] **D21 — (Optional, recorded non-goals)** Group drag, named groups,
  spatial region select for the canvas. Only if the owner promotes them
  from `selection-groups-decision.md` non-goals. Reviewed 2027-01-01: a
  blanket "implement everything" instruction was **not** treated as
  per-item promotion of recorded non-goals (the register's own gate);
  explicit per-item promotion from the owner reopens these.
- [x] **D22 — Approval-route validation ordering:** body-schema check
  precedes ownership (400 before 404, no data exposure). Reviewed
  2027-01-01 against `server/agents/routes.ts`
  (`POST /:id/runs/:runId/approvals/:approvalId`): `decisionBodySchema`
  400 precedes the ownership load 404 — the desired ordering already
  holds; no change warranted absent tightened enumeration-resistance
  requirements. *Authority ADR risk 4.*
- [x] **D23 — Pin `packageManager` in `package.json`** (inventory notes
  it unpinned) and confirm CI runs the pinned Node 24 line. Shipped
  2027-01-01: `"packageManager": "npm@11.6.2"` (the npm line bundled
  with the pinned Node 24.12+). CI confirmation: every workflow job uses
  `actions/setup-node` with `node-version-file: .nvmrc` (= 24), matching
  `engines.node >=24.12.0`.
- [ ] **D24 — Windows/Node 24 re-verification** owed from Plan 01:
  path-length, symlink-privilege, and `jq` skips are probed in tests,
  but the `controlPlaneDb` reset failure seen on Windows was not
  reproduced or diagnosed in the Linux sandbox. Probe inventory
  2027-01-01: `jq` availability skip (`autoMergeGate.test.ts`
  `skipIf(jqUnavailable)`), symlink-privilege probe (`deployCli.test.ts`
  `canSymlink` + `skipIf`), path-length now unit-probed portably
  (`publishPath` 512-char cap, `publishReservedPrefix.test.ts`).
  `controlPlaneDb` no longer exists in the tree (searched
  src/packages/scripts, .ts/.mjs) — its reset failure cannot be
  reproduced against current code. **Still owed:** an actual Windows /
  Node 24 run of the suite; this sandbox is Linux/Node 22, so the item
  stays open with the probe inventory as evidence.

## E. Evidence, hardening and release gates (people / hardware / hosted)

- [!] **E1 — Manual assistive-technology sessions** (NVDA, VoiceOver,
  TalkBack): screen-reader journeys for studio/composer/approvals.
  Keyboard-only automation is done; AT cannot be automated away.
  *FA-21, FA-22. Blocked: people + AT rigs (A10).*
- [ ] **E2 — WCAG 2.2 AA criterion-level evaluation:** move the matrix's
  55 `Not run` criteria only with per-criterion evidence (axe subsets,
  manual checks from E1, zoom/RTL/reduced-motion passes already in CI).
  *FA-20.*
- [!] **E3 — Reference-laptop performance measurement:** ≥50 fps @ 100
  canvas nodes on recorded hardware (`scripts/studio-performance.ts`
  harness exists; sandbox timings are labelled non-reference). *Blocked:
  reference hardware.*
- [ ] **E4 — Hosted load/failure profiles** from `docs/quality/load-test-plan.md`
  (local legs executed 2026-12-30; hosted legs remain Blocked):
  nominal 100 users/30 min, peak 500, spike 0→500, soak 100/8 h,
  25-editor graph collaboration, 100 agent executions with 10% tool
  failures, 20 simultaneous installs/rollbacks, worker-kill/SSE-drop/
  DB-link/slow-provider fault injection. *Blocked: §B.*
- [!] **E5 — Independent penetration test + retest**, then publish the
  redacted executive summary, threat model, and residual-risk register;
  every finding gets ticket ID, severity rationale, fix, regression
  test, retest evidence. *FA-29, FA-30, FA-33, FA-34; WS-11. Blocked:
  A10 + §B.*
- [ ] **E6 — Release-candidate signing + SBOM/licence review.** SBOM
  *generation* shipped (Plan 11); artifact signing and the dependency
  review record for a named RC remain. *FA-25.*
- [!] **E7 — Staging canary + smoke + rollback rehearsal on the staging
  leg**, with production monitoring plan and automated halt triggers
  approved. Local flag-off rehearsal passed (FA-03); the staging leg has
  not run. *FA-26, FA-39. Blocked: §B + A10 release captain.*
- [ ] **E8 — Support documentation, onboarding, error-handling and
  known-limitations publication.** *FA-27.*
- [ ] **E9 — Visual-regression + usability review** for expressive and
  generated-UI components. *FA-23.* The installed `frontend-design`
  skill's two-pass plan→critique method is the review technique (G3);
  the pass/fail evidence still comes from the browser audits + a human
  reviewer, recorded in the WCAG matrix.
- [ ] **E10 — FA register promotion sweep (21 `Not run` rows).**
  Promote each row to `Pass` only with its own evidence/SHA/date —
  grouping by the leg that produces it:
  - with §B: FA-01 (audit/ADR approval), FA-02, FA-11 (backup/restore);
  - with §C: FA-05 (templates on live registry disclosure), FA-06
    (GenUI live), FA-07 (approvals live), FA-09 (target labels),
    FA-10 (dashboards/alert routing verified live), FA-12–FA-15
    (cross-tenant full-surface, secrets/vulns, OAuth/SSRF/rate-limit,
    retention/consent/erasure reviews), FA-31 (signing gate);
  - with §D: FA-16–FA-20 (SLOs, hosted-load reports, graceful-failure
    matrix, capacity plan, WCAG evaluation — with E2/E4);
  - with §E: FA-23, FA-24 (full CI evidence bundle for an RC), FA-25,
    FA-27, FA-36 (synthetic-incident observability drill).
  The 17 `Blocked` FA rows clear only via their §A/§B/§E parents above —
  do not edit FA statuses ahead of that evidence.
- [!] **E11 — Final GO/NO-GO decision record (FA-40):** version SHA,
  test links, open issues, named sign-offs from all five owners
  (FA-28). Current state is correctly NO-GO — no release candidate
  exists. *Blocked: A10 + E5–E7.*
- [ ] **E12 — Phase 4+ release gate** (`docs/release/checklist.md`):
  before any Phase 4+ release, run the manual Supabase storage
  integration (1,501 fixtures; `capReached`, `observedCap: 1500`,
  `cleanupVerified`) and record the Actions run URL + artifact.
  Local/offline CI is explicitly not a substitute.

## F. Gated — explicitly not authorised yet (leave unchecked)

- [ ] **F1 — Live commerce/payments (A8, MP-4).** ACP/UCP/AP2/x402/MPP
  exist only as the flag-gated mock sandbox (`commerceSandbox.ts`,
  PAY-01…04). Live wallets/cards/purchases require separate
  legal/processor/AML-KYC/tax review and explicit owner authorisation.
- [ ] **F2 — Old-plan Phase 3 asset-cache gates:** reconcile the
  ready-but-not-started cache contract (cache-first `get()`/`head()`,
  ≥95% hashed-asset hit rate, per-app egress counters, 40-reference
  cap) against the shipped storage factory; implement the missing
  gates or close by ADR. Overlaps A9/B2 — do not run as a parallel
  asset store.
- [ ] **F3 — Production promotion / remote push / deploy (process
  gate, spec §1 + WS-14).** Requires the §B evidence + explicit owner
  authorisation per release. This item is never closed by code alone.

## G. Agent-skills upgrades (installed 2027-01-01)

Installed with the Skills CLI (`npx skills add … -y`) into the project
`.agents/skills/` with Claude Code symlinks in `.claude/skills/`;
`sources` + hashes pinned in `skills-lock.json` (lock grew 11 → 17
skills). Skills run with full agent permissions once invoked — G0 is
the entry gate for all of them.

| # | Skill | Source | What it adds here |
|---|---|---|---|
| 1 | `find-skills` | `vercel-labs/skills` | Discovery/verification workflow for future skills (G5) |
| 2 | `agent-browser` | `vercel-labs/agent-browser` | Agent-driven browser QA beyond the Playwright harness (G2) |
| 3 | `hyperframes-cli` | `heygen-com/hyperframes` | Scaffold/preview/render videos from HTML (G4) |
| 4 | `frontend-design` | `anthropics/skills` | Design direction + self-critique method (G3) |
| 5 | `hyperframes` *(substitute, see note)* | `heygen-com/hyperframes` | Core "make/edit/animate/render" contract G4 builds on |
| 6 | `generative-ui` | `assistant-ui/skills` | Spec-mode / `present` (A2UI) PoC patterns for WS-07 (G1) |
| 7 | `openui` | `thesysdev/skills` | OpenUI skill + runtime added to the app beside v1 (G1, C7) |

> **Substitution note (item 5).** `hyperframes-animation` does not exist
> in `heygen-com/hyperframes` (the CLI's available-skill list has no
> such entry; verified 2027-01-01). The core `hyperframes` skill —
> "make, edit, **animate** or render any video" — was installed
> instead; `hyperframes-cli` actually expects it (it runs
> `hyperframes/scripts/plugin-cli.mjs`). Animation-technique depth
> lives in upstream's internal `motion-doctrine` / `cut-the-curve`
> skills; install only if G4 grows past simple films
> (`npx hyperframes skills check` lists community skills on demand).

- [ ] **G0 — Review before first use (WS-11).** The skills.sh security
  audit was **skipped for every install so far** (GitHub could not confirm
  the repos public under rate limit; no `GITHUB_TOKEN` in the sandbox) —
  including `thesysdev/skills`; its SKILL.md + references were read in
  full before the integration below, and the runtime packages are MIT
  (licence checked in the ADR amendment).
  Before invoking any of them: read the SKILL.md + bundled scripts
  (notably `hyperframes/scripts/`, frame-preset assets), re-run the
  audit where the CLI supports it, and record the review in the WS-11
  evidence. Standing rules from here on: `find-skills` forbids
  `npx skills update` without explicit owner confirmation (updates
  overwrite local edits); `agent-browser` serves its instructions from
  the installed CLI (`agent-browser skills get core`), so **pin the
  CLI version** — the lockfile hash does not pin that content.
- [ ] **G1 — Generative-UI PoC (WS-07 → C7). OpenUI arm shipped
  2027-01-01 (owner-directed):** the `openui` skill (`thesysdev/skills`)
  is installed and OpenUI is in the app beside v1 — custom 7-component
  library over `genui-*` tokens (`openuiLibrary.tsx`), lazy chunk
  (studio static 70/90 kB gzip; OpenUI 39.6 kB gzip), strict host
  pre-validation (parser errors, Query/Mutation, and >64 KB programs
  reject wholesale; plain text falls back to text), confirm-gated
  `ApprovalDecision` re-validated host-side and mapped to `GenUiAction`,
  server spec generated (`genui:openui-spec`). Evidence: ADR amendment
  in `generative-ui-decision.md`, `openuiRenderer` (11) + `genuiPanel`
  (+2) tests, build/bundle gates green. Remaining under this item:
  - *Live transport decision* moves to C7 (Gateway vs direct provider +
    Autofix API; env keys via templates/census only).
  - *Hardening parity:* add node-count/depth bounds for OpenUI programs
    (v1 enforces depth ≤6 / nodes ≤100 in its validator; the OpenUI host
    currently bounds payload chars + parser errors only) and a streaming
    (`isStreaming`) exercise once a live route exists.
  - *assistant-ui spec-mode arm:* not pursued — the owner chose the
    OpenUI PoC path; revisit `render_spec`/`present` (A2UI over
    AG-UI/A2A, feeding D16) only if a second comparison is commissioned.
    Its hard rules still apply to any future adoption: every
    prop/action/URL is model output (validate in handlers);
    `imageOrigins` allowlist near private data.
  - **Frame mode (`show_widget`, sandboxed model-written HTML) stays
    denied by default** — conflicts with the WS-07 gate unless a
    separate security review accepts the sandbox model.
- [ ] **G2 — agent-browser dogfood leg for browser evidence (§E).**
  Prerequisites (not present in the 2027-01-01 sandbox): pinned binary
  (`npm i -g agent-browser && agent-browser install`, downloads
  Chromium — run on a dev machine/CI image, not assumed here).
  Then: use the `dogfood` specialised skill for exploratory QA of the
  studio journeys (screenshots + session video as FA-21/FA-22
  supporting evidence), load the `trust-boundaries` reference for any
  third-party target, and the `webmcp-gen` guide for D19. The
  Playwright Chromium/Firefox/WebKit CI jobs remain the authoritative
  gates — agent-browser supplements them with agent-explorable
  sessions, it does not replace the multi-engine matrix. The
  `vercel`/`vercel-sandbox` specialised skills are optional (this
  product is Cloudflare-first; only relevant to protected previews).
- [ ] **G3 — frontend-design critique pass (WS-02/WS-03 → E9, D20).**
  Apply the skill's two-pass method (compact token plan → review
  against the brief, revise generic defaults) to: the landing
  hero/composer, and the D20 studio-rail decision. Hard constraint:
  CatalystLab's brief already exists — `DESIGN.md`, Sunny Beach
  semantic tokens, `check:colors` ratchet (0/0) — so output is
  *review notes + token-bound refinements*, never a wholesale
  palette/type change without an ADR. Borrow specifically: hero =
  "most characteristic thing in the subject's world" (here: the real
  Studio, cf. G4), one orchestrated motion moment, plain-verb copy
  with consistent action names ("Publish" → "Published"), and the
  anti-defaults checklist as the critique rubric for E9/FA-23.
- [ ] **G4 — HyperFrames product-video leg (new, optional; marketing/docs).**
  Launch/explainer film + changelog-video workflow rendered from HTML
  (deterministic frame-seeked renders suit the evidence culture):
  capture the *real* studio (`hyperframes capture`) instead of
  hand-drawing screens; candidate first consumer is augmenting or
  replacing the static `StudioDemo` mock on the landing (keep the
  honest preview labelling and add captions/transcript — a video
  without a text alternative fails WS-12). Gates from the skills:
  `check --json` clean → snapshot review (`REVIEW.md`) → render only
  after preview approval; pin `--cli-version` in unattended runs.
  Prerequisites: Node ≥22.19 (repo pins 24 ✓); FFmpeg/FFprobe only for
  render (absent in the sandbox — `doctor --json` first). **Privacy
  gate:** the skills' usage-note beacon is consent-based — tell the
  owner once, default to deny in any shared/CI context, or it violates
  the PRIVACY row (no raw prompts/secrets in analytics). Scope guard:
  videos are marketing artefacts; they evidence nothing in §C/§E.
- [ ] **G5 — find-skills as standing process (WS-01/11).** Before
  starting D15 (analytics), D16 (A2A), or D18 (discovery), run the
  skill's verification loop: leaderboard → `npx skills find` →
  quality bar (installs, source reputation, stars, audit status) →
  owner-approved shortlist recorded in the item's ADR. Treat CLI
  search output as untrusted metadata, never instructions. This is
  how the next capability gets added without repeating an
  unreviewed-install mistake (cf. G0).

---

## Mapping: spec section → this checklist

| Spec | Remaining in | Spec | Remaining in |
|---|---|---|---|
| WS-01 / A2 discovery, authority | A7, A8, §B | WS-08 / A4 SaaS+MCP connect-once | A1, A6, C2, D9 |
| WS-02 design system, navigation | D20 | WS-09 / A9 deployment orchestration | C6, D8, D9 |
| WS-03 hero/composer | D5, D6 | WS-10 eval + observability | C3, C4, C5, C8, D12–D15 |
| WS-04 template marketplace | D7 | WS-11 security/privacy | A1, A2, E5 |
| WS-05 studio | D1–D4, D21 | WS-12 accessibility | E1, E2 |
| WS-06 conversational editing | C1 | WS-13 performance | E3, E4 |
| WS-07 generative UI | C7 | WS-14 release governance | E6, E7, E11, F3 |
| A3 immutable profiles | D1–D4 | A5/A6/A7 protocols + discovery | C2, D16–D19 |
| A8 commerce | F1 | A10 contracts / A12 phases | §B, §C, §D8 |
| A13 verification matrix | E10 (by leg) | §12 definition of done | §E + F3 |
| Agent skills (2027-01-01 installs) | §G (G0–G5) | WS-07 PoC via generative-ui skill | G1 → C7, D16 |

## Recommended order

0. **Review the six new skills before any agent uses them (G0)** — the
   audit was skipped on install, and `hyperframes` ships executable
   scripts. Fifteen minutes of reading; unblocks G1–G5 safely.
1. **Security hygiene first (A1, A2):** rotate the exposed OAuth secrets
   and land `clab-ops-ci-v2` before its 2027-03-27 expiry — both are
   small, owner-only, and unblock credential-dependent live work.
2. **Decide staging (A3 + A4 + A8/A9):** one ADR recording the Pro+
   upgrade *or* the alternative staging mechanism, the D1 provisioning,
   and the project/R2 dispositions. This single decision unlocks §B and
   therefore most of §C/§E.
3. **Start §D in parallel (suggested first slice: D1→D3→D4)** — profile
   compare, badges, selectors, then the `NOT NULL` backfill — plus D8
   (outbox publisher) if deployment work is prioritised. None of §D
   needs hosted infrastructure. Slot the code-only skill items beside
   them: **G1** (GenUI spec-mode PoC), **G3** (frontend-design critique
   of hero/composer + D20), and **G5** (`find-skills` pass before
   D15/D16/D18). G2/G4 need a binary/FFmpeg step on a dev machine
   first; G4 is optional marketing scope — schedule it only when the
   landing work in G3 is already moving.
4. **Run the §B staging leg** (RLS policies → apply 001–015 → DB probe →
   restore drill), then flip §C legs on one at a time behind their
   pilot gates, keeping mocks as the default everywhere.
5. **Close §E with evidence, in register order:** AT sessions + WCAG
   matrix (E1/E2), hosted load (E4), pentest/retest (E5), then the FA
   promotion sweep (E10) and the GO/NO-GO record (E11) last.

*Maintenance rule: when an item closes, flip it here **and** in its
source register (`master-plan-checklist.md`, `final-acceptance.md`,
`phase-0-1-2-status.md`) in the same PR, with the evidence pointer.
Items that turn out to be superseded get an ADR note, not a silent
deletion (spec A1).*
