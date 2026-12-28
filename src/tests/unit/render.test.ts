// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { compileTokenPatch } from '../../design/compile';
import { runStaticGates, templateBudgets, assertPublishable } from '../../gates';
import { RenderError, render, type RenderContent, type RenderInput, type RenderTemplate } from '../../render/render';
import { cspHeaders } from '../../security/csp';
import { readTemplate } from '../helpers/templates';

const PATCH = { preset: 'minimal', color: {}, type: {} } as const;
const compiled = compileTokenPatch(PATCH);

const PORTFOLIO_CONTENT: RenderContent = {
  pageTitle: 'Ana Reyes',
  slots: {
    headline: 'I make quiet web pages',
    aboutHeadline: 'About me',
    contactHeadline: 'Start a project',
    eyebrow: 'Designer',
    sub: 'Independent designer working with small studios.',
    cta: 'See my work',
    title: 'Selected work',
    body: 'I design calm, readable sites for people who make things.',
    submit: 'Send',
    legal: 'Ana Reyes, Dhaka.',
    imageAlt: 'Ana at a desk',
    portraitAlt: 'Ana smiling',
    image: 'https://images.example/hero.jpg',
    portrait: 'https://images.example/ana.jpg',
  },
  lists: {
    projects: [1, 2, 3].map((n) => ({ src: `https://images.example/work-${n}.jpg`, alt: `Project ${n}`, caption: `Project ${n}` })),
    links: [
      { href: '#projects', label: 'Work' },
      { href: '#contact', label: 'Contact' },
    ],
  },
};

const LANDING_CONTENT: RenderContent = {
  pageTitle: 'Plan launches',
  slots: {
    headline: 'Plan launches without the spreadsheet',
    sub: 'One shared plan for every launch, kept in step with the team.',
    cta: 'Join the waitlist',
    ctaHeadline: 'Be first to launch',
    waitlistHeadline: 'Get early access',
    label: 'Email',
    submit: 'Join',
    legal: 'Catalyst Lab, Dhaka.',
  },
  lists: {
    features: [1, 2, 3].map((n) => ({ title: `Feature ${n}`, body: `Feature ${n} keeps the plan in one place.` })),
  },
};

function input(id: string, content: RenderContent, overrides: Partial<RenderInput> = {}): RenderInput {
  const template = readTemplate(id);
  return { template: template.render, sections: template.render.sections, tokens: compiled, content, ...overrides };
}

describe('render: portfolio', () => {
  it('renders a page whose form posts to the endpoint and redirects back to the page', async () => {
    const result = await render(input('static.portfolio.v1', PORTFOLIO_CONTENT));
    expect(result.endpoints).toEqual(['/__forms/contact']);
    expect(result.html).toContain('action="/__forms/contact"');
    expect(result.html).toContain('<input type="hidden" name="next" value="/">');
    expect(result.html).toContain('name="_gotcha"');
    expect(result.html).not.toMatch(/\{\{|\}\}/);
  });

  it('names the stylesheet by its content hash and serves it from assets/', async () => {
    const result = await render(input('static.portfolio.v1', PORTFOLIO_CONTENT));
    expect(result.cssPath).toMatch(/^assets\/site\.[0-9a-f]{16}\.css$/);
    expect(result.html).toContain(`<link rel="stylesheet" href="/${result.cssPath}">`);
    expect([...result.tree.keys()].sort()).toEqual(['index.html', result.cssPath].sort());
  });

  it('keeps the hash independent of content, so a text edit does not change the stylesheet name', async () => {
    const first = await render(input('static.portfolio.v1', PORTFOLIO_CONTENT));
    const edited = { ...PORTFOLIO_CONTENT, slots: { ...PORTFOLIO_CONTENT.slots, headline: 'I make calm web pages' } };
    const second = await render(input('static.portfolio.v1', edited));
    expect(second.cssPath).toBe(first.cssPath);
  });

  it('emits the CSP profile the template declares, the same one the router sends', async () => {
    const result = await render(input('static.portfolio.v1', PORTFOLIO_CONTENT));
    expect(result.csp).toBe(cspHeaders('web')['Content-Security-Policy']);
  });

  it('defines every layout token its sections use, and the compiled palette', async () => {
    const result = await render(input('static.portfolio.v1', PORTFOLIO_CONTENT));
    expect(result.css).toContain('--space-section: 6rem;');
    expect(result.css).toContain('--card-min: 16rem;');
    expect(result.css).toContain('--color-brand:');
    const layoutBlock = result.css.match(/:root \{\n  --space-section[^]*?\n\}/)?.[0] ?? '';
    expect(layoutBlock).toContain('--card-min: 16rem;');
    expect(layoutBlock).not.toMatch(/--color-|--radius-md|--font-display/);
  });

  it('passes every static gate on the actual output', async () => {
    const result = await render(input('static.portfolio.v1', PORTFOLIO_CONTENT));
    const budgets = templateBudgets('static.portfolio.v1');
    if (!budgets) throw new Error('budgets');
    const gates = await runStaticGates(result.tree, budgets);
    expect(gates.filter((gate) => !gate.pass)).toEqual([]);
    await expect(assertPublishable(result.tree, { budgets: { jsKb: budgets.jsKb, cssKb: budgets.cssKb }, contrast: true })).resolves.toBeDefined();
  });
});

