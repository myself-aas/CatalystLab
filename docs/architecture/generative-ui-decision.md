# Generative UI runtime decision (WS-07, mock core)

Date: 2026-12-31 · Status: accepted · Scope: Agent Studio generative UI
(spec §22–23, roadmap Plan 07).

## Decision

1. **One runtime only: an in-repo declarative renderer.** The checklist
   PoC asks for exactly one authoritative runtime — A2UI *or* OpenUI, never
   both. We adopt neither package. The document model follows the
   declarative A2UI-style surface (a versioned component tree with stable
   keys, typed props, and typed actions), but the renderer is ours:
   `src/pages/studio/genui/GenUiRenderer.tsx` over the validator in
   `src/agents/genui.ts`.
2. **Why not the packages.** OpenUI and Tambo are hosted/chat-oriented
   runtimes; adopting one would breach the studio bundle ceiling, import
   styling outside the design-token discipline (0/0 raw-color gate), and
   widen the CSP surface. Tambo is additionally archived and
   reference-only per spec. A local renderer keeps one source of truth,
   honours tokens-only styling, and adds no dependency.
3. **Schema v1 contract.** `GenUiDocument { schemaVersion: 1, id, title?,
   layout? ('stack'|'grid'), components[] }`; nodes are a discriminated
   union over the 16 spec §22.1 types (text, heading, card, metric, form,
   input, select, table, list, tabs, accordion, stepper, timeline,
   status, chart, approval). Layout primitives from §22.1 are the
   `layout` prop (document root and cards), not extra component types.
   Validation is strict (unknown types/props/actions reject the whole
   document) with hard bounds: depth ≤ 6, nodes ≤ 100, table ≤ 100×12,
   list ≤ 100, options ≤ 50, timeline ≤ 50, strings ≤ 1000 chars, payload
   ≤ 64 KB JSON. Duplicate keys are rejected.
4. **Safety model.** Documents carry no HTML, URLs, styles, or code —
   every string renders as a React text node. Actions are typed intents
   (`submit` / `approve` / `reject`) emitted to the host; mutating actions
   require an inline confirmation step in the renderer. Generated content
   cannot change permissions, tokens, or business logic.
5. **Fallback.** Any invalid or unsupported document renders an accessible
   fallback naming the validation reason. The validator never throws;
   the renderer never renders an unvalidated tree.
6. **Streaming updates.** Successive documents reconcile by stable key;
   form values live in renderer state keyed by form+field, so updates
   preserve typed input and focus (§22.2).

## Amendment 2027-01-01 — OpenUI opt-in PoC renderer (owner-directed)

The owner directed installing the `thesysdev/skills` OpenUI skill and
adding OpenUI to the existing app. Scope, deliberately narrower than a
runtime switch:

1. **Run beside, not replace.** Decision 1 stands: schema v1 remains the
   single authoritative runtime and the panel default. The OpenUI
   renderer is an opt-in mode in `GenUiPanel` ("OpenUI (opt-in PoC)"),
   revisiting Decision 2's deferral only under the conditions it named —
   bundle headroom and licence review are now evidenced below.
2. **Custom library, not `@openuidev/react-ui`.** `openuiLibrary.tsx`
   defines 7 components (Stack root, Card, Heading, Text, Metric,
   Status, Approval) rendering through the existing `genui-*` token
   classes, so the 0/0 raw-color gate and CSP surface are unchanged.
   No custom functions, no Query/Mutation tools. One custom action,
   `ApprovalDecision`, is supplied by the program as an action prop but
   fired only by the Approval component after its confirmation step
   (the v1 mutating-action rule); the host re-validates params and maps
   to the same `GenUiAction` the v1 panel logs. Built-in
   open_url/continue_conversation events are ignored in simulation.
3. **Strict pre-validation (host side).** `validateOpenUiProgram`
   rejects wholesale on any parser error (unknown component/function),
   rejects Query/Mutation programs, and enforces the v1 64,000-char
   payload bound; plain-text replies fall back to their text. The
   renderer never receives an unvalidated program string, mirroring
   Decision 5.
4. **Bundle evidence.** `@openuidev/react-lang` + `@openuidev/lang-core`
   1.4.3 (MIT; lockfile-pinned, versions matched per the OpenUI skill).
   The renderer loads via `React.lazy`: studio static route stays
   70/90 kB gzip while the OpenUI chunk is 114 kB raw / 39.6 kB gzip of
   its own (`npm run check:bundle`, 2027-01-01). Program constants live
   in a dependency-free module so the panel's static import cannot
   drag the runtime into the route chunk.
5. **Server prompt readiness.** `npm run genui:openui-spec` regenerates
   `src/agents/openui.spec.json` from the same library — the contract
   a future live route builds its system prompt from. No live route or
   Gateway wiring ships with this amendment (no `THESYS_API_KEY`/
   `OPENUI_MODEL` in env templates, no census entries; see C7 in
   `remaining-todos-checklist.md`).
6. **Evidence.** `openuiRenderer.test.tsx` (validation matrix, fallback,
   confirm-gated approval mapping) + 2 new `genuiPanel.test.tsx` cases
   (lazy mode switch, malformed fallback); typecheck/lint/colors/env/
   build/bundle green locally 2027-01-01.

## Deferred / not claimed

- External A2UI runtime adoption (the OpenUI PoC above is the only
  sanctioned exception; the document model is shaped to migrate).
- Live model generation of interfaces (no provider credentials/host —
  same `[!]` class as Plan 06): the five §23 reference interfaces are
  generated deterministically in-module.
- Definition authoring workflow (preview/diff/approve/rollback of saved
  UI definitions, §22.1 last bullet) and server-side action execution:
  the host panel logs actions in simulation only.
- Schema versions beyond v1: `migrateGenUiDocument` is the seam; future
  versions are rejected with a typed reason until a migration exists.
