# Agent Platform WS-03: Homepage Hero Composer (master workstream WS-03) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans with superpowers:test-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the master plan's agent-creation composer (WS-03, Appendix 4 CMP-01…10) on the studio home: an accessible, draft-preserving composer with 10 suggestion chips, inline validation, model/capability preference controls, locally-validated attachments, single-flight submission with cancel, and a safe auth handoff — driving the existing deterministic compiler (`POST /api/agents/compile`).

**Architecture:** The composer is an upgrade of the shipped Plan 03 `PromptCreatePanel` on the studio home (`/studio`), not a replacement of the root `/` WorkspacePage (the vibe-coding workspace is the product home; ruling ledgered). UI state follows the Appendix 4 lifecycle as a discriminated union (`empty | editing | validating | ready | submitting | planning | review | invalid | error | canceled | auth-handoff`) rather than loose booleans. Drafts (prompt, suggestion choice, model preference, capabilities, attachment metadata — never file contents, never prompt in URLs) persist to a versioned `localStorage` record with `savedAt`, restored on mount and explicitly resumed after auth. Submission is single-flight: an in-flight guard plus a cancel button that discards the late compile result via an attempt token (honest canceled copy: nothing was created until Create is pressed). The compiler contract does not change; model/capability selections are *preferences* recorded in the draft and shown at review (CMP-08), with the only selectable model being the built-in deterministic simulator and live models shown unavailable with a reason. Attachments are validated locally (type/size/count) and **never uploaded** in this slice.

**Tech Stack:** TypeScript 6, React 19, SWR (existing patterns), Vitest 5 + Testing Library, Playwright via `scripts/studio-browser-checks.ts` (CI). No new dependencies.

**Spec:** `docs/CatalystLab Technical Specification.md` WS-03, §7 sizing (760–880px desktop, ≥180px high; 140px mobile), Appendix 4 §3–7 + CMP-01…10, §9 AUTH/IDEMP/OFFLINE rows. Checklist: `docs/architecture/master-plan-checklist.md` WS-03.

**Depends on:** Plans 01–03 + 03b merged (compiler, studio home, profiles pins `mcpPins` precedent). No migration, no server change.

**Exit gate:** CMP-01…10 tests pass (state transitions, validation, single-flight + double-submit guard, auth handoff resume, cancel honesty, recoverable error retaining draft); composer leg in the browser journey (pointer + keyboard variants, CI); `check:colors` 0/0; bundle budgets hold.

## Global Constraints

- No prompt or draft content in URLs, logs, or analytics; draft storage is same-origin `localStorage` only, versioned key, cleared on discard/create.
- Create stays disabled until the prompt is *meaningful* (trimmed length ≥ 1 word token and ≤ 2000 chars, matching the server cap); validation trims only for checks, never rewrites user text (CMP-02).
- Suggestion chips populate the prompt and announce the selection; they never auto-submit.
- Enter inserts a newline; Ctrl/Cmd+Enter submits (Appendix 4 submission contract).
- Cancel is available during compile ("planning"); after Create has been pressed, cancel is unavailable and the copy says creation was already submitted. Never claim "stopped" for a server-side job — compile is stateless, so a discarded result means nothing was created.
- Model selector displays provider + availability; picking an unavailable model is impossible (disabled with reason), and no fallback is applied silently. Capability toggles explain permission implications; disabled choices carry reasons.
- Attachments: allowlist types (`.md`, `.txt`, `.json`, `.pdf` metadata only), ≤ 5 files, ≤ 2 MB each, removable; contents are never read or sent in this slice and the UI says so.
- Everything remains behind the existing capabilities advertisement: the panel mounts only when the studio is enabled (flag-off shows no entry point, unchanged).
- UI: semantic tokens only, ≥44px targets where practical, labelled controls, visible focus, reduced-motion honored; 320px-safe.

## Review Focus

1. Double submit: rapid double-click / Ctrl+Enter spam / slow network — exactly one compile request and at most one create POST may fire per review.
2. Auth handoff leaks or loses the prompt: draft must survive sign-in round-trip without appearing in the URL; resume requires explicit user confirmation (Restore/Discard), never silent execution.
3. Cancel dishonesty: after Cancel, a late compile response must not resurrect the proposal or claim an agent exists; error/cancel states retain the prompt text.
4. Stale draft resurrection: after successful creation or explicit Discard, the stored draft is gone and does not reappear on remount; a newer saved draft (later `savedAt`) wins over an older in-memory one.

## File Structure

| File | Change |
| --- | --- |
| `src/pages/studio/composerDraft.ts` | New. Draft record type, versioned load/save/clear, prompt validation (meaningful/length), suggestion list (10 spec chips), attachment metadata validation. |
| `src/pages/studio/PromptCreate.tsx` | Upgrade: state machine, chips, textarea contract, model/capability controls, attachments, single-flight submit + cancel, auth handoff + resume banner, review shows preferences (CMP-08). |
| `src/pages/studio/studio.css` | Composer sizing (760–880px max, ≥180px; mobile ≥140px), chips, toolbar, banners — tokens only. |
| `src/tests/unit/composerDraft.test.ts` | New. Draft round-trip/clear/versioning, validation rules, attachment rules. |
| `src/tests/unit/promptCreateComposer.test.tsx` | New or extend `agentEditor.test.tsx` fake: CMP-01…10 interaction tests (chips, Ctrl+Enter, validation focus summary, double-submit, cancel, 401 handoff + resume, error retains draft). |
| `scripts/studio-browser-checks.ts` | Journey leg: chip populates prompt, keyboard Ctrl+Enter compiles in keyboard variant, draft restored after navigation away/back. |
| `docs/architecture/master-plan-checklist.md` / `current-state.md` | WS-03 statuses, §9 AUTH/IDEMP/OFFLINE evidence updates. |

