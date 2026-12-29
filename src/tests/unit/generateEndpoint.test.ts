// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { generateRequest, MAX_GENERATE_BODY_BYTES, type GenerateDependencies } from '../../api/generate';
import { productionRegistry, registryFrom } from '../../templates/registry';
import { TEMPLATE_SOURCES } from '../../templates/registry';
import recordings from '../fixtures/model-recordings.json';
import { normalizePrompt, type ModelStages } from '../../generate/pipeline';
import { REFUSAL_REASONS, reasonForClarify, reasonForStage, type RefusalReason } from '../../api/refusals';

function recordedModels(prompt: string): ModelStages {
  const rec = (recordings as any)[normalizePrompt(prompt)];
  return {
    intent: async () => ({ raw: rec.intent.raw, tokensIn: 1, tokensOut: 1 }),
    content: async () => ({ slots: rec.content.slots, lists: rec.content.lists, tokensIn: 1, tokensOut: 1 }),
    polish: async () => ({ replacements: rec.polish.replacements, tokensIn: 1, tokensOut: 1 }),
  };
}

/** A D1 stand-in that records every statement and its bound values. */
function recordingDb() {
  const writes: { sql: string; values: unknown[] }[] = [];
  const db = {
    prepare(sql: string) {
      const statement = { values: [] as unknown[], bind(...values: unknown[]) { statement.values = values; return statement; }, async run() { writes.push({ sql, values: statement.values }); return {}; } };
      return statement;
    },
  };
  return { db: db as never, writes };
}

const base = (over: Partial<GenerateDependencies> = {}): GenerateDependencies => ({
  ownerId: 'supabase:owner',
  token: 'user-owner',
  models: recordedModels('portfolio for a photographer'),
  registry: productionRegistry,
  db: recordingDb().db,
  store: undefined,
  embedder: null,
  fetch: vi.fn() as unknown as typeof fetch,
  api: 'https://api.catalystlab.tech',
  ...over,
});

const post = (body: unknown, raw?: string) => new Request('https://api.catalystlab.tech/api/generate', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: raw ?? JSON.stringify(body),
});

