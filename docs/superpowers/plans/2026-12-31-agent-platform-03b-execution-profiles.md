# Agent Platform 03b: Immutable Execution Profiles (master annex A3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans with superpowers:test-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement master-plan annex A3's immutable execution profiles on the shipped foundation: a mutable `AgentProfile` identity per agent, immutable `AgentProfileVersion` snapshots (model, worker type, published agent version + manifest digest, capability-grant snapshot, config + SHA-256), pins, soft delete, and runs that can pin an exact profile version for reproducible replay. This is the next slice of the updated master plan (`docs/CatalystLab Technical Specification.md`, A12 Phase 3) after Plans 01–03; it does not renumber roadmap Plan 04 (Connections).

**Architecture:** Profiles are a server-side domain beside `agents`/`agent_versions` (Supabase Postgres via `server/db/*.sql` migrations, PGlite in tests, drizzle schema in `server/db/agentSchema.ts`), following the Plan 01 patterns exactly: workspace-membership tenancy resolved through the parent agent (cross-workspace answers 404), `Outcome<T>` results, immutability enforced by the existing `reject_immutable_change()` trigger precedent, and additive idempotent migrations (next number `009`). A profile version snapshots the agent's latest *published* version: canonical-JSON SHA-256 over the manifest plus the tool-grant set, model payload from the manifest, and an honest worker label (`in-process-simulation` — the Plan 03 production worker does not exist yet). Editing configuration means creating version N+1 transactionally (row-locked max+1 under the unique constraint); renaming the identity never versions. Runs gain nullable `profile_version_id` + `manifest_digest` columns: a run created with a profile version stores both (validated against the agent), legacy runs are untouched, and the `NOT NULL` tightening A3 specifies is deferred to a backfill migration once every run can pin (ledgered ruling). The manifest schema does not change; profiles are not manifest fields. Studio gains a minimal Profiles panel (A11 slice: list, create, snapshot, versions, pin/unpin, soft-delete) and an optional profile-version select in RunPanel. MCP/skill pin sets are typed and stored empty in this slice — their content arrives with Plans 04/05.

**Tech Stack:** TypeScript 6, Express (existing agents router), drizzle-orm over PGlite/Postgres, Vitest 5 (server suites `// @vitest-environment node`), React 19 studio UI, Playwright journey in CI. No new dependencies (SHA-256 via `node:crypto`).

**Spec:** `docs/CatalystLab Technical Specification.md` annex A3 (binding), A2 authority map (profiles/manifests/grants → Supabase Postgres), A10 contracts (ProfilePin purpose set), A11 (Profiles under Agent Studio), A12 Phase 3–4, A13 PROFILE-01…04. Sequencing decision MP-3: `docs/architecture/master-plan-checklist.md`.

