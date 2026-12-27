// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { AssetManifestError, MAX_ENTRY_ASSETS, assertExternalFetchBudget, entryAssetReferences, filenameHash, hashedAssetPath, validateAssetManifest, validateAssetNames } from '../../storage';

const bytes = (value: string) => new TextEncoder().encode(value);
const html = (count: number, extra = '') => `<!doctype html><html><head>${Array.from({ length: count }, (_, index) => `<script src="/assets/main.${index.toString(16).padStart(6, '0')}.js"></script>`).join('')}${extra}</head><body><a href="/navigation">navigation</a></body></html>`;

describe('Phase 3 published asset gates', () => {
  it('checks all emitted non-HTML names, including unreferenced assets', async () => {
    expect(filenameHash('main.a3f9c2.js')).toBe('a3f9c2');
    expect(filenameHash('main.js')).toBeNull();
    expect(validateAssetNames([{ path: 'index.html' }, { path: 'main.a3f9c2.js' }, { path: 'unreferenced.js' }])).toEqual(['unhashed non-HTML asset: unreferenced.js']);
    await expect(validateAssetManifest([{ path: 'index.html', bytes: bytes('<!doctype html>') }, { path: 'unreferenced.js', bytes: bytes('x') }])).rejects.toThrow(/unhashed non-HTML asset/);
  });

  it('derives stable names from bytes and rejects changed bytes under an unchanged hash', async () => {
    const first = bytes('same'); const second = bytes('changed');
    const name = await hashedAssetPath('main.js', first);
    expect(await hashedAssetPath('main.js', first)).toBe(name);
    expect(await hashedAssetPath('main.js', second)).not.toBe(name);
    expect(await hashedAssetPath(name, second)).not.toBe(name);
    await expect(validateAssetManifest([{ path: 'index.html', bytes: bytes('<!doctype html>') }, { path: name, bytes: first }])).resolves.toMatchObject({ issues: [] });
    await expect(validateAssetManifest([{ path: 'index.html', bytes: bytes('<!doctype html>') }, { path: name, bytes: second }])).rejects.toThrow(/filename hash does not match bytes/);
  });

  it('parses entry HTML; 40 distinct same-origin assets pass and 41 fail', async () => {
    const extra = '<script src="/assets/main.000000.js#again"></script><a href="/download.zip">navigation</a><link rel="canonical" href="/route"><img src="https://cdn.example/external.png">';
    const forty = entryAssetReferences(html(40, extra), 'https://tenant.example');
    expect(forty.count).toBe(MAX_ENTRY_ASSETS); expect(forty.external).toEqual(['https://cdn.example/external.png']); expect(forty.navigation).toContain('https://tenant.example/download.zip');
    const entries = [{ path: 'index.html', bytes: bytes(html(40, extra)) }];
    await expect(validateAssetManifest(entries, { origin: 'https://tenant.example' })).resolves.toMatchObject({ references: { count: 40 } });
    await expect(validateAssetManifest([{ path: 'index.html', bytes: bytes(html(41)) }], { origin: 'https://tenant.example' })).rejects.toThrow(/41 same-origin assets/);
  });

  it('counts srcset, stylesheet/preload and CSS URLs but excludes navigation and data URLs', () => {
    const result = entryAssetReferences('<link rel="stylesheet" href="/a.css"><link rel="preload" href="/a.css"><img srcset="/a.png 1x, /b.png 2x"><a href="/a.png">nav</a><style>body{background:url(/c.png)}</style><img src="data:image/png;base64,abc">', 'https://tenant.example');
    expect(result.sameOrigin.sort()).toEqual(['https://tenant.example/a.css', 'https://tenant.example/a.png', 'https://tenant.example/b.png', 'https://tenant.example/c.png']);
    expect(result.navigation).toEqual(['https://tenant.example/a.png']);
  });

  it('rejects inline bundled payloads and oversized HTML shells', async () => {
    await expect(validateAssetManifest([{ path: 'index.html', bytes: bytes(`<script>${'x'.repeat(1100)}</script>`) }])).rejects.toThrow(/inline bundled JavaScript/);
    await expect(validateAssetManifest([{ path: 'index.html', bytes: bytes('<img src="data:image/png;base64,abc">') }])).rejects.toThrow(/inline bundled asset/);
    await expect(validateAssetManifest([{ path: 'index.html', bytes: bytes('x'.repeat(65_537)) }])).rejects.toThrow(/HTML shell exceeds/);
  });

  it('keeps 10 external calls reserved without counting external HTML links as same-origin assets', () => {
    expect(() => assertExternalFetchBudget(40, 10)).not.toThrow();
    expect(() => assertExternalFetchBudget(41)).toThrow(AssetManifestError);
    expect(() => assertExternalFetchBudget(40, 11)).toThrow(AssetManifestError);
  });
});
