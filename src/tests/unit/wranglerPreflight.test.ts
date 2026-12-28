import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script with no type declarations
import { checkDeployApiConfig, checkTenantRouterConfig, parseJsonc } from '../../../scripts/check-wrangler-preflight.mjs';

const UUID = '3f2a9c1e-7b4d-4e8a-9f10-2c5d6e7f8a9b';
const URL_OK = 'https://abcdefghij.supabase.co';
const db = { binding: 'DB', database_name: 'clab-control-plane', database_id: UUID };

const router = (overrides: Record<string, unknown> = {}) => ({
  vars: { ASSET_STORE: 'supabase', SUPABASE_URL: URL_OK },
  services: [{ binding: 'MARKETING', service: 'catalystlab' }],
  d1_databases: [db],
  ...overrides,
});
const api = (overrides: Record<string, unknown> = {}) => ({
  vars: { ASSET_STORE: 'supabase', SUPABASE_URL: URL_OK },
  d1_databases: [db],
  queues: { producers: [{ binding: 'PUBLISH_QUEUE', queue: 'clab-postdeploy' }], consumers: [{ queue: 'clab-postdeploy', max_batch_size: 1, max_retries: 3 }] },
  triggers: { crons: ['*/15 * * * *'] },
  ...overrides,
});

describe('tenant-router production pre-flight', () => {
  it('fails on the current repo state: no DB and no SUPABASE_URL', () => {
    const problems = checkTenantRouterConfig({ vars: { ASSET_STORE: 'supabase' }, services: [{ binding: 'MARKETING' }] });
    expect(problems.join(' ')).toContain('"DB"');
    expect(problems.join(' ')).toContain('SUPABASE_URL');
  });

  it('fails on a placeholder or non-UUID database_id', () => {
    for (const id of ['<d1-uuid>', 'REPLACE_ME', '00000000-0000-0000-0000-000000000000', 'not-a-uuid', '']) {
      expect(checkTenantRouterConfig(router({ d1_databases: [{ binding: 'DB', database_id: id }] })).length).toBeGreaterThan(0);
    }
  });

  it('fails on a placeholder or non-https SUPABASE_URL', () => {
    for (const url of ['<project-url>', 'http://abc.supabase.co', 'not a url', '']) {
      expect(checkTenantRouterConfig(router({ vars: { ASSET_STORE: 'supabase', SUPABASE_URL: url } })).join(' ')).toContain('SUPABASE_URL');
    }
  });

  it('passes with a real UUID, the project URL, the supabase store and MARKETING', () => {
    expect(checkTenantRouterConfig(router())).toEqual([]);
  });

  it('fails when ASSET_STORE is not supabase or MARKETING is missing', () => {
    expect(checkTenantRouterConfig(router({ vars: { ASSET_STORE: 'r2', SUPABASE_URL: URL_OK } }))).toHaveLength(1);
    expect(checkTenantRouterConfig(router({ services: [] }))).toHaveLength(1);
  });
});

describe('deploy-api production pre-flight', () => {
  it('passes with DB, the project URL, the queue producer and consumer, and a cron trigger', () => {
    expect(checkDeployApiConfig(api())).toEqual([]);
  });

  it('fails without the queue producer, the consumer, or the cron that drives the retry sweep', () => {
    expect(checkDeployApiConfig(api({ queues: undefined })).join(' ')).toContain('PUBLISH_QUEUE');
    expect(checkDeployApiConfig(api({ queues: { producers: [{ binding: 'PUBLISH_QUEUE', queue: 'clab-postdeploy' }], consumers: [] } })).join(' ')).toContain('consumers');
    expect(checkDeployApiConfig(api({ triggers: undefined })).join(' ')).toContain('triggers.crons');
  });

  it('rejects a local queue name in production', () => {
    expect(checkDeployApiConfig(api({ queues: { producers: [{ binding: 'PUBLISH_QUEUE', queue: 'clab-postdeploy-local' }], consumers: [{ queue: 'clab-postdeploy-local' }] } })).join(' ')).toContain('real production queue name');
  });

  it('fails on the current repo state', () => {
    expect(checkDeployApiConfig({ vars: { ASSET_STORE: 'supabase' } }).length).toBeGreaterThanOrEqual(4);
  });
});

describe('JSONC parsing', () => {
  it('parses comments and trailing commas without touching // inside strings', () => {
    expect(parseJsonc('{ // note\n "url": "https://x//y", /* block */ "a": [1,], }')).toEqual({ url: 'https://x//y', a: [1] });
  });
});