**Depends on:** Plans 01–03 merged (PRs #115–#121 @ `188cff5`): tenancy, immutable `agent_versions`, runs with stored manifest snapshots, studio editor + compiler.

**Exit gate:** PROFILE-01…04 acceptance tests pass (rename leaves version hash unchanged; config edit creates v2 without mutating v1; pinned run records exact version + digest; cross-tenant profile access 404s); profile lifecycle + run pinning pass in the browser journey (pointer/keyboard/forced-colors, CI); no manifest schema change; runs remain labelled `Simulation`; checklist/current-state updated. Live worker/MCP pinning content is explicitly out of scope and deferred in the handover.

## Global Constraints

- Everything stays behind `AGENT_STUDIO_ENABLED` (inherited router kill switch); flag-off profiles endpoints answer 404 like every agents path.
- Tenancy: profiles are reached only through their parent agent + membership (existing `getAgent` outcome pattern); cross-workspace or unknown ids answer 404, never 403.
- Immutability is database-enforced: `agent_profile_versions` gets the shared `reject_immutable_change()` trigger (015/004 precedent); the repository exposes no update/delete-version path at all.
- Version numbering is transactional: lock the profile row, insert `max(version)+1` under `UNIQUE (profile_id, version)`; a concurrent-create conflict surfaces as `conflict`, never a duplicate or gap-stealing retry loop.
- Digests are SHA-256 over canonical JSON (recursively key-sorted) of `{manifest, grants}` for `manifest_digest` and of the full snapshot config for `config_sha256`; identical snapshots digest identically (tested).
- Honest labels: `worker_type = 'in-process-simulation'`, model fields copied from the manifest's stub model; no claim of a production worker, live model, MCP or skill pins in this slice (pin collections stored empty, typed for later).
- Runs keep their stored manifest snapshot as execution source; the profile pin is the reproducibility record (version id + digest) — runtime behavior does not change in this slice.
- Migrations are additive and idempotent (`IF NOT EXISTS` everywhere; the test harness applies every file twice). No existing table/column is altered except additive nullable columns on `execution_runs`.
- UI: semantic tokens only (`check:colors` 0/0), ≥24px targets (44px where practical), 320px-safe, labelled controls, focus preserved; studio bundle stays ≤90 kB gzip.
- Server test files start with `// @vitest-environment node`. New shared API types go in `src/agents/apiTypes.ts` (browser-safe); hashing/canonicalization lives server-side in `server/agents/profiles.ts`.
- Work on the session branch, not `main`. Prefix commits `feat(agents):`, `test:` or `docs:`.

## Review Focus

1. A profile version is mutated after creation (direct SQL, a stray repository update, a pin-delete cascade): the trigger must reject UPDATE/DELETE on versions, and pins must be deletable without touching versions.
2. Two editors snapshot concurrently: one wins vN+1, the other gets a conflict — never two rows at the same version, never a silent overwrite of the profile row.
3. A run pins a profile version from another agent/workspace, or a digest that does not match the version's snapshot: rejected/404 at start-run validation; the stored digest on the run equals the version's digest.
4. Snapshot taken with no published agent version, or from a draft manifest: refused — snapshots bind published versions only, so a pin can never point at unpublished edits.
5. Soft-deleted profile remains readable by id for audit/replay but disappears from lists and cannot gain versions or pins; runs referencing its versions still resolve.

## File Structure

| File | Change |
| --- | --- |
| `docs/architecture/execution-profiles-decision.md` | New. ADR: authority, pinning semantics, NOT NULL deferral, empty pin sets, relation to `AgentVersion`. |
| `server/db/009_execution_profiles.sql` | New. `agent_profiles`, `agent_profile_versions` (+immutable trigger), `profile_pins`; additive nullable `execution_runs.profile_version_id` / `manifest_digest`. |
| `server/db/agentSchema.ts` | Extend drizzle schema: three tables + two run columns. |
| `server/agents/profiles.ts` | New. Canonical stringify + digest builders, profile repository (create/rename/soft-delete/list, snapshot-version CAS, pins, scoped getters), `Outcome` results. |
| `server/agents/routes.ts` | Profile endpoints under `/:id/profiles…`; `profileVersionId` on create-run; run validation via profiles repo. |
| `server/agents/runRepository.ts` | `RunRecord` gains `profileVersionId`/`manifestDigest`; insert carries them. |
| `src/agents/apiTypes.ts` | `AgentProfileSummary`, `ProfileVersionSummary`, `ProfilePinSummary`, profile request/response shapes; `RunDetail` fields. |
| `src/pages/studio/ProfilePanel.tsx` | New. Profiles panel for the editor (below VersionPanel). |
| `src/pages/studio/RunPanel.tsx` | Optional profile-version select; passes `profileVersionId` on start. |
| `src/pages/studio/AgentEditor.tsx` | Mount `ProfilePanel` in `belowPanels`. |
| `src/pages/studio/studio.css` | Append profile panel styles (tokens only). |
| `src/tests/server/agentProfiles.test.ts` | New (`// @vitest-environment node`). Schema shape, repository lifecycle, PROFILE-01…04. |
| `src/tests/server/agentProfileRoutes.test.ts` | New. HTTP surface: flag-off 404, auth, snapshots, pins, run pinning, no-write-on-compile style checks. |
| `src/tests/unit/agentEditor.test.tsx` | Extend fake server with in-memory profiles; panel + run-select tests. |
| `scripts/studio-browser-checks.ts` | Journey leg: publish → create profile → snapshot → pin → start pinned run. |
| `docs/architecture/master-plan-checklist.md` / `docs/architecture/current-state.md` / roadmap | A3/WS-05 statuses, Plan 03b section, pointer. |

### Task 1: ADR — execution profile authority and pinning semantics

**Files:** `docs/architecture/execution-profiles-decision.md`

- [ ] Write the ADR: A2 authority (Supabase Postgres), snapshot contents and digest definitions, identity-vs-version mutability, pin purposes (A10), soft delete, run pinning and why `profile_version_id NOT NULL` is deferred (existing runs + legacy start path; nullable now, tighten after backfill), empty MCP/skill pin sets until Plans 04/05, relation to immutable `AgentVersion` (profile versions reference published agent versions; they do not replace them).
- [ ] Add a one-line pointer from `master-plan-checklist.md` MP-3 to the ADR.
- Acceptance: ADR exists and states each ruling above; `npm run check:acceptance` still green. Expected: docs-only diff, no code.

### Task 2: Schema — migration 009 and drizzle extension

**Files:** `server/db/009_execution_profiles.sql`, `server/db/agentSchema.ts`, `src/tests/server/agentProfiles.test.ts` (schema tests)

- [ ] Write failing schema tests first: tables exist after double-apply (harness already applies twice); `execution_runs.profile_version_id`/`manifest_digest` exist and are nullable; UPDATE and DELETE on `agent_profile_versions` are rejected by trigger; FK to `agents`/`workspaces` restricts deletes.
- [ ] Write the migration mirroring 004/005 conventions (`text` PKs, `workspace_id` on profiles denormalized from the agent for scoped queries, `UNIQUE (profile_id, version)`, partial unique index for one active profile name per agent where `deleted_at IS NULL`, pin purpose CHECK, indexes on `(agent_id, created_at)`), reusing `reject_immutable_change()` for the versions trigger; extend `agentSchema.ts` to match.
- Acceptance: schema tests green (`npx vitest run src/tests/server/agentProfiles.test.ts`); existing agent suites still pass against the double-applied schema.

### Task 3: Profile repository — lifecycle, snapshots, digests, pins

**Files:** `server/agents/profiles.ts`, `src/tests/server/agentProfiles.test.ts`

- [ ] Write failing tests first: create profile + duplicate active name → `conflict`; rename identity leaves existing version rows and `config_sha256` untouched (PROFILE-01); snapshot requires a published agent version (none → `invalid`); snapshot binds manifest digest + grant snapshot and creates v1, second snapshot v2 with v1 byte-identical (PROFILE-02); digest stability (same inputs → same digest; changed manifest → different digest); soft-delete hides from list but version reads still resolve; pins create/list/remove, removing a pin never deletes its version; cross-workspace/agent getters → `missing`.
- [ ] Implement the repository over `AgentDb` with the existing membership/role resolution pattern from `repository.ts` (viewers read; editors snapshot/pin — mirror publish rights), canonical stringify (sorted keys) + `node:crypto` SHA-256, transactional version CAS (`SELECT … FOR UPDATE` on the profile row inside a transaction).
- Acceptance: repository tests green; `npx tsc --noEmit` clean; no update/delete-version function exists in the module (grep-verifiable).

### Task 4: API — profile endpoints and shared types

**Files:** `server/agents/routes.ts`, `src/agents/apiTypes.ts`, `src/tests/server/agentProfileRoutes.test.ts`

- [ ] Write failing route tests first: flag-off 404 (before auth); unauthenticated 401; create/list profiles; snapshot endpoint (409-free happy path; no published version → 422 `invalid` with issues-free message); rename via PATCH-less `POST …/rename`? — use `PUT /:id/profiles/:profileId` for identity rename (name/description only); soft-delete via `DELETE /:id/profiles/:profileId`; pins `POST`/`DELETE …/pins/:pinId`; cross-tenant profile id → 404; strict zod bodies (unknown keys → 400).
- [ ] Implement routes delegating to Task 3's repository, add shared types to `apiTypes.ts` (`AgentProfileSummary {id, agentId, name, description, latestVersionId, createdAt}`, `ProfileVersionSummary {id, profileId, version, workerType, modelProvider, modelId, agentVersion, manifestDigest, configSha256, createdAt}`, `ProfilePinSummary {id, profileId, versionId, purpose, createdAt}`), map outcomes via existing `sendOutcome` helpers.
- Acceptance: route suite green; existing agent route/run suites unaffected; `tsc` clean.

### Task 5: Run pinning — start-run validation and stored digests

**Files:** `server/agents/routes.ts`, `server/agents/runRepository.ts`, `src/agents/apiTypes.ts`, tests in `agentProfileRoutes.test.ts` + `agentRunRoutes.test.ts` coverage

- [ ] Write failing tests first: start run with a valid `profileVersionId` → 200/201 run carries `profileVersionId` and `manifestDigest` equal to the version's; unknown/other-agent/other-workspace version id → 404; start without pin → both fields `null` (legacy behavior); run detail replays the pinned ids after completion.
- [ ] Implement: `createRunBodySchema` gains `profileVersionId` (optional, ≤64); on start, resolve via profiles repo scoped to the agent before creating the run, insert with pin columns; `RunDetail`/`RunSummary` surface both fields (`null` when unpinned).
- Acceptance: pinning tests green; pre-existing run suites still pass unchanged (legacy path byte-compatible).

### Task 6: Studio — Profiles panel and run version select

**Files:** `src/pages/studio/ProfilePanel.tsx`, `src/pages/studio/RunPanel.tsx`, `src/pages/studio/AgentEditor.tsx`, `src/pages/studio/studio.css`, tests in `src/tests/unit/agentEditor.test.tsx` (extend fake server with in-memory profiles endpoints)

- [ ] Write failing UI tests first: panel lists profiles and versions (version number, short digest); create profile by name; snapshot button disabled until a version is published, then creates v1; pin with purpose select, unpin; rename profile inline; soft-delete with confirm; RunPanel shows profile-version select only when versions exist and start-run body includes the chosen `profileVersionId`; unpinned default sends no pin field.
- [ ] Implement `ProfilePanel` (mounted in `belowPanels` beside `VersionPanel`), SWR reads keyed like sibling panels, mutations via `workspaceMutation`, token-only CSS appended to `studio.css`; wire RunPanel select.
- Acceptance: editor + run-panel suites green; `check:colors` 0/0; ESLint clean; bundle check still ≤90 kB studio.

### Task 7: Browser journey — profile snapshot, pin and pinned run leg

**Files:** `scripts/studio-browser-checks.ts`

- [ ] Extend the prompt-created-agent leg: after the conversational approval splice, publish, open Profiles, create profile `Booking flow`, snapshot the published version, pin it as `release`, then in Run panel select that profile version and start the run; assert the run reaches `Waiting for approval` and the profile version row remains visible with its digest; navigate back and run the existing template journey unchanged.
- [ ] Keep every new control keyboard-operable in the keyboard variant (real labelled inputs/buttons/selects; scope locators to the panels, `exact: true` on regions).
- Acceptance: `npx tsc --noEmit` clean; leg executes in CI `frontend-browser` across pointer/keyboard/forced-colors variants (recorded honestly if CI is red).

### Task 8: Registers, handover and ship

**Files:** `docs/architecture/master-plan-checklist.md`, `docs/architecture/current-state.md`, roadmap pointer if needed

- [ ] Update checklist: A3 items checked with evidence pointers (or partials stated), WS-05 residual updated, §9 PROFILE row mapping added; current-state gains a Plan 03b section (delivered slice, deferred NOT-NULL tightening + pin-content plans, rollback = flag off hides endpoints/panels, data retained).
- [ ] Full local gate: `npm run ci` exit 0 and production `verify:deploy` pass; then PR, CI green, merge.
- Acceptance: gates green locally and in CI; `check:acceptance` green; nothing simulated recorded as live/production.
