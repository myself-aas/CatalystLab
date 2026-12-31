# Agent Platform 03: Prompt-to-Agent Creation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver prompt-to-agent creation and conversational editing (spec §2 Agent Compiler, §3 conversational editing): a natural-language prompt compiles into a validated agent draft or into reviewable `ManifestOp` proposals, which apply only through the existing Plan 01 draft dispatch. This closes FA-04's prompt-to-agent element E2E.

**Architecture:** A pure, deterministic compiler lives in `src/agents/compiler.ts` (browser-safe imports only, like `manifest.ts`/`ops.ts`/`checkManifest.ts`). Create mode matches the prompt to a code-registry template by keyword scoring, customizes name/instructions best-effort, and returns a candidate manifest plus any clarifying questions. Edit mode pattern-matches a bounded intent set (add approval step, add tool step, rename node/agent, set instructions) against a base manifest and selection, producing `ManifestOp[]` that are pre-applied to a clone and validated with `parseManifest` + `checkManifest` before they are ever shown as applicable. The server exposes `POST /api/agents/compile` behind the existing `AGENT_STUDIO_ENABLED` kill switch and auth guards; it performs **no database writes** — proposals only. The compiler sits behind an `AgentCompiler` interface (the shipped implementation reports `provider: 'deterministic'`), so a live model provider can replace it later without changing routes or UI, mirroring the `ModelProvider` seam in `server/agents/models.ts`. The studio gains two panels: create-from-prompt on the studio home and a conversational edit panel in the editor. Applying an edit proposal atomically pre-checks every op against a scratch clone via `applyOp`, then dispatches through `useAgentDraft.dispatch`, so undo/redo, autosave and publish checks behave exactly as for outline edits. No schema change, no migration.

**Scope split (read first).** Roadmap Plan 03 ("Production runtime") also contains the Postgres-backed worker process, live model provider, SSE run streaming, budgets/circuit breakers/dead letters for run execution. Those remain deferred here for the roadmap's own recorded reasons: no API host exists (conflict 3, default "develop against Docker Compose; hosted gates stay Blocked") and no billing profile or provider credentials exist (conflict 2, `BUDGET.md`). This plan implements Plan 03's Agent Compiler + conversational editing slice and records the runtime remainder as deferred in `docs/architecture/current-state.md`; it does not silently drop it. The roadmap's Plan 03 exit gate (worker-kill idempotency, p95 orchestration overhead) therefore does **not** close with this plan; this plan's exit gate below is what closes.

**Tech Stack:** TypeScript 6, React 19, Vitest 5, Express (existing agents router), Playwright journey in CI (`scripts/studio-browser-checks.ts`). No new dependencies.

**Spec:** `docs/CatalystLab Technical Specification.md` §2 (Agent Compiler module; canonical data contract), §3 (streaming conversational editing that proposes reviewable manifest changes, asks for missing information, supports selection-aware commands — streaming transport arrives with a live provider; this plan ships the propose/review/ask/apply contract over request/response), §9 FA-04. Scope decisions D1–D7 and conflicts 1–3: `docs/superpowers/plans/2026-12-31-agent-platform-roadmap.md`.