describe('POST /api/generate: a validation refusal logs the raw model output under the generationId that keys the D1 row', () => {
  it('logs the completion as one JSON line, truncates long output, and keeps it out of the response', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { db, writes } = recordingDb();
    const reply = `Sorry\nthis is prose, not JSON ${'x'.repeat(5000)}`;
    const models: ModelStages = { ...recordedModels('portfolio for a photographer'), intent: async () => ({ raw: undefined, text: reply, tokensIn: 1, tokensOut: 1 }) };
    const response = await generateRequest(post({ prompt: 'portfolio for a photographer', subdomain: 'ana' }), base({ models, db }));
    expect(response.status).toBe(422);
    const body = await response.json() as { status: string; stage: string; generationId: string };
    expect(body).toMatchObject({ status: 'refused', stage: 'intent', generationId: expect.any(String) });
    expect(JSON.stringify(body)).not.toContain('this is prose');

    expect(warn).toHaveBeenCalledTimes(1);
    const line = String(warn.mock.calls[0][0]);
    expect(line).not.toContain('\n'); // a model newline cannot start a second log line
    const logged = JSON.parse(line);
    expect(logged).toMatchObject({ event: 'generate.refused', generationId: body.generationId, stage: 'intent' });
    expect(logged.raw.startsWith('Sorry\nthis is prose')).toBe(true);
    expect(logged.raw).toContain('...[truncated');
    expect(logged.raw.length).toBeLessThan(reply.length);
    // The same generationId is the D1 refusal row's id, so the log joins to the row.
    expect(writes.some((w) => w.values.includes(body.generationId))).toBe(true);
    warn.mockRestore();
  });

  it('a refusal with no model output (select stage) logs nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const response = await generateRequest(post({ prompt: 'a blog about bread', subdomain: 'ana' }), base());
    expect(response.status).toBe(422);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('POST /api/generate: fails loudly when something is not bound', () => {
  it('answers 503 naming the model binding when no model is configured, and calls nothing', async () => {
    const fetch = vi.fn();
    const response = await generateRequest(post({ prompt: 'portfolio', subdomain: 'ana' }), base({ models: null, fetch: fetch as never }));
    expect(response.status).toBe(503);
    expect(await response.text()).toContain('the generation model binding (AI) is not bound');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('answers 503 naming the template registry when no registry is bound', async () => {
    const response = await generateRequest(post({ prompt: 'portfolio', subdomain: 'ana' }), base({ registry: null }));
    expect(response.status).toBe(503);
    expect(await response.text()).toContain('the template registry is not bound');
  });

  it('answers 503 saying the registry is empty, not a confusing refusal, when no templates are bundled', async () => {
    const response = await generateRequest(post({ prompt: 'portfolio', subdomain: 'ana' }), base({ registry: registryFrom([]) }));
    expect(response.status).toBe(503);
    expect(await response.text()).toContain('the template registry is empty');
  });

  it('answers 503 naming the template when the generated template is not in the registry', async () => {
    const landingOnly = registryFrom(TEMPLATE_SOURCES.filter((source) => source.id === 'static.landing.v1'));
    const response = await generateRequest(post({ prompt: 'portfolio for a photographer', subdomain: 'ana' }), base({ registry: landingOnly }));
    expect(response.status).toBe(503);
    expect(await response.text()).toContain('the template static.portfolio.v1 is not bundled');
  });

  it('answers 503 naming DB when there is no database', async () => {
    const response = await generateRequest(post({ prompt: 'portfolio', subdomain: 'ana' }), base({ db: undefined }));
    expect(response.status).toBe(503);
    expect(await response.text()).toContain('DB is not bound');
  });
});

describe('POST /api/generate: request handling', () => {
  it('answers 405 to anything but POST', async () => {
    const response = await generateRequest(new Request('https://api.catalystlab.tech/api/generate'), base());
    expect(response.status).toBe(405);
    expect(response.headers.get('Allow')).toBe('POST');
  });

  it('answers 400 for malformed JSON, a missing prompt, a missing subdomain and a bad asset shape', async () => {
    const cases: [string, unknown][] = [
      ['must be valid JSON', undefined],
      ['prompt must be', { subdomain: 'ana' }],
      ['subdomain is required', { prompt: 'portfolio' }],
      ['assets.urls must map', { prompt: 'portfolio', subdomain: 'ana', assets: { urls: { image: 42 } } }],
      ['assets.listUrls must map', { prompt: 'portfolio', subdomain: 'ana', assets: { urls: {}, listUrls: { projects: ['x'] } } }],
    ];
    for (const [message, body] of cases) {
      const response = await generateRequest(body === undefined ? post(null, '{not json') : post(body), base());
      expect(response.status).toBe(400);
      expect(await response.text()).toContain(message);
    }
  });

  it('answers 413 for a body over the limit, before parsing it', async () => {
    const huge = JSON.stringify({ prompt: 'x'.repeat(MAX_GENERATE_BODY_BYTES), subdomain: 'ana' });
    const response = await generateRequest(post(null, huge), base());
    expect(response.status).toBe(413);
  });

  it('answers 422 with the refusing stage for a prompt no template can serve, and publishes nothing', async () => {
    const fetch = vi.fn();
    const { db, writes } = recordingDb();
    const response = await generateRequest(post({ prompt: 'a single page app with login and a database', subdomain: 'ana' }), base({ db, models: { intent: vi.fn(), content: vi.fn(), polish: vi.fn() }, fetch: fetch as never }));
    expect(response.status).toBe(422);
    const body = await response.json() as { status: string; stage: string };
    expect(body).toMatchObject({ status: 'refused', stage: 'select' });
    expect(fetch).not.toHaveBeenCalled();
    // The refusal is a demand signal, so it is recorded: the stage and a hash of the prompt, never the prompt itself.
    expect(writes).toHaveLength(1);
    expect(writes[0].sql).toContain('refusal_stage');
    expect(writes[0].values).toContain('refused');
    expect(writes[0].values).toContain('select');
    expect(writes[0].values.some((value) => typeof value === 'string' && value.includes('single page app'))).toBe(false);
  });
});

describe('clarification and refusal reasons: a closed set, recorded with the stage', () => {
  it('a request that is ambiguous between two templates is asked about, and recorded as ambiguous', async () => {
    const { db, writes } = recordingDb();
    const models = { intent: vi.fn(), content: vi.fn(), polish: vi.fn() } as unknown as ModelStages;
    const response = await generateRequest(post({ prompt: 'a portfolio and a blog', subdomain: 'ana' }), base({ db, models }));
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ status: 'clarify', candidates: ['static_form/portfolio', 'static/blog'] });
    expect(models.intent).not.toHaveBeenCalled();
    expect(writes).toHaveLength(1);
    expect(writes[0].values).toEqual(expect.arrayContaining(['clarify', 'classify', 'ambiguous']));
  });

  it('a request no template matches is asked about, and recorded as no-template, not as ambiguous', async () => {
    const { db, writes } = recordingDb();
    const models = { intent: vi.fn(), content: vi.fn(), polish: vi.fn() } as unknown as ModelStages;
    const response = await generateRequest(post({ prompt: 'something for my cat', subdomain: 'ana' }), base({ db, models }));
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ status: 'clarify' });
    expect(writes[0].values).toEqual(expect.arrayContaining(['clarify', 'no-template']));
    expect(writes[0].values).not.toContain('ambiguous');
  });

  it('every value the database can receive is in the closed set, and no prompt text is', async () => {
    const { db, writes } = recordingDb();
    await generateRequest(post({ prompt: 'a single page app with login and a database', subdomain: 'ana' }), base({ db, models: { intent: vi.fn(), content: vi.fn(), polish: vi.fn() } as unknown as ModelStages }));
    await generateRequest(post({ prompt: 'something for my cat', subdomain: 'ana' }), base({ db, models: { intent: vi.fn(), content: vi.fn(), polish: vi.fn() } as unknown as ModelStages }));
    const reasons = writes.map((write) => write.values[5]);
    for (const reason of reasons) expect(REFUSAL_REASONS).toContain(reason);
    for (const write of writes) for (const value of write.values) expect(String(value)).not.toMatch(/cat|single page|login|database/);
  });

  it('maps every pipeline refusal stage to a reason in the closed set, and both clarify reasons', () => {
    for (const stage of ['select', 'category', 'intent', 'compose', 'capabilities', 'content', 'polish', 'unknown-future-stage']) {
      expect(REFUSAL_REASONS).toContain(reasonForStage(stage));
    }
    expect(reasonForStage('select')).toBe('no-template');
    expect(reasonForStage('content')).toBe('invalid-intent');
    expect(reasonForClarify('no-match')).toBe('no-template');
    expect(reasonForClarify('ambiguous')).toBe('ambiguous');
  });
});

