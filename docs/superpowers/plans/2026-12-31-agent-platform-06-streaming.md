# Agent Platform 06: Streaming transport — proposals + run events (master WS-06 remainder) Implementation Plan

**Goal:** Deliver the WS-06 streaming remainder as an executable mock core: typed SSE streaming for conversational-edit proposals (the deterministic compiler behind a streaming port, cancellable, progressively rendered in `ConversationPanel` without focus loss) and an SSE tail for run events, over one shared typed-frame transport. Live model token streaming stays blocked on provider credentials + API host; the deterministic compiler's streamed segments are honestly labelled staged summaries of a computed result, never fabricated tokens.

**Architecture:** New shared module `src/agents/streaming.ts` (browser-safe): `CompileStreamEvent` / `RunStreamEvent` discriminated unions, `encodeSseFrame`/`parseSseFrames` pure parser (partial-frame buffering, CRLF, comments, malformed-JSON → typed `error` event, unknown event shapes rejected). Server port `server/agents/streamingCompiler.ts`: `streamCompile(compiler, input, signal)` async generator — `started` → summary segments derived from the real `CompileResult` (mode, op/question/issue counts, per-op lines via deterministic summarization) → `result` (the untouched `CompileResult`) → `completed`; abort between segments stops with no `result`. Routes: `POST /api/agents/compile/stream` (flag+auth+strict body validated *before* SSE headers; then `text/event-stream` frames; throws become `error` frames, never HTML) and `GET /api/agents/:id/runs/:runId/events/stream?after=N` (tenant/agent/run resolution 404 JSON pre-stream; tails `run_events` by `seq`, ends with `complete` once the run is terminal and drained; bounded duration). Client `src/pages/studio/streamClient.ts` uses `fetch` + reader with the existing Supabase auth header; `ConversationPanel` consumes segments into a polite live status region with Cancel (AbortController) and Retry, applying results only on the `result` event through the existing preview/apply path.

**Tech Stack:** TypeScript 6, Express (existing agents router), drizzle-orm over PGlite/Postgres, Vitest 5 (`// @vitest-environment node` for server suites). No new dependencies; no network in tests (fetch/reader faked; SSE parsed from real route responses via `fetch` against the test server).

**Spec:** `docs/CatalystLab Technical Specification.md` §16.5 (persistent conversational builder panel with streaming output, cancel/retry), Plan 03 roadmap row (SSE, streamed conversational editing), line 2729 (typed client translates transport events into validated domain events; components never parse provider payloads), §16.7 (run traces/timeline). Checklist WS-06 `[!]` streaming-proposals item.

**Depends on:** Plans 01–05 merged (compiler + proposals, run events table, panels, flag+auth router). Flag: everything behind `AGENT_STUDIO_ENABLED` + auth; cross-workspace 404 pre-stream (JSON, never SSE).

**Exit gate:** parser unit tests (partial frames/CRLF/malformed/unknown rejected); streaming-compiler tests (segment order, result byte-equal to one-shot compile, abort stops before result); route tests (flag-off 404 pre-auth, 401, strict-body 400 pre-stream, foreign run 404 pre-stream, compile stream ends `completed`, run tail drains then `complete`); client tests (chunked frames, cancel propagates); panel test (progressive status, cancel leaves draft untouched, focus stays in the prompt); browser leg in CI. Live-provider token streaming explicitly **not** claimed.

## Global Constraints

- Typed events only: every frame is validated against the shared unions on both sides; unknown/malformed frames surface as typed errors, never partial renders or throws into components.
- Nothing applies without the terminal `result` event: streamed segments are status only — the existing preview → Apply/Reject flow and draft dispatch remain the only mutation path.
- Cancel is real: client abort stops server generation between segments (checked via `AbortSignal`); a cancelled stream applies nothing and settles the panel back to editable.
- Focus stability: streaming updates render into a status region; the prompt textarea is never remounted or blurred by incoming segments.
- SSE adoption is fetch-based (POST body for compile), same-origin credentials + existing auth header helper; no `EventSource` (cannot POST or set headers).
- Honest labelling: `provider: 'deterministic'` on every compile event; segments are summaries of the computed result (no invented tokens, no fake latency claims in copy — copy says "streaming" transport, deterministic compiler).
- Tenant isolation identical to JSON routes: resolution failures answer JSON 404 *before* any `text/event-stream` header is sent.

## Review Focus

1. Partial-frame parser bugs (split multi-byte frames, CRLF, keep-alive comments) corrupting or dropping events.
2. Applying streamed state before `result` (segment-driven mutation) or on cancel/error.
3. SSE headers sent before auth/validation (leaking stream existence or HTML error pages mid-stream).
4. Run tail liveness: missing terminal `complete`, unbounded poll, seq gaps/duplicates, cross-tenant event leakage.
5. Abort handling: server writing after disconnect; client reader not cancelled; panel stuck in busy state.
6. Focus theft/flood: segment renders remounting the textarea or spamming live regions.