describe('render: landing', () => {
  it('renders the waitlist form to the landing endpoint, with the hero and banner pointing at it', async () => {
    const result = await render(input('static.landing.v1', LANDING_CONTENT));
    expect(result.endpoints).toEqual(['/__forms/waitlist']);
    expect(result.html).toContain('action="/__forms/waitlist"');
    expect(result.html).toContain('href="#waitlist"');
    expect(result.html).not.toContain('href="#signup"');
    expect(result.html).toContain('id="waitlist"');
  });

  it('passes every static gate on the actual output', async () => {
    const result = await render(input('static.landing.v1', LANDING_CONTENT));
    const budgets = templateBudgets('static.landing.v1');
    if (!budgets) throw new Error('budgets');
    expect((await runStaticGates(result.tree, budgets)).filter((gate) => !gate.pass)).toEqual([]);
  });
});

describe('render: refusals', () => {
  it('refuses the blog, whose body is raw HTML, and names the reason', async () => {
    await expect(render(input('static.blog.v1', { pageTitle: 'Notes', slots: {}, lists: {} }))).rejects.toThrow(/raw HTML/);
  });

  it('escapes slot values and refuses markup characters, without echoing the value', async () => {
    const hostile = { ...PORTFOLIO_CONTENT, slots: { ...PORTFOLIO_CONTENT.slots, headline: 'Ana <script>alert(1)</script>' } };
    const error = await render(input('static.portfolio.v1', hostile)).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(RenderError);
    expect((error as Error).message).not.toContain('script');
  });

  it('escapes apostrophes in text and in attributes, and keeps the page title escaped', async () => {
    const apostrophe = { ...PORTFOLIO_CONTENT, pageTitle: "Ana's site", slots: { ...PORTFOLIO_CONTENT.slots, imageAlt: "Ana's desk" } };
    const result = await render(input('static.portfolio.v1', apostrophe));
    expect(result.html).toContain('<title>Ana&#39;s site</title>');
    expect(result.html).toContain('alt="Ana&#39;s desk"');
  });

  it('never re-reads a content value as a placeholder', async () => {
    // The contact section carries the form name, so a re-scan would have an endpoint to insert here.
    const hostile = { ...PORTFOLIO_CONTENT, slots: { ...PORTFOLIO_CONTENT.slots, contactHeadline: 'Reach {{endpoint}} now' } };
    const result = await render(input('static.portfolio.v1', hostile));
    expect(result.html).toContain('Reach {{endpoint}} now');
    expect(result.html).not.toContain('Reach /__forms/contact now');
  });

  it('refuses a javascript: link', async () => {
    const hostile = { ...PORTFOLIO_CONTENT, lists: { ...PORTFOLIO_CONTENT.lists, links: [{ href: 'javascript:alert(1)', label: 'Work' }] } };
    await expect(render(input('static.portfolio.v1', hostile))).rejects.toThrow(RenderError);
  });

  it('refuses a media URL that is not https or a site path', async () => {
    const hostile = { ...PORTFOLIO_CONTENT, slots: { ...PORTFOLIO_CONTENT.slots, image: 'http://images.example/hero.jpg' } };
    await expect(render(input('static.portfolio.v1', hostile))).rejects.toThrow(/https URL/);
  });

  it('refuses missing content and names the placeholder', async () => {
    const missing = { ...PORTFOLIO_CONTENT, slots: { ...PORTFOLIO_CONTENT.slots } };
    delete missing.slots.legal;
    await expect(render(input('static.portfolio.v1', missing))).rejects.toThrow(/\{\{legal\}\}/);
  });

  it('refuses content the template never uses', async () => {
    const extra = { ...PORTFOLIO_CONTENT, slots: { ...PORTFOLIO_CONTENT.slots, stray: 'Left over.' } };
    await expect(render(input('static.portfolio.v1', extra))).rejects.toThrow(/"stray" is not used/);
  });

  it('refuses a list outside its declared item count', async () => {
    const short = { ...PORTFOLIO_CONTENT, lists: { ...PORTFOLIO_CONTENT.lists, projects: PORTFOLIO_CONTENT.lists.projects.slice(0, 2) } };
    await expect(render(input('static.portfolio.v1', short))).rejects.toThrow(/needs 3 to 12/);
  });

  it('refuses a form endpoint when the template declares no API capability', async () => {
    const template = readTemplate('static.portfolio.v1').render;
    await expect(render(input('static.portfolio.v1', PORTFOLIO_CONTENT, { template: { ...template, capabilities: { needsApi: false } } }))).rejects.toThrow(/declares no needsApi/);
  });

  it('refuses needsApi when no form is rendered', async () => {
    const template = readTemplate('static.landing.v1').render;
    const form = template.sectionHtml['section.waitlist.form'].replace('action="{{endpoint}}"', 'action="/thanks"');
    const sectionHtml = { ...template.sectionHtml, 'section.waitlist.form': form };
    await expect(render(input('static.landing.v1', LANDING_CONTENT, { template: { ...template, sectionHtml } }))).rejects.toThrow(/renders no form endpoint/);
  });

  it('refuses a section the template does not declare', async () => {
    const sections = [...readTemplate('static.landing.v1').render.sections, 'section.invented.thing'];
    await expect(render(input('static.landing.v1', LANDING_CONTENT, { sections }))).rejects.toThrow(/not declared/);
  });

  it('refuses a malformed placeholder', async () => {
    const template: RenderTemplate = {
      id: 'static.portfolio.v1',
      sections: ['section.x'],
      optionalSections: [],
      capabilities: { needsApi: false },
      cspProfile: 'web',
      layoutTokens: {},
      sectionHtml: { 'section.x': '<p>{{headline</p>' },
    };
    await expect(render({ template, sections: ['section.x'], tokens: compiled, content: { pageTitle: 'T', slots: {}, lists: {} } })).rejects.toThrow(/malformed/);
  });

  it('refuses a layout token value that could break out of the stylesheet', async () => {
    const template = readTemplate('static.portfolio.v1').render;
    const hostile = { ...template, layoutTokens: { '--card-min': '1rem} body{display:none' } };
    await expect(render(input('static.portfolio.v1', PORTFOLIO_CONTENT, { template: hostile }))).rejects.toThrow(/unsafe value/);
  });
});
