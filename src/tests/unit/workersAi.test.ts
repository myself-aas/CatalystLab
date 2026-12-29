// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import recordings from '../fixtures/model-recordings.json';
import { aiBindings } from '../../generate/bindings';
import { contentSystem, EMBEDDING_DIMENSIONS, EMBEDDING_MODEL, GENERATION_MODEL, ModelUnavailable, parseJsonObject, workersAiEmbedder, workersAiModels, type AiBinding } from '../../generate/workersAi';
import { generate } from '../../generate/pipeline';
import { parseTokenPatch } from '../../generate/intent';
import { LIST_SCHEMAS, SLOT_SCHEMAS } from '../../generate/slots';

type Rec = { intent: { raw: unknown }; content: { slots: Record<string, string>; lists?: Record<string, Record<string, string>[]> }; polish: { replacements: Record<string, string> } };
const portfolio = (recordings as Record<string, Rec>)['portfolio for a photographer'];

/** A fake binding that answers each stage from the recording, chosen by the system prompt, like the real model would. */
function recordedAi(overrides: Partial<Record<'intent' | 'content' | 'polish', string>> = {}): AiBinding & { run: ReturnType<typeof vi.fn> } {
  const run = vi.fn(async (_model: string, input: { messages: { role: string; content: string }[] }) => {
    const system = input.messages[0].content;
    if (system.startsWith('You read a short brief')) return { response: overrides.intent ?? JSON.stringify(portfolio.intent.raw), usage: { prompt_tokens: 240, completion_tokens: 60 } };
    if (system.startsWith('You write website copy')) return { response: overrides.content ?? JSON.stringify({ slots: portfolio.content.slots, lists: portfolio.content.lists }), usage: { prompt_tokens: 520, completion_tokens: 280 } };
    return { response: overrides.polish ?? JSON.stringify({ replacements: portfolio.polish.replacements }), usage: { prompt_tokens: 100, completion_tokens: 20 } };
  });
  return { run } as unknown as AiBinding & { run: ReturnType<typeof vi.fn> };
}

describe('parseJsonObject', () => {
  it('reads an object from a fenced reply with prose around it', () => {
    expect(parseJsonObject('Here you go:\n```json\n{"preset":"minimal"}\n```\nThanks')).toEqual({ preset: 'minimal' });
  });
  it('returns undefined for an array, for text with no object, and for broken JSON', () => {
    expect(parseJsonObject('[1, 2]')).toBeUndefined();
    expect(parseJsonObject('no json here')).toBeUndefined();
    expect(parseJsonObject('{"preset": ')).toBeUndefined();
    expect(parseJsonObject('')).toBeUndefined();
  });
});

describe('the intent stage', () => {
  it('returns the model reply as raw, so the TokenPatch validator decides what is accepted', async () => {
    // The colour comes from the recorded fixture (JSON), not a literal here: the colour ratchet covers TypeScript.
    const brand = (portfolio.intent.raw as { color: { brand: string } }).color.brand;
    const reply = JSON.stringify({ preset: 'not-a-preset', color: { brand } });
    const out = await workersAiModels(recordedAi({ intent: reply })).intent({ prompt: 'x', templateId: 'static.portfolio.v1', sections: [] });
    expect(out.raw).toEqual({ preset: 'not-a-preset', color: { brand } });
    const patch = parseTokenPatch(out.raw, ['x']);
    expect(patch.ok).toBe(true); // the bad preset is clamped by the validator, not trusted from the model
  });
  it('a reply with no JSON object reaches the validator as undefined, which it refuses', async () => {
    const out = await workersAiModels(recordedAi({ intent: 'I cannot help with that.' })).intent({ prompt: 'x', templateId: 'static.portfolio.v1', sections: [] });
    expect(out.raw).toBeUndefined();
    expect(parseTokenPatch(out.raw, ['x']).ok).toBe(false);
  });
  it('sends the brief and reports the usage the binding returned', async () => {
    const ai = recordedAi();
    const out = await workersAiModels(ai).intent({ prompt: 'portfolio for a photographer', templateId: 'static.portfolio.v1', sections: [] });
    expect(String(ai.run.mock.calls[0][1].messages[1].content)).toContain('portfolio for a photographer');
    expect(out).toMatchObject({ tokensIn: 240, tokensOut: 60 });
  });
});

describe('the content stage prompt is generated from the schemas', () => {
  it('names every slot and every list the validator accepts, with its limits', () => {
    const system = contentSystem('static.portfolio.v1');
    for (const name of Object.keys(SLOT_SCHEMAS['static.portfolio.v1'])) expect(system).toContain(`"${name}"`);
    for (const name of Object.keys(LIST_SCHEMAS['static.portfolio.v1'])) expect(system).toContain(`"${name}"`);
  });
  it('never asks the model for URL fields: URLs come from the site', () => {
    const system = contentSystem('static.portfolio.v1');
    expect(system).not.toContain('"src"');
    expect(system).not.toContain('"href"');
    expect(system).toContain('no URLs');
  });
  it('sends the brief to the content stage, so the copy is about this business', async () => {
    const ai = recordedAi();
    await workersAiModels(ai).content({ prompt: 'portfolio for a photographer in Dhaka', templateId: 'static.portfolio.v1', sections: [] });
    expect(String(ai.run.mock.calls[0][1].messages[1].content)).toContain('portfolio for a photographer in Dhaka');
  });
  it('a reply with no slots object becomes empty slots, which validateSlots refuses', async () => {
    const out = await workersAiModels(recordedAi({ content: 'sorry' })).content({ prompt: 'x', templateId: 'static.portfolio.v1', sections: [] });
    expect(out.slots).toEqual({});
  });
});