## File Structure

| File | Change |
| --- | --- |
| `docs/architecture/streaming-decision.md` | New ADR: fetch-SSE transport choice, deterministic staged segments (no fake tokens), typed-frame contract, run-tail semantics, deferred live transport. |
| `src/agents/streaming.ts` | New. Event unions, frame encode/parse, validators. |
| `server/agents/streamingCompiler.ts` | New. `streamCompile` port over `AgentCompiler`. |
| `server/agents/routes.ts` | `POST /compile/stream`, `GET /:id/runs/:runId/events/stream`; compiler dep widened. |
| `src/agents/apiTypes.ts` | Re-export/stream response types if needed. |
| `src/pages/studio/streamClient.ts` | New. `streamCompile`, `streamRunEvents` fetch readers. |
| `src/pages/studio/ConversationPanel.tsx` | Consume stream: live status, Cancel/Retry, result-only apply path. |
| `src/pages/studio/RunPanel.tsx` | Live-tail run events while a run is active (append-only, seq-deduped). |
| `src/tests/server/agentStreaming.test.ts` | New. Parser + streaming compiler + SSE route behavior. |
| `src/tests/unit/streamingClient.test.ts` | New. Chunked-frame reader + cancel propagation. |
| `src/tests/unit/agentEditor.test.tsx` | Add streamed-proposal panel scenario (progressive, cancel, focus). |
| `scripts/studio-browser-checks.ts` | Leg: streamed status appears before proposal preview in the conversation journey. |
| checklist / current-state | WS-06 streaming row (mock core done, live blocked), Plan 06 status. |

### Task 1: ADR + streaming types/parser
- [ ] RED tests: `parseSseFrames` handles split frames across chunks, `\r\n`, comment keep-alives, multi-line data; malformed JSON → `{type:'error'}` event (no throw); unknown event `type`/shape rejected by validators; `encodeSseFrame` round-trips.
- [ ] ADR `streaming-decision.md`; implement `src/agents/streaming.ts` (CompileStreamEvent: started|segment|result|completed|error; RunStreamEvent: event|complete|error).
- Acceptance: parser tests green; tsc clean.

### Task 2: Streaming compiler port
- [ ] RED tests: segment order + terminal `result` deep-equals one-shot `compile()` for create/edit/clarify/refused fixtures; abort mid-stream yields no `result`; every event carries `provider: 'deterministic'`.
- [ ] Implement `streamCompile` (async generator, signal checked between segments; segment texts derived from result: mode line, per-op/per-question lines capped, issue count line).
- Acceptance: equality + abort tests green.

### Task 3: SSE routes (compile stream + run-events tail)
- [ ] RED route tests: flag-off 404 pre-auth on both; 401 unauthenticated; compile strict-body 400 JSON (no SSE headers); foreign/missing run 404 JSON pre-stream; compile stream frames end `completed` with result equal to one-shot; run tail emits stored events in seq order then `complete` for a terminal run; client abort mid-compile-stream does not error the server.
- [ ] Implement both endpoints (pre-stream resolution identical to JSON routes; run tail polls `run_events` by seq ≤ bounded duration, ends on terminal+drained).
- Acceptance: route suite green; existing route suites unaffected.

### Task 4: Client stream helpers
- [ ] RED unit tests with fake fetch/reader: chunked frames parsed incrementally; `signal` abort cancels reader; non-SSE/error responses surface typed errors; auth header attached.
- [ ] Implement `streamClient.ts` (`streamCompile`, `streamRunEvents`) on the shared parser.
- Acceptance: client tests green.

### Task 5: Panel consumption (ConversationPanel + RunPanel tail)
- [ ] RED tests: ConversationPanel shows progressive segment status, Cancel aborts and leaves draft/result untouched, focus remains in prompt throughout, `result` event drives existing preview; RunPanel appends streamed events without duplicates.
- [ ] Implement panel wiring (live region `aria-live="polite"`, busy/cancel/retry states; run tail started for active runs, stopped on terminal/unmount).
- Acceptance: panel/editor suites green; no focus-loss assertions pass.

### Task 6: Browser leg, registers, ship
- [ ] Browser leg: in the conversation journey, assert streamed status text appears and the proposal preview still lands (pointer + keyboard variants).
- [ ] Registers: WS-06 streaming item → mock core done with evidence, live-provider transport stays `[!]`; current-state Plan 06 section.
- [ ] Full gate `npm run ci` + `verify:deploy` (production server); PR, CI green (incl. `frontend-browser`), merge.
- Acceptance: gates green locally and in CI; no live streaming capability claimed anywhere.
