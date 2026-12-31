# Agent Platform Refactor Roadmap

**Spec:** `docs/CatalystLab Technical Specification.md`

The spec describes about eleven independent subsystems plus release operations. One plan for all of it would fix interfaces that depend on results nobody has yet. This roadmap splits it into ordered plans. Each one ships working, tested software behind a flag. Plan 01 and Plan 02 are written at task level: [2026-12-31-agent-platform-01-foundation.md](2026-12-31-agent-platform-01-foundation.md), [2026-12-31-agent-platform-02-studio-editor.md](2026-12-31-agent-platform-02-studio-editor.md). Plan 01 has passed its exit gate, so Plan 02 is initiated; write each later plan when the plans it depends on have passed their exit gate. Plan 03 is initiated as its prompt-to-agent creation slice: [2026-12-31-agent-platform-03-prompt-creation.md](2026-12-31-agent-platform-03-prompt-creation.md) (deterministic Agent Compiler + conversational editing behind `AGENT_STUDIO_ENABLED`). The Plan 03 production-runtime remainder — Postgres-backed worker, live model provider, SSE, budgets/circuit breakers/dead letters — stays deferred until an API host and provider credentials exist (conflicts 2–3), so the Plan 03 exit gate in the table does not close with the slice. On 2026-12-31 the spec file (`docs/CatalystLab Technical Specification.md`) was replaced by the consolidated master refactoring plan at the same path; the superseded spec text is retained inside it as Appendices 8–9 (original § numbering intact), and `docs/architecture/master-plan-checklist.md` carries the section mapping, recorded decisions and status checklist against the new plan.

## Where the repository stands (measured 2026-12-31, commit dc03ae2, Windows 11, Node 24.21.0)

| Check | Result |
| --- | --- |
| Typecheck | Pass |
| Lint (`src`, `server`, `server.ts`, `packages/cli/src`) | Pass. `eslint .` crashed once because a dot-directory was deleted during the scan |
| `vite build` | Pass |
| Bundle budget | Pass, with **3 kB gzip left** of the 900 kB total. `/chat`, a demo page, holds 242 kB of it |
| Unit and server tests | 980 passed, 7 failed, and 2 more files (`gates`, `templates`) failed to load. Three failures came from `wrangler.jsonc` being deleted during the run; the rest are listed in Plan 01, Task 1 |
| `npm run ci`, browser gates, load tests | Not run |

What can be reused:

- Verified Supabase identity and owner-scoped Express routes (`server/core/labRoutes.ts`, `src/lib/serverAuth.ts`)
- Revisioned autosave with conflict handling (`src/pages/useProjectAutosave.ts`)
- AES-GCM secret sealing with key versions (`src/crypto/`)
- Workers AI adapters whose output is always validated (`src/generate/workersAi.ts`)
- A verified, atomic publish pipeline for static sites (`src/publish/`, `src/workers/deploy-api.ts`)
- chatcn components for graph, trace, run status, approvals, evaluations and command palette
- An axe and geometry browser harness (`scripts/frontend-browser-audit.mjs`)

What does not exist: organizations or roles, an agent model, a runtime, a job queue in the Express/Neon stack, connections, knowledge storage, OpenTelemetry, load-test tooling, theme switching.

## Decisions this roadmap makes

| # | Decision | Reason |
| --- | --- | --- |
| D1 | Agent data lives in Neon Postgres beside `lab_projects`. D1 stays the store for published sites | `docs/current-state.md` forbids dual writes, and agents need the same owner checks and transactions as projects |
| D2 | Extend the Express API. No new framework or service until Plan 03 adds a worker process | One deployable to roll back |
| D3 | One canonical `AgentManifest`. Outline, canvas, tree, mind map and conversational edits all emit the same `ManifestOp` values | Spec §2: one canonical manifest state across views |
| D4 | The runtime, not the graph, enforces approval of consequential tools | A user or a model can delete an approval node. Neither can bypass the gateway |
| D5 | The accessible outline editor ships before the drag-and-drop canvas | It is the required non-drag alternative (WCAG 2.5.7) and it proves the op model |
| D6 | One server flag, `AGENT_STUDIO_ENABLED`, off by default. With it off, `/api/agents` answers 404 and the UI shows no entry point | Kill switch without a rebuild |
| D7 | Database changes only add objects, and every SQL file is safe to run again | `scripts/migrate-db.mjs` keeps no ledger and reruns every file each time |

## Conflicts between the spec and the repository

Items 1 to 3 need the owner's decision. Plan 01 proceeds on the stated default.

1. **Product scope.** `AGENTS.md` rule 1 limits the repository to the coding workspace, and `PRODUCT.md` says the same. Default: Plan 01, Task 1 widens both to include agent building and keeps the ban on commerce and editorial modules.
2. **Zero cost.** `CLAB-REFACTORING-PLAN.md` assumes no paid service. `BUDGET.md` estimates about 30 generations a day on the free Workers AI allocation, shared by all tenants. The spec's 99.9% availability, 8-hour soak and 500-user peak need paid hosting. Default: simulation only until Plan 03, and load tests always use the stub model.
3. **API host.** The Cloudflare Worker proxies `/api/*` to `API_ORIGIN`, and the repository does not record a live Node host. Every staging gate and the Plan 03 worker need one. Default: develop against Docker Compose; hosted gates stay Blocked.
4. **Bundle budget.** The studio cannot ship inside a 3 kB margin, and the script says never to raise the budget. Plan 01, Task 3 replaces the single total with a ceiling per route, which spec §6 asks for.
5. **Themes.** Spec §3 wants light, dark and system themes. `DESIGN.md` fixes a paper dashboard and a dark bench. Decided for Plan 02 in `docs/architecture/studio-theme-decision.md` (Studio-local light/dark/system, token remapping only); implementation is Plan 02 Task 8.

