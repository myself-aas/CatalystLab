#!/usr/bin/env node
// Phase 3 (item 18): bundle budget gate. Parses dist/client/ after `vite build`,
// measures raw + gzip sizes, and fails when any budget is exceeded.
//
// Budgets are a regression RATCHET set ~5-10% above current reality (see
// CODE_REVIEW.md item 18). Tighten them after each chunk-splitting win;
// never loosen them to make a failing build pass — split the chunk instead.
//
// Per-route ceilings replaced the single total ceilings (`totalRawKb` /
// `totalGzipKb`) because an unvisited route should not limit another route:
// each route is measured only by the chunks reachable through its static
// imports, excluding chunks already in `initial`.
import fs from 'node:fs';
import path from 'node:path';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import zlib from 'node:zlib';

/**
 * JS files reachable from `entryKey` through static `imports` only.
 * Dynamic imports are entry points of their own routes, so they are ignored;
 * import cycles terminate via the visited set.
 */
export function routeChunks(manifest, entryKey) {
  const files = new Set();
  const seen = new Set();
  const stack = [entryKey];
  while (stack.length > 0) {
    const key = stack.pop();
    if (seen.has(key)) continue;
    seen.add(key);
    const chunk = manifest[key];
    if (!chunk) continue;
    if (chunk.file && chunk.file.endsWith('.js')) files.add(chunk.file);
    for (const imported of chunk.imports ?? []) stack.push(imported);
  }
  return files;
}

/**
 * Gzip size per route in kB. A route's size excludes chunks already in
 * `initial` (those bytes are charged to the initial route once).
 */
export function evaluateBudgets(sizes, routes, budgets) {
  const initial = routes.initial ?? new Set();
  return Object.entries(budgets).map(([route, budget]) => {
    let bytes = 0;
    for (const file of routes[route] ?? []) {
      if (route !== 'initial' && initial.has(file)) continue;
      const size = sizes.get(file);
      if (size) bytes += size.gzip;
    }
    const gzipKb = bytes / 1024;
    return { route, gzipKb, ok: gzipKb <= budget.gzipKb };
  });
}

const ROUTE_ENTRIES = {
  initial: 'index.html',
  workspace: 'src/pages/ProjectWorkspace.tsx',
  chat: 'src/pages/ConversationPage.tsx',
  studio: 'src/pages/studio/StudioPage.tsx',
};

/** Route ceilings in gzip kB. `studio` is skipped while its entry is absent. */
const ROUTE_BUDGETS = {
  initial: { gzipKb: 215 },
  workspace: { gzipKb: 212 },
  chat: { gzipKb: 256 },
  studio: { gzipKb: 90 },
};

const LARGEST_BUDGETS = {
  largestChunkRawKb: 1050,
  largestChunkGzipKb: 280,
};

function main() {
  const dist = path.join(process.cwd(), 'dist', 'client');
  const assetsDir = path.join(dist, 'assets');

  if (!fs.existsSync(assetsDir)) {
    console.error('✗ dist/client/assets not found — run `npm run build` first.');
    process.exit(1);
  }

  const sizeOf = (file) => {
    const raw = fs.readFileSync(file);
    return { raw: raw.length, gzip: zlib.gzipSync(raw, { level: 9 }).length };
  };

  const jsFiles = fs.readdirSync(assetsDir).filter((f) => f.endsWith('.js')).sort();
  const sizes = new Map(jsFiles.map((f) => [`assets/${f}`, sizeOf(path.join(assetsDir, f))]));

  const manifestPath = path.join(dist, '.vite', 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    console.error('✗ dist/client/.vite/manifest.json not found — build with `build.manifest: true` first.');
    process.exit(1);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  // The manifest is a build-time map, never a served asset.
  fs.rmSync(manifestPath);
  try { fs.rmdirSync(path.dirname(manifestPath)); } catch { /* .vite still holds files */ }

  const routes = {};
  for (const [route, entryKey] of Object.entries(ROUTE_ENTRIES)) {
    if (Object.hasOwn(manifest, entryKey)) routes[route] = routeChunks(manifest, entryKey);
  }
  const budgets = Object.fromEntries(Object.entries(ROUTE_BUDGETS).filter(([route]) => route in routes));
  const results = evaluateBudgets(sizes, routes, budgets);

  const kb = (bytes) => bytes / 1024;
  const fmt = (v) => `${v.toFixed(0)} kB`;
  let failed = false;

  console.log('\nBundle budget report');
  console.log('─────────────────────────────────────────────────────────────');
  for (const { route, gzipKb, ok } of results) {
    const budget = budgets[route].gzipKb;
    if (!ok) failed = true;
    console.log(
      `${ok ? '✓' : '✗'} ${`${route}GzipKb`.padEnd(22)} ${fmt(gzipKb).padStart(9)} / ${fmt(budget).padEnd(9)} ` +
        (ok ? `(${fmt(budget - gzipKb)} headroom)` : `OVER by ${fmt(gzipKb - budget)}`),
    );
  }
  if (!('studio' in routes)) console.log('— studioGzipKb            (skipped: entry absent)');

  // Kept ceilings: raw initial payload and the largest single chunk.
  const initialFiles = [...(routes.initial ?? [])].filter((f) => sizes.has(f));
  const largest = jsFiles
    .map((f) => `assets/${f}`)
    .reduce((max, f) => (sizes.get(f).raw > sizes.get(max).raw ? f : max), `assets/${jsFiles[0]}`);
  const extra = {
    initialRawKb: { value: kb(initialFiles.reduce((acc, f) => acc + sizes.get(f).raw, 0)), budget: 2100 },
    largestChunkRawKb: { value: kb(sizes.get(largest).raw), budget: LARGEST_BUDGETS.largestChunkRawKb },
    largestChunkGzipKb: { value: kb(sizes.get(largest).gzip), budget: LARGEST_BUDGETS.largestChunkGzipKb },
  };
  for (const [key, { value, budget }] of Object.entries(extra)) {
    const ok = value <= budget;
    if (!ok) failed = true;
    console.log(
      `${ok ? '✓' : '✗'} ${key.padEnd(22)} ${fmt(value).padStart(9)} / ${fmt(budget).padEnd(9)} ` +
        (ok ? `(${fmt(budget - value)} headroom)` : `OVER by ${fmt(value - budget)}`),
    );
  }
  console.log('─────────────────────────────────────────────────────────────');
  console.log(`initial chunks: ${initialFiles.length}, total JS chunks: ${jsFiles.length}, largest: ${largest}\n`);

  if (failed) {
    console.error('✗ Bundle budget exceeded. Split the chunk or tighten code — do not raise the budget to pass.');
    process.exit(1);
  }
  console.log('✓ All bundle budgets satisfied.');
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(resolve(entry)).href) main();
