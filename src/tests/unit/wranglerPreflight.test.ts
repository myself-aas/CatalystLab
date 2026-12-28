import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script with no type declarations
import { checkTenantRouterConfig, parseJsonc } from '../../../scripts/check-wrangler-preflight.mjs';

const UUID = '3f2a9c1e-7b4d-4e8a-9f10-2c5d6e7f8a9b';
const base = (db?: unknown) => ({
  vars: { ASSET_STORE: 'supabase' },
  services: [{ binding: 'MARKETING', service: 'catalystlab' }],
  ...(db === undefined ? {} : { d1_databases: [db] }),
});

describe('tenant-router wrangler pre-flight', () => {
  it('fails when the production config does not bind DB at all (the current repo state)', () => {
    expect(checkTenantRouterConfig(base())).toEqual([expect.stringContaining('no d1_databases entry')]);
  });

  it('fails on a placeholder or non-UUID database_id', () => {
    for (const id of ['<d1-uuid>', 'REPLACE_ME', '00000000-0000-0000-0000-000000000000', 'not-a-uuid', '']) {
      expect(checkTenantRouterConfig(base({ binding: 'DB', database_id: id })).length).toBeGreaterThan(0);
    }
  });

  it('passes with a real UUID, the supabase store and MARKETING', () => {
    expect(checkTenantRouterConfig(base({ binding: 'DB', database_id: UUID }))).toEqual([]);
  });

  it('fails when ASSET_STORE is not supabase or MARKETING is missing', () => {
    expect(checkTenantRouterConfig({ ...base({ binding: 'DB', database_id: UUID }), vars: { ASSET_STORE: 'r2' } })).toHaveLength(1);
    expect(checkTenantRouterConfig({ ...base({ binding: 'DB', database_id: UUID }), services: [] })).toHaveLength(1);
  });

  it('parses JSONC comments and trailing commas without touching // inside strings', () => {
    const parsed = parseJsonc('{ // note\n "url": "https://x//y", /* block */ "a": [1,], }');
    expect(parsed).toEqual({ url: 'https://x//y', a: [1] });
  });
});
