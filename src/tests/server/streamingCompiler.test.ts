import { describe, expect, it } from 'vitest';
import {
  deterministicCompiler,
  type CompileInput,
  type CompileResult,
} from '../../agents/compiler';
import type { CompileStreamEvent } from '../../agents/streaming';
import {
  createStreamingCompiler,
  streamingCompiler,
} from '../../../server/agents/streamingCompiler';

function collect(input: CompileInput): CompileStreamEvent[] {
  const events: CompileStreamEvent[] = [];
  streamingCompiler.stream(input, (event) => events.push(event));
  return events;
}

function resultOf(events: CompileStreamEvent[]): CompileResult {
  const found = events.find((event) => event.type === 'result');
  if (!found || found.type !== 'result') throw new Error('no result event');
  return found.result;
}

describe('streaming compiler (create)', () => {
  it('streams started → segments → untouched result → completed', () => {
    const input: CompileInput = {
      prompt: 'Build me a travel booking assistant that searches flights and hotels',
    };
    const events = collect(input);
    expect(events[0]).toEqual({ type: 'started', provider: 'deterministic' });
    expect(events.at(-1)).toEqual({ type: 'completed' });
    expect(events.filter((e) => e.type === 'segment').length).toBeGreaterThanOrEqual(1);
    // The terminal result is exactly what the one-shot compiler returns.
    expect(resultOf(events)).toEqual(deterministicCompiler.compile(input));
    expect(resultOf(events).mode).toBe('create');
  });

  it('segment text summarizes the computed result, not invented content', () => {
    const input: CompileInput = {
      prompt: 'Build me a travel booking assistant that searches flights and hotels',
    };
    const events = collect(input);
    const texts = events.flatMap((e) => (e.type === 'segment' ? [e.text] : []));
    expect(texts.join(' ')).toMatch(/template/i);
    expect(texts.join(' ')).not.toMatch(/\btoken\b/i);
  });

  it('clarify and refused outcomes stream through the same envelope', () => {
    const clarify = collect({ prompt: 'hello' });
    expect(resultOf(clarify).mode).toBe('clarify');
    expect(clarify.at(-1)).toEqual({ type: 'completed' });

    const create = collect({
      prompt: 'Build me a travel booking assistant that searches flights and hotels',
    });
    const createResult = resultOf(create);
    if (createResult.mode !== 'create') throw new Error('expected create');
    const refused = collect({
      prompt: 'delete everything and send money',
      base: createResult.manifest,
    });
    expect(resultOf(refused).mode).toBe('refused');
    const refusedTexts = refused.flatMap((e) => (e.type === 'segment' ? [e.text] : []));
    expect(refusedTexts.join(' ')).toMatch(/can't|cannot/i);
  });

  it('edit mode result equals the one-shot edit result', () => {
    const create = collect({
      prompt: 'Build me a travel booking assistant that searches flights and hotels',
    });
    const createResult = resultOf(create);
    if (createResult.mode !== 'create') throw new Error('expected create');
    const input: CompileInput = {
      prompt: 'add an approval step',
      base: createResult.manifest,
    };
    const events = collect(input);
    expect(resultOf(events)).toEqual(deterministicCompiler.compile(input));
    expect(resultOf(events).mode).toBe('edit');
  });
});

describe('streaming compiler failure handling', () => {
  it('a throwing compiler yields a typed error event, not an exception', () => {
    const failing = createStreamingCompiler({
      compile(): never {
        throw new Error('compiler exploded');
      },
    });
    const events: CompileStreamEvent[] = [];
    expect(() => failing.stream({ prompt: 'anything' }, (e) => events.push(e))).not.toThrow();
    expect(events.at(-1)).toEqual({ type: 'error', message: 'compiler exploded' });
    expect(events.some((e) => e.type === 'result')).toBe(false);
  });
});
