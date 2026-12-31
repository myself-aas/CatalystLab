import type { CompileInput } from '../../agents/compiler';
import {
  createSseParser,
  parseCompileStreamEvent,
  parseRunStreamEvent,
  type CompileStreamEvent,
  type RunStreamEvent,
  type SseParseOutcome,
} from '../../agents/streaming';
import { WorkspaceApiError, supabaseAuthorizationHeader } from '../workspaceApi';

/**
 * Fetch-based SSE client for the Agent Studio streaming surfaces (Plan 06,
 * WS-06). `EventSource` cannot POST a body or set the Supabase auth header,
 * so both streams are read from `fetch` response bodies with incremental
 * parsing. Every frame is validated by the shared zod contract before it
 * reaches handlers; malformed or unexpected frames reject the promise
 * rather than being silently dropped. Pre-stream HTTP failures (auth,
 * validation, 404) reject as `WorkspaceApiError`, matching the JSON APIs.
 */

export interface CompileStreamHandlers {
  onEvent(event: CompileStreamEvent): void;
}

export interface RunStreamHandlers {
  onEvent(event: RunStreamEvent): void;
}

async function throwIfHttpError(response: Response, fallback: string): Promise<void> {
  if (response.ok) return;
  const body = await response.json().catch(() => ({}));
  throw new WorkspaceApiError(
    typeof body.error === 'string' ? body.error : fallback,
    response.status,
  );
}

async function consumeSse<TEvent>(
  response: Response,
  parse: (value: unknown) => TEvent | null,
  onEvent: (event: TEvent) => void,
  isTerminal: (event: TEvent) => boolean,
  failureMessage: (event: TEvent) => string | null,
): Promise<void> {
  if (!response.body) throw new Error('Streaming response had no readable body.');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const parser = createSseParser();
  let finished = false;

  const handle = (outcome: SseParseOutcome): void => {
    if (outcome.kind === 'malformed') throw new Error('Malformed stream event received.');
    const event = parse(outcome.value);
    if (!event) throw new Error('Unexpected stream event received.');
    onEvent(event);
    const failure = failureMessage(event);
    if (failure !== null) throw new Error(failure);
    if (isTerminal(event)) finished = true;
  };

  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      for (const outcome of parser.push(decoder.decode(value, { stream: true }))) {
        handle(outcome);
      }
      if (finished) break;
    }
    if (!finished) {
      for (const outcome of parser.flush()) handle(outcome);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

/**
 * Streams one compile. Every validated event (including `error`) is
 * delivered to `onEvent`; an `error` event then rejects with its message.
 * Resolves when the stream completes or closes. Pass an `AbortSignal` to
 * cancel — the in-flight fetch/read rejects with `AbortError`.
 */
export async function streamCompile(
  input: CompileInput,
  handlers: CompileStreamHandlers,
  signal?: AbortSignal,
): Promise<void> {
  const response = await fetch('/api/agents/compile/stream', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(await supabaseAuthorizationHeader()) },
    body: JSON.stringify(input),
    signal,
  });
  await throwIfHttpError(response, 'Compile request failed.');
  await consumeSse(
    response,
    parseCompileStreamEvent,
    handlers.onEvent,
    (event) => event.type === 'completed',
    (event) => (event.type === 'error' ? event.message : null),
  );
}

/**
 * Tails one run's events. Resolves with the terminal status when the
 * server sends `complete`; resolves `null` if the stream closes first
 * (bounded tail elapsed — callers fall back to their normal poll).
 * An `error` event rejects with its message after delivery to `onEvent`.
 */
export async function streamRunEvents(
  agentId: string,
  runId: string,
  handlers: RunStreamHandlers,
  signal?: AbortSignal,
): Promise<string | null> {
  const response = await fetch(
    `/api/agents/${encodeURIComponent(agentId)}/runs/${encodeURIComponent(runId)}/events/stream`,
    {
      credentials: 'same-origin',
      headers: await supabaseAuthorizationHeader(),
      signal,
    },
  );
  await throwIfHttpError(response, 'Run event stream failed.');
  let terminalStatus: string | null = null;
  await consumeSse(
    response,
    parseRunStreamEvent,
    (event) => {
      if (event.type === 'complete') terminalStatus = event.status;
      handlers.onEvent(event);
    },
    (event) => event.type === 'complete',
    (event) => (event.type === 'error' ? event.message : null),
  );
  return terminalStatus;
}
