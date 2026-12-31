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

## Deferred / not claimed

- External A2UI/OpenUI runtime adoption (revisit only with bundle/CSP
  headroom and a licence review; the document model is shaped to migrate).
- Live model generation of interfaces (no provider credentials/host —
  same `[!]` class as Plan 06): the five §23 reference interfaces are
  generated deterministically in-module.
- Definition authoring workflow (preview/diff/approve/rollback of saved
  UI definitions, §22.1 last bullet) and server-side action execution:
  the host panel logs actions in simulation only.
- Schema versions beyond v1: `migrateGenUiDocument` is the seam; future
  versions are rejected with a typed reason until a migration exists.
