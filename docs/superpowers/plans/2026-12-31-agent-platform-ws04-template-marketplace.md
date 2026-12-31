# Agent Platform WS-04: Template Marketplace Seed (master workstream WS-04) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans with superpowers:test-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Grow the code-registry template seed from 3 to 20 golden-validated templates and turn the studio-home template grid into the WS-04 marketplace: debounced search, category filters, focus-visible Preview/Use actions, an accessible preview sheet (overview, workflow, permissions, prerequisites, sample simulation), and clone-to-draft that never mutates the source template (TMP-01…06).

**Architecture:** Templates stay a **code registry** (`src/agents/templates.ts`) — the roadmap reserves marketplace *tables* for Plan 06, and this slice delivers the WS-04 surface + seed on the registry (ledgered ruling). Seventeen new templates are authored against six new **mock** tools added to the browser-safe catalog (`src/agents/toolCatalog.ts`) with deterministic server mocks (`server/agents/tools.ts`), so every template runs end-to-end in simulation. The existing per-template golden test (parse + `checkManifest` clean + `sampleInput` keys == trigger keys) automatically covers all 20; the "exactly three" and consequential-tool assertions are updated to the new invariant (only `hotel-booking` uses a consequential tool — new templates use read/internal-write tools only). The marketplace UI lives in `AgentList.tsx`: a debounced (300ms) search input that never remounts (focus retained, TMP-01), category filter chips, an aria-live result count, a no-results state with Clear-filters and suggested categories (TMP-02), and preview cards whose Preview/Use Template actions are always visible (TMP-03). Preview opens a real `<dialog>`-semantics sheet (`role="dialog"`, `aria-modal`, Esc close, focus trapped to close + restored to the invoking button, TMP-04) showing summary, workflow steps, tool scopes + approval disclosure, prerequisites with setup labels (TMP-06: simulation-only tools are labelled as mock/setup-required, never implied live), and sample inputs. Use Template posts `{templateId}` so the server clones the registry manifest (TMP-05); the registry object is deep-frozen by convention and tested immutable.

**Tech Stack:** TypeScript 6, React 19, Vitest 5 + Testing Library (fake timers for debounce), Playwright journey in CI. No new dependencies.

**Spec:** `docs/CatalystLab Technical Specification.md` WS-04, Appendix 4 §9 (TMP-01…06); checklist WS-04. Roadmap Plan 06 exit gate ("all 20 pass golden tests") is met by the seed; marketplace tables/vendor review remain Plan 06.

**Depends on:** Plans 01–03b merged. No migration.

**Exit gate:** 20/20 golden-validated templates; TMP-01…06 tests pass; source-template immutability proven; marketplace leg in the browser journey (pointer + keyboard, CI); bundle budgets hold (templates are data — watch the studio chunk).

## Global Constraints

- Every template manifest must `parseManifest` clean, `checkManifest` clean, have `sampleInput` keys exactly equal to its trigger `inputKeys`, declare every used tool in `manifest.tools` with scopes matching the catalog, and use only catalog tools.
- Only `hotel-booking` may use a consequential tool in this slice; all new tools are `mode: 'mock'` and labelled as such everywhere they surface (no live-service implication).
- Search debounce is 300ms (spec range 250–350ms); filtering never remounts the input (focus retention TMP-01) and announces result counts via `aria-live="polite"`.
- Preview and Use Template are real buttons, visible without hover/focus tricks (TMP-03); no information is hover-only.
- Clone semantics: creating from a template deep-clones; editing the resulting draft (ops, autosave) must not change the registry entry — asserted by test with deep equality before/after.
- UI: semantic tokens only (`check:colors` 0/0), ≥44px targets where practical, dialog focus management correct, 320px-safe grid.

## Review Focus

1. A new template silently fails golden validation (bad port, undeclared tool, sampleInput mismatch) — the loop test must fail loudly per template id.
2. Search debounce steals focus or clears the query while typing fast; fake-timer test must type within the debounce window and keep focus + full query.
3. Preview sheet traps focus incorrectly or leaves focus on a removed node on close; Esc and Close both restore focus to the invoking Preview button.
4. Source mutation: any path (Use Template with inline manifest, compiler clone, editor ops) that mutates `AGENT_TEMPLATES` entries — deep-freeze check in tests.
5. `hotel.book` (consequential) leaking into new templates via catalog additions.

## File Structure

| File | Change |
| --- | --- |
| `src/agents/toolCatalog.ts` | Add 6 mock tools: `calendar.list`, `crm.lookup`, `inventory.check`, `weather.lookup`, `translate.text`, `docs.create`. |
| `server/agents/tools.ts` | Deterministic mock implementations for the 6 tools. |
| `src/agents/templates.ts` | 17 new templates (20 total) across categories: Customer support, Travel, Operations/IoT, Productivity, Data, Commerce (internal). |
| `src/tests/unit/agentTemplates.test.ts` | Update invariants: exactly 20 ids, consequential rule, catalog-scope agreement for every template tool grant. |
| `src/tests/server/agentTools.test.ts` | New. Mock determinism (same input → same output), unknown tool throws. |
| `src/pages/studio/AgentList.tsx` | Marketplace: search, filters, no-results, preview sheet, prerequisites labels. |
| `src/pages/studio/studio.css` (or existing studio-home CSS) | Marketplace layout/dialog styles, tokens only. |
| `src/tests/unit/studioPage.test.tsx` | Extend: debounce+focus, filters, no-results clear, preview open/close focus, use-template clone, source immutability. |
| `scripts/studio-browser-checks.ts` | Leg: search filters to a card, preview opens/closes by keyboard, Use Template lands in editor. |
| checklist / current-state | WS-04 statuses, TMP evidence, Plan 06 remainder note. |

