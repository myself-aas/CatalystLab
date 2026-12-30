export interface ManifestChunk {
  file?: string;
  imports?: string[];
  dynamicImports?: string[];
  [key: string]: unknown;
}

export type ViteManifest = Record<string, ManifestChunk>;

/** JS files reachable from `entryKey` through static `imports` only (dynamic imports ignored, cycles safe). */
export function routeChunks(manifest: ViteManifest, entryKey: string): Set<string>;

/**
 * Gzip size per route in kB. A route's size excludes chunks already in `initial`.
 * `sizes` values are byte counts (`raw` / `gzip`); budgets are in gzip kB.
 */
export function evaluateBudgets(
  sizes: Map<string, { raw: number; gzip: number }>,
  routes: Record<string, Set<string>>,
  budgets: Record<string, { gzipKb: number }>,
): { route: string; gzipKb: number; ok: boolean }[];
