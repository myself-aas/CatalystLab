import { describe, expect, it } from 'vitest';
import {
  createSseParser, encodeSseFrame, parseCompileStreamEvent, parseRunStreamEvent,
  type CompileStreamEvent,
} from '../../agents/streaming';

const RESULT_EVENT: CompileStreamEvent = {
  type: 'result',
  result: { mode: 'clarify', provider: 'deterministic', questions: [] },
};

describe('SSE frame parser', () => {
  it('round-trips encoded frames', () => {
    const parser = createSseParser();
    const outcomes = parser.push(encodeSseFrame({ type: 'started', provider: 'deterministic' }) + encodeSseFrame(RESULT_EVENT));
    expect(outcomes).toHaveLength(2);
    expect(outcomes[0]).toEqual({ kind: 'value', value: { type: 'started', provider: 'deterministic' } });
    expect(outcomes[1]).toEqual({ kind: 'value', value: RESULT_EVENT });
  });

  it('buffers partial frames across chunk boundaries, including split CRLF', () => {
    const parser = createSseParser();
    const frame = encodeSseFrame({ type: 'segment', text: 'hello stream' }).replace(/\n\n$/, '\r\n\r\n');
    const cut = frame.indexOf('\r') + 1; // split between \r and \n of the separator
    expect(parser.push(frame.slice(0, cut))).toEqual([]);
    const outcomes = parser.push(frame.slice(cut));
    expect(outcomes).toEqual([{ kind: 'value', value: { type: 'segment', text: 'hello stream' } }]);
  });

  it('handles chunk splits inside JSON payloads', () => {
    const parser = createSseParser();
    const frame = encodeSseFrame(RESULT_EVENT);
    const outcomes = [
      ...parser.push(frame.slice(0, 10)),
      ...parser.push(frame.slice(10, 25)),
      ...parser.push(frame.slice(25)),
    ];
    expect(outcomes).toEqual([{ kind: 'value', value: RESULT_EVENT }]);
  });

  it('ignores comment keep-alives and joins multi-line data', () => {
    const parser = createSseParser();
    const outcomes = parser.push(': ping\r\n\r\ndata: {"type":"segment",\ndata: "text":"joined"}\n\n');
    expect(outcomes).toEqual([{ kind: 'value', value: { type: 'segment', text: 'joined' } }]);
  });

  it('malformed JSON yields a typed malformed outcome instead of throwing', () => {
    const parser = createSseParser();
    const outcomes = parser.push('data: {not json}\n\n');
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0]).toMatchObject({ kind: 'malformed' });
  });

  it('flush() releases a trailing unterminated frame at stream end', () => {
    const parser = createSseParser();
    expect(parser.push('data: {"type":"completed"}')).toEqual([]);
    expect(parser.flush()).toEqual([{ kind: 'value', value: { type: 'completed' } }]);
    expect(parser.flush()).toEqual([]);
  });
});

describe('compile stream event validation', () => {
  it('accepts the five event shapes', () => {
    expect(parseCompileStreamEvent({ type: 'started', provider: 'deterministic' })).toEqual({ type: 'started', provider: 'deterministic' });
    expect(parseCompileStreamEvent({ type: 'segment', text: 'hi' })).toEqual({ type: 'segment', text: 'hi' });
    expect(parseCompileStreamEvent(RESULT_EVENT)).toEqual(RESULT_EVENT);
    expect(parseCompileStreamEvent({ type: 'completed' })).toEqual({ type: 'completed' });
    expect(parseCompileStreamEvent({ type: 'error', message: 'boom' })).toEqual({ type: 'error', message: 'boom' });
  });

  it('rejects unknown types, wrong providers, and misshapen payloads', () => {
    expect(parseCompileStreamEvent({ type: 'token', text: 'x' })).toBeNull();
    expect(parseCompileStreamEvent({ type: 'started', provider: 'openai' })).toBeNull();
    expect(parseCompileStreamEvent({ type: 'segment', text: 42 })).toBeNull();
    expect(parseCompileStreamEvent({ type: 'result', result: { mode: 'explode', provider: 'deterministic' } })).toBeNull();
    expect(parseCompileStreamEvent({ type: 'result', result: { mode: 'clarify', provider: 'other' } })).toBeNull();
    expect(parseCompileStreamEvent(null)).toBeNull();
    expect(parseCompileStreamEvent('started')).toBeNull();
  });
});

describe('run stream event validation', () => {
  it('accepts event/complete/error frames', () => {
    const frame = {
      type: 'event',
      event: { seq: 3, type: 'step_started', nodeId: 'n1', detail: { a: 1 }, at: '2026-12-31T00:00:00.000Z' },
    };
    expect(parseRunStreamEvent(frame)).toEqual(frame);
    expect(parseRunStreamEvent({ type: 'complete', status: 'succeeded' })).toEqual({ type: 'complete', status: 'succeeded' });
    expect(parseRunStreamEvent({ type: 'error', message: 'x' })).toEqual({ type: 'error', message: 'x' });
  });

  it('rejects bad seq, bad timestamps, and unknown types', () => {
    expect(parseRunStreamEvent({ type: 'event', event: { seq: -1, type: 'x', nodeId: null, detail: {}, at: 'now' } })).toBeNull();
    expect(parseRunStreamEvent({ type: 'event', event: { seq: 1.5, type: 'x', nodeId: null, detail: {}, at: '2026-12-31T00:00:00.000Z' } })).toBeNull();
    expect(parseRunStreamEvent({ type: 'complete', status: 200 })).toBeNull();
    expect(parseRunStreamEvent({ type: 'mystery' })).toBeNull();
  });
});
