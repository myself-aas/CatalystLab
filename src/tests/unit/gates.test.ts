// @vitest-environment node
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileTokenPatch } from '../../design/compile';
import { LIGHTHOUSE_FLOOR, UNTEMPLATED_BUDGETS, assertPublishable, PublishBlocked, runPublishGates, runStaticGates, templateBudgets } from '../../gates';
import { factsOfTree } from '../../gates/static';

const BLOG = templateBudgets('static.blog.v1')!;
import { assetCountGate, contrastGate, cssBudgetGate, jsBudgetGate, mediaBodies, reducedMotionGate, type Tree } from '../../gates/static';
import { loadTemplates, resolveTokens, type TemplateFs } from '../../library/templates';
import palettes from '../../../design-system/palettes.json';

const enc = (s: string) => new TextEncoder().encode(s);
const tree = (files: Record<string, string | Uint8Array>): Tree =>
  new Map(Object.entries(files).map(([f, v]) => [f, typeof v === 'string' ? enc(v) : v]));
const page = (head: string, body = '') => `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;
const G = palettes.gateFixtures;
const root = (bg: string, text: string, muted: string, brand: string) => `:root{--color-bg:${bg};--color-text:${text};--color-muted:${muted};--color-brand:${brand}}`;
const GOOD_COLOURS = root(G.paper, G.body, G.muted, G.navy);

describe('composed pages from the real templates pass every static gate', async () => {
  const fsAdapter: TemplateFs = {
    list: (dir) => readdirSync(dir).filter((n) => statSync(path.join(dir, n)).isDirectory()).sort().map((n) => path.join(dir, n)),
    read: (f) => readFileSync(f, 'utf8'),
  };
  const templates = loadTemplates(path.resolve('templates'), fsAdapter);
  const primitives = readFileSync(path.resolve('design-system/tokens.css'), 'utf8');
  // Colours come from the compiler, so drop the template's own colour and font declarations to avoid duplicates.
  const nonPalette = (tokens: Record<string, string>) =>
    Object.entries(tokens).filter(([k]) => !/^--(color-|font-display|font-body|radius-md|font-size-sm|space-[0-9])/.test(k)).map(([k, v]) => `${k}:${v};`).join('');

  for (const template of templates) for (const variant of template.manifest.variants) {
    it(`${template.manifest.id} / ${variant} publishes`, async () => {
      const tokens = resolveTokens(template.tokens, variant);
      const { css } = compileTokenPatch({ preset: 'minimal', color: { brand: tokens['--color-brand'] }, type: {} });
      const sections = template.sources.map((s) => s.body).join('\n');
      const html = page(`<style>${primitives}\n${css}\n:root{${nonPalette(tokens)}}</style>`, sections);
      const results = await runStaticGates(tree({ 'index.html': html }), BLOG);
      for (const result of results) expect(result.pass, `${result.gate}: ${result.detail} (${result.value})`).toBe(true);
    });
  }
});

describe('contrast gate', async () => {
  it('passes a declared, hex palette that meets 4.5:1', async () => {
    expect((await contrastGate(tree({ 'index.html': page(`<style>${GOOD_COLOURS}</style>`) }))).pass).toBe(true);
  });

  it('blocks a page whose text falls below 4.5:1, and names the pair', async () => {
    const bad = page(`<style>${root(G.paper, G.pale, G.muted, G.navy)}</style>`);
    const result = await contrastGate(tree({ 'index.html': bad }));
    expect(result.pass).toBe(false);
    expect(result.detail).toContain('text/bg');
  });

  it('checks the muted and brand pairs as well as text', async () => {
    expect((await contrastGate(tree({ 'index.html': page(`<style>${root(G.paper, G.body, G.faint, G.navy)}</style>`) }))).detail).toContain('muted/bg');
    expect((await contrastGate(tree({ 'index.html': page(`<style>${root(G.paper, G.body, G.muted, G.faint)}</style>`) }))).detail).toContain('brand/bg');
  });

  it('refuses to verify a colour that is not hex, or one declared twice with different values', async () => {
    expect((await contrastGate(tree({ 'index.html': page(`<style>${root('white', G.shortBlack, G.mid, G.shortBlue)}</style>`) }))).pass).toBe(false);
    expect((await contrastGate(tree({ 'index.html': page(`<style>${GOOD_COLOURS} :root{--color-bg:${G.black}}</style>`) }))).pass).toBe(false);
  });

  it('blocks publish with PublishBlocked, not a silent pass', async () => {
    const bad = page(`<style>${root(G.paper, G.faint, G.muted, G.navy)}</style>`);
    await expect(assertPublishable(tree({ 'index.html': bad }), { budgets: BLOG, contrast: true })).rejects.toThrow(PublishBlocked);
  });
});

describe('bundle budgets (gzip KiB)', async () => {
  // SHA-256 counter output is deterministic and effectively incompressible, so gzip size tracks raw size.
  const noisy = (bytes: number) => {
    const out = new Uint8Array(bytes);
    for (let block = 0; block * 32 < bytes; block += 1) {
      const digest = createHash('sha256').update(String(block)).digest();
      out.set(digest.subarray(0, Math.min(32, bytes - block * 32)), block * 32);
    }
    return out;
  };

  it('js: 10 KiB of noise passes a 40 KiB budget, 60 KiB fails', async () => {
    expect((await jsBudgetGate(tree({ 'app.js': noisy(10 * 1024) }))).pass).toBe(true);
    expect((await jsBudgetGate(tree({ 'app.js': noisy(60 * 1024) }))).pass).toBe(false);
  });

  it('js counts inline scripts too, not only files', async () => {
    expect((await jsBudgetGate(tree({ 'index.html': page(`<script>${Buffer.from(noisy(60 * 1024)).toString('base64')}</script>`) }))).pass).toBe(false);
  });

  it('css: 4 KiB passes a 25 KiB budget, 60 KiB fails', async () => {
    expect((await cssBudgetGate(tree({ 'a.css': noisy(4 * 1024) }))).pass).toBe(true);
    expect((await cssBudgetGate(tree({ 'a.css': noisy(60 * 1024) }))).pass).toBe(false);
  });
});

describe('asset count gate (limit 40)', async () => {
  const imgs = (n: number) => page('', Array.from({ length: n }, (_, i) => `<img src="/a${i}.webp">`).join(''));
  it('40 distinct assets pass, 41 fail', async () => {
    expect((await assetCountGate(tree({ 'index.html': imgs(40) }))).pass).toBe(true);
    expect((await assetCountGate(tree({ 'index.html': imgs(41) }))).pass).toBe(false);
  });

  it('counts a repeated reference once', async () => {
    const html = page('', '<img src="/x.webp"><img src="/x.webp"><script src="/x.webp"></script>');
    expect((await assetCountGate(tree({ 'index.html': html }))).value).toBe(1);
  });
});

describe('prefers-reduced-motion gate', async () => {
  it('passes a page with no motion', async () => {
    expect((await reducedMotionGate(tree({ 'index.html': page('<style>.a{color:red}</style>') }))).pass).toBe(true);
  });

  it('blocks motion with no reduced-motion block', async () => {
    expect((await reducedMotionGate(tree({ 'index.html': page('<style>.a{transition:transform .3s}</style>') }))).pass).toBe(false);
  });

  it('blocks a reduced-motion block that does not switch the motion off', async () => {
    const css = '.a{animation:spin 1s}@media (prefers-reduced-motion: reduce){.a{color:red}}';
    expect((await reducedMotionGate(tree({ 'a.css': css }))).pass).toBe(false);
  });

  it('passes motion that is switched off under reduce, including nested rules', async () => {
    const css = '.a{transition:transform .3s}@media (prefers-reduced-motion: reduce){.a{transition:none}.b{color:red}}';
    expect((await reducedMotionGate(tree({ 'a.css': css }))).pass).toBe(true);
  });

  it('extracts media bodies with nested braces intact', async () => {
    expect(mediaBodies('@media (x){.a{b:c}} .z{}', /@media\s*\(x\)/)).toEqual(['.a{b:c}']);
  });
});

describe('template budgets drive the gates', async () => {
  const noise = (bytes: number) => {
    const out = new Uint8Array(bytes);
    for (let block = 0; block * 32 < bytes; block += 1) out.set(createHash('sha256').update(String(block)).digest().subarray(0, Math.min(32, bytes - block * 32)), block * 32);
    return out;
  };

  it('reads each shipped template budgets from its manifest', async () => {
    expect(templateBudgets('static.blog.v1')).toEqual({ jsKb: 40, cssKb: 25, lighthouse: 95, lcpMs: 1800 });
    expect(templateBudgets('static.portfolio.v1')).not.toBeNull();
    expect(templateBudgets('static.landing.v1')).not.toBeNull();
  });

  it('returns null for an unknown template id, so the caller cannot fall back to defaults', async () => {
    expect(templateBudgets('static.nope.v1')).toBeNull();
    expect(templateBudgets('__proto__')).toBeNull();
  });

  it('applies the declared jsKb: the same 60 KiB script passes a looser budget and fails the 40 KiB blog', async () => {
    const files = { 'index.html': page(`<style>${GOOD_COLOURS}</style>`), 'app.js': noise(60 * 1024) };
    expect(await assertPublishable(tree(files), { budgets: { jsKb: 200, cssKb: 25 }, contrast: true })).toBeDefined();
    let thrown: unknown = null;
    try { await assertPublishable(tree(files), { budgets: BLOG, contrast: true }); } catch (error) { thrown = error; }
    expect(thrown).toBeInstanceOf(PublishBlocked);
    expect((thrown as PublishBlocked).failing.map((g) => g.gate)).toEqual(['js-budget']);
  });

  it('every shipped template clears the Lighthouse floor of 90', async () => {
    for (const id of ['static.blog.v1', 'static.landing.v1', 'static.portfolio.v1']) expect(templateBudgets(id)!.lighthouse).toBeGreaterThanOrEqual(LIGHTHOUSE_FLOOR);
    expect(LIGHTHOUSE_FLOOR).toBe(90);
  });
});

describe('publish policy: budgets for every version, contrast only for templates', async () => {
  const BAD_COLOURS = page(`<style>${root(G.paper, G.faint, G.muted, G.navy)}</style>`);
  const big = (bytes: number) => {
    const out = new Uint8Array(bytes);
    for (let block = 0; block * 32 < bytes; block += 1) out.set(createHash('sha256').update(String(block)).digest().subarray(0, Math.min(32, bytes - block * 32)), block * 32);
    return out;
  };

  it('runs contrast only when the policy says the version is templated', async () => {
    expect(runPublishGates(await factsOfTree(tree({ 'index.html': BAD_COLOURS })), { budgets: BLOG, contrast: false }).map((g) => g.gate)).not.toContain('contrast');
    expect(runPublishGates(await factsOfTree(tree({ 'index.html': BAD_COLOURS })), { budgets: BLOG, contrast: true }).map((g) => g.gate)).toContain('contrast');
  });

  it('an untemplated page with failing colours still publishes: no contrast gate applies to it', async () => {
    await expect(assertPublishable(tree({ 'index.html': BAD_COLOURS }), { budgets: UNTEMPLATED_BUDGETS, contrast: false })).resolves.toBeDefined();
  });

  it('an untemplated bundle over the platform ceiling is blocked by js-budget', async () => {
    let thrown: unknown = null;
    try { await assertPublishable(tree({ 'index.html': page(''), 'app.js': big(300 * 1024) }), { budgets: UNTEMPLATED_BUDGETS, contrast: false }); } catch (error) { thrown = error; }
    expect(thrown).toBeInstanceOf(PublishBlocked);
    expect((thrown as PublishBlocked).failing.map((g) => g.gate)).toEqual(['js-budget']);
  });
});
