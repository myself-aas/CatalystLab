# CatalystLab master-plan checklist

Status checklist against `docs/CatalystLab Technical Specification.md`, which
on 2026-12-31 was replaced (owner instruction) by the consolidated
**CatalystLab Complete Refactoring Master Plan** (consolidation date
31 December 2026): main plan §§1–13, Appendices 1–11 (source documents), and
standards annexes A1–A16. Baseline for statuses below: merged `main` at
`188cff5` (Plans 01–03 delivered, PRs #115–#121).

Legend: `[x]` done with evidence in-tree · `[ ]` todo · `[!]` blocked (reason
inline). A checked item names its evidence; simulation evidence is never
recorded as live or staging proof.

> **Consolidated open work:** `remaining-todos-checklist.md` (same folder)
> collects every remaining `[!]` below, the deferred remainders inside
> `[x]` items, the FA register's Not-run/Blocked rows, and the Phase 0–2
> DEFERRED items into one prioritised checklist (§A unblockers → §B staging
> leg → §C live legs → §D code slices → §E evidence. Keep both in sync
> when an item closes.

## Analysis and recorded decisions

Per annex A1 ("Do not delete or silently supersede any requirement"), the
replacement is recorded here rather than silently applied:

- **Preservation (verified, not assumed).** The superseded spec's normative
  text survives inside the new file: Appendix 8 reproduces §§1–11 (including
  §9 Final release acceptance checklist, §10 GO/NO-GO, §11 instruction) and
  Appendix 9 reproduces §§12–17 (pentest scope/gates, observability/SLO,
  runbooks, rollout, rollback, GO/NO-GO addendum). A normalized text diff
  against the pre-replacement spec shows formatting-only differences
  (docx heading/table stripping). Nothing normative was lost.
- **Citation mapping.** Older docs cite the spec as "§N". Those numbers now
  resolve inside Appendices 8–9 (original numbering intact), not in the new
  main plan (§9 there is the Testing matrix; §12 is Definition of done).
  Shipped plan docs (01/02/03) are historical records and are not rewritten.
- **Decision MP-1 — governing text.** Forward work is governed by the master
  plan §§1–13 + A1–A16 at the same path. The delivery sequence remains the
  roadmap's Plans 01–11 (`docs/superpowers/plans/2026-12-31-agent-platform-roadmap.md`),
  which map onto WS-01…WS-14 and A12 phases below.
- **Decision MP-2 — acceptance registers retained.** `docs/release/final-acceptance.md`
  (FA-01…FA-40, built from old §9/§12.3/§17) and `docs/quality/wcag22-aa-matrix.md`
  stay as the evidence record; `npm run check:acceptance` still gates them.
  Forward acceptance language is the master plan §9 testing matrix + A13 IDs
  (mapping at the end of this checklist). Migrating the register itself is a
  future owner decision, not part of the replacement.
- **Decision MP-3 — A3 profiles are new scope. Shipped in Plan 03b.**
  Immutable execution profiles (AgentProfile/AgentProfileVersion pinning)
  go beyond the shipped immutable `AgentVersion`. ADR:
  `docs/architecture/execution-profiles-decision.md`; plan:
  `docs/superpowers/plans/2026-12-31-agent-platform-03b-execution-profiles.md`.
  Deferred by ADR ruling: `NOT NULL` tightening of run pins and
  MCP/skill pin content (Plans 04/05).
- **Decision MP-4 — commerce protocols stay sandbox-only.** A5/A8 pilots
  (ACP/UCP/AP2/x402/MPP) are disabled-by-default, mock-only, and gated on
  legal/processor review per A8. The replacement authorizes no live wallet,
  payment, or commerce module.
- **Decision MP-5 — authority map (A2) vs shipped reality.** Largely
  aligned already: Supabase Auth + Postgres (identity, manifests, RLS lab
  migrations), D1 (control plane/edge metadata), free-tier posture per
  `BUDGET.md`. Open verify items are listed under WS-01/A2 below; no store
  is silently re-authoritative.
- **Known content caveats in the replacement file itself** (retained
  verbatim on owner instruction): it states a shared-chat source could not
  be read and a repository audit was pending at consolidation time — both
  are superseded by in-tree audit records (this checklist, current-state);
  and it retains a personal chat share URL in §13.

## WS-01 Repository discovery

- [x] Baseline audits, compatibility record, ADRs, data authority and
  rollback posture — `docs/architecture/current-state.md`, roadmap D1–D7
  conflicts, `BUDGET.md` ceiling table, `docs/architecture/studio-theme-decision.md`.
- [x] A2 formal inventory artifact (`inventory.json`): commit SHA, package
  manager, build/test scripts, Cloudflare routes/bindings, Supabase
  tables/RLS/storage, D1 migrations, CI permissions, OAuth callback domains
  (names only, never secret values) — `docs/architecture/inventory.json`
  (2026-12-31; live probes via Supabase connector: public schema empty,
  app migrations 001–015 not applied, storage RLS on, one public `assets`
  bucket; auth-config probe exposed provider secrets in plaintext —
  recorded by name only, rotation recommended).
- [x] A2 RLS two-tenant + unauthenticated probe recorded as a test —
  migrations 001–015 carry 0 `ENABLE ROW LEVEL SECURITY` / 0 policies
  across 39 tables (tenancy is app-layer, membership-scoped), so the
  formal probe is the API contract: `tenantIsolationMatrix.test.ts`
  asserts cross-workspace 404 (never 403/data) on 20 agent surfaces +
  workspace-scoped knowledge sources, 401 unauthenticated, with positive
  controls. Enabling DB RLS policies rides the staging-migration leg
  ([!] Supabase branching entitlement). Observation: deployment-approve
  validates its body schema before the ownership check (400 before 404;
  no data exposure).
- [x] Separate local/dev/staging/prod environment definitions with seed data
  — shipped: four templates share one 18-key set (base/local/staging/prod,
  parity + canonical-origin pins enforced by `check:env`, which now also
  runs a code census so every variable app code reads must be documented —
  this caught undocumented `PREVIEW_FRAME_ANCESTORS`); local template is
  dev-shaped (development/debug/studio-on/localhost) and
  `npm run db:seed:local -- --user <sub>` seeds an idempotent demo
  org/workspace/membership + agent into Postgres after `db:migrate`
  (`seedLocal.test.ts`, `envTemplates.test.ts`). Hosted staging itself
  remains `[!]` — no hosted environment exists (tracked at the
  Supabase-branch leg).

## WS-02 Design system and navigation

- [x] Semantic tokens (Sunny Beach palette), token-only theming, studio
  light/dark/system via token remapping — `check:colors` ratchet 0/0.
- [x] Authenticated studio chrome: contextual rail areas, inspector split
  pane (resizable, persisted), command palette, tabbed mobile panels.
- [x] Public 72px header vs authenticated compact header split per §7/A11
  (64px desktop / 56px mobile, 264px drawer / 72px rail) — shipped:
  public landing header 72px (4.5rem, was 4.6rem); authenticated
  workspace-home/studio header and project-editor header compact
  64px desktop / 56px at ≤760px; studio drawer min 264px (16.5rem).
  Deviation recorded: no discrete 72px rail element exists (studio left
  pane is the drawer; mobile uses tabbed panels) — rail spec has no
  current counterpart, for design review.
- [x] Integration Hub and Deployment Center navigation entries (with
  WS-08/WS-09), workspace selector, breadcrumbs, search, notifications,
  status footer. Shipped: `/studio/integrations` + `/studio/deployments`
  hub pages federating `ConnectionsPanel` and cross-workspace deployment
  jobs (`GET /api/agents/workspaces`, `GET /api/agents/deployments`,
  commits `2eed8cb`/`755be07`); studio/workspace headers link both hubs;
  agent list gains workspace selector + name search; lazily-loaded
  firing-alert notifications bell; shared `StatusFooter`.

## WS-03 Homepage hero and composer

- [x] Working prompt-composer generation path exists for the vibe-coding
  workspace (`POST /api/generate`, Workers AI free allocation, refusal
  telemetry) — related surface, not the master plan's agent composer.
- [x] Agent-creation composer per WS-03/§7 shipped on the studio home
  (WS-03 plan): 760–880px desktop (≥180px), 140px mobile input, 10 prompt
  suggestions, model/capability preference controls, locally-validated
  attachments (never uploaded), inline validation + focusable error
  summary, auth handoff with draft preservation and explicit resume.
  Cross-tab restore/replace shipped 2027-01-01 (D6): storage-event
  conflict banner with autosave pause, silent convergence on identical
  drafts, discard propagation. Server-side attachment scanning shipped
  2027-01-01 (D5):
  `POST /api/agents/composer/attachment-scan` — deterministic validation
  (allowlist/size/content sniffing + SHA-256), bytes never stored, not
  antivirus; composer gates creation on the verdict.
- [x] CMP-01…10 executed (`composerDraft` + `promptCreateComposer` suites;
  browser leg in `studio-browser-checks.ts` via CI). Server idempotency
  keys shipped for run creation in follow-on Slice B (keyed start replays
  the original run server-side); client single-flight + double-submit
  test in WS-03.

## WS-04 Template marketplace

- [x] Code-registry templates with golden validation (3 shipped:
  support-triage, hotel-booking, device-telemetry) and scope/approval
  disclosure on studio cards.
- [x] 20-template seed with marketplace search (300ms debounce),
  filters, preview sheet, prerequisites, clone-to-draft shipped on the
  code registry (WS-04 plan): 20/20 golden-validated (parse + structural
  check + sampleInput keys), TMP-01…06 executed (debounce/focus,
  no-results recovery, always-visible Preview/Use, accessible dialog
  with focus restore, clone isolation with registry deep-equality,
  mock/setup prerequisite labels). Marketplace *tables*, publisher
  review and cost disclosure beyond scopes remain roadmap Plan 06.

## WS-05 Agent Studio

- [x] One canonical manifest across canvas/tree/mind-map/outline;
  typed ports, undo/redo, autosave + conflict handling, keyboard graph
  editing (Plans 01–02; journey-verified).
- [x] Deterministic prompt compiler + proposal review (Plan 03 slice).
- [x] A3/A11 Profiles UI (Plan 03b): profile list, immutable version
  timeline with digests, snapshot/pin/unpin/rename/soft-delete, profile
  selector in the Run panel. Remaining: vN-vs-vN+1 compare, pinned-run
  badges in run history, profile selector in composer and Test/Deploy
  flows.
- [x] Studio demo surface per §7 sizing (max 1400×620–760px) on the public
  landing, if adopted (Appendix 3/5 detail). Adopted and shipped:
  `StudioDemo` section on the signed-out landing between the workflow
  and starting-points sections — a static, aria-hidden preview mock of
  the studio (outline/canvas/inspector/run) capped at 1400px wide and
  620–760px tall, honestly labelled as a preview with a link into the
  real studio; `studioDemo` test 1/1.

## WS-06 Agent conversational editing

- [x] Non-streaming slice: typed proposals, diff + permission-impacting
  grant visibility, Apply/Reject, server-side revision/schema/grant
  validation, never silent mutation (Plan 03).
- [x] Streaming transport, mock core (Plan 06): typed SSE envelope
  (`src/agents/streaming.ts`), fetch-streamed compile with progressive
  polite status + Cancel/Retry and result-only apply, plus a seq-deduped
  run-events tail ending `complete` on terminal runs. Inference stays
  deterministic — segments are staged summaries, never fabricated tokens.
- [!] Live model provider token streaming — deferred until an API host
  and provider credentials exist (roadmap conflicts 2–3); the streaming
  compiler port is where it lands.
- [x] Selection-aware commands beyond node targeting (e.g. region/group
  aware) when grouping becomes data (schema decision, not started).
  Schema decision taken and implemented (`docs/architecture/
  selection-groups-decision.md`): optional `groupId` on workflow nodes
  (same id schema; compiler-ignored editor data). Shipped multi-selection
  (shift-click canvas/outline), selection toolbar + Ctrl/Cmd+D/Delete
  shortcuts, group-move via Alt+arrow, and batch ops `duplicateNodes` /
  `removeNodes` / `moveNodes` / `groupNodes` / `ungroupNodes` with
  trigger protections; covered by agentOps + agentEditor selection tests.
  Deferred non-goals: group drag, named groups, spatial region select.

## WS-07 Generative UI

- [x] PoC decision: one runtime only — in-repo declarative renderer
  (A2UI-style document model); external A2UI/OpenUI packages rejected,
  Tambo reference-only — ADR `generative-ui-decision.md` (Plan 07).
- [x] Allowlisted, versioned component schema (v1, 16 types, hard
  bounds); malformed schema cannot execute code/actions (strict
  validation, text-only rendering, typed confirmed actions); accessible
  fallback; stable keys/streaming updates without focus or value loss
  (Plan 07; SCHEMA gate flipped — evidence in current-state).
- [x] OpenUI opt-in PoC renderer beside v1 (owner-directed amendment
  2027-01-01, `generative-ui-decision.md`): custom 7-component library
  over `genui-*` tokens, lazy chunk (studio static 70/90 kB gzip;
  OpenUI chunk 39.6 kB gzip), strict host pre-validation (parser
  errors / Query-Mutation / 64 KB bound reject wholesale), confirm-gated
  `ApprovalDecision` mapped to the v1 action shape; server prompt spec
  generated (`genui:openui-spec`). v1 remains authoritative; live
  generation stays `[!]` (C7).

## WS-08 SaaS and MCP connect-once

- [x] Provider registry, OAuth grants (PKCE S256, exact-match redirects,
  state/nonce), encrypted credential references only, refresh/revoke,
  disconnect cascade (A4; Plan 04) — **mock core shipped**: sealed-only
  credential references (fail-closed `SecretsUnavailableError`, ADR
  `connections-decision.md`), PKCE S256 mock OAuth with single-use hashed
  state/nonce + replay rejection, revoke-on-disconnect. Evidence:
  `agentConnections.test.ts`, `mcpGateway.test.ts` (replay/revoke),
  `agentConnectionRoutes.test.ts`. Live remainder `[!]` blocked on provider
  registrations + API host (live adapter fails closed
  `ProviderNotConfigured`); DNS-resolution pinning deferred (no resolver
  control; literal/name SSRF checks are the tested contract).
- [x] MCP gateway: discovery, tool schema hashes + drift quarantine,
  tenant-scoped reuse, per-agent capability grants, SSRF defenses
  (MCP-01…04 tests) — **mock core shipped**: canonical-JSON SHA-256
  `schema_hash`, drift ⇒ `quarantined` until editor re-accept, grants deny
  by default and resolve only connected/trusted/active tools, profile
  snapshots carry real `mcpPins` (no grant ⇒ Plan 03b empty-pin digests
  unchanged). Evidence: `mcpGateway.test.ts` (drift/SSRF),
  `agentConnections.test.ts` (grants/pins), `agentProfiles.test.ts`
  (pin-content), `connectionsPanel.test.tsx`, browser leg in
  `scripts/studio-browser-checks.ts` (CI `frontend-browser`).
- [x] JWT verification hardening per A4 (fixed issuer/audience, JWKS
  caching, fail-closed) — Plan 10: `verifySupabaseAccessToken` verifies
  locally via `jose` against the project's published JWKS (ES256/RS256
  pinned, issuer `<origin>/auth/v1`, audience `authenticated`, 10-min
  JWKS cache with kid-refetch cooldown); AUTH-01…04 negative tests
  formalized for the connections API surface (Plan 04: flag-off 404
  before auth, 401 unauthenticated, 403 viewer, 404 cross-tenant,
  strict bodies reject secret-shaped keys;
  `agentConnectionRoutes.test.ts`) plus the JWT negative matrix
  (expired/wrong-iss/wrong-aud/tampered/alg-confusion/anonymous/JWKS
  outage; `supabaseServerAuth`/`supabaseJwksContract` suites). Live
  project JWKS confirmed ES256 (2026-12-31). Topology note: the agents
  API mounts in Express today (Workers entry serves public routes
  only); the verifier is runtime-agnostic and Workers-compatible.

## WS-09 Deployment orchestration

- [x] A9 ledger tables (deployment_jobs/steps/outbox/approvals/
  installations) — adapted to the existing Postgres migration directory
  as migration 012 + Drizzle mirror (Plan 08; A9 summaries are
  illustrative, not verbatim SQL; ADR `deployment-decision.md`).
- [x] Adapter contract (§8): describeCapabilities → preflight → plan
  (immutable hash) → apply → verify → rollback → reconcile; no `Active`
  without verification — mock-core equivalents (`deploymentAdapters` /
  `agentDeployments` suites; DEPLOY/VERIFY/ROLLBACK gates flipped).
- [x] Website widget, REST/webhook, Docker adapters first (Plan 08) —
  deterministic mock implementations (embed snippet, SSRF-validated
  endpoint descriptor with simulated probe, compose descriptor);
  GitHub App, GitLab OAuth, React SDK after (same contract).
- [!] Real staging installs for the three adapters — blocked on a real
  destination + credentials (roadmap exit gate's staging leg); the mock
  core claims no live install.

## WS-10 Evaluation and observability

- [x] Evidence registers, published performance measurements, run traces
  for simulated runs (`docs/quality/*`, `docs/release/final-acceptance.md`).
- [x] Evaluation datasets/cases, pinned-version runs, deterministic
  assertions, baseline/candidate comparisons and publish-below-pass-rate
  refusal — Plan 05 mock core over the simulation runtime (no LLM judge,
  no live embeddings) (`agentEvaluations`/`agentKnowledge*` suites;
  browser legs in `scripts/studio-browser-checks.ts`).
- [x] PDF/DOCX ingestion (follow-on Slice A) — base64 payloads extracted
  server-side (`pdfjs-dist` legacy build, `mammoth`), quotas measured on
  decoded bytes, failures a fixed 422 (`agentKnowledge` binary suites,
  panel file flow); scanned/image-only PDFs fall back to best-effort OCR
  (Plan 12: pdfjs render at 2x + `tesseract.js` with bundled eng
  traineddata, 20-page cap, read-only cache; honest ready/0 chunks when
  OCR finds nothing).
- [!] Live-model evaluation, embeddings/vector retrieval, literal 1 GB
  ingestion load test — blocked on provider credentials and host/storage
  (deferred list in the Plan 05 ADR).
- [x] OpenTelemetry traces/metrics, dashboards, alert routing (Plan 09) —
  mock core: traces derived from the run ledger (OTLP/JSON shape,
  redacted by default), RED/USE metrics computed on read (no fabricated
  numbers), six threshold alerts with persisted occurrences proven by
  synthetic incidents, audit view, retention purge, agent export,
  owner-only erasure; `docs/operations/observability.md` + eight
  runbooks (`observability*` suites, browser leg in CI). Deferred:
  real OTLP collector delivery, notification routing, workspace-wide
  aggregation and organization-admin UI. Appendix 9 SLO gates retained
  as proposed/unmeasured.
- [!] Supabase-branch staging leg for migrations 001–015 — attempted
  2026-12-31, denied: "Branching is supported only on the Pro plan or
  above" (`entitlement_required`); re-attempted the same day via the
  Supabase connector after branching appeared enabled for listing —
  creation denied identically (402). Unblocks only on an org plan
  upgrade to Pro+; no bypass (no replacement project) attempted.
  Migrations verified via the PGlite harness (double-application) only;
  default branch untouched (live probe: only `0001 keepalive` applied,
  public schema empty — see `inventory.json`).

## WS-11 Security and privacy

- [x] Tenant isolation (cross-workspace 404), tool gateway approval
  enforcement, CSP, secret hygiene in CI (`scripts/verify-deployment.mjs`,
  server suites).
- [!] Independent penetration test + retest — blocked on a hosted staging
  environment (old §12.3 gates retained in Appendix 9; Plan 11).

## WS-12 Accessibility and responsive

- [x] WCAG 2.2 AA matrix + Chromium journeys (pointer/keyboard/
  forced-colors/reduced-motion), 320px layouts, ≥24px targets (axe
  target-size enforced in CI).
- [!] Manual assistive-technology sessions (NVDA/VoiceOver/TalkBack) —
  FA-21/FA-22 Blocked; cannot be satisfied by automation alone.
- [x] Firefox + WebKit Playwright suites (§9 BROWSER) — studio audit runs
  under `STUDIO_BROWSER` in the `studio-browser-engines` CI job (follow-on
  Slice D); forced-colors variant skipped on WebKit (emulation unsupported).
- [x] 200% zoom / RTL explicit passes named in WS-12 gate — shipped in
  `frontend-browser-audit.mjs`: `zoom200` states (home/dashboard/
  studio-editor at 720 CSS px, dsf 2 ≈ zoomed 1440 display) run the full
  collector + gate asserts; `rtl` states (home/dashboard/studio-editor)
  set dir=rtl via init script and assert direction applied, no
  horizontal overflow (either edge), one top-level main, one H1, no JS
  errors. Evidence: CI Chromium job.

## WS-13 Performance

- [x] Route bundle ceilings enforced in CI (studio 69/90 kB gzip);
  sandbox Node-side 25/100/500-node timings published, labelled
  non-reference.
- [!] ≥50 fps @ 100 nodes on the recorded reference laptop — not yet
  measured (no Chromium/reference hardware in sandbox).
- [x] Load/soak/spike/fault-injection execution with reports (Plan 10;
  old §7 profiles retained in Appendix 8). Executed locally 2026-12-30
  (`scripts/load-smoke.ts`, report `docs/quality/load-report-2026-12-30.md`
  + raw JSON): read load 1000 reqs 0 errors; edit contention 10 applied /
  90×409 with revision advance == applied (no lost writes); 30 run
  submissions (10 accepted, 20 limiter 429s, 0 5xx); fault probes 7/7
  (401/404×4/400, agent unchanged); spike ramp 1→50 readers 0 errors;
  45 s soak 35,200 reads, heap oscillates with GC. Hosted-staging
  scenarios (100–500 users, 8 h soak, 1 GB ingestion, restore drills)
  remain Blocked in `docs/quality/load-test-plan.md` until a hosted
  environment exists — not claimed done.

## WS-14 Release governance

- [x] Feature-flag kill switch + rollback rehearsal evidence (FA-03 Pass);
  reviewable per-task commits; `check:acceptance` refuses unsupported passes.
- [!] Staging canary, SBOM/signing, named owner sign-offs — blocked on
  hosted environment and people (Plan 11; old §§10/15–17 in Appendices 8–9).

## Annexes A2–A13 (cross-cutting remainder)

- [x] A2: per-domain authority ADR finalized (MP-5 verify items above);
  outbox for cross-store consistency where WS-09 lands — shipped as
  `docs/architecture/authority-decision.md`: one authority per domain
  (Supabase Auth identity; Postgres designated application data, not yet
  applied live; Cloudflare Workers/D1 edge with D1 id still placeholder;
  Supabase Storage assets; env templates + secret stores configuration;
  commerce authority none per MP-4), app-layer tenancy now with DB RLS
  policies as a stated precondition for hosted migration application,
  and all MP-5 verify items dispositioned (inventory, probe, env/seed
  shipped; hosted staging + D1 provisioning + OAuth secret rotation
  remain `[!]`/owner actions recorded in the ADR).
- [x] A3: AgentProfile/AgentProfileVersion/ProfilePin schema + lifecycle
  shipped in Plan 03b (migration 009, ADR
  `execution-profiles-decision.md`): immutable DB-enforced versions,
  pinned runs recording version + manifest digest, soft delete,
  PROFILE-01…04 tests (`agentProfiles`, `agentProfileRoutes` suites;
  browser leg `profile-*` steps). Deferred: `profile_version_id NOT NULL`
  tightening (needs backfill; ADR ruling 6) and MCP/skill pin content
  (Plans 04/05).
- [x] A5/A6: protocol matrix adoption order — MCP core (WS-08), A2A pilot
  after MCP, skills-discovery index behind flag (draft v0.2.0), WebMCP
  experimental only; robots/sitemap basics already shipped, OpenAPI/
  Agent Card/metadata endpoints todo (DISC-01…04). Decision record:
  `docs/architecture/protocol-order-decision.md` (commit `f43b871`) —
  adoption order MCP → A2A pilot behind flag → skills index behind flag;
  OpenAPI/Agent Card/metadata endpoints sequenced after the A2A pilot
  design, landing with that pilot rather than as standalone endpoints.
- [x] A7: trust-boundary controls implemented per boundary table as each
  protocol lands (SSRF/DNS-rebinding, schema digest, approval gates) —
  probe matrix shipped (`trustBoundaryProbe.test.ts`, 30 cases): SSRF
  validator rejects scheme/credentials/fragment/localhost/encoded-IP/
  IPv6/zone-id forms with typed codes and admits public https only
  (mock TLD behind explicit test allowance); OTLP derivation stable ids
  + status mapping; alert firing/dedup/silence. Residual: boundaries of
  live protocols (OAuth/MCP/model streaming) ride their [!] legs.
- [x] A8: commerce sandbox experiments only (mock ACP/UCP/AP2/x402/MPP),
  PAY-01…04 default-deny tests; live payments require separate legal/
  processor authorization (MP-4). Shipped: `server/agents/commerceSandbox.ts`
  (mock-only, flag-gated `COMMERCE_SANDBOX_ENABLED`, `.invalid` origins,
  idempotency ledger, approval-required) + PAY-01…04 matrix 9/9
  (`src/tests/server/commerceSandbox.test.ts`, commit `f7393ec`); no
  route/tool/manifest surface — follow-up live commerce requires the
  separate authorization above.
- [x] A12: phase gates tracked against roadmap Plans 01–11; the
  PRD/ADR → tests-first → review → dry-run → evidence execution rule is
  already the working method (Plans 01–03). Register:
  `docs/architecture/phase-gates.md` (commit `f43b871`) maps each plan
  to its gate evidence with honest `[!]` residuals (browser fps hardware,
  live runtime/registrations, hosted load, pentest/signing/canary).

## Forward acceptance vocabulary (§9 testing matrix → current evidence)

| ID | Status | Evidence pointer |
| --- | --- | --- |
| AUTH | done | Supabase Auth + verified-owner guards shipped; composer 401 handoff + explicit resume shipped (WS-03); AUTH-01…04 negative matrix shipped for connections API (Plan 04); A4 JWT hardening shipped (Plan 10: local JWKS verification, pinned issuer/audience/algorithms, fail-closed — `supabaseServerAuth`/`supabaseJwksContract` suites) |
| IDEMP | done | Revision-checked draft saves + run idempotency + composer single-flight/double-submit test shipped (WS-03); generic server idempotency keys shipped for run creation (follow-on Slice B: replay 200 / cross-agent 409 / concurrent exactly-one, `agentRunRoutes` + panel suites) |
| OFFLINE | done | Editor + composer local draft persistence shipped; composer draft survives navigation in browser leg (WS-03); full offline reconciliation journey shipped as a browser leg (follow-on Slice C: API-unreachable edit → draft retention across reload → online 409 collision → conflict-ui overwrite, verified against server state) |
| CONFLICT | done | Revision conflict surfaced, never silent overwrite (studio journey + suites) |
| SCHEMA | done (mock core) | Plan 07: strict v1 validator, 200-mutation seeded fuzz + unsafe corpus (genui.test), renderer/fallback/focus tests (genuiRenderer.test), panel + browser legs; live model generation blocked [!] |
| PERM | done | Rejected approval causes no side effect (journey + runtime suites) |
| MCP | partial | Mock gateway shipped (Plan 04): discovery, canonical schema hashes, drift quarantine, tenant reuse, per-agent grants, SSRF validator (MCP-01…04 suites); live MCP blocked [!] on provider registrations/host |
| EVAL | partial | Mock core shipped (Plan 05): datasets, pinned runs, comparisons, manifest-bound publish gate; live judge/embeddings blocked [!] |
| TENANT | done | Cross-tenant 404 across agents API (server suites) |
| DEPLOY / VERIFY | done (mock core) | Plan 08: hash-bound approval gate, verify-before-Active, compensation on failure (`agentDeployments` suite), DeployPanel + browser leg in CI; real staging installs blocked [!] |
| ROLLBACK | done (mock core) | Flag-off rollback rehearsal (FA-03) + Plan 08 deployment rollback (adapter compensation, prior-release reactivation; uninstall without reactivation); staging-leg rollback blocked [!] |
| ACCESS | partial | Keyboard journeys done; manual AT blocked [!] |
| MOBILE | done | 320px audits in CI browser gates |
| MOTION | done | Reduced-motion + forced-colors variants in CI |
| BROWSER | done | Chromium + Firefox + WebKit studio-audit matrices shipped (follow-on Slice D: `STUDIO_BROWSER` engine selection, `studio-browser-engines` CI job; forced-colors variant Chromium/Firefox only) |
| PRIVACY | done (mock core) | Redaction/no-secret logging tests shipped; WS-10 analytics minimization shipped (Plan 09): allowlist trace attributes, deep detail redaction, export never queries connections/secrets (`observabilityTraces` redaction corpus) |
| CI | done | Lint/type/unit/E2E/security gates fail build (`npm run ci`) |
| PERF | partial | Budgets enforced; reference-laptop fps [!] |
| PROFILE | done | PROFILE-01…04 in `agentProfiles`/`agentProfileRoutes` suites; profile lifecycle + pinned-run browser leg (`scripts/studio-browser-checks.ts`, CI frontend-browser) |