## Plans in order

| Plan | Delivers | Spec | Needs | Exit gate |
| --- | --- | --- | --- | --- |
| **01 Foundation slice** | Tenancy, manifest, versions, simulated durable runs with approvals, outline editor, evidence registers | §1, §2, parts of §3, §4, §8, §9 | None | Create from template → edit → publish → simulate → approve passes in a browser, with tenant isolation tests green |
| **02 Studio editor** | Drag-and-drop canvas with typed ports, grouping, minimap, zoom, snap; mind map; tree; dependency view; command palette; split panes; themes; touch and pen | §3 | 01 | Every canvas action has a keyboard path; ≥ 50 fps at 100 nodes on the recorded reference laptop; 25, 100 and 500-node results published |
| **03 Production runtime** | Postgres-backed worker, live model provider, remaining node kinds (retrieval through a stub until 05), budgets, circuit breakers, dead letters, SSE, streamed conversational editing that proposes `ManifestOp` diffs | §2, §3, §7 | 01, API host | Killing a worker mid-run causes no duplicate side effect; p95 orchestration overhead ≤ 300 ms |
| **04 Connections** | Sealed secrets, OAuth/OIDC with PKCE, OpenAPI, MCP, webhooks, scopes, rotation, health, rate-limit display, revocation, mock mode | §2, §4 | 03 | SSRF, replay and revocation tests pass; no secret appears in browser code, logs or exports |
| **05 Knowledge and evaluation** | Ingestion, retrieval, scoped memory, datasets, suites, regression comparison, publish gates | §2 | 03 | Publish is refused below the manifest's pass rate; 1 GB ingestion test meets quota rules |
| **06 Templates and marketplace** | 17 more templates (20 in total), search, filters, detail, sandbox, cost and scope disclosure, remix, install, publisher review | §4 | 04, 05 | All 20 pass golden tests |
| **07 Generative UI** | Versioned allowlisted schema, 14 component types, streaming updates, five reference interfaces, fallback | §5 | 03 | Property-based tests reject every unsafe schema; streaming keeps focus, input, scroll and selection |
| **08 Deployment control plane** | Adapter contract; website widget, REST/webhook and Docker; then GitHub App, GitLab OAuth, React SDK | §4 | 03, 04 | Install, verify, update, rollback and uninstall pass in staging for the first three |
| **09 Observability and governance** | OpenTelemetry traces, RED/USE metrics, dashboards, alerts, organization administration, audit views, retention, export and deletion, eight scenario runbooks | §2, §13, §14 | 03 | Synthetic incidents fire each alert; redaction tests pass |
| **10 Performance and accessibility evidence** | k6 profiles, soak, fault injection, field and lab web vitals, full WCAG register execution | §6, §7, §8 | 02 to 09, staging | Each §6 row holds a measured value; no critical or serious A/AA failure is open |
| **11 Security and release** | Threat model, pentest plan and retest, SBOM, artifact signing, canary, rollback rehearsal, restore drill, GO/NO-GO record | §9, §10, §12, §15 to §17 | 10 | Every blocking gate passes with evidence and named sign-offs |

Plans 02 and 03 can run in parallel after 01. So can 04 and 05, and then 06, 07 and 08, once each one's own dependencies are met.

Security and accessibility are tested in every plan. Plans 10 and 11 collect system-wide evidence; they are not the first time either is checked.

## Where each entity in the data contract is built

| Entity | Plan |
| --- | --- |
| Organization, Workspace, User (the verified Supabase ID), Membership, Agent, AgentVersion, AuditEvent, ExecutionRun, Approval | 01 (tables) |
| Workflow, Node, Edge, Tool grant | 01 (inside `AgentManifest`) |
| Template | 01 (code registry), 06 (marketplace tables) |
| Connection, SecretReference | 04 |
| KnowledgeSource, EvaluationRun | 05 |
| Deployment, Installation | 08 |

## Documents the spec requires

| Document | Created in |
| --- | --- |
| `docs/architecture/current-state.md` | 01, Task 1 |
| `docs/quality/performance-budget.md`, `docs/quality/load-test-plan.md`, `docs/quality/wcag22-aa-matrix.md`, `docs/release/final-acceptance.md` | 01, Task 2 |
| `docs/operations/observability.md`, `docs/operations/runbooks/` | 09 |
| `docs/security/pentest-plan.md`, `docs/release/rollout-plan.md`, `docs/release/rollback-plan.md` | 11 |

## Gates a coding agent cannot pass alone

These stay `Blocked` in the acceptance register until a person supplies the evidence:

- Independent penetration test and retest (§12)
- NVDA, VoiceOver and TalkBack sessions on real devices (§8)
- On-call staffing, incident commander and release captain (§14, §15)
- Sign-off by product, engineering, security, accessibility and operations owners (§9, §10, §17)
- Provider registrations. `docs/integrations.md` lists the GitHub, Google, Notion and Discord IDs as not issued
- A hosted staging environment, a restore drill against a real backup, and canary traffic
