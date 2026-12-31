// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { streamCompile, streamRunEvents } from '../../pages/studio/streamClient';
import { encodeSseFrame, type CompileStreamEvent, type RunStreamEvent } from '../../agents/streaming';
import { WorkspaceApiError } from '../../pages/workspaceApi';

const encoder = new TextEncoder();

/** A fetch stub serving the given chunks (strings are encoded; bytes pass through). */
function sseFetch(chunks: (string | Uint8Array)[], init?: { status?: number }) {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(typeof chunk === 'string' ? encoder.encode(chunk) : chunk);
      }
      controller.close();
    },
  });
  const response = new Response(stream, {
    status: init?.status ?? 200,
    headers: { 'Content-Type': init?.status === 200 ? 'text/event-stream' : 'application/json' },
  });
  return vi.fn(async () => response);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('streamCompile', () => {
  it('POSTs to /compile/stream and delivers validated events in order', async () => {
    const resultEvent: CompileStreamEvent = {
      type: 'result',
      result: { mode: 'clarify', provider: 'deterministic', questions: [] },
    };
    const frames = [
      encodeSseFrame({ type: 'started', provider: 'deterministic' }),
      encodeSseFrame({ type: 'segment', text: 'Reading your request…' }),
      encodeSseFrame(resultEvent),
      encodeSseFrame({ type: 'completed' }),
    ];
    const fetchMock = sseFetch(frames);
    vi.stubGlobal('fetch', fetchMock);

    const seen: CompileStreamEvent[] = [];
    await streamCompile({ prompt: 'hello' }, { onEvent: (e) => seen.push(e) });

    expect(seen).toEqual([
      { type: 'started', provider: 'deterministic' },
      { type: 'segment', text: 'Reading your request…' },
      resultEvent,
      { type: 'completed' },
    ]);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/agents/compile/stream');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('same-origin');
    expect(JSON.parse(init.body as string)).toEqual({ prompt: 'hello' });
  });

  it('reassembles frames split across network chunks', async () => {
    const frame = encodeSseFrame({ type: 'segment', text: 'split me across chunks please' });
    const mid = Math.floor(frame.length / 2);
    vi.stubGlobal('fetch', sseFetch([frame.slice(0, mid), frame.slice(mid)]));

    const seen: CompileStreamEvent[] = [];
    await streamCompile({ prompt: 'x' }, { onEvent: (e) => seen.push(e) });
    expect(seen).toEqual([{ type: 'segment', text: 'split me across chunks please' }]);
  });

  it('an error event is delivered, then the promise rejects with its message', async () => {
    vi.stubGlobal('fetch', sseFetch([encodeSseFrame({ type: 'error', message: 'compiler exploded' })]));
    const seen: CompileStreamEvent[] = [];
    await expect(
      streamCompile({ prompt: 'x' }, { onEvent: (e) => seen.push(e) }),
    ).rejects.toThrow('compiler exploded');
    expect(seen).toEqual([{ type: 'error', message: 'compiler exploded' }]);
  });

  it('pre-stream HTTP errors reject as WorkspaceApiError with the server message', async () => {
    const response = new Response(JSON.stringify({ ok: false, error: 'Compile request details are invalid.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
    vi.stubGlobal('fetch', vi.fn(async () => response));
    await expect(streamCompile({ prompt: 'x' }, { onEvent: () => {} })).rejects.toMatchObject({
      name: 'WorkspaceApiError',
      status: 400,
      message: 'Compile request details are invalid.',
    });
  });

  it('malformed frames reject instead of being silently dropped', async () => {
    vi.stubGlobal('fetch', sseFetch(['data: {broken}\n\n']));
    await expect(streamCompile({ prompt: 'x' }, { onEvent: () => {} })).rejects.toThrow(/malformed/i);
  });

  it('forwards the abort signal so callers can cancel mid-stream', async () => {
    const controller = new AbortController();
    let streamController: ReadableStreamDefaultController<Uint8Array> | undefined;
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        streamController = c;
        c.enqueue(encoder.encode(encodeSseFrame({ type: 'started', provider: 'deterministic' })));
      },
    });
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const fail = () => streamController?.error(new DOMException('Aborted', 'AbortError'));
      if (init?.signal?.aborted) fail();
      else init?.signal?.addEventListener('abort', fail);
      return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    });
    vi.stubGlobal('fetch', fetchMock);

    const seen: CompileStreamEvent[] = [];
    const pending = streamCompile({ prompt: 'x' }, { onEvent: (e) => seen.push(e) }, controller.signal);
    const assertion = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => {
      expect(seen).toHaveLength(1);
    });
    controller.abort();
    await assertion;
    expect(seen).toEqual([{ type: 'started', provider: 'deterministic' }]);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.signal).toBe(controller.signal);
  });
});

describe('streamRunEvents', () => {
  const eventFrame = (seq: number): string => encodeSseFrame({
    type: 'event',
    event: { seq, type: 'step_started', nodeId: 'n1', detail: {}, at: '2026-12-31T00:00:00.000Z' },
  });

  it('delivers events then resolves with the terminal status on complete', async () => {
    const fetchMock = sseFetch([
      eventFrame(1),
      eventFrame(2),
      encodeSseFrame({ type: 'complete', status: 'succeeded' }),
    ]);
    vi.stubGlobal('fetch', fetchMock);

    const seen: RunStreamEvent[] = [];
    const status = await streamRunEvents('agent-1', 'run-1', { onEvent: (e) => seen.push(e) });
    expect(status).toBe('succeeded');
    expect(seen.map((e) => e.type)).toEqual(['event', 'event', 'complete']);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/agents/agent-1/runs/run-1/events/stream');
    expect(init.method).toBeUndefined();
    expect(init.credentials).toBe('same-origin');
  });

  it('resolves null when the stream ends without a complete event', async () => {
    vi.stubGlobal('fetch', sseFetch([eventFrame(1)]));
    await expect(streamRunEvents('a', 'r', { onEvent: () => {} })).resolves.toBeNull();
  });

  it('pre-stream 404 rejects as WorkspaceApiError', async () => {
    const response = new Response(JSON.stringify({ ok: false, error: 'Run not found.' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
    vi.stubGlobal('fetch', vi.fn(async () => response));
    await expect(streamRunEvents('a', 'r', { onEvent: () => {} })).rejects.toBeInstanceOf(WorkspaceApiError);
  });
});
