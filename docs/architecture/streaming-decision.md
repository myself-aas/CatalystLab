# Streaming decision (WS-06, mock core)

Date: 2026-12-31 · Status: accepted · Scope: Agent Studio compile streaming
and run-events tailing.

## Decision

1. **Fetch-streamed SSE, not `EventSource`.** The compile stream is a POST
   (the existing `/api/agents/compile` contract takes a body) and every
   studio request carries a Supabase auth header — neither is possible with
   `EventSource`. The client reads `response.body` incrementally and cancels
   with `AbortController`.
2. **Wire format**: standard SSE `data: <json>\n\n` frames. Events are a
   typed discriminated union (`src/agents/streaming.ts`), validated with zod
   on receipt; unknown shapes are rejected, never coerced.
3. **Deterministic inference, honest labelling.** The streaming compiler
   wraps the same `deterministicCompiler` behind a streaming port. It emits
   staged summary segments derived from the computed `CompileResult`
   (`provider: 'deterministic'`), then the untouched terminal `result`
   event. Segments are display/status text — the client applies only the
   `result` event through the existing preview path. No tokens are
   fabricated; a real LLM provider behind the same port can later stream
   genuine token segments without protocol changes.
4. **Failures before the stream are JSON.** Auth/validation/404 errors on
   the streaming routes resolve before SSE headers are sent, so the client
   surfaces them through the normal JSON error path. In-stream failures use
   the typed `error` event.
5. **Run tail terminates explicitly.** The run-events stream ends with a
   typed `complete` event once the run is terminal and its events are
   drained; `waiting_approval` keeps the tail open (query-first polling
   inside the route, matching the existing poll contract).

## Live-provider token streaming

Blocked, as tracked in the master checklist (`[!]`): no LLM credentials or
proxied API host exist in the deployment environment. Nothing in the
simulation build claims live token streaming.
