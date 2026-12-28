import { describe, expect, it } from 'vitest';
// @ts-expect-error — plain ESM script, typed by its exports at runtime
import { checkBindings } from '../../../scripts/check-worker-bindings.mjs';

const SHA = 'fc2614e7429618b381648712ef848f0668eb7ab2';
const build = { name: 'BUILD_SHA', type: 'plain_text', text: SHA };
const tenant = [build, { name: 'MARKETING', type: 'service' }, { name: 'ASSET_STORE', type: 'plain_text', text: 'supabase' }];

describe('pre-deploy binding assertion', () => {
  it('reproduces the live tenant-router failure: no DB and no Supabase URL', () => {
    const problems = checkBindings(tenant, 'tenant-router');
    expect(problems).toContain('DB is missing');
    expect(problems).toContain('SUPABASE_URL is missing');
  });

  it('passes a tenant-router with DB, Supabase URL and no write key', () => {
    const complete = [...tenant, { name: 'DB', type: 'd1' }, { name: 'SUPABASE_URL', type: 'plain_text', text: 'https://example.supabase.co' }];
    expect(checkBindings(complete, 'tenant-router', { expectedSha: SHA })).toEqual([]);
  });

  it('fails when the write key is bound to the router, even alongside everything else', () => {
    const leaked = [...tenant, { name: 'DB', type: 'd1' }, { name: 'SUPABASE_URL', type: 'plain_text', text: 'https://x.supabase.co' }, { name: 'SUPABASE_ASSET_WRITE_KEY', type: 'secret_text' }];
    expect(checkBindings(leaked, 'tenant-router')).toEqual(['SUPABASE_ASSET_WRITE_KEY must not be bound to tenant-router']);
  });

  it('checks the build SHA against an expected value and rejects malformed SHAs', () => {
    expect(checkBindings(tenant, 'webhook-in', { expectedSha: 'a'.repeat(40) })).toEqual([`BUILD_SHA is ${SHA}, expected ${'a'.repeat(40)}`]);
    expect(checkBindings([{ name: 'BUILD_SHA', type: 'plain_text', text: 'short' }], 'webhook-in')).toEqual(['BUILD_SHA must be a plain_text 40-character hex SHA']);
  });

  it('requires the right binding type, not just the name', () => {
    const wrongType = [...tenant, { name: 'DB', type: 'kv_namespace' }, { name: 'SUPABASE_URL', type: 'plain_text', text: 'https://x.supabase.co' }];
    expect(checkBindings(wrongType, 'tenant-router')).toEqual(['DB has type kv_namespace, expected d1']);
  });

  it('requires the write key as a secret on deploy-api, not as plain text', () => {
    const deploy = [build, { name: 'DB', type: 'd1' }, { name: 'PUBLISH_QUEUE', type: 'queue' }, { name: 'SUPABASE_URL', type: 'plain_text', text: 'https://x.supabase.co' }, { name: 'SUPABASE_PUBLISHABLE_KEY', type: 'plain_text', text: 'sb_publishable_x' }];
    expect(checkBindings(deploy, 'deploy-api')).toEqual(['SUPABASE_ASSET_WRITE_KEY is missing']);
    expect(checkBindings([...deploy, { name: 'SUPABASE_ASSET_WRITE_KEY', type: 'plain_text', text: 'x' }], 'deploy-api')).toEqual(['SUPABASE_ASSET_WRITE_KEY has type plain_text, expected secret_text']);
    expect(checkBindings([...deploy, { name: 'SUPABASE_ASSET_WRITE_KEY', type: 'secret_text' }], 'deploy-api')).toEqual([]);
  });

  it('rejects an unknown worker name', () => {
    expect(checkBindings(tenant, 'nope')).toEqual(['unknown worker: nope']);
  });
});