### Task 1: Composer draft store + validation rules

**Files:** `src/pages/studio/composerDraft.ts`, `src/tests/unit/composerDraft.test.ts`

- [ ] Write failing tests first: draft save/load round-trip preserves prompt+preferences+savedAt; unknown version or malformed JSON loads as empty; clear removes the record; validation: empty/whitespace → not meaningful, >2000 chars → too long with field message, normal prompt → valid; user text is never trimmed by validation (input returned untouched); attachments: >5 files, >2MB, disallowed extension each produce specific issues; allowed set passes.
- [ ] Implement the module (pure functions + `localStorage` adapter with injectable storage for tests).
- Acceptance: suite green; no prompt in any URL-building code (grep).

### Task 2: Composer surface — states, chips, validation UX

**Files:** `src/pages/studio/PromptCreate.tsx`, `src/pages/studio/studio.css`, tests

- [ ] Write failing tests first: placeholder + 10 chips visible when empty (CMP-01); chip click fills prompt, announces selection, does not submit (no mutation call); typing enables Create only when meaningful (CMP-03); over-length prompt shows inline field error and disables Create; submitting invalid via Ctrl+Enter moves focus to a focusable error summary (CMP-04); Enter in textarea inserts newline (no submit), Ctrl+Enter submits.
- [ ] Implement: discriminated composer state, autosave-on-change (debounced via draft store), chips row, inline error + summary region (`role="alert"`, focusable), model select (Deterministic simulator — available; Live model — unavailable, disabled with reason), capabilities disclosure (checkboxes with permission explanations), attachments input with local validation list + remove buttons.
- Acceptance: CMP-01…04 tests green; `check:colors` 0/0; keyboard-only operation of every new control.

### Task 3: Submission lifecycle — single-flight, cancel, review preferences

**Files:** `src/pages/studio/PromptCreate.tsx`, tests

- [ ] Write failing tests first: double Ctrl+Enter + double click during a pending compile fires exactly one compile mutation (CMP-05); Cancel during planning discards the late result, shows canceled copy that claims no agent was created, and retains the prompt (CMP-10); after a create-result is shown, review step displays objectives/tools/permissions from the proposal plus chosen model/capability preferences (CMP-08); Create-agent from review still posts exactly once.
- [ ] Implement attempt-token guard, busy states (`submitting` → `planning`), cancel affordance, review preferences rendering. Server idempotency keys remain deferred (ledgered ruling) — the guard is client-side single-flight.
- Acceptance: CMP-05/CMP-08/CMP-10 tests green; existing Plan 03 panel tests still pass.

### Task 4: Auth handoff + draft continuity + recoverable errors

**Files:** `src/pages/studio/PromptCreate.tsx`, tests

- [ ] Write failing tests first: compile answering 401 → draft persisted, handoff notice with sign-in link whose URL contains no prompt text (CMP-06); on mount with a stored draft, a resume banner offers Restore (fills composer) / Discard (clears), nothing auto-submits; autosaved draft is restored after unmount/remount (navigation continuity, OFFLINE); a network failure during compile shows recoverable error with prompt retained and Retry/Edit/Cancel (CMP-09 smallest form: error text + prompt intact + dismiss).
- [ ] Implement handoff detection (401 WorkspaceApiError), resume banner, mount-restore.
- Acceptance: CMP-06/CMP-09 + continuity tests green.

### Task 5: Responsive sizing + motion

**Files:** `src/pages/studio/studio.css`

- [ ] Size the composer: `width: min(880px, 100%)`, min-height 180px desktop; ≤640px viewport: full width, input min-height 140px; chips wrap; toolbar wraps without horizontal scroll at 320px. Chip transition respects `prefers-reduced-motion`.
- Acceptance: `check:colors` 0/0; studioPage unit tests still pass; no layout regressions in existing suites.

### Task 6: Browser journey leg

**Files:** `scripts/studio-browser-checks.ts`

- [ ] Extend the prompt leg: click the `Hotel Reservations` suggestion chip (populates prompt, no submit), then submit via Ctrl+Enter (keyboard variant) / Build button (pointer) and assert the preview appears. Then, before the existing back-to-list step, navigate into the created agent editor and back to the studio home and assert no resume banner appears (draft cleared on create). In the keyboard variant only, additionally type a fresh draft, navigate to the template-created editor and back, and assert the draft text is restored. Scope locators to the panel region with `exact: true`.
- Acceptance: `tsc` clean; leg executes in CI `frontend-browser` (record honestly if red).

### Task 7: Registers and ship

**Files:** checklist + current-state

- [ ] Mark WS-03 items with evidence pointers; §9 AUTH/IDEMP/OFFLINE rows updated (server idempotency + cross-tab conflict still partial/todo, stated); current-state WS-03 section with deferrals (server scanning, server idempotency keys, cross-tab restore/replace UI).
- [ ] Full gate `npm run ci` + production `verify:deploy`; PR, CI green, merge.
- Acceptance: gates green locally and in CI; nothing simulated recorded as live.
