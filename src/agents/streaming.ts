import './zodConfig';
import { z } from 'zod';
import type { CompileResult } from './compiler';

/**
 * Typed SSE transport for the Agent Studio streaming surfaces (Plan 06,
 * WS-06). One shared contract for the compile stream (POST) and the
 * run-events tail (GET): events are typed discriminated unions validated
 * with zod on the receiving side, and the wire format is standard
 * `data:`-framed Server-Sent Events carrying JSON payloads.
 *
 * The transport is real — fetch-streamed bodies with incremental parsing
 * and AbortController cancellation. Inference remains deterministic (the
 * `deterministicCompiler`); segments are staged summaries of a computed
 * result, never fabricated provider tokens. Provider-side token streaming
 * requires configured LLM credentials, which the simulation deployment
 * does not have.
 */

const compileResultSchema = z.object({
  mode: z.enum(['create', 'edit', 'clarify', 'refused']),
  provider: z.literal('deterministic'),
  questions: z.array(z.unknown()).optional(),
}).passthrough();

export type CompileStreamEvent =
  | { type: 'started'; provider: 'deterministic' }
  | { type: 'segment'; text: string }
  | { type: 'result'; result: CompileResult }
  | { type: 'completed' }
  | { type: 'error'; message: string };

const compileStreamEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('started'), provider: z.literal('deterministic') }),
  z.object({ type: z.literal('segment'), text: z.string() }),
  z.object({ type: z.literal('result'), result: compileResultSchema }),
  z.object({ type: z.literal('completed') }),
  z.object({ type: z.literal('error'), message: z.string() }),
]);

export function parseCompileStreamEvent(value: unknown): CompileStreamEvent | null {
  const parsed = compileStreamEventSchema.safeParse(value);
  return parsed.success ? (parsed.data as CompileStreamEvent) : null;
}

/** One run_events row as streamed to the client (mirrors the poll tail). */
export interface RunStreamEventRow {
  seq: number;
  type: string;
  nodeId: string | null;
  detail: Record<string, unknown>;
  at: string;
}

export type RunStreamEvent =
  | { type: 'event'; event: RunStreamEventRow }
  | { type: 'complete'; status: string }
  | { type: 'error'; message: string };

const runStreamEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('event'),
    event: z.object({
      seq: z.number().int().nonnegative(),
      type: z.string().min(1),
      nodeId: z.string().nullable(),
      detail: z.record(z.string(), z.unknown()),
      at: z.iso.datetime(),
    }),
  }),
  z.object({ type: z.literal('complete'), status: z.string().min(1) }),
  z.object({ type: z.literal('error'), message: z.string().min(1) }),
]);

export function parseRunStreamEvent(value: unknown): RunStreamEvent | null {
  const parsed = runStreamEventSchema.safeParse(value);
  return parsed.success ? (parsed.data as RunStreamEvent) : null;
}

/** Encodes one event as an SSE frame: `data: <json>\n\n`. */
export function encodeSseFrame(event: unknown): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

export type SseParseOutcome =
  | { kind: 'value'; value: unknown }
  | { kind: 'malformed'; raw: string };

/**
 * Incremental SSE parser. Feed arbitrary text chunks (fetch stream reads);
 * complete frames yield their JSON values, malformed payloads yield typed
 * `malformed` outcomes instead of throwing. Handles CRLF and LF line
 * endings, `: comment` keep-alives, multi-line `data:` fields (joined with
 * `\n` per the SSE spec), and frames split across chunk boundaries —
 * including a split CRLF separator, which is held until the next chunk.
 */
export function createSseParser(): {
  push: (chunk: string) => SseParseOutcome[];
  flush: () => SseParseOutcome[];
} {
  let buffer = '';
  let dataLines: string[] = [];

  const dispatch = (outcomes: SseParseOutcome[]): void => {
    if (dataLines.length === 0) return; // comment-only frame (keep-alive)
    const raw = dataLines.join('\n');
    dataLines = [];
    try {
      outcomes.push({ kind: 'value', value: JSON.parse(raw) });
    } catch {
      outcomes.push({ kind: 'malformed', raw });
    }
  };

  const consumeLine = (line: string, outcomes: SseParseOutcome[]): void => {
    if (line === '') {
      dispatch(outcomes);
      return;
    }
    if (line.startsWith(':')) return;
    if (line.startsWith('data:')) {
      const value = line.slice('data:'.length);
      dataLines.push(value.startsWith(' ') ? value.slice(1) : value);
    }
    // Other fields (event:, id:, retry:) are ignored by this transport.
  };

  return {
    push(chunk: string): SseParseOutcome[] {
      buffer += chunk;
      const outcomes: SseParseOutcome[] = [];
      let idx = buffer.indexOf('\n');
      while (idx >= 0) {
        // Lines split on \n; a preceding \r is stripped. A chunk that ends
        // mid-CRLF (bare trailing \r, no \n yet) is held implicitly — the
        // \n arrives in a later chunk and completes the line.
        let lineEnd = idx;
        if (buffer[idx - 1] === '\r') lineEnd = idx - 1;
        consumeLine(buffer.slice(0, lineEnd), outcomes);
        buffer = buffer.slice(idx + 1);
        idx = buffer.indexOf('\n');
      }
      return outcomes;
    },
    flush(): SseParseOutcome[] {
      const outcomes: SseParseOutcome[] = [];
      if (buffer !== '') {
        const line = buffer.endsWith('\r') ? buffer.slice(0, -1) : buffer;
        buffer = '';
        consumeLine(line, outcomes);
      }
      dispatch(outcomes);
      return outcomes;
    },
  };
}
