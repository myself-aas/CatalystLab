# CatalystLab architecture — current state (Agent Platform Plan 01)

Recorded during Plan 01, Task 1. This is the measured baseline the agent-platform
refactor starts from; `docs/current-state.md` (the pre-existing control-plane
record) is unchanged apart from a pointer to this file.

Baseline commit: `3e1340e` (PR #114 merged 2026-12-30; local `main`, `origin/main`
and the working branch all at that commit, clean tree, `wrangler.jsonc` present).

## Command results from Task 1

Measured 2026-12-30 in the Linux sandbox used for this refactor
(Node v22.22.3 — the repo pins Node 24 in `.nvmrc`/`engines`; `npm ci` installed
681 packages with an `EBADENGINE` warning only). The plan's Windows measurements
are listed alongside, because they are the failures Task 1's fixes target on the
owner's Windows machine; they **did not reproduce** here and are not claimed as
re-measured.

| Check | Plan (Windows, 2026-12-31, Node 24.21.0) | This sandbox (Linux, Node 22) |
| --- | --- | --- |
| `templates.test.ts` (new Windows-path test) | FAIL `loadTemplate` splits on `/` only | FAIL as expected before the fix (`manifest id … must match the directory name`); PASS after splitting on `/[\\/]/` |
| `gates.test.ts`, `templates.test.ts` load | Failed to load (same path split) | Loaded and passed (the `loadTemplate` fix covers the shared code path) |
| `publicRoutes.test.ts` (AdSense crawler) | FAIL — `public/robots.txt` checked out CRLF | PASS (file is LF here); `.gitattributes` now pins `eol=lf` so Windows checkouts stay LF |
| `deployCli.test.ts` (directory symlink) | FAIL — Windows denies `symlink` without privilege | PASS (symlinks work here); test now skips via an `EPERM` probe so Windows without the privilege skips instead of failing |
| `autoMergeGate.test.ts` (merges a green PR) | FAIL — `jq` not installed | PASS (`jq-1.6` present); test now skips when `jq --version` fails and `CI` is unset |
| `controlPlaneDb.test.ts` (applies migrations) | FAIL — `reset` exits non-zero after all 13 migrations report success; cause unknown | PASS in ~51 s (2 tests). Cause **not reproduced and not diagnosed**; if it recurs on Windows, capture the child `status`/`signal`/`error` there before changing the test |
| `npm run ci` | Not run in the plan's baseline | PASS (exit 0) in this sandbox after the Task 1 fixes: 88 test files, 1032 passed, 1 skipped (the pre-existing deferred photography test in `templates.test.ts`); lint, typecheck, build, bundle, Cloudflare dry-runs and dependency gates all passed |

## Compatibility matrix

| Surface | Status | Notes |
| --- | --- | --- |
| `/lab`, `/lab/:projectId`, `/login`, `/signup`, `/chat`, `/` SPA routes | Unchanged | Plan 01 adds `/studio` routes only in Task 12; no existing route moves |
| Public marketing routes (`PUBLIC_ROUTES` in `src/config/site.ts`) | Unchanged | |
| `/api/lab/*` project API (`server/core/labRoutes.ts`) | Unchanged | Task 4 extracts shared guards without changing behaviour or messages; `labRoutes.test.ts` must pass unmodified |
| `/api/health`, `/api/*` 404 behaviour (`server/app.ts`) | Unchanged | Plan 01 mounts `/api/agents` beside `/api/lab` (Task 8) |
| `lab_projects`, `lab_project_revisions`, `lab_auth_owner_aliases` tables | Unchanged | No migration alters or drops an existing table (Global Constraint) |
| D1 control-plane migrations (`migrations/0001`–`0013`) | Unchanged | Separate store; Plan 01 agent tables live in Neon, not D1 (roadmap D1) |
| Supabase Auth identity (`supabase:<uid>` owner key, fail-closed 401) | Unchanged | Agent routes derive ownership the same way (`server/core/requestGuards.ts`, Task 4) |
| Existing env keys (`APP_ORIGIN`, `DATABASE_URL`, `SUPABASE_*`, `VITE_*`, …) | Unchanged | Templates must keep identical key sets (`scripts/check-env.mjs`) |
| `AGENT_STUDIO_ENABLED` | Extended (planned) | New key added in Task 8, empty in all env templates, default off; not present at Task 1 |
| Agent tables (`organizations`, `workspaces`, `memberships`, `agents`, `agent_versions`, `audit_events`, …) | Extended (planned) | Additive `CREATE … IF NOT EXISTS`, safe to rerun; Tasks 7 and 9. Not present at Task 1 |
| `/api/agents/*`, `/studio/*` | Extended (planned) | Tasks 8–14, behind `AGENT_STUDIO_ENABLED=1`; 404 when off. Not present at Task 1 |

## What can be reused (from the roadmap, confirmed in code)

- Verified Supabase identity and owner-scoped Express routes (`server/core/labRoutes.ts`, `src/lib/serverAuth.ts`)
- Revisioned autosave with conflict handling (`src/pages/useProjectAutosave.ts` → extracted in Task 11)
- AES-GCM secret sealing with key versions (`src/crypto/`) — used by later plans, not Plan 01
- Workers AI adapters whose output is always validated (`src/generate/workersAi.ts`) — Plan 03, not Plan 01
- A verified, atomic publish pipeline for static sites (`src/publish/`, `src/workers/deploy-api.ts`)
- chatcn components for graph, trace, run status, approvals, evaluations and command palette (`src/components/ui/chatcn/`)
- An axe and geometry browser harness (`scripts/frontend-browser-audit.mjs`)

## Gaps Plan 01 fills (and later plans)

Plan 01: organizations/workspaces/memberships, the `AgentManifest` model and ops,
immutable versions, the simulated durable runtime with approvals, the studio
outline editor, and evidence registers. Later plans (roadmap): canvas editor and
themes (02), production worker and live model (03), connections/secrets (04),
knowledge and evaluation (05), marketplace (06), generative UI (07), deployment
adapters (08), observability/governance (09), performance/accessibility evidence
(10), security/release (11). A hosted API origin is not recorded in the repo, so
hosted staging gates stay **Blocked** until one exists (roadmap conflict 3).

## Rollback plan

1. Unset `AGENT_STUDIO_ENABLED` (or set it to anything other than `1`) — `/api/agents` answers 404 before authentication and the UI shows no entry point. No rebuild needed for the API kill switch.
2. Redeploy the previous build (the pre-Plan-01 artifact) if the studio UI itself must disappear.
3. Leave the new agent tables in place. They are additive, do not touch `lab_projects`, and the previous build ignores them; dropping them is a deliberate, separate, destructive operation — do not do it as part of a rollback.
4. Verify after rollback: `/lab` projects load and save as before, `/api/health` is 200, and `/api/agents/capabilities` is 404.

## Plan 01 handover (Task 15, 2026-12-30)