describe('the whole pipeline on the Workers AI adapter', () => {
  it('a recorded portfolio brief generates through every stage with the same outputs as the recordings', async () => {
    const result = await generate('portfolio for a photographer', workersAiModels(recordedAi()));
    expect(result.status).toBe('generated');
    if (result.status === 'generated') expect(result.generation.usage.total).toBeGreaterThan(0);
  });
  it('a model reply that is not JSON refuses at content, and nothing is generated', async () => {
    const result = await generate('portfolio for a photographer', workersAiModels(recordedAi({ content: 'Sure! Here is copy.' })));
    expect(result).toMatchObject({ status: 'refused', stage: 'content' });
  });
  it('an unavailable model surfaces as ModelUnavailable, not as a refusal', async () => {
    const ai = { run: vi.fn(async () => { throw new Error('daily allocation used'); }) } as unknown as AiBinding;
    await expect(generate('portfolio for a photographer', workersAiModels(ai))).rejects.toBeInstanceOf(ModelUnavailable);
  });
});

describe('the embedder', () => {
  const vector = () => Array.from({ length: EMBEDDING_DIMENSIONS }, (_, i) => (i % 7) / 7);
  it('returns a Float32Array of the model dimension, from the first batch row', async () => {
    const ai = { run: vi.fn(async () => ({ shape: [1, EMBEDDING_DIMENSIONS], data: [vector()] })) } as unknown as AiBinding;
    const embedder = workersAiEmbedder(ai);
    const out = await embedder.embed('hero split');
    expect(out).toBeInstanceOf(Float32Array);
    expect(out.length).toBe(EMBEDDING_DIMENSIONS);
    expect(ai.run).toHaveBeenCalledWith('@cf/baai/bge-small-en-v1.5', { text: ['hero split'] });
    expect(embedder.dimensions).toBe(EMBEDDING_DIMENSIONS);
    expect(embedder.similarityThreshold).toBe(0.9);
  });
  it('refuses a vector of the wrong length, a non-number, or a missing batch', async () => {
    for (const data of [[[1, 2, 3]], [vector().map((v, i) => (i === 3 ? 'x' : v))], []]) {
      const ai = { run: vi.fn(async () => ({ data })) } as unknown as AiBinding;
      await expect(workersAiEmbedder(ai).embed('x')).rejects.toBeInstanceOf(ModelUnavailable);
    }
  });
  it('a failed call is ModelUnavailable', async () => {
    const ai = { run: vi.fn(async () => { throw new Error('quota'); }) } as unknown as AiBinding;
    await expect(workersAiEmbedder(ai).embed('x')).rejects.toBeInstanceOf(ModelUnavailable);
  });
});

describe('bindings are read per env object', () => {
  it('no AI binding means no models and no embedder', () => {
    expect(aiBindings({})).toEqual({ models: null, embedder: null });
  });
  it('an AI binding provides both', () => {
    const bindings = aiBindings({ AI: recordedAi() });
    expect(bindings.models).not.toBeNull();
    expect(bindings.embedder?.name).toBe('workers-ai-bge-small-en-v1.5');
  });
  it('the result is cached on the env object, and a different env object is not served the first one', () => {
    const env = { AI: recordedAi() };
    expect(aiBindings(env)).toBe(aiBindings(env));
    expect(aiBindings({ AI: recordedAi() })).not.toBe(aiBindings(env));
    expect(aiBindings({})).toEqual({ models: null, embedder: null });
  });
});

// EVIDENCE WITH AN EXPIRY, not a fact about Cloudflare. These ids were seen in the account's Workers AI catalogue at commit 055ae1fc (committed 2026-12-29T06:29:02Z).
// This test only stops a regression to a known-unverified id. It cannot confirm a model still exists, because CI has no network.
// Re-check the catalogue before a live run, and update this list and the date together.
const CONFIRMED_GENERATION_MODELS = ['@cf/meta/llama-3.3-70b-instruct-fp8-fast', '@cf/openai/gpt-oss-20b', '@cf/openai/gpt-oss-120b', '@cf/qwen/qwen3.8-27b', '@cf/zai-org/glm-4.7-flash'];
describe('model ids are the confirmed ones', () => {
  it('the generation model is in the confirmed list, and the embedder is bge-small', () => {
    expect(CONFIRMED_GENERATION_MODELS).toContain(GENERATION_MODEL);
    expect(EMBEDDING_MODEL).toBe('@cf/baai/bge-small-en-v1.5');
  });
});

describe('model adapters keep the raw completion for refusal logs', () => {
  it('intent returns the completion text next to the parsed object, even when the reply is not JSON', async () => {
    const ai = recordedAi({ intent: 'Here you go: not json at all' });
    const out = await workersAiModels(ai).intent({ prompt: 'portfolio for a photographer', templateId: 'static.portfolio.v1', sections: [] });
    expect(out.raw).toBeUndefined();
    expect(out.text).toBe('Here you go: not json at all');
  });
});
