// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { generateRequest, MAX_GENERATE_BODY_BYTES, type GenerateDependencies } from '../../api/generate';
import { readTemplate } from '../helpers/templates';
import recordings from '../fixtures/model-recordings.json';
import { normalizePrompt, type ModelStages } from '../../generate/pipeline';

function recordedModels(prompt: string): ModelStages {
  const rec = (recordings as any)[normalizePrompt(prompt)];
  return {
    intent: async () => ({ raw: rec.intent.raw, tokensIn: 1, tokensOut: 1 }),
    content: async () => ({ slots: rec.content.slots, lists: rec.content.lists, tokensIn: 1, tokensOut: 1 }),
    polish: async () => ({ replacements: rec.polish.replacements, tokensIn: 1, tokensOut: 1 }),
  };
}

const base = (over: Partial<GenerateDependencies> = {}): GenerateDependencies => ({
  ownerId: 'supabase:owner',
  token: 'user-owner',
  models: recordedModels('portfolio for a photographer'),
  templateFor: (id) => (id === 'static.portfolio.v1' ? readTemplate(id).render : null),
  db: {} as never,
  store: undefined,
  embedder: null,
  fetch: vi.fn() as unknown as typeof fetch,
  api: 'https://api.catalystlab.tech',
  ...over,
});

const post = (body: unknown, raw?: string) => new Request('https://api.catalystlab.tech/api/generate', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: raw ?? JSON.stringify(body),
});

describe('POST /api/generate: fails loudly when something is not bound', () => {
  it('answers 503 naming the model binding when no model is configured, and calls nothing', async () => {
    const fetch = vi.fn();
    const response = await generateRequest(post({ prompt: 'portfolio', subdomain: 'ana' }), base({ models: null, fetch: fetch as never }));
    expect(response.status).toBe(503);
    expect(await response.text()).toContain('the generation model binding is not bound');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('answers 503 naming the template registry when no registry is bound', async () => {
    const response = await generateRequest(post({ prompt: 'portfolio', subdomain: 'ana' }), base({ templateFor: null }));
    expect(response.status).toBe(503);
    expect(await response.text()).toContain('the template registry is not bound');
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
    const response = await generateRequest(post({ prompt: 'a single page app with login and a database', subdomain: 'ana' }), base({ models: { intent: vi.fn(), content: vi.fn(), polish: vi.fn() }, fetch: fetch as never }));
    expect(response.status).toBe(422);
    const body = await response.json() as { status: string; stage: string };
    expect(body).toMatchObject({ status: 'refused', stage: 'select' });
    expect(fetch).not.toHaveBeenCalled();
  });
});