### Task 1: Mock tool catalog + runtime mocks

**Files:** `src/agents/toolCatalog.ts`, `server/agents/tools.ts`, `src/tests/server/agentTools.test.ts

- [ ] Write failing tests first: each new tool id exists in catalog with `mode:'mock'`, non-empty scopes/inputKeys; `mockTools.call` returns identical output for identical input (deterministic), echoes key inputs where meaningful (e.g. weather for city), unknown tool still throws.
- [ ] Implement catalog entries + mock switch cases.
- Acceptance: suite green; existing runtime suites unaffected.

### Task 2: Seventeen templates (20 total), golden-validated

**Files:** `src/agents/templates.ts`, `src/tests/unit/agentTemplates.test.ts`

- [ ] Update the invariant test first (20 templates; only hotel-booking consequential; every grant scope ⊆ catalog scopes) and watch it fail.
- [ ] Author 17 templates reusing the three shipped shapes (linear tool chains, one condition branch): e.g. flight-search (calendar/weather), appointment-reminder (calendar.list), inventory-alert (inventory.check + condition), customer-lookup (crm.lookup), docs-drafter (docs.create), translator (translate.text), weather-briefing, support-escalation (kb + ticket), device-fleet-summary (telemetry variants), meeting-prep (calendar + docs), order-status (inventory), travel-planner (weather + hotel.search non-booking), faq-assistant (kb), feedback-triage (ticket.create), schedule-assistant, stock-check, greeting-localizer (translate). Each: trigger with 1–3 inputKeys, sampleInput matching, instructions, declared tools/scopes.
- Acceptance: per-template golden loop green for all 20 ids; compiler tests still pass (template matching unaffected or improved).

### Task 3: Marketplace search + filters + no-results

**Files:** `src/pages/studio/AgentList.tsx`, studio CSS, `src/tests/unit/studioPage.test.tsx`

- [ ] Write failing tests first (fake timers): typing updates results only after 300ms (TMP-01) and the input keeps focus/value; category chip filters to that category; result count announced; query with no matches shows no-results state with Clear filters button and suggested categories, clearing restores all 20 (TMP-02).
- [ ] Implement search state (debounced query via `useEffect` timeout), category chips derived from registry, live-region count, empty state.
- Acceptance: TMP-01/TMP-02 tests green; existing studioPage tests pass (adjust selectors only where the grid structure legitimately changed).

### Task 4: Preview sheet (TMP-04/TMP-06)

**Files:** `src/pages/studio/AgentList.tsx`, CSS, tests

- [ ] Write failing tests first: Preview opens dialog labelled by template title containing overview text, workflow step labels in order, scopes + approval disclosure when consequential, prerequisites listing each required tool with its mock/setup label ("Mock tool — simulation only" or "Setup required" when a tool is not in the catalog), and sample inputs; Esc closes and focus returns to the Preview button; Close button same.
- [ ] Implement dialog with focus management (initial focus to Close, restore on close, Esc handler, backdrop click close).
- Acceptance: TMP-04/TMP-06 tests green; axe-relevant semantics (role/aria-modal/labelledby) present.

### Task 5: Clone-to-draft integrity

**Files:** tests in `studioPage.test.tsx` (+ server template-create coverage if gaps)

- [ ] Write failing test first: Use Template → create POST body is `{templateId}` (server clones); the registry entry is deep-equal before and after creation and after applying editor-style ops to a clone of the created manifest; mutating the returned draft manifest object does not change `AGENT_TEMPLATES`.
- [ ] Fix any mutation path found (structuredClone at boundaries).
- Acceptance: TMP-05 test green; agentRoutes template-create tests still pass.

### Task 6: Browser journey leg

**Files:** `scripts/studio-browser-checks.ts`

- [ ] Add a marketplace leg before the template main journey: type `telemetry` in template search, wait for the debounced filter, open Preview for Device telemetry, assert dialog visible, close with Escape, clear search, then continue with the existing create-from-template flow unchanged. Keyboard variant drives the same via focus/Enter (`act` helper); scope locators to the templates region.
- Acceptance: `tsc` clean; leg green in CI `frontend-browser` (recorded honestly if red).

### Task 7: Registers and ship

**Files:** checklist + current-state

- [ ] Mark WS-04 seed/marketplace items with evidence (20/20 golden, TMP-01…06 test pointers); note Plan 06 remainder (marketplace tables, publisher review, cost disclosure beyond scopes); current-state WS-04 section.
- [ ] Full gate `npm run ci` + `verify:deploy` (bundle budget watch: template data rides the studio chunk); PR, CI green, merge.
- Acceptance: gates green locally and in CI.
