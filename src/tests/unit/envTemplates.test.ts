// @vitest-environment node
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Environment-definition contract (WS-01 remainder): the four templates
 * (base/local/staging/production) share one key set, carry the pinned
 * canonical origins, and document every variable application code reads
 * (`scripts/check-env.mjs` enforces the same census as a CI preflight).
 */

const TEMPLATES = ['.env.example', '.env.staging.example', '.env.production.example', '.env.local.example'];
const ENV_BUILTINS = new Set(['DEV', 'PROD', 'MODE', 'SSR', 'BASE_URL']);

function parseTemplate(name: string): Map<string, string> {
  const entries = new Map<string, string>();
  for (const line of readFileSync(path.resolve(name), 'utf8').split('\n')) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    entries.set(match[1], value);
  }
  return entries;
}

const parsed = new Map(TEMPLATES.map((name) => [name, parseTemplate(name)]));

function envReadsIn(filePath: string): Set<string> {
  const text = readFileSync(filePath, 'utf8');
  const reads = new Set<string>();
  const patterns = [
    /process\.env\.([A-Za-z_][A-Za-z0-9_]*)/g,
    /import\.meta\.env\.([A-Za-z_][A-Za-z0-9_]*)/g,
    /process\.env\[['"]([A-Za-z_][A-Za-z0-9_]*)['"]\]/g,
  ];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) reads.add(match[1]);
  }
  for (const match of text.matchAll(/\{\s*([^}]*)\}\s*=\s*(?:process\.env|import\.meta\.env)\b/g)) {
    for (const part of match[1].split(',')) {
      const name = part.split(/[:=]/)[0].trim();
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) reads.add(name);
    }
  }
  return reads;
}

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'tests') continue;
      out.push(...walk(full));
    } else if (/\.(ts|tsx|js|jsx|mjs|mts)$/.test(entry.name) && !/\.test\.(ts|tsx|js|jsx)$/.test(entry.name) && !/\.d\.ts$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe('environment templates', () => {
  it('all four templates exist and share one identical key set', () => {
    const keySets = TEMPLATES.map((name) => [...(parsed.get(name)?.keys() ?? [])].sort().join('|'));
    for (const name of TEMPLATES) expect(parsed.get(name)?.size).toBeGreaterThan(0);
    expect(new Set(keySets).size).toBe(1);
  });

  it('documents PREVIEW_FRAME_ANCESTORS (read by server/core/frameAncestors)', () => {
    for (const name of TEMPLATES) expect(parsed.get(name)?.has('PREVIEW_FRAME_ANCESTORS'), name).toBe(true);
  });

  it('pins the canonical origins per environment', () => {
    expect(parsed.get('.env.production.example')?.get('APP_ORIGIN')).toBe('https://www.catalystlab.tech');
    expect(parsed.get('.env.staging.example')?.get('APP_ORIGIN')).toBe('https://staging.catalystlab.tech');
    expect(parsed.get('.env.example')?.get('APP_ORIGIN')).toBe('');
  });

  it('gives local development its own dev-shaped definitions', () => {
    const local = parsed.get('.env.local.example');
    expect(local?.get('NODE_ENV')).toBe('development');
    expect(local?.get('LOG_LEVEL')).toBe('debug');
    expect(local?.get('AGENT_STUDIO_ENABLED')).toBe('1');
    expect(local?.get('APP_ORIGIN')).toBe('http://localhost:3000');
    expect(local?.get('HOST')).toBe('127.0.0.1');
  });

  it('documents every environment variable application code reads (census)', () => {
    const census = new Set<string>();
    for (const root of ['server.ts', 'server', 'src', 'workers']) {
      const abs = path.resolve(root);
      if (!existsSync(abs)) continue;
      const files = statSync(abs).isFile() ? [abs] : walk(abs);
      for (const file of files) for (const name of envReadsIn(file)) census.add(name);
    }
    const documented = new Set(parsed.get('.env.example')?.keys());
    const undocumented = [...census]
      .filter((name) => !documented.has(name) && !ENV_BUILTINS.has(name))
      .sort();
    expect(undocumented).toEqual([]);
    // Sanity: the census actually sees the known runtime surface.
    expect(census.has('DATABASE_URL')).toBe(true);
    expect(census.has('PREVIEW_FRAME_ANCESTORS')).toBe(true);
  });
});
