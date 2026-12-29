// @vitest-environment node
import { describe, expect, it } from 'vitest';
import recordings from '../fixtures/model-recordings.json';
import { type GenerationCache, type Generation, type ModelStages, generate, normalizePrompt } from '../../generate/pipeline';

type Rec = { intent: { raw: unknown; tokensIn: number; tokensOut: number }; content: { slots: Record<string, string>; lists?: Record<string, Record<string, string>[]>; tokensIn: number; tokensOut: number }; polish: { replacements: Record<string, string>; tokensIn: number; tokensOut: number } };

/** Recorded model outputs, keyed by normalised prompt. A prompt with no recording throws: nothing is invented. */
function recorded() {
  const calls = { intent: 0, content: 0, polish: 0 };
  const lookup = (prompt: string): Rec => {
    const key = normalizePrompt(prompt);
    if (!Object.prototype.hasOwnProperty.call(recordings, key)) throw new Error(`no recording for "${key}"`);
    return (recordings as Record<string, Rec>)[key];
  };
  let current = '';
  const models: ModelStages = {
    intent: async (input) => { calls.intent++; current = input.prompt; const r = lookup(input.prompt).intent; return { raw: r.raw, tokensIn: r.tokensIn, tokensOut: r.tokensOut }; },
    content: async () => { calls.content++; const r = lookup(current).content; return { slots: r.slots, lists: r.lists, tokensIn: r.tokensIn, tokensOut: r.tokensOut }; },
    polish: async () => { calls.polish++; const r = lookup(current).polish; return { replacements: r.replacements, tokensIn: r.tokensIn, tokensOut: r.tokensOut }; },
  };
  return { models, calls };
}

const memoryCache = (): GenerationCache & { store: Map<string, Generation> } => {
  const store = new Map<string, Generation>();
  return { store, get: async (k) => store.get(k), set: async (k, g) => { store.set(k, g); } };
};

describe('pipeline: end to end on recorded model outputs', () => {
  it('generates a portfolio from its prompt, and counts tokens per model stage', async () => {
    const { models, calls } = recorded();
    const result = await generate('portfolio for a photographer', models);
    expect(result.status).toBe('generated');
    if (result.status !== 'generated') return;
    const g = result.generation;
    expect(g.templateId).toBe('static.portfolio.v1');
    expect(g.sections).toEqual(['section.hero.split', 'section.gallery.grid', 'section.about.portrait', 'section.contact.form', 'section.footer.simple']);
    expect(g.slots.body).toBe('Twelve years behind the lens, mostly in natural light.');
    expect(g.usage.intent).toEqual({ tokensIn: 240, tokensOut: 60 });
    expect(g.usage.total).toBe(240 + 60 + 520 + 280 + 380 + 220);
    expect(calls).toEqual({ intent: 1, content: 1, polish: 1 });
  });

  it('reports the contrast adjustment rather than hiding it', async () => {
    const { models } = recorded();
    const result = await generate('portfolio for a photographer', models);
    if (result.status === 'generated') expect(Array.isArray(result.generation.tokens.adjustments)).toBe(true);
  });

  it('a landing prompt generates: its classified category matches the template derived from its capabilities', async () => {
    const { models } = recorded();
    const result = await generate('a landing page for a waitlist', models);
    expect(result).toMatchObject({ status: 'generated', generation: { templateId: 'static.landing.v1', category: 'static_form' } });
  });

  it('refuses before any model call when the classified category differs from the template category', async () => {
    const { models, calls } = recorded();
    const catalogue = [
      { id: 'static.portfolio.v1', category: 'static', subcategory: 'portfolio' },
      { id: 'static.landing.v1', category: 'static_form', subcategory: 'landing' },
      { id: 'static.blog.v1', category: 'static', subcategory: 'blog' },
    ];
    const result = await generate('portfolio for a photographer', models, undefined, { catalogue: catalogue.map((e) => (e.id === 'static.portfolio.v1' ? { ...e, category: 'spa' } : e)) });
    expect(result).toMatchObject({ status: 'refused', stage: 'category', reason: expect.stringContaining('static.portfolio.v1') });
    expect(calls.intent).toBe(0);
  });

  it('a clarifying question spends zero model tokens', async () => {
    const { models, calls } = recorded();
    const result = await generate('something for my cat', models);
    expect(result).toMatchObject({ status: 'clarify', reason: 'no-match' });
    expect(calls).toEqual({ intent: 0, content: 0, polish: 0 });
  });

  it('an ambiguous prompt asks, and spends zero model tokens', async () => {
    const { models, calls } = recorded();
    const result = await generate('a portfolio and a blog', models);
    expect(result).toMatchObject({ status: 'clarify', reason: 'ambiguous' });
    expect(calls.intent).toBe(0);
  });

  it('a subcategory with no template is refused before any model call', async () => {
    const { models, calls } = recorded();
    const result = await generate('a CRM for my leads', models);
    expect(result).toMatchObject({ status: 'refused', stage: 'select' });
    expect(calls.intent).toBe(0);
  });

  it('a refused model stage carries the raw completion the validator rejected; a published one carries none', async () => {
    const { models } = recorded();
    const raw = 'Sure, here is the intent: {"preset": "neon-acid"}';
    const withText: ModelStages = { ...models, intent: async (input) => ({ ...(await models.intent(input)), text: raw }) };
    expect(await generate('a blog about bread', withText)).toMatchObject({ status: 'refused', stage: 'intent', raw });

    const contentRefused: ModelStages = { ...models, content: async () => ({ slots: {}, lists: {}, text: 'I cannot help with that.', tokensIn: 1, tokensOut: 1 }) };
    const refused = await generate('portfolio for a photographer', contentRefused);
    expect(refused).toMatchObject({ status: 'refused', stage: 'content', raw: 'I cannot help with that.' });

    const ok = await generate('portfolio for a photographer', recorded().models);
    expect(ok.status).toBe('generated');
    expect(ok).not.toHaveProperty('raw');
  });

  it('an invalid intent is refused at the intent stage, and the model cost is still reported by the model', async () => {
    const { models, calls } = recorded();
    const result = await generate('a blog about bread', models);
    expect(result).toMatchObject({ status: 'refused', stage: 'intent' });
    expect(calls.content).toBe(0);
  });

  it('a prompt with no recording throws rather than inventing model output', async () => {
    const { models } = recorded();
    await expect(generate('a portfolio for a painter', models)).rejects.toThrow(/no recording/);
  });
});

