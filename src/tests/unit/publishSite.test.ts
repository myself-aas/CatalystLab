// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import recordings from '../fixtures/model-recordings.json';
import { type D1Database, type D1Statement } from '../../api/apps';
import { normalizePrompt, generate, type Generation, type ModelStages } from '../../generate/pipeline';
import { buildRenderInput, publishGeneration, type SiteAssets } from '../../publish/site';
import { sectionsFromHtml } from '../../publish/sections';
import { render } from '../../render/render';
import { hashingEmbedder } from '../../library/embed';
import { ingest, memoryIngestStore } from '../../library/ingest';
import { readTemplate } from '../helpers/templates';

const SITE_ASSETS: SiteAssets = {
  urls: { image: 'https://images.example/hero.jpg', portrait: 'https://images.example/ana.jpg' },
  listUrls: {
    projects: [1, 2, 3].map((n) => ({ src: `https://images.example/work-${n}.jpg` })),
    links: [{ href: '#projects' }, { href: '#contact' }],
  },
};

async function generation(prompt: string): Promise<Generation> {
  const rec = (recordings as any)[normalizePrompt(prompt)];
  const models: ModelStages = {
    intent: async () => ({ raw: rec.intent.raw, tokensIn: 10, tokensOut: 5 }),
    content: async () => ({ slots: rec.content.slots, lists: rec.content.lists, tokensIn: 20, tokensOut: 8 }),
    polish: async () => ({ replacements: rec.polish.replacements, tokensIn: 3, tokensOut: 2 }),
  };
  const result = await generate(prompt, models);
  if (result.status !== 'generated') throw new Error(`expected a generation for ${prompt}, got ${result.status}`);
  return result.generation;
}

/** A D1 stand-in that records every statement and its bound values. */
function fakeDb(): { db: D1Database; writes: { sql: string; values: unknown[] }[] } {
  const writes: { sql: string; values: unknown[] }[] = [];
  const db: D1Database = {
    prepare(sql: string): D1Statement {
      const statement = {
        values: [] as unknown[],
        bind(...values: unknown[]) { statement.values = values; return statement; },
        async run() { writes.push({ sql, values: statement.values }); return {}; },
        async first() { return null; },
        async all() { return { results: [] }; },
      };
      return statement as unknown as D1Statement;
    },
    async batch() { return []; },
  };
  return { db, writes };
}

const base = async (overrides: Partial<Parameters<typeof publishGeneration>[0]> = {}) => ({
  ownerId: 'supabase:owner',
  token: 'user-owner',
  subdomain: 'ana-site',
  template: readTemplate('static.portfolio.v1').render,
  generation: await generation('portfolio for a photographer'),
  assets: SITE_ASSETS,
  library: null,
  ...overrides,
});

describe('site input: text from the model, URLs from the site', () => {
  it('joins text and URLs into the renderer input, with list URLs by index', async () => {
    const gen = await generation('portfolio for a photographer');
    const input = buildRenderInput(gen, readTemplate('static.portfolio.v1').render, SITE_ASSETS);
    expect(input.content.slots.image).toBe('https://images.example/hero.jpg');
    expect(input.content.slots.headline).toBe(gen.slots.headline);
    expect(input.content.pageTitle).toBe(gen.slots.headline);
    expect(input.content.lists.projects[2]).toMatchObject({ src: 'https://images.example/work-3.jpg', caption: expect.any(String) });
  });

  it('refuses a name supplied as both model text and a URL, instead of letting one win', async () => {
    const gen = await generation('portfolio for a photographer');
    const clash = { ...SITE_ASSETS, urls: { ...SITE_ASSETS.urls, headline: 'https://images.example/x.jpg' } };
    expect(() => buildRenderInput(gen, readTemplate('static.portfolio.v1').render, clash)).toThrow(/both text and a URL/);
  });

  it('refuses a URL set whose length does not match the list it belongs to', async () => {
    const gen = await generation('portfolio for a photographer');
    const short = { ...SITE_ASSETS, listUrls: { ...SITE_ASSETS.listUrls, projects: [{ src: 'https://images.example/x.jpg' }] } };
    expect(() => buildRenderInput(gen, readTemplate('static.portfolio.v1').render, short)).toThrow(/3 items but 1 URL sets/);
  });
});

