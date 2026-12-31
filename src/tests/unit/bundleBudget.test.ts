// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { evaluateBudgets, routeChunks, type ViteManifest } from '../../../scripts/check-bundle-budget.mjs';

const manifest: ViteManifest = {
  'index.html': { file: 'assets/index.js', imports: ['src/main.ts'] },
  'src/main.ts': { file: 'assets/main.js', imports: ['src/shared.ts'] },
  'src/shared.ts': { file: 'assets/shared.js', imports: ['src/main.ts'] },
  'src/pages/ProjectWorkspace.tsx': {
    file: 'assets/workspace.js',
    imports: ['src/shared.ts'],
    dynamicImports: ['src/lazy.ts'],
  },
  'src/lazy.ts': { file: 'assets/lazy.js' },
};

// Shared chunk imports itself through main.ts again (a cycle via index.html's graph).
const cyclic: ViteManifest = {
  ...manifest,
  'src/shared.ts': { file: 'assets/shared.js', imports: ['src/pages/ProjectWorkspace.tsx', 'src/main.ts'] },
};

describe('routeChunks', () => {
  it('follows nested static imports only, ignores dynamicImports, and survives a cycle', () => {
    expect([...routeChunks(cyclic, 'src/pages/ProjectWorkspace.tsx')].sort()).toEqual([
      'assets/main.js',
      'assets/shared.js',
      'assets/workspace.js',
    ]);
    expect(routeChunks(cyclic, 'src/pages/ProjectWorkspace.tsx').has('assets/lazy.js')).toBe(false);
  });

  it('returns an empty set for a missing entry (studio before it exists)', () => {
    expect(routeChunks(manifest, 'src/pages/studio/StudioPage.tsx')).toEqual(new Set());
  });
});

describe('evaluateBudgets', () => {
  const kb = 1024;
  const sizes = new Map([
    ['assets/index.js', { raw: 20 * kb, gzip: 10 * kb }],
    ['assets/shared.js', { raw: 200 * kb, gzip: 100 * kb }],
    ['assets/workspace.js', { raw: 100 * kb, gzip: 51 * kb }],
    ['assets/main.js', { raw: 20 * kb, gzip: 10 * kb }],
  ]);
  const routes = {
    initial: new Set(['assets/index.js', 'assets/main.js', 'assets/shared.js']),
    workspace: new Set(['assets/workspace.js', 'assets/shared.js']),
  };

  it('does not count a chunk that is also in initial, and fails a route 1 kB over', () => {
    const results = evaluateBudgets(sizes, routes, {
      initial: { gzipKb: 120 },
      workspace: { gzipKb: 50 },
    });
    expect(results).toEqual([
      { route: 'initial', gzipKb: 120, ok: true },
      { route: 'workspace', gzipKb: 51, ok: false },
    ]);
  });

  it('passes a route exactly at its ceiling', () => {
    const [workspace] = evaluateBudgets(sizes, routes, { workspace: { gzipKb: 51 } });
    expect(workspace.ok).toBe(true);
  });
});