**Depends on:** Plan 01 exit gate and Plan 02 (merged; PRs #115–#120). The studio, `ManifestOp` dispatch, `diffManifests`, `checkManifest`, template registry and compile-time seams all exist.

**Exit gate:** In the browser journey (pointer, keyboard-only, forced-colors variants, CI `frontend-browser` job): prompt → preview → create lands in the editor; a conversational edit proposal applies through the draft and is visible in the outline; the pre-existing template → edit → publish → simulate → approve legs still pass. Compiler proposals never bypass runtime approval or tool policy, never write server state, and are labelled `deterministic` (no live model is claimed). FA-04 moves per the register's own rules only if that CI evidence exists.

## Global Constraints

- One canonical `AgentManifest`. The compiler proposes; only existing `ManifestOp` values applied via `useAgentDraft.dispatch` (edit) or the existing `POST /api/agents` create with a server-parsed manifest (create) may change state. Compile itself writes nothing.
- Deterministic compiler: no clock, no randomness, no network, no Node/server/React imports in `src/agents/compiler.ts`. Same input → same output, always.
- Policy invariants the compiler must not cross: it never grants scopes beyond `TOOL_CATALOG` metadata; it refuses edit intents that remove an approval node while consequential tools remain in the workflow (runtime approval is enforced regardless — roadmap D4 — and the compiler says so); any resulting manifest carrying `checkManifest` issues is returned with those issues and the UI blocks Apply.
- Honest labelling: compile responses carry `provider: 'deterministic'`; UI copy names it a deterministic compiler, never a live model. Runs stay labelled `Simulation`; tools stay `mode: 'mock'`. Nothing simulated is recorded as a live integration.
- `AGENT_STUDIO_ENABLED` must equal `1` for compile to exist; flag-off answers 404 like every agents path, and the UI shows no prompt entry points (driven by `/capabilities`). Default remains off.
- Derive ownership only from the verified token (existing guards). Compile accesses no tenant rows; edit mode echoes the caller's own draft manifest, and persistence still goes through the tenant-checked PUT.
- Prompt cap 2,000 characters (server schema). The existing global 24 kb JSON body limit applies to the echoed base manifest, same as draft PUT today; oversize keeps the existing 413 behaviour.
- Raw colors only in token definitions (`npm run check:colors` stays 0/0). Controls ≥44×44 px where practical, never under 24×24 px; panels work at 320 px; focus returns to the invoking control after Apply/Dismiss; reduced-motion and forced-colors journeys keep passing.
- New shared modules go in `src/agents/` and import nothing from Node, `server/` or React. UI panels live in `src/pages/studio/`.
- Server test files start with `// @vitest-environment node`.
- Work on a branch, not `main`. Prefix commit messages with `feat(agents):`, `test:` or `docs:`.
- Bundle discipline: studio stays under its 90 kB gzip ceiling (`npm run check:bundle`); the compiler core ships to the browser only as types/formatting if at all — matching logic stays server-side behind the endpoint.

## Review Focus

1. Prompt text smuggles oversized labels, instructions or unknown tool ids into a candidate: every candidate passes `parseManifest` (schema caps) and tool ids come only from `TOOL_CATALOG`; unknown intents/tools are refused or clarified, never invented.
2. An edit proposal whose ops throw mid-sequence (`applyOp`) partially mutates the draft: server pre-applies to a clone and refuses instead of returning partial ops; the client re-checks against a scratch clone before dispatching anything.
3. An ambiguous prompt silently creates the wrong kind of agent: below the confidence/margin threshold the compiler returns `clarify` with template options; it never guesses below threshold.
4. A conversational edit removes the only approval step for a consequential tool: refused with a reason citing runtime enforcement; `checkManifest` issues (e.g. unreachable nodes after a splice) block Apply in the UI with the issues listed.
5. Flag-off or unauthenticated compile probing: kill switch runs before auth/body handling (existing router order), so compile is a plain 404 with the flag off and refused by the existing guards with it on.

## File Structure

| File | Change |
| --- | --- |
| `src/agents/compiler.ts` | New. `CompileInput`/`CompileResult`/`CompilerQuestion` types, `AgentCompiler` interface, `deterministicCompiler` (template matching, parameter extraction, edit intents, validation pipeline). |
| `src/agents/apiTypes.ts` | Add compile request/response shapes shared by route and UI. |
| `server/agents/routes.ts` | Add `POST /compile` (depends-injectable `compiler`, default deterministic), extend `GET /capabilities` with `compiler: 'deterministic'`. |
| `src/pages/studio/PromptCreate.tsx` | New. Create-from-prompt panel for the studio home: prompt form, questions, preview, create. |
| `src/pages/studio/ConversationPanel.tsx` | New. Editor conversational edit panel: prompt form, selection chip, proposal review (op summaries + `diffManifests` changes), Apply/Dismiss, questions, refusal/issue states. |
| `src/pages/studio/AgentList.tsx` | Mount the prompt-create panel above template cards. |
| `src/pages/studio/AgentEditor.tsx` | Mount the conversation panel (toolbar toggle), passing `draft` (manifest + selection). |
| `src/pages/studio/studio.css` | Append panel styles (semantic tokens only). |
| `src/tests/unit/agentCompiler.test.ts` | New. Deterministic compiler: matching, questions, intents, refusals, validation. |
| `src/tests/server/agentCompileRoutes.test.ts` | New (`// @vitest-environment node`). Flag-off 404, auth, happy paths, prompt cap, no-write guarantee. |
| `src/tests/unit/agentEditor.test.tsx` | Extend: prompt-create panel + conversation panel flows. |
| `scripts/studio-browser-checks.ts` | Extend journey: prompt-create leg + conversational approval-splice leg on that agent, then existing legs unchanged. |
| `docs/superpowers/plans/2026-12-31-agent-platform-roadmap.md` | Plan 03 status note + link to this plan. |
| `docs/architecture/current-state.md` | Plan 03 status/handover section (delivered slice + deferred runtime remainder with blockers). |
| `docs/release/final-acceptance.md` | FA-04 evidence (status per register rules once CI evidence exists). |
| `docs/quality/wcag22-aa-matrix.md` | Evidence notes for 2.1.1 (keyboard operation of both panels) — status stays `Not run`. |
| `docs/quality/performance-budget.md` | Studio bundle measured value if it moves. |

### Compiler contract (Tasks 2–3 implement exactly this)

```ts
export interface CompilerOption { value: string; label: string }
export interface CompilerQuestion { id: string; text: string; options: CompilerOption[] }

export interface CompileInput {
  prompt: string;                       // 1..2000 chars (server-enforced)
  base?: AgentManifest;                 // edit mode when present
  answers?: Record<string, string>;     // question id -> chosen option value
  selectionNodeId?: string;             // editor selection, for selection-aware intents
}

export type CompileResult =
  | { mode: 'create'; provider: 'deterministic'; templateId: string;
      manifest: AgentManifest; issues: ManifestIssue[]; questions: CompilerQuestion[] }
  | { mode: 'edit'; provider: 'deterministic'; ops: ManifestOp[];
      issues: ManifestIssue[]; questions: CompilerQuestion[] }
  | { mode: 'clarify'; provider: 'deterministic'; questions: CompilerQuestion[] }
  | { mode: 'refused'; provider: 'deterministic'; reason: string };

export interface AgentCompiler { compile(input: CompileInput): CompileResult }
export const deterministicCompiler: AgentCompiler;
```

- **Create mode** (no `base`): score each template by keyword hits over title/category/summary/description/instructions, node labels and tool titles (whole-word, case-insensitive; a small stop-word list). Require top score > 0 and a strict margin over the runner-up; otherwise `clarify` with question `template` (options = template id/title pairs) unless `answers.template` already selects one. Customize the cloned template manifest: name from a `called|named|name it` extraction else the template name; instructions appended with the prompt's imperative tail (`instructions: …`) when present. Candidate must pass `parseManifest`; attach `checkManifest` issues (expected none for shipped templates).
- **Edit mode** (`base` present): pattern-match, in order, over the normalized prompt:
  1. *Remove approval while consequential tools exist* → `refused` (reason cites runtime enforcement).
  2. *Add approval*: `add (an )?approval` (+ optional `before|after <label>`). Target resolution: named label → that node; else `selectionNodeId`; else the node before the first output reachable from the trigger. `before X` splices after X's predecessor edge; `after X` splices after X. Unresolvable or ambiguous target → `clarify` question `target` (options = node id/label pairs).
  3. *Add tool step*: `add (a|an) <tool words> (step|node)` matched against catalog titles/ids. Unknown tool → `clarify` question `tool` with catalog options. Ops: `grantTool` (only if not already granted, scopes = catalog meta) then `addNode` spliced like approval; node config input values use the template idiom `{{<key>}}`, outputKey derived from the tool id's last segment sanitized to the output-key regex.
  4. *Rename node*: `rename (the )?<label> (to|as) <text>`; selection-aware `rename (this|it) to <text>` uses `selectionNodeId`. Label over 60 chars is refused by schema validation downstream (see pipeline).
  5. *Rename agent*: `rename (the )?agent (to|as) <text>` → `setDetails`.
  6. *Set instructions*: `set instructions to <text>` / `instructions: <text>` → `setDetails` (tail text, schema-capped by validation).
  7. No intent matched → `refused` with a reason listing the supported phrasings.
- **Validation pipeline (both modes):** build candidate → `parseManifest` must succeed (else `refused` with the first issue) → `checkManifest` issues attached to the result. Edit mode additionally pre-applies ops to a clone via `applyOp`; any `ManifestOpError` → `refused` with its message and no ops returned.

### Task 1: Plan record and roadmap status

- [ ] Add this plan document.
- [ ] Roadmap: add Plan 03 initiation/status note (compiler slice now; production-runtime remainder deferred on API host + provider credentials per conflicts 2–3) and link this file.
- Acceptance: docs only; `npm run check:acceptance` still green.

### Task 2: Compiler core — types, template matching, create mode

**Files:** `src/agents/compiler.ts`, `src/tests/unit/agentCompiler.test.ts`

- [ ] Write failing tests first: deterministic output (deep-equal across calls); hotel prompt matches `hotel-booking`; support prompt matches `support-triage`; empty/ambiguous prompt → `clarify` with `template` question; `answers.template` resolves the clarification; `called X` name extraction; `instructions:` tail extraction; candidate parses and checks clean; prompt with no template keywords and no answers never guesses.
- [ ] Implement the contract above (create path + validation pipeline skeleton).
- Acceptance: new suite green; `npx tsc --noEmit` clean; no Node/React imports in `src/agents/compiler.ts` (verify by grep).

### Task 3: Compiler edit intents, selection-awareness and refusals

**Files:** `src/agents/compiler.ts`, `src/tests/unit/agentCompiler.test.ts`

- [ ] Write failing tests first: add-approval `before Book hotel` splices approval between search and book and the pre-applied result checks clean; add-approval with no resolvable target → `clarify` `target`; add-tool-step grants catalog scopes and splices the node; unknown tool → `clarify` `tool`; rename node by label and by selection (`rename this to …`); rename agent; set instructions; remove-approval with `hotel.book` present → `refused`; unsupported phrasing → `refused` listing supported forms; an intent whose ops throw in `applyOp` → `refused`, zero ops; resulting-manifest issues (e.g. splice that orphans a node) are attached, ops present but flagged by `issues`.
- [ ] Implement edit mode per the contract.
- Acceptance: compiler suite green (both tasks' tests); `tsc` clean.

### Task 4: Server compile endpoint and capabilities

**Files:** `server/agents/routes.ts`, `src/agents/apiTypes.ts`, `src/tests/server/agentCompileRoutes.test.ts`

- [ ] Write failing server tests first (`// @vitest-environment node`, existing PGlite harness patterns from `agentRoutes.test.ts`): flag off → 404; unauthenticated → refused by existing guards; create compile happy path returns parsed candidate + `provider: 'deterministic'`; edit compile with base returns ops; prompt >2,000 chars → 400; unparseable base → 400; compile writes nothing (agent list unchanged); `GET /capabilities` advertises `compiler`.
- [ ] Implement: `compiler` dependency (default `deterministicCompiler`) in `AgentRouterDependencies`; `POST /compile` registered before `/:id` routes so it cannot be captured as an agent id; zod body schema mirroring `CompileInput`; reuse `parseBodyManifest`-style validation for `base`.
- Acceptance: server suite green; existing agent route suites unaffected; `tsc` clean.

### Task 5: Create-from-prompt panel on the studio home

**Files:** `src/pages/studio/PromptCreate.tsx`, `src/pages/studio/AgentList.tsx`, `src/pages/studio/studio.css`, tests in `src/tests/unit/agentEditor.test.tsx`

- [ ] Write failing UI tests first: panel absent when capabilities lack `compiler`; submit prompt → preview shows template title, agent name, step labels and tool scopes; clarify round-trip (answer `template` question → preview); Create posts the compiled manifest to `POST /api/agents` and navigates to the editor; deterministic-compiler label visible; server refusal/error surfaces as readable text, no navigation.
- [ ] Implement the panel (labelled textarea, submit, question selects/text inputs, preview card, create button) and mount it in `AgentList` above the template grid; append token-only CSS.
- Acceptance: UI tests green; `check:colors` 0/0; bundle still under studio ceiling.

### Task 6: Conversational edit panel in the editor

**Files:** `src/pages/studio/ConversationPanel.tsx`, `src/pages/studio/AgentEditor.tsx`, `src/pages/studio/studio.css`, tests in `src/tests/unit/agentEditor.test.tsx`

- [ ] Write failing UI tests first: toggle opens panel and returning focus on dismiss; selection chip names the selected node when one exists; proposal view lists human-readable op summaries and the `diffManifests` change list (before → after); Apply dispatches every op exactly once through `draft.dispatch` and the outline shows the spliced approval node; issues present → Apply disabled with issues listed; refused → reason shown, draft untouched; clarify → answering resubmits with `answers`; a second Apply after dismiss does nothing.
- [ ] Implement: POST `/api/agents/compile` with `{ prompt, base: draft.manifest, answers?, selectionNodeId: draft.selectedId ?? undefined }`; on Apply, pre-apply ops to a scratch clone with `applyOp` (any throw → show error, dispatch nothing), then dispatch in order. Mount behind a toolbar toggle button in `AgentEditor`, gated on capabilities.
- Acceptance: UI tests green; editor suites (Plans 01–02) still green; `tsc`, ESLint clean.

### Task 7: Browser journey — prompt creation and conversational edit legs

**Files:** `scripts/studio-browser-checks.ts`

- [ ] Add a prompt-create leg before the existing template leg: on `/studio`, fill the prompt (`hotel booking with approval` phrasing that scores `hotel-booking` above threshold), submit, preview shows Hotel booking, create → editor URL with agent id, `Book hotel` step present.
- [ ] On that prompt-created agent, open the conversation panel, send `add an approval step before Book hotel`, Apply the proposal, assert the Approval step appears in the outline; navigate back to `/studio` and run the existing template-create main journey unchanged.
- [ ] Keep the leg keyboard-operable in the keyboard variant (real form controls only; assert via focusable labelled controls as in existing legs).
- Acceptance: `npx tsc --noEmit` clean; journey legs execute in CI `frontend-browser` across pointer/keyboard/forced-colors variants (recorded honestly if CI is red — see Task 8).

### Task 8: Registers, handover and ship

**Files:** `docs/release/final-acceptance.md`, `docs/quality/wcag22-aa-matrix.md`, `docs/quality/performance-budget.md`, `docs/architecture/current-state.md`

- [ ] FA-04: append Plan 03 evidence (prompt-create + conversational splice legs, deterministic compiler labelled, Simulation runs). Move to `Pass` with build SHA + date **only if** the CI journey including the new legs is green; otherwise keep `Blocked` with the reason updated. Run `npm run check:acceptance`.
- [ ] WCAG matrix: evidence notes for keyboard operation of both panels (2.1.1); statuses unchanged (`Not run` — full-criterion evaluation still owed).
- [ ] Performance budget: update studio bundle measured value if it moved.
- [ ] Current-state: Plan 03 section — delivered compiler slice, deferred production-runtime remainder with its blockers (API host, provider credentials), rollback note (flag off removes compile with the rest of the agents API).
- [ ] Full local gate: `npm run ci` exit 0; production `verify:deploy` pass; then PR, CI green, merge.
- Acceptance: gates green locally and in CI; registers validate; no simulated capability recorded as live.
