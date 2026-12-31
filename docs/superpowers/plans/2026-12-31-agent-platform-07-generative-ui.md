# Agent Platform 07: Generative UI schema + safe renderer (master WS-07) Implementation Plan

**Goal:** Deliver WS-07 as an executable mock core: one authoritative generative-UI runtime (an in-repo declarative renderer — rejecting both external A2UI/OpenUI packages, see ADR), a versioned allowlisted component schema (spec §22.1's 16 types) with strict validation and hard bounds, deterministic generation of the five §23 reference interfaces, typed actions with confirmation for mutating ones, an accessible fallback for every invalid document, and streaming document updates that preserve focus, form values, and scroll. No model-generated code or HTML ever executes; all strings render as text.

**Architecture:** New pure module `src/agents/genui.ts`: `GenUiDocument { schemaVersion: 1, id, title?, layout?, components: GenUiNode[] }` where `GenUiNode` is a discriminated union over the 16 allowlisted types (text, heading, card, metric, form, input, select, table, list, tabs, accordion, stepper, timeline, status, chart, approval), each with a stable `key` and strict props. `parseGenUiDocument(unknown)` validates with zod + structural bounds (depth ≤ 6, nodes ≤ 100, duplicate keys rejected, per-type caps) and returns a typed result (`{ ok: true, document } | { ok: false, reason }`) — never throws. The same module hosts `generateReferenceUi(scenarioId)`: a deterministic generator for the five §23 interfaces (hotel availability selector, clinic appointment form, IoT status dashboard, support ticket form, GitHub review + approval), plus a `migrateGenUiDocument` stub (v1 identity; future versions rejected with a typed reason). Renderer `src/pages/studio/genui/GenUiRenderer.tsx` renders validated documents only; invalid input renders the accessible fallback with the validation reason. Form state lives in the renderer keyed by `${formId}:${name}`, so successive documents (streaming updates) re-render by stable key without remounting inputs, losing typed values, or moving focus. Actions are typed (`submit` from forms, `approve`/`reject` from approval panels) and delivered to the host via `onAction`; mutating actions require an inline two-step confirmation in the renderer before anything is emitted. Host surface: `GenUiPanel` on studio home (scenario picker, malformed-schema simulation toggle, action log) labelled as a simulation PoC.

**Runtime decision (checklist PoC item):** one runtime only — the in-repo renderer, whose document model follows the declarative A2UI-style surface (component tree + typed props + stable keys). OpenUI and Tambo are not adopted: both are external chat-runtime packages that would breach the studio bundle ceiling and our strict CSP/token discipline, and Tambo is archived-reference-only per spec. The decision, alternatives, and deferred external-runtime adoption criteria are recorded in `docs/architecture/generative-ui-decision.md`.

**Tech Stack:** TypeScript 6, React (existing studio), zod 4 discriminated unions. No new dependencies (no fast-check: the property gate uses a seeded deterministic mutation fuzz in tests). No network.

**Spec:** `docs/CatalystLab Technical Specification.md` §22 (schema/registry 22.1, context-aware generation + incremental updates + typed actions + fallback 22.2, motion/focus stability 22.3, safety/bounds/observability 22.4) and §23 (five reference scenarios + invalid-schema + permission scenarios). Roadmap Plan 07 row (exit gate: property-based tests reject every unsafe schema; streaming keeps focus, input, scroll and selection). Checklist WS-07 (both items) and SCHEMA gate row.

**Depends on:** Plans 01–06 merged (streaming transport, panels, tokens discipline). Flag: panel mounts on studio home, which is already behind `AGENT_STUDIO_ENABLED` + capabilities; the genui modules themselves are pure and flag-agnostic.

**Exit gate:** schema tests (all 16 types valid; unsafe corpus rejected — unknown type/action, wrong prop types, duplicate keys, depth/node/count/size bound breaches, unsupported schemaVersion; seeded mutation fuzz over valid documents never yields an executable surprise and always rejects or validates); generator tests (five reference documents validate and contain their scenario-defining nodes); renderer tests (each type renders its accessible content, invalid document → fallback with reason, form value + focus survive a document update, mutating action emits only after confirmation, non-mutating submit emits typed payload); panel tests (scenario switch, malformed toggle → fallback, action log); browser leg in CI. Definition diff/approve/rollback workflow and server-side action execution are explicitly **not** claimed (deferred, recorded).

## Global Constraints

- Allowlist only: unknown component types, unknown props, unknown action kinds reject the whole document — no partial rendering of unvalidated trees.
- Text is text: every model-supplied string renders through React text nodes; no `dangerouslySetInnerHTML`, no URLs from documents (no href-bearing props exist in v1), no style props from documents.
- Bounds are validation, not rendering clamps: depth ≤ 6, nodes ≤ 100, table ≤ 100×12, list ≤ 100, select options ≤ 50, timeline ≤ 50, string props ≤ 1000 chars, table cells ≤ 200 chars.
- Stable identity: `key` is required, unique per document, and used as the React key — updates reconcile in place; form values are renderer state keyed by form+field, never reset by a new document.
- Actions are typed and confirmed: hosts receive `{ actionId, kind, formId?, values?, approvalId? }`; `mutating: true` actions (form submit when the form declares itself mutating, approval approve) require the renderer's inline confirmation step first. Generated content can never change permissions — the host panel is a simulation log only.
- Fallback is a feature: any invalid/unsupported document renders an accessible fallback (`role="status"` region naming the reason), never a crash, never a blank hole.
- Tokens-only colors in all new CSS; reduced-motion: no decorative animation in generated surfaces.

## Review Focus

1. Validator holes: unknown keys slipping through strict objects, bounds checked after render, duplicate keys causing remount/focus loss.
2. XSS paths: any string reaching HTML interpretation, URL attrs, or style injection.
3. Focus/value loss on document update (the §22.2 streaming requirement) — controlled inputs must not reset on re-render.
4. Confirmation bypass: mutating actions emitting on first click, or approval `reject` requiring confirmation incorrectly (reject is non-mutating-safe and emits immediately — deliberate).
5. Fallback correctness: invalid docs throwing in the renderer instead of degrading; reasons leaking raw payload content.
6. Bundle discipline: renderer imports stay inside the studio chunk budget (`npm run ci` bundle gate).

## File Structure

| File | Change |
| --- | --- |
| `docs/architecture/generative-ui-decision.md` | New ADR: one-runtime PoC decision (in-repo declarative renderer; A2UI-style model; OpenUI/Tambo rejected with reasons), schema/bounds/action/fallback contract, deferred items. |
| `src/agents/genui.ts` | New. Types, zod schemas, `parseGenUiDocument`, bounds, `migrateGenUiDocument` stub, `GENUI_COMPONENT_TYPES` registry, `generateReferenceUi` (5 scenarios), `GenUiAction` type. |
| `src/pages/studio/genui/GenUiRenderer.tsx` | New. Renderer for all 16 types, fallback, form state, confirmation flow, action emission. |
| `src/pages/studio/GenUiPanel.tsx` | New. Studio-home host: scenario picker, malformed toggle, action log, simulation labelling. |
| `src/pages/studio/StudioPage.tsx` | Mount `GenUiPanel` after `EvaluationPanel`. |
| `src/pages/studio/studio.css` | Tokens-only styles for genui surfaces (grid/stack layout, tables, stepper, timeline, chart bars, fallback). |
| `src/tests/unit/genui.test.ts` | New. Schema/validator corpus + bounds + seeded mutation fuzz + generator scenario assertions. |
| `src/tests/unit/genuiRenderer.test.tsx` | New. Rendering of types, fallback, focus/value stability across updates, confirmation + action payloads, panel behaviour. |
| `scripts/studio-browser-checks.ts` | Leg: home genui panel — hotel scenario form, submit → action log, malformed toggle → fallback. |
| checklist / current-state | WS-07 both items done (mock core), SCHEMA gate flipped, Plan 07 status section. |

### Task 1: ADR + schema/validator
- [ ] RED tests: valid minimal document per component type parses; unsafe corpus rejected with reasons (unknown type, unknown prop key, wrong types, duplicate keys, depth 7, 101 nodes, table 101 rows, unsupported `schemaVersion: 2`, missing key); seeded mutation fuzz (≥200 mutations of valid docs) each either rejects or validates into the allowlist with bounds intact.
- [ ] ADR + `src/agents/genui.ts` (types, discriminated zod union, bounds walker, `parseGenUiDocument`, migrate stub).
- Acceptance: schema tests green; tsc clean.

### Task 2: Reference interface generator
- [ ] RED tests: five scenarios validate via `parseGenUiDocument`; scenario-defining nodes present (hotel: form with date inputs + availability table + approval; clinic: form + privacy text; iot: metrics + status list; support: ticket form; github: summary tabs/list + approval); unknown scenario id rejected by type/API.
- [ ] `generateReferenceUi(scenario)` deterministic documents (data from in-module constants shaped like template sample data).
- Acceptance: generator tests green.

### Task 3: Renderer + fallback + actions
- [ ] RED tests: renders text/heading/card/metric/table/list/status/stepper/timeline/chart content accessibly; tabs/accordion switch panels; invalid doc → fallback region with reason and no partial tree; form typing survives a prop-driven document update with focus intact (`document.activeElement` stays the input); mutating submit requires confirmation click before `onAction`; approval approve requires confirmation, reject emits immediately; action payloads carry typed ids/values.
- [ ] `GenUiRenderer.tsx` (node renderers keyed by `key`, renderer-lifted form values, inline confirmation state, tokens-only classes).
- Acceptance: renderer tests green.

### Task 4: Studio host panel + wiring + CSS
- [ ] RED tests: panel lists five scenarios, switching re-renders generated UI; malformed toggle swaps in a broken document → fallback visible with reason; submitting the hotel form (after confirmation) appends a typed entry to the action log; panel labelled simulation/PoC.
- [ ] `GenUiPanel.tsx`, mount in `StudioPage`, CSS in `studio.css`.
- Acceptance: panel tests green; `npm run check:colors` clean.

### Task 5: Browser leg + registers + ship
- [ ] Browser journey leg on studio home: open panel, choose hotel scenario, fill check-in date, submit → confirmation → action log entry; enable malformed simulation → fallback text visible. (CI `frontend-browser` evidence; no local Chromium claimed.)
- [ ] Checklist WS-07 `[x]` ×2 + SCHEMA gate row; current-state Plan 07 section.
- [ ] Full `npm run ci` + production `verify:deploy`; PR + CI + merge.
- Acceptance: exit gate above; live/external runtime adoption explicitly not claimed.