describe('publishGeneration: refusals and blocks happen before any write', () => {
  it('refuses at render when a URL the template needs is missing, and makes no network call', async () => {
    const fetch = vi.fn();
    const { db, writes } = fakeDb();
    const noImage = { ...SITE_ASSETS, urls: { portrait: SITE_ASSETS.urls.portrait } };
    const outcome = await publishGeneration(await base({ assets: noImage, fetch: fetch as unknown as typeof globalThis.fetch, db }));
    expect(outcome).toMatchObject({ status: 'refused', stage: 'render', reason: expect.stringContaining('{{image}}') });
    expect(fetch).not.toHaveBeenCalled();
    expect(writes.at(-1)?.values).toContain('refused:render');
  });

  it('refuses a blog generation at render, because its body is raw HTML until a markdown slot exists', async () => {
    const fetch = vi.fn();
    // The recorded blog intent is a deliberate invalid fixture, so a blog generation is built from a valid one here.
    const base0 = await generation('portfolio for a photographer');
    const blog: Generation = { ...base0, templateId: 'static.blog.v1', sections: ['section.masthead.blog', 'section.post.list', 'section.post.article', 'section.footer.blog'], slots: { headline: 'Bread', body: '<p>raw</p>' } as Generation['slots'], lists: {}, polished: [] };
    const outcome = await publishGeneration({
      ownerId: 'supabase:owner', token: 'user-owner', subdomain: 'bread', template: readTemplate('static.blog.v1').render,
      generation: blog, assets: { urls: {}, listUrls: {} }, library: null, fetch: fetch as unknown as typeof globalThis.fetch,
    });
    expect(outcome).toMatchObject({ status: 'refused', stage: 'render', reason: expect.stringContaining('raw HTML') });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('blocks when a gate fails, names the gate, persists the block, and never calls the API', async () => {
    const fetch = vi.fn();
    const { db, writes } = fakeDb();
    const tight = { budgets: { jsKb: 40, cssKb: 0.001 }, contrast: true };
    const outcome = await publishGeneration(await base({ policy: tight, fetch: fetch as unknown as typeof globalThis.fetch, db }));
    expect(outcome.status).toBe('blocked');
    if (outcome.status === 'blocked') expect(outcome.gates.map((gate) => gate.gate)).toContain('css-budget');
    expect(fetch).not.toHaveBeenCalled();
    const row = writes.find((write) => write.sql.startsWith('INSERT INTO generations'));
    expect(row?.values).toContain('blocked');
  });

  it('records the rewrite ratio on the generation row, computed from the polish replacements', async () => {
    const fetch = vi.fn();
    const { db, writes } = fakeDb();
    await publishGeneration(await base({ policy: { budgets: { jsKb: 40, cssKb: 0.001 }, contrast: true }, fetch: fetch as unknown as typeof globalThis.fetch, db }));
    const row = writes.find((write) => write.sql.startsWith('INSERT INTO generations'));
    expect(row?.values).toContain(0);
    expect(row?.values).toContain('supabase:owner');
  });
});

describe('capture: sections of the rendered page', () => {
  it('splits the rendered portfolio into one capture source per section, each with structure and no copy fields', async () => {
    const gen = await generation('portfolio for a photographer');
    const rendered = await render(buildRenderInput(gen, readTemplate('static.portfolio.v1').render, SITE_ASSETS));
    const sources = sectionsFromHtml(rendered.html, 'gen-abc');
    expect(sources.map((source) => source.tags.join('.'))).toEqual(
      readTemplate('static.portfolio.v1').render.sections.map((id) => id.replace(/^section\./, '')),
    );
    for (const source of sources) {
      expect(source.id).toMatch(/\.g[0-9a-f]{16}$/);
      expect(source.kind).toBe('section');
      expect(source.tree.length).toBeGreaterThan(0);
      expect(source.body).toContain('data-section=');
    }
  });

  it('every rendered section seals: none is refused, so capture keeps the whole page', async () => {
    const gen = await generation('portfolio for a photographer');
    const rendered = await render(buildRenderInput(gen, readTemplate('static.portfolio.v1').render, SITE_ASSETS));
    const sources = sectionsFromHtml(rendered.html, 'gen-abc');
    expect(sources.every((source) => !source.body.includes('<style'))).toBe(true);
    const store = memoryIngestStore();
    const result = await ingest({ id: 'gen-abc', brief: 'portfolio for a photographer', projectName: 'Ana Studio', subdomain: 'ana-site', connectorIds: [], sections: sources }, { store, embedder: hashingEmbedder(64) });
    expect(result.refused).toEqual([]);
    expect(result.inserted).toHaveLength(sources.length);
  });

  it('a publish that is blocked by a gate captures nothing, because capture runs only after activation', async () => {
    const store = memoryIngestStore();
    const outcome = await publishGeneration(await base({
      policy: { budgets: { jsKb: 40, cssKb: 0.001 }, contrast: true },
      library: { store, embedder: hashingEmbedder(64), brief: 'portfolio for a photographer', projectName: 'Ana Studio' },
    }));
    expect(outcome.status).toBe('blocked');
    expect(store.rows).toEqual([]);
  });
});

describe('capture runs only after activation (the deploy is stubbed)', () => {
  const stubbedVersion = { appId: 'app-1', versionId: 'ver-1', requests: 1, manifest: { files: [], entry: 'index.html' } };
  const deps = (deploy: unknown) => ({
    library: { store: memoryIngestStore(), embedder: hashingEmbedder(64), brief: 'portfolio for a photographer', projectName: 'Ana Studio' },
    deploy: deploy as never,
  });

  it('a version that is uploaded but not active is not captured: the library is never written', async () => {
    const deploy = vi.fn().mockResolvedValue({ ...stubbedVersion, status: 'uploaded' });
    const library = deps(deploy).library;
    const insert = vi.spyOn(library.store, 'insertPlaced');
    const outcome = await publishGeneration(await base({ library, deploy: deploy as never }));
    expect(deploy).toHaveBeenCalledOnce();
    expect(outcome).toMatchObject({ status: 'published', captured: null });
    expect(insert).not.toHaveBeenCalled();
  });

  it('the same stub reporting active is captured, so the first test is not passing for the wrong reason', async () => {
    const deploy = vi.fn().mockResolvedValue({ ...stubbedVersion, status: 'active' });
    const library = deps(deploy).library;
    const insert = vi.spyOn(library.store, 'insertPlaced');
    const outcome = await publishGeneration(await base({ library, deploy: deploy as never }));
    expect(outcome).toMatchObject({ status: 'published' });
    expect(insert).toHaveBeenCalled();
  });

  it('a deploy that throws is reported as a refusal at publish, and captures nothing', async () => {
    const deploy = vi.fn().mockRejectedValue(new Error('register failed'));
    const library = deps(deploy).library;
    const insert = vi.spyOn(library.store, 'insertPlaced');
    const outcome = await publishGeneration(await base({ library, deploy: deploy as never }));
    expect(outcome).toMatchObject({ status: 'refused', stage: 'publish' });
    expect(insert).not.toHaveBeenCalled();
  });
});