// Compile-time guard: free text cannot be a refusal reason. If the type is ever widened, this directive is unused and
// the typecheck (tsc, run by npm run ci) fails.
// @ts-expect-error a prompt is not a refusal reason
export const notAReason: RefusalReason = 'my prompt was: a bakery';

describe('a model that does not answer', () => {
  it('answers 503 with Retry-After, names the model, and writes no generations row', async () => {
    const { db, writes } = recordingDb();
    const { ModelUnavailable } = await import('../../generate/workersAi');
    const models = { intent: vi.fn(async () => { throw new ModelUnavailable('daily allocation used'); }), content: vi.fn(), polish: vi.fn() } as unknown as ModelStages;
    const response = await generateRequest(post({ prompt: 'portfolio for a photographer', subdomain: 'ana' }), base({ db, models }));
    expect(response.status).toBe(503);
    expect(response.headers.get('Retry-After')).toBe('300');
    expect(await response.text()).toContain('the generation model did not answer');
    expect(writes).toHaveLength(0);
  });
});

describe('only an unavailable model is a 503; any other failure is a real error', () => {
  it('a generic exception from a model stage is not turned into a 503', async () => {
    const { db, writes } = recordingDb();
    const models = { intent: vi.fn(async () => { throw new TypeError('bug'); }), content: vi.fn(), polish: vi.fn() } as unknown as ModelStages;
    await expect(generateRequest(post({ prompt: 'portfolio for a photographer', subdomain: 'ana' }), base({ db, models }))).rejects.toThrow('bug');
    expect(writes).toHaveLength(0);
  });
});