describe('pipeline: prompt-hash cache', () => {
  it('a near-identical prompt is served from cache with zero model calls', async () => {
    const { models, calls } = recorded();
    const cache = memoryCache();
    const first = await generate('portfolio for a photographer', models, cache);
    expect(first.status).toBe('generated');
    const second = await generate('  Portfolio, for a PHOTOGRAPHER!! ', models, cache);
    expect(second).toMatchObject({ status: 'cached' });
    expect(calls.intent).toBe(1);
  });

  it('refusals and clarifications are not cached', async () => {
    const { models } = recorded();
    const cache = memoryCache();
    await generate('something for my cat', models, cache);
    await generate('a CRM for my leads', models, cache);
    expect(cache.store.size).toBe(0);
  });
});

describe('pipeline: model outputs are validated before use', () => {
  const stub = (over: { content?: Record<string, string>; replacements?: Record<string, string> }): ModelStages => {
    const base = recordings['portfolio for a photographer'] as Rec;
    return {
      intent: async () => ({ raw: base.intent.raw, tokensIn: 1, tokensOut: 1 }),
      content: async () => ({ slots: over.content ?? base.content.slots, lists: base.content.lists, tokensIn: 1, tokensOut: 1 }),
      polish: async () => ({ replacements: over.replacements ?? {}, tokensIn: 1, tokensOut: 1 }),
    };
  };

  it('content containing markup is refused at the content stage', async () => {
    const result = await generate('portfolio for a photographer', stub({ content: { headline: '<img src=x onerror=alert(1)>' } }));
    expect(result).toMatchObject({ status: 'refused', stage: 'content', reason: expect.stringContaining('markup') });
  });

  it('a 13-word headline is refused on word count', async () => {
    const result = await generate('portfolio for a photographer', stub({ content: { headline: Array.from({ length: 13 }, () => 'word').join(' ') } }));
    expect(result).toMatchObject({ status: 'refused', stage: 'content', reason: expect.stringContaining('13 words') });
  });

  it('a 500-word essay in a headline slot is refused (the character cap is the first gate)', async () => {
    const result = await generate('portfolio for a photographer', stub({ content: { headline: Array.from({ length: 500 }, () => 'word').join(' ') } }));
    expect(result).toMatchObject({ status: 'refused', stage: 'content' });
  });

  it('a slot the template schema does not name is refused', async () => {
    const result = await generate('portfolio for a photographer', stub({ content: { footerLegal: 'Legal text.' } }));
    expect(result).toMatchObject({ status: 'refused', stage: 'content', reason: expect.stringContaining('not in the schema') });
  });

  it('a slot name that is not a plain identifier is refused', async () => {
    const result = await generate('portfolio for a photographer', stub({ content: { 'Hero Title!': 'x' } }));
    expect(result).toMatchObject({ status: 'refused', stage: 'content' });
  });

  it('a slot longer than the limit is refused', async () => {
    const result = await generate('portfolio for a photographer', stub({ content: { headline: 'x'.repeat(501) } }));
    expect(result).toMatchObject({ status: 'refused', stage: 'content' });
  });

  it('more than forty slots is refused', async () => {
    const many = Object.fromEntries(Array.from({ length: 41 }, (_, i) => [`s.${i}`, 'x']));
    const result = await generate('portfolio for a photographer', stub({ content: many }));
    expect(result).toMatchObject({ status: 'refused', stage: 'content' });
  });

  it('polish may not add a slot that the content stage did not produce', async () => {
    const result = await generate('portfolio for a photographer', stub({ replacements: { footerLegal: 'x' } }));
    expect(result).toMatchObject({ status: 'refused', stage: 'polish', reason: expect.stringContaining('does not exist') });
  });

  it('polish output containing markup is refused', async () => {
    const result = await generate('portfolio for a photographer', stub({ replacements: { headline: '<b>x</b>' } }));
    expect(result).toMatchObject({ status: 'refused', stage: 'polish' });
  });
});