- Tasks 1–14 are committed on this branch. Task 15 adds the browser evidence
  harness and closes the plan's gates; the studio ships behind
  `AGENT_STUDIO_ENABLED` (default off) with simulation-labelled runs and mock
  tools only.
- Evidence: `npm run ci` green; `npm run test:coverage` green (1180 passed,
  1 skipped); `npm run sec:secrets` clean; `npm audit --audit-level=low`
  reports 0 vulnerabilities (js-yaml fixed via `npm audit fix`, `ws` pinned
  to `^8.23.4` by an npm override because the forced fix would downgrade
  miniflare); `npm run verify:deploy` passed with the flag unset.
- Executed for real in the local sandbox: the API-level hotel-booking journey
  (create → edit label → publish → run → approve → succeeded, exactly one
  `hotel.book` row) and the flag rollback rehearsal over a persistent PGlite
  data directory (3011 ms; agent unchanged across off/on). See
  `coverage/studio-browser/report.json`.
- Browser evidence executed in CI (PR #115, `frontend-browser` job):
  `audit:frontend:ci` with the `studio-list`/`studio-editor` states, then
  `npm run audit:studio` (pointer, keyboard-only, and forced-colors journeys
  under reduced motion; screenshots + report uploaded as the
  `frontend-browser-audit` artifact). The first runs surfaced and fixed real
  defects: nested duplicate `<main>` landmarks in StudioPage, warn-chip
  contrast (`--color-amber-deep` darkened to 5.43:1), outline-row
  label/visible-text mismatches, and chatcn `Workflow` inline styles blocked
  by production CSP (fixed with `style-src-attr 'unsafe-inline'`; scripts and
  style elements stay strict).
- Registers: FA-03 is `Pass` on the rehearsal + verify:deploy evidence;
  FA-04/FA-21/FA-22 remain `Blocked` for later-plan scope, screen-reader testing, and zoom testing respectively, with the executed browser evidence recorded; the WCAG
  matrix stays `Not run` until axe/AT evidence exists. Simulated evidence is
  never recorded as live, staging, or assistive-technology proof.
- Known limitations carried from earlier tasks: sample-input prefill matches
  by manifest name; viewers see the editor shell (writes 403); graph overlays
  run events on the draft manifest; narrow-tab behaviour still wants the
  browser pass above. Windows re-verification of the Task 1 path fixes is
  still owed on a Windows machine.

## Plan 02 status (Tasks 1–10, 2026-12-31)

- Delivered: task-level plan + Studio-local theme decision record
  (`docs/architecture/studio-theme-decision.md`); pure tree/dependency/
  mind-map projections (`studioProjections.ts`); editable studio canvas
  (`StudioCanvas.tsx`) with persisted node positions, pan/zoom, drag with
  8 px snap (one `moveNode` on drop, Escape cancels), Alt+arrow keyboard
  move, typed-port drag + keyboard connect mode; Tree/Dependencies/Mind map
  views sharing the outline selection; command palette (Ctrl/Cmd+K),
  resizable inspector split, canvas branch grouping outlines and minimap;
  light/dark/system themes via semantic-token remapping (chatcn `.dark` on
  the editor root only). All edits still dispatch the Plan 01 `ManifestOp`s;
  no schema change, no migration, `AGENT_STUDIO_ENABLED` still default-off.
- Verification: unit suites for projections, canvas drag/ports, views,
  palette, split pane and themes green locally with `tsc`, `check:colors`
  and bundle checks (studio 66 kB gzip / 90 kB ceiling). The extended
  `npm run audit:studio` journey (drag node, drag/keyboard port connect,
  mind-map + palette-to-tree view switching, dark/light theme) runs in the
  CI `frontend-browser` job; this sandbox has no Chromium, so browser
  execution evidence comes from CI, not local runs.
- Performance: Node-side projection/layout timings at 25/100/500 nodes are
  published in `docs/quality/studio-performance.md` (sandbox, labelled
  non-reference). The ≥50 fps @ 100 nodes reference-laptop criterion is
  **not yet measured** and remains the open Plan 02 exit-gate item, with a
  human zoom pass, assistive-technology sessions (FA-21/FA-22), Plan 03
  prompt-to-agent creation (FA-04), and Windows re-verification.
- Registers: FA-04, FA-21 and FA-22 remain `Blocked` with Plan 02 evidence
  appended; WCAG rows 2.1.1/2.5.7/2.5.8 gained executed-evidence notes while
  staying `Not run` (full-criterion evaluation still owed). Nothing simulated
  is recorded as live, staging, or assistive-technology proof.
- Rollback unchanged from Plan 01: unset `AGENT_STUDIO_ENABLED` and
  `/api/agents` answers 404 with no studio entry point; drafts already saved
  are unaffected.

## Plan 03 status (prompt-to-agent creation slice, 2026-12-31)

- Delivered: task-level plan
  (`docs/superpowers/plans/2026-12-31-agent-platform-03-prompt-creation.md`)
  and the Agent Compiler (`src/agents/compiler.ts`): a pure, deterministic
  prompt→manifest compiler behind an `AgentCompiler` interface. Create mode
  matches the prompt to a code-registry template (keyword scoring with a
  confidence margin, clarifying questions below threshold) and returns a
  schema-validated candidate with `checkManifest` issues attached. Edit mode
  pattern-matches a bounded intent set (add approval step, add tool step with
  catalog-scoped grants, rename step/agent, set instructions, remove approval
  when no consequential tool is used) into `ManifestOp` proposals that are
  pre-applied to a clone and validated before they can be shown as
  applicable; unsupported phrasing is refused with the supported forms
  listed. `POST /api/agents/compile` (behind `AGENT_STUDIO_ENABLED`, after
  the existing auth guards) returns proposals only and writes nothing;
  `GET /api/agents/capabilities` advertises `compiler: 'deterministic'`.
  The studio gains a create-from-prompt panel on the home page and a
  conversational edit panel in the editor (selection-aware, reviewable
  op summaries + manifest diff, atomic pre-check, then normal dispatch).
  No schema change, no migration; runs remain `Simulation` and tools
  `mode: 'mock'`; the compiler is labelled deterministic everywhere — no
  live model is claimed.
- Verification: compiler unit suite (28 tests: matching, thresholds,
  intents, refusals, validation), server compile-route suite (flag-off 404,
  auth, prompt cap, malformed base, no-write guarantee), and studio panel
  UI tests (13) green locally with `tsc`, ESLint, `check:colors` 0/0 and
  the full `npm run ci` gate (studio bundle 69 kB gzip / 90 kB ceiling).
  Production `verify:deploy` passed. The extended browser journey
  (prompt-create leg + conversational approval-splice leg ahead of the
  template main journey, pointer/keyboard/forced-colors variants) executes
  in the CI `frontend-browser` job; this sandbox has no Chromium, so
  browser execution evidence comes from CI, not local runs.
- Deferred (roadmap Plan 03 remainder, not dropped): the Postgres-backed
  worker process, live model provider (the `AgentCompiler`/`ModelProvider`
  seams are where it lands), SSE run streaming, and run budgets/circuit
  breakers/dead letters. Blockers are the roadmap's recorded conflicts:
  no API host exists for hosted gates, and no billing profile or provider
  credentials exist for a live model (`BUDGET.md`). The roadmap's Plan 03
  exit gate (worker-kill idempotency, p95 orchestration overhead) therefore
  remains open; Plan 03's closing gate for this slice is the prompt→create→
  conversational-edit→publish→simulate→approve journey.
- Registers: FA-04 flipped to `Pass` after CI executed the extended journey
  green (build `492601d`), with the deterministic-compiler labelling and
  Simulation runs stated in its evidence;
  FA-21/FA-22 remain `Blocked`; WCAG 2.1.1 gained a Plan 03 evidence note
  while staying `Not run`. The ≥50 fps @ 100 nodes reference-laptop
  criterion from Plan 02 also remains unmeasured.
- Rollback: unset `AGENT_STUDIO_ENABLED` and `/api/agents` answers 404 with
  no studio entry point — compile included; capabilities-driven panels
  disappear with it. Agents created from compiled drafts are ordinary
  drafts and are unaffected.

## Plan 03b status (immutable execution profiles slice, 2026-12-31)

- Delivered: master annex A3 on the shipped foundation — mutable
  `AgentProfile` identities, immutable `AgentProfileVersion` snapshots
  (model, `in-process-simulation` worker label, published agent version +
  manifest SHA-256 over canonical JSON + grant snapshot, config SHA-256),
  `ProfilePin` records (development/release/rollback/recovery), soft
  delete, and runs that pin an exact profile version + digest for replay.
  Migration `009_execution_profiles.sql` is additive and idempotent;
  version immutability is enforced by the shared
  `reject_immutable_change()` trigger, and snapshot numbering is
  transactional (profile-row lock, max+1 under the unique constraint).
  Authority and deferrals are recorded in
  `docs/architecture/execution-profiles-decision.md` (MP-3).
- API (behind `AGENT_STUDIO_ENABLED` + auth, cross-workspace 404):
  `POST/GET /:id/profiles`, `PUT/DELETE /:id/profiles/:profileId`,
  `POST/GET …/versions`, `POST/GET …/pins`, `DELETE …/pins/:pinId`, and
  optional `profileVersionId` on `POST /:id/runs` (validated against the
  agent; unknown/foreign ids 404). Studio gains a Profiles panel
  (create/snapshot/pin/unpin/rename/soft-delete) and a profile-version
  select in the Run panel that sends no pin field when unchosen. No
  manifest schema change; runs remain `Simulation`.
- Verification: PROFILE-01…04 server suites (`agentProfiles`,
  `agentProfileRoutes`: rename leaves hashes untouched, v2 without
  mutating v1, pinned-run digest equality, cross-tenant 404), profiles
  panel + run-select unit tests, `tsc`/ESLint/`check:colors` 0/0, bundle
  budgets satisfied. The browser journey gained a profile leg
  (publish → create → snapshot → pin release → pinned run waits for
  approval → digest still visible) executing in CI `frontend-browser`
  (pointer/keyboard/forced-colors); no local Chromium in this sandbox.
- Deferred (recorded, not dropped): `execution_runs.profile_version_id`
  `NOT NULL` tightening (needs a backfill migration once every run can
  pin), MCP/skill pin content (Plans 04/05 — pin sets stored empty),
  vN-vs-vN+1 compare UI and pinned-run badges. Worker label stays
  `in-process-simulation` until the Plan 03 runtime remainder lands.
- Rollback: unset `AGENT_STUDIO_ENABLED` hides the endpoints and panels;
  profile rows remain for audit. No existing table is altered beyond two
  additive nullable run columns.

## WS-03 status (hero composer slice, 2026-12-31)

- Delivered: the master-plan composer on the studio home (the Plan 03
  PromptCreate panel upgraded; root `/` remains the vibe-coding
  workspace). Discriminated lifecycle mirroring Appendix 4 CMP-01…10:
  10 suggestion chips that populate without submitting, inline
  validation with a focusable error summary, Ctrl/Cmd+Enter submit
  (Enter = newline), single-flight submission with an honest cancel
  (compile is stateless, so a discarded attempt created nothing),
  model preference (built-in deterministic simulator selectable; live
  model shown unavailable with reason), capability toggles with
  permission explanations shown again at review, locally validated
  attachments that are never read or sent, autosaved drafts in a
  versioned localStorage record, and a 401 auth handoff that persists
  the draft and resumes only on explicit Restore. Sizing: ≤880px wide,
  ≥180px desktop composer, 140px mobile input, tokens only.
- Verification: `composerDraft` unit suite (store/validation) and
  `promptCreateComposer` suite (CMP-01…10 interactions incl.
  double-submit and cancel-honesty) green; Plan 03 panel tests updated
  for the spec's "Create agent" label. Browser journey gained chip +
  Ctrl+Enter + draft-continuity steps (CI `frontend-browser`,
  pointer/keyboard/forced-colors); no local Chromium in this sandbox.
- Deferred (recorded in the WS-03 SDD ledger): server-side attachment
  scanning (no API host), server idempotency keys (client single-flight
  this slice), cross-tab draft restore/replace UI, live model
  preference wiring (no provider credentials).
- Rollback: the panel only mounts when capabilities advertise the
  compiler; `AGENT_STUDIO_ENABLED=false` removes the entry point as
  before. Stored drafts are same-origin only and cleared on create,
  discard, or empty autosave.

## WS-04 status (template marketplace seed, 2026-12-31)

- Delivered: the template registry grows 3 → 20 (17 new templates built
  by a `seeded()` linear-graph helper whose grants/scopes are derived
  from the tool catalog, so they cannot drift). Six new mock tools
  (`calendar.list`, `crm.lookup`, `inventory.check`, `weather.lookup`,
  `translate.text`, `docs.create`) in the browser-safe catalog with
  deterministic server mocks; every template runs end-to-end in
  simulation. Only `hotel-booking` binds a consequential tool.
- Studio home marketplace (TMP-01…06): debounced search (300ms, input
  never remounts, focus retained), category filter chips with
  `aria-pressed`, `aria-live` result count, no-results state with
  Clear-filters and suggested categories, always-visible Preview/Use
  actions, and an accessible preview sheet (`role="dialog"`,
  `aria-modal`, labelled by template title) showing overview, ordered
  workflow steps, tool scopes with consequential-approval disclosure,
  prerequisites labelled "Mock tool — simulation only" (setup-required
  when unavailable), and sample inputs. Esc/backdrop/Close all restore
  focus to the invoking Preview button. Use Template (card or sheet)
  posts `{templateId}` only; server, compiler and `applyOp` all clone
  at their boundaries — proven by deep-equality registry tests.
- The deterministic compiler's strict-margin matching still resolves
  the three shipped prompts (hotel/support/telemetry) and the WS-03
  chip prompt to their original templates; new template wording avoids
  approval/book/guest stacking that could tie.
- Verification: `agentTemplates` golden loop now covers all 20;
  `templates` registry invariants; `agentTools` mock determinism;
  `studioPage` marketplace suites (fake-timer debounce, preview
  focus contract, clone isolation); server double-create isolation in
  `agentRoutes`. Browser leg (search → preview → Esc → clear) runs in
  CI `frontend-browser`; no local Chromium claimed.
- Deferred (Plan 06): marketplace DB tables/publisher review, vendor
  verification, cost disclosure beyond scopes. Rollback: registry and
  marketplace UI are additive; `AGENT_STUDIO_ENABLED=false` removes
  the surface as before.

## Plan 04 status (connections + MCP pin content, mock core, 2026-12-31)

- Scope: WS-08 executable core only. Live OAuth/MCP against real
  providers is **not** claimed anywhere; every non-mock provider path
  fails closed (`ProviderNotConfigured`). ADR:
  `docs/architecture/connections-decision.md`.
- Registry + sealing: migration `010_connections.sql` (additive,
  idempotent) adds `connections`, `oauth_states`, `mcp_servers` (+
  `connection_id` backing link), `mcp_tools`, `agent_connection_grants`.
  Secrets seal via the existing `src/crypto` envelope bound per row;
  without a keyring every write/open throws `SecretsUnavailableError`
  (no plaintext fallback). API exposes only `hasSecret: boolean`;
  audit rows carry ids/status only (asserted in suites).
- OAuth: PKCE S256 against the deterministic mock adapter; state/nonce
  stored hashed, single-use (CAS-consume before exchange), 10-minute
  expiry, exact `redirect_uri` match, replay/expired/mismatch rejected
  with coded 400s; disconnect revokes via the adapter once and wipes
  the sealed secret.
- SSRF: `validateOutboundUrl` — https-only, no embedded credentials or
  fragments, rejects localhost/trailing-dot/zone-id hosts and
  private/loopback/link-local/CGNAT/documentation/reserved literal IPs
  including decimal/hex/octal/short inet_aton forms and IPv6 loopback/
  ULA/link-local. DNS-resolution pinning is deferred (no API host /
  resolver control) and ledgered, not claimed.
- MCP gateway: discovery stores canonical-JSON SHA-256 `schema_hash`
  per tool; a changed hash quarantines the tool (grants/pins suspend
  at resolve) until an explicit editor re-accept; cross-workspace ids
  are 404 (MCP-01).
- Grants + pins: per-agent grants deny by default; resolution yields
  pins only for connected connections + trusted servers + active
  tools (allowlist respected). Profile snapshots inject the resolver:
  granted agents snapshot real `mcpPins [{serverId, toolId,
  schemaHash}]`; the default (unwired) resolver preserves Plan 03b
  empty pins and digests bit-for-bit. Historical versions are never
  rewritten on disconnect.
- API + panel: routes under the existing `AGENT_STUDIO_ENABLED` flag +
  auth (flag-off 404 before auth, 401 unauthenticated, 403 viewer,
  404 cross-tenant, strict bodies rejecting secret-shaped keys).
  `ConnectionsPanel` mounts on studio home with honest mock labelling,
  write-only secret input, MCP tool hashes/quarantine badges and
  grant toggles; its Connect flow uses a mock-only
  `oauth/mock-redirect` bridge (refuses non-mock providers/adapters).
- Verification: `agentConnections`, `mcpGateway` (SSRF/replay/drift),
  `agentConnectionRoutes` (AUTH matrix, no-secret bodies),
  `agentProfiles` pin-content digest invariance, `connectionsPanel`
  UI suites; browser leg (add mock connection → connect → disconnect,
  pointer + keyboard) in `studio-browser-checks.ts` runs in CI
  `frontend-browser`; no local Chromium claimed.
- Deferred/blocked `[!]`: live provider OAuth/MCP (registrations +
  API host), token refresh, DNS pinning, A4 JWT hardening. Rollback:
  `AGENT_STUDIO_ENABLED=false` hides all endpoints (404) and the panel
  degrades to empty/error states; sealed rows stay inert in Postgres.

## Plan 05 status (knowledge + evaluation, mock core, 2026-12-31)

- Scope: roadmap Plan 05 executable core only (WS-10). No live
  embeddings, PDF/DOCX parsers, LLM judge, or hosted 1 GB ingestion is
  claimed anywhere; retrieval is lexical and labelled simulation in UI
  and API. ADR: `docs/architecture/knowledge-evaluation-decision.md`.
- Schema: migration `011_knowledge_evaluation.sql` (additive,
  idempotent) adds `knowledge_sources`, `knowledge_chunks`,
  `agent_memories`, `evaluation_datasets`, `evaluation_cases`,
  `evaluation_runs`, `evaluation_case_results`, `evaluation_comparisons`.
- Knowledge: text/markdown ingestion (HTML tag-stripped; pdf/docx kinds
  refused with a typed error), deterministic paragraph chunking
  (≤900 chars) with SHA-256 provenance per chunk, hard quotas
  (per-source bytes/chunks, per-workspace sources/total bytes) checked
  before insert in one transaction, soft delete. Retrieval runs through
  an injected port; the wired default is tenant-scoped lexical ranking
  (capped term frequency, chunk-index tie-break, top 3). The runtime
  `retrieval` node (now in `RUNNABLE_NODE_KINDS`) fails closed on
  missing/foreign/deleted sources or an unwired retriever; the
  `kb.search` mock tool is unchanged and distinct.
- Scoped memory: additive manifest widening (`memory.mode: 'scoped'`,
  optional `ttlSeconds` 1..2592000; `checkManifest` flags ttl outside
  scoped mode). Entries keyed (workspace, agent, key) with per-entry
  expiry (default 86400s); expired rows read as absent and purge lazily.
  `startRun` preloads `memory.<key>` flat keys in scoped mode without
  clobbering explicit inputs. Viewer mutations forbidden; foreign
  workspace/agent ids are missing (404).
- Evaluation: datasets are agent-scoped fixture sets (no suite entity
  in v1); cases carry string-map input + deterministic expectations
  (`statusIs`, `outputContains`, `outputEquals`, `stateEquals`,
  `toolCalled`). Runs pin one exact profile version, execute through
  the simulation runtime (approvals auto-decided by the starter), and
  every `pass_rate` is computed from stored case results — clients
  cannot supply metrics. Comparisons run baseline+candidate on
  identical fixtures and record computed verdicts
  (improved/regressed/unchanged) with per-case deltas; `reviewer_id`
  stays null pending a human-approval workflow.
- Publish gate: when `manifest.evaluation.minPassRate` is non-null,
  `publishAgent` requires the latest completed run for the agent —
  over a profile version whose snapshotted manifest equals the draft
  ignoring the top-level `evaluation` block — to meet the threshold;
  otherwise refusal (`invalid`/`evaluation_gate`, HTTP 422). Null
  threshold is inert (all shipped templates unchanged). Bootstrap flow:
  publish → snapshot → evaluate → arm threshold → publish.
- API + panels: routes under `AGENT_STUDIO_ENABLED` + auth (flag-off
  404 before auth, 401, 403 viewer, 404 cross-tenant, strict bodies);
  `runtimeFor` wires the lexical retriever + DB memory loader by
  default. `KnowledgePanel` and `EvaluationPanel` mount on studio home
  below connections with honest lexical/simulation labelling; chunk
  text is never rendered outside run state and never enters audits.
- Verification: `agentKnowledge` (schema/ingestion/quota/retrieval/
  memory), `agentEvaluations` (runs/assertions/comparisons/gate incl.
  laundering + latest-run + boundary cases), `agentKnowledgeRoutes`
  (AUTH matrix, no-document-text audits), `knowledgePanels` UI, plus
  browser legs (ingest via panel; dataset+case+run shows computed pass
  rate) in CI `frontend-browser`; no local Chromium claimed.
- Deferred/blocked `[!]`: embeddings/vector retrieval, PDF/DOCX
  parsers, LLM-as-judge + live-model runs, literal 1 GB ingestion load
  test (host/storage), EvaluationSuite entity, comparison reviewer
  workflow, scheduled memory-expiry sweeps. Rollback:
  `AGENT_STUDIO_ENABLED=false` hides all endpoints (404); rows inert.

## Plan 06 status (streaming transport, mock core, 2026-12-31)

- Scope: WS-06 streaming remainder (roadmap Plan 03 SSE/streamed-editing
  remainder). Real transport, deterministic inference: no live provider
  or API host exists, so token streaming stays `[!]` blocked and nothing
  claims it.
- Contract: `src/agents/streaming.ts` — typed SSE events
  (`CompileStreamEvent` started|segment|result|completed|error;
  `RunStreamEvent` event|complete|error), zod-validated on receipt,
  incremental parser (split frames/CRLF, comments, multi-line data,
  malformed → typed outcome, flush at stream end). Decision record:
  `docs/architecture/streaming-decision.md`.
- Server: `server/agents/streamingCompiler.ts` port emits staged summary
  segments derived from the computed `CompileResult`, then the untouched
  terminal `result`; a throwing compiler yields a typed `error` event.
  Routes: `POST /compile/stream` and `GET /:id/runs/:runId/events/stream`
  — auth/strict-body/404s resolve as JSON before SSE headers; the tail
  replays by seq, lazy-advances lease-expired runs, ends `complete` on
  terminal status, and is bounded by client disconnect + a hard cap.
- Client: `src/pages/studio/streamClient.ts` (fetch-based; `EventSource`
  cannot POST or set auth headers). `ConversationPanel` shows segments in
  a polite live region while busy, Cancel aborts via `AbortController`,
  Retry replays the last request, and only the `result` event feeds the
  existing preview/Apply path — focus never leaves the prompt
  mid-stream. `PromptCreate` keeps the one-shot path. `RunPanel` appends
  streamed events to the cached run detail (seq-deduped, append-only)
  and revalidates detail + runs list on `complete`.
- Verification: parser (10), streaming compiler (5), streaming routes
  (7: pre-stream JSON errors, cross-tenant 404, waiting tail + client
  abort, completed replay ending `complete`), stream client (9:
  chunk-split reassembly, error-event rejection, abort forwarding),
  panel tests (live region + focus, cancel, retry; tail
  append/dedupe/revalidate, unmount abort, settled-run no-tail);
  browser legs (compile-stream + run-tail request evidence) in CI
  `frontend-browser`; no local Chromium claimed.
- Deferred/blocked `[!]`: live provider token streaming (credentials/API
  host), Postgres-backed worker. Rollback: unchanged —
  `AGENT_STUDIO_ENABLED=false` 404s both stream routes with the rest of
  the agents API; one-shot `/compile` and the detail poll remain as
  fallbacks.

## Plan 07 status (generative UI, mock core, 2026-12-31)

- Scope: WS-07 (spec §22–23, roadmap Plan 07). One authoritative runtime:
  an in-repo declarative renderer over a versioned allowlisted schema —
  external A2UI/OpenUI packages rejected (bundle ceiling, CSP/token
  discipline), Tambo reference-only. Decision record:
  `docs/architecture/generative-ui-decision.md`.
- Schema: `src/agents/genui.ts` — `GenUiDocument { schemaVersion: 1, … }`
  over 16 component types (spec §22.1 list; roadmap's "14" superseded by
  the spec list). Strict zod discriminated union + structural bounds
  (depth ≤ 6, nodes ≤ 100, payload ≤ 64 KB, duplicate keys rejected,
  tabs/accordion children must be cards). `parseGenUiDocument` never
  throws; `migrateGenUiDocument` is the version seam (future versions
  rejected with a typed reason).
- Renderer: `src/pages/studio/genui/GenUiRenderer.tsx` — validated
  documents only; invalid input renders the accessible fallback with the
  reason. All strings are React text (no HTML/URLs/styles from documents).
  Form values are renderer state keyed by form+field: streaming document
  updates reconcile by stable key without losing typed values or focus.
  Actions are typed intents emitted to the host; mutating submits and
  approval confirms require an inline confirmation step, approval reject
  emits immediately.
- Surface: `GenUiPanel` on studio home (flag-transitive via
  capabilities) — deterministic generator (`generateReferenceUi`) for the
  five §23 interfaces (hotel availability, clinic appointment, IoT
  dashboard, support ticket, GitHub review + approval), a
  malformed-schema simulation proving the fallback, and a simulation
  action log. Nothing is sent anywhere; no live model generation exists
  to claim.
- Verification: schema suite (registry coverage, unsafe corpus, bounds,
  200-mutation seeded fuzz with invariant walker), generator suite (five
  scenarios valid + deterministic + scenario-defining nodes), renderer
  suite (all types render, markup-as-text inertness, fallback, focus +
  value stability across updates, confirmation/action payloads), panel
  suite (scenario switch, malformed fallback, action log), browser leg
  (hotel flow + malformed fallback on the home panel, pointer/keyboard)
  in CI `frontend-browser`; no local Chromium claimed. `check:colors`
  0/0.
- Deferred/blocked `[!]`: live model generation (credentials/API host,
  same class as Plan 06), definition diff/approve/rollback authoring
  workflow (§22.1), server-side action execution, external runtime
  adoption. Rollback: panel mounts only inside the flag-gated studio
  home; unmounting `GenUiPanel` removes the surface, modules inert.

## Plan 08 status (deployment control plane, mock core, 2026-12-31)

- Scope: WS-09 (spec §8 adapter contract, A9/A10 ledger + event
  catalog, §9 DEPLOY/VERIFY/ROLLBACK gates, A13 DEPLOY-01…04).
  Decision record: `docs/architecture/deployment-decision.md` (A9
  adapted to Postgres migration 012 instead of D1; deterministic mock
  adapters; outbox rows are the audit, no publisher claimed).
- Ledger (migration 012 + Drizzle mirror): `deployment_jobs`
  (UNIQUE workspace+idempotency_key, CHECK-constrained states),
  `deployment_steps` (UNIQUE job+order), `deployment_approvals`
  (scope_hash = plan_hash, 24h expiry via injected clock),
  `deployment_installations` (content-derived external ids, one active
  per agent+target enforced transactionally), `deployment_outbox`
  (A10 `deployment.*` events written in-tx, unpublished).
- Adapters (`server/agents/deploymentAdapters.ts`): the §8 contract —
  describeCapabilities → preflight → plan → apply → verify → rollback →
  reconcile. Website widget (embed-snippet artifact), REST/webhook
  (endpoint descriptor; Plan 04 SSRF validator on the URL; injected
  probe, simulated-ok by default and labelled), Docker (compose
  descriptor). Apply is pure content derivation; verify independently
  re-derives the artifact (plus the webhook probe) — no adapter
  contacts anything external.
- Service (`server/agents/deployments.ts`): plan binds a published
  agent version (or optional profile version) + canonical
  `manifestDigest` + immutable `plan_hash` over kind, adapter version,
  version/profile, digest, normalized config, and steps; idempotent
  replay by (workspace, key). Apply gates on the latest approval
  (approved, unexpired, hash-bound), applies in-tx, verifies outside
  the tx, then either activates + supersedes the prior release or
  compensates via an adapter rollback step — nothing activates on
  unverified apply. Rollback reactivates the prior superseded release;
  uninstall does not. Reconcile reports desired-vs-observed drift.
- Surface: routes under `/:id/deployments…` (plan/list/get/
  approve/apply/rollback/uninstall/reconcile) behind the studio flag +
  auth with sibling tenant semantics (cross-workspace 404, viewer
  403), and `DeployPanel` below `ProfilePanel` (target-kind fields,
  publish guidance, hash/steps/approvals/installation detail,
  state-gated actions, simulation labelling).
- Verification: adapter contract suite (24: capabilities, preflight
  incl. SSRF rejections, deterministic ids, verify re-derivation,
  reconcile drift, plan-hash binding), service suite (29: idempotent
  replay, approval/expiry/rejection gates, probe-failure compensation,
  supersede, rollback reactivation, uninstall, reconcile tamper/missing,
  cross-tenant + viewer), route suite (7: flag-off 404 pre-auth, 401,
  strict-body 400, 409/422 mapping, full HTTP lifecycle), panel suite
  (6); browser leg (widget plan → approve → apply → Active) in CI
  `frontend-browser`; no local Chromium claimed. Migration applies
  twice via the test harness. Real external installs explicitly not
  claimed.
- Deferred/blocked `[!]`: real staging installs (destination +
  credentials — the roadmap exit gate's staging leg), GitHub App /
  GitLab OAuth / React SDK adapters, outbox publisher + retry worker,
  credential refs for external applies. Rollback: migration 012 is
  purely additive (no existing table changed) and
  `AGENT_STUDIO_ENABLED=false` 404s the deployment routes with the rest
  of the agents API.

## Plan 09 status (observability & governance, mock core, 2026-12-31)

- Decision: `docs/architecture/observability-decision.md` — derivation
  over pipelines. Plans 01–08 ledgers are the telemetry source; Plan 09
  adds one table (`alert_occurrences`, migration 013) and no collector.
- Service (`server/agents/observability.ts`): per-run trace derivation
  into OTLP/JSON shape (root/event/tool/approval spans, deterministic
  content-derived ids, allowlist attributes, deep redaction of
  secret-shaped keys/values); windowed RED/USE metrics computed on read
  (error rate with sampled counts, p50/p95 over finished runs, tool
  failure rate, tokens/run, stuck/queued/approval saturation proxies,
  deployment success, latest eval pass rate — empty windows report
  sampled 0); six threshold alert rules persisting occurrences with
  evidence (dedupe open, auto-resolve, editor+ acknowledge); audit
  view; retention purge of leaf detail rows only (summaries survive);
  export bundle (versions, runs, deployments, evaluations, redacted
  audit tail — connections/secrets never queried); owner-only
  typed-confirmation erasure (FK-ordered operational purge + archive;
  immutable snapshots survive; knowledge sources are workspace-scoped
  and untouched).
- Surface: routes under `/:id/observability…` (metrics, traces, audit,
  alerts list/evaluate/ack, retention purge, export, erase) with
  sibling tenant semantics; `ObservabilityPanel` lazy-mounted below
  Deployments. `docs/operations/observability.md` carries the SLO
  registry (Appendix 9 gates marked proposed/unmeasured) and eight
  runbooks under `docs/operations/runbooks/`.
- Verification: trace suite (6: derivation, parentage, determinism,
  redaction corpus, cross-tenant), service suite (15: window math,
  each alert rule firing on its synthetic incident and silent when
  healthy, ack/resolve lifecycle, purge/export/erasure FK safety),
  route suite (6: kill-switch pre-auth 404, 401, strict-body 400,
  viewer 403, cross-tenant 404, erasure 422/403/200 lifecycle), panel
  suite (5); browser leg (metrics visible → evaluate alerts) in CI
  `frontend-browser`; no local Chromium claimed. Migration 013
  double-applies via the harness.
- Staging-leg attempt: Supabase database branching on the connected
  project was denied — "Branching is supported only on the Pro plan or
  above" (`entitlement_required`, 2026-12-31). Default branch untouched;
  migrations 001–013 remain PGlite-harness-verified only.
- Deferred/blocked `[!]`: OTLP collector delivery + sampling, alert
  notification routing, scheduled retention sweeps, workspace-wide
  aggregation, organization-admin UI, billing meters. A4 JWKS hardening
  (spec A4) is code-only WS-08/11 scope queued as the next slice —
  today's fail-closed `getUser()` verification has no issuer/audience
  pinning. Rollback: migration 013 is purely additive and
  `AGENT_STUDIO_ENABLED=false` 404s the observability routes with the
  rest of the agents API.

## Plan 10 status (A4 JWT JWKS hardening, 2026-12-31)

- Decision: verify locally, pin everything. `verifySupabaseAccessToken`
  (`src/lib/serverAuth.ts`) no longer calls Supabase Auth per request;
  it verifies the JWT against the project's published JWKS using
  `jose` (`createRemoteJWKSet` + `jwtVerify`): issuer pinned to
  `<origin>/auth/v1`, audience pinned to `authenticated`, algorithms
  pinned to ES256/RS256 (HS256/none confusion rejected), JWKS cached
  10 minutes with kid-miss refetch cooldown (30s) and 5s fetch timeout.
  Every failure path — unconfigured, unreachable JWKS, unknown kid,
  expired, wrong iss/aud, bad signature — returns null (fail closed).
- Semantics preserved from the getUser era: config gates unchanged
  (validated project origin via `supabaseProjectUrl`, public key
  required via `isPublicSupabaseKey` with secret/service-role keys
  rejected, token-equal-to-public-key rejected, token length bounds);
  `sub` claim is the uid, `is_anonymous: true` claims are rejected,
  `email` claim passes through when a string. Sole caller
  `requireVerifiedOwner` unchanged. Live project JWKS confirmed to
  publish an ES256 P-256 key (fetched 2026-12-31).
- Topology note: spec A4 says "in Workers"; the agents API currently
  mounts in the Express server (`server/app.ts`) while the Workers
  entry serves public routes only. `jose` runs identically in both
  runtimes, so verification is Workers-compatible when the topology
  changes; no deployment change was made here.
- Verification: `supabaseServerAuth` suite rewritten around real ES256
  signing against a stubbed JWKS (valid accept; expired, wrong-issuer,
  wrong-audience, tampered-payload, other-key, HS256-confusion,
  alg-none, anonymous, empty-subject, and key-as-bearer rejects; JWKS
  HTTP-500 and network-throw fail-closed; no-config performs zero
  fetches; Vite-env fallback config still works);
  `supabaseJwksContract` suite proves only the public JWKS endpoint is
  fetched (no apikey/authorization headers, never `/auth/v1/user`),
  JWKS is fetched once across verifications, and unknown-kid tokens
  are rejected. Full CI + production `verify:deploy` green.
- Rollback: revert of the `serverAuth.ts` change restores getUser
  verification; `jose` becomes an unused dependency (removable in the
  same revert). No schema or env changes.

## Plan 11 status (follow-on slices A–D, 2026-12-31)

The four queued code-only slices from the Plan 09 `[!]` disposition
inventory, shipped as one PR with a commit per slice
(`docs/superpowers/plans/2026-12-31-followon-slices.md`).

- **Slice A — PDF/DOCX ingestion (WS-10).** Knowledge kinds `pdf`/`docx`
  join text/markdown/html end-to-end (migration 014 widens the kind
  CHECK; Drizzle + apiTypes unions). The ingest body is now a
  discriminated union: text kinds carry `text`, binary kinds carry
  strict-base64 `contentBase64`; quotas always measure the decoded size.
  Extraction loads lazily (`mammoth` for docx, the `pdfjs-dist` legacy
  build for pdf with verbosity silenced) so server start never pays for
  the parsers; both stay external in the server bundle (runtime deps)
  and never enter the client bundle. Structural extraction failures are
  a typed `KnowledgeExtractionError` mapped to a fixed 422 (no parser
  detail leaks); a valid-but-empty extraction (e.g. scanned PDF) is
  `ready` with zero chunks, honestly. The workspace guards' 256kb parser
  skips exactly the router-relative ingest path — the route mounts its
  own 2mb parser — while the same-origin, JSON-only, and in-handler auth
  checks are unchanged. The panel swaps the textarea for a file input
  on binary kinds with a client-side 1MB guard validated before create.
  Contract flips: the two tests asserting pdf refusal now assert `epub`
  refusal, and the knowledge-routes harness dropped its pre-parser to
  mirror production mounting (guards parse).
- **Slice B — generic server idempotency keys (IDEMP).** `POST
  /:id/runs` accepts an optional `idempotencyKey` (1–128 chars).
  Migration 015 adds `execution_runs.idempotency_key` and a partial
  unique index on `(workspace_id, key)`. A keyed retry replays the
  original run with 200 — no second row, no second audit — while the
  same key against a different agent in the workspace conflicts with
  409. The authoritative check sits inside the existing per-workspace
  advisory-locked transaction (an unlocked fast-path read covers
  sequential retries), so concurrent same-key starts create exactly one
  run, proven by a Promise.all race test. The key is server-internal
  and never serialized; unkeyed starts are unchanged. RunPanel sends a
  fresh `crypto.randomUUID()` per Start click.
- **Slice C — full offline reconciliation journey (OFFLINE).** Browser
  leg in pointer + keyboard journeys (skipped under forced-colors):
  agent writes are made unreachable (PUTs fulfilled 503 at the route
  layer — a socket-level offline context would also block the document
  reload this leg proves, and exercises no additional client logic),
  an edit fails its autosave with the Retry affordance and persists to
  the localStorage draft, a full page reload reapplies the draft and
  re-surfaces the failure, then connectivity returns while the server
  revision has moved: Retry collides (409) and "Save my version"
  reconciles, verified against server state. The 409 contract itself
  was already proven locally (`agentRoutes.test.ts` stale-revision
  case); this leg proves the wiring in a real browser (CI evidence —
  no local browser in the authoring sandbox).
- **Slice D — Firefox/WebKit browser matrices (BROWSER).**
  `STUDIO_BROWSER` selects the Playwright engine in the studio audit
  (unset preserves the historical Chromium job exactly; unknown values
  fall back to Chromium with a visible blocked note). The forced-colors
  variant is skipped on WebKit (emulation unsupported), recorded in
  `blocked`. New `studio-browser-engines` CI job matrices firefox +
  webkit with `fail-fast: false`, same Node 24 pinning and action SHAs
  as the Chromium job. Engine pass/fail evidence is CI-only by
  construction here.
- Verification: knowledge suites 43/43 (9 new), run routes 19/19
  (6 new), panel suites green; tsc 0; ESLint clean on touched files;
  build + bundle budgets hold; full `npm run ci` and production
  `verify:deploy` green (see PR). Rollback per slice: A = revert +
  migration 014 down (CHECK narrowing is safe only with no pdf/docx
  rows); B = revert (column/index inert without writers); C/D = revert
  (test/CI only). Not claimed: embeddings/live-eval/1GB load test
  (still `[!]`), scanned-PDF OCR, idempotency keys on write surfaces
  beyond run creation.

## Plan 12 status (remaining `[!]` inventory dispositions, 2026-12-31)

Dispositions from the Plan 09/11 `[!]` inventory, actioned in order of
what is actually unblockable from code:

- **Supabase-branch staging leg — re-attempted, still `[!]` dependency-
  wise.** Branching is enabled for listing, but branch creation is
  denied identically (`402 entitlement_required`, Pro plan or above,
  org `nzbwrtuxnswckcwsyrxz`). No bypass attempted (no replacement
  project). Unblocks only when the org upgrades; the leg then creates
  one branch, applies `server/db` 001–015 there, and records schema
  evidence without touching the default branch.
- **A2 formal inventory — shipped.** `docs/architecture/inventory.json`
  generated from repo files plus read-only live probes (Supabase
  connector): live `public` schema is empty and only migration
  `0001 keepalive` is applied (app migrations 001–015 are **not** live),
  storage tables are RLS-enabled with one public `assets` bucket, auth
  providers are github/google (names only), D1 migrations 0001–0013 are
  listed with the `REPLACE_WITH_D1_UUID` placeholder still unprovisioned,
  CI permissions are least-privilege per workflow. The auth-config
  probe returned OAuth client secrets in plaintext; the inventory
  records names only and rotation of those provider secrets is
  recommended.
- **Scanned-PDF OCR — shipped (Slice: OCR).** When a PDF yields no
  embedded text, ingestion falls back to rendering pages (pdfjs +
  `@napi-rs/canvas`, 2x, 20-page cap) and OCR (`tesseract.js` + bundled
  `@tesseract.js-data/eng` traineddata, `cacheMethod: 'none'` so nothing
  is written to the process cwd). Best-effort by design: OCR failure or
  an OCR-empty page keeps the previous honest contract (`ready`, zero
  chunks) instead of failing the ingest. Two gotchas recorded in code:
  pdfjs v6 takes `canvasFactory` on `getDocument`, and renders into a
  caller-created canvas because pdfjs resets factory-created canvases
  after each render. Evidence: image-only PDF fixture ingested with
  both OCR lines in chunks; blank scan stays ready/0 (`agentKnowledge`
  suites, 45/45).
- **Follow-on slices shipped (post-inventory remainder):** WS-01 tenant
  probe (`tenantIsolationMatrix.test.ts`: 20 surfaces cross-workspace
  404 + 401s; migrations carry 0 RLS enables/policies over 39 tables —
  app-layer tenancy; DB RLS rides the staging leg), A7 trust-boundary
  probe (`trustBoundaryProbe.test.ts`: SSRF validator code matrix incl.
  encoded-IP/IPv6/zone-id forms, OTLP derivation stability, alert
  firing/dedup), §7/A11 header split (public 72px; authenticated
  64px/56px; studio drawer min 264px; no discrete 72px rail element —
  deviation recorded), WS-12 200% zoom + RTL passes in
  `frontend-browser-audit.mjs` (evidence: CI Chromium job). Approval
  route observation: body-schema validation precedes ownership check
  (400 before 404; no exposure).
- **Env/seed definitions — shipped.** Four templates (base/local/
  staging/prod) share one 18-key set; `check:env` enforces parity,
  canonical-origin pins, and a code census (every `process.env` /
  `import.meta.env` read in app code must be documented — it caught
  undocumented `PREVIEW_FRAME_ANCESTORS`). `db:seed:local` seeds an
  idempotent demo org/workspace/membership + agent into local Postgres
  after `db:migrate` (refuses `NODE_ENV=production`). Hosted staging
  remains `[!]` — no hosted environment exists.
- **A2 authority ADR — finalized.** `docs/architecture/authority-decision.md`:
  one authority per domain (Supabase Auth identity; Postgres designated
  application data — migrations 001–015 still not applied live; D1
  designated but `REPLACE_WITH_D1_UUID` placeholder unprovisioned;
  Supabase Storage assets; four-template configuration authority;
  commerce authority none per MP-4). App-layer tenancy is the current
  control; enabling Postgres RLS policies is recorded as a precondition
  for applying migrations to any hosted database. All MP-5 verify items
  dispositioned; OAuth secret rotation recorded as an owner action.
- **Pentest-adjacent evidence:** `npm audit` = 0 vulnerabilities at
  every severity (2026-12-31, with the OCR dependencies installed).
  Self-assessment only — the independent pentest + retest gate remains
  `[!]` pending a hosted staging environment.
- **Still `[!]` with their external blockers unchanged:** live model
  provider token streaming + live OAuth/MCP registrations (credentials
  + API host), real staging installs for the three adapters
  (destination + credentials), live-model evaluation + embeddings/vector
  retrieval + literal 1 GB load test (provider credentials + host),
  manual assistive-technology sessions (people + AT rigs), ≥50 fps on
  the reference laptop (reference hardware), staging canary/SBOM/
  signing/named sign-offs (hosted environment + people). None of these
  are claimed done; each unblocks on the named external input.

## Batch status (checklist completion, 2026-12-30)

- **A5/A6 protocol order decided** (`protocol-order-decision.md`,
  commit `f43b871`): MCP core shipped first; A2A pilot after MCP behind
  flag with A7 entry criteria; skills-discovery index behind flag at
  draft v0.2.0; WebMCP experimental only. OpenAPI/Agent Card/metadata
  endpoints sequenced after the A2A pilot design (checklist 347 ticked
  as decision-recorded).
- **A12 phase-gate register** (`phase-gates.md`, `f43b871`): Plans 01–11
  mapped PRD/ADR → tests-first → review → dry-run → evidence, with
  honest `[!]` residuals (347/362 ticked accordingly).
- **A8 commerce sandbox shipped** (`commerceSandbox.ts`, `f7393ec`):
  library-only mock ACP/UCP/AP2/x402/MPP behind
  `COMMERCE_SANDBOX_ENABLED=1`; PAY-01…04 matrix 9/9; no route surface;
  live commerce still requires separate legal/processor authorization
  per MP-4 (checklist 359 ticked).
- **Item 111 hub navigation shipped** (`2eed8cb` server, `755be07`
  frontend): `GET /api/agents/workspaces` + `GET /api/agents/deployments`
  (membership-scoped, tenant-matrix 5/5); `/studio/integrations` and
  `/studio/deployments` hub pages; header links; agent workspace
  selector + name search; lazy firing-alert notifications; shared
  status footer; `studioNav` suite 5/5.
- **Remaining `[ ]`:** 158 (studio demo sizing), 174 (selection-aware
  commands), 316 (load/soak/spike/fault-injection execution).
- **Item 174 selection-aware commands shipped** (`selection-groups-decision.md`):
  optional `groupId` node data (compiler-ignored), multi-selection via
  shift-click, selection toolbar (Duplicate/Group/Ungroup/Select group/
  Delete), Ctrl/Cmd+D + Delete shortcuts, Alt+arrow group move, batch ops
  in `ops.ts` with trigger protections. Group drag and named groups are
  recorded non-goals.
- **Item 158 studio demo shipped**: §7-sized (≤1400×620–760px) static
  Agent Studio preview section on the signed-out landing, honestly
  labelled, linking into the real studio.
- **Item 316 load/soak/spike/fault-injection executed locally**
  (`docs/quality/load-report-2026-12-30.md`, raw JSON alongside):
  in-process PGlite harness (`npm run load:smoke`) — reads 1000/0 errors,
  edit contention with zero lost writes (409s explicit), run limiter
  engaging under burst (20×429, no 5xx), fault probes 7/7, spike ramp
  graceful to 50 readers, 45 s soak heap-stable. Hosted-staging scenarios
  in `load-test-plan.md` remain Blocked until a hosted environment exists.
  That was the last open `[ ]`: the checklist now has none outstanding
  (all remaining items are `[!]` with named external blockers).
