// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { auditCredential, credentialHygienePassed, EXPECTED_CI_TOKEN_NAME, inspectTokenDetail, INTENDED_PERMISSIONS, LEGACY_TOKEN_ID, PHASE1_ACCOUNT_ID, PHASE1_REFERENCE_RUN, PHASE1_ZONE_ID, routingProofIssues, type RotationProof } from '../../../scripts/phase1-credential';

const CI = 'ci-token-fixture';
const NOW = new Date('2030-01-01T12:00:00Z');
const FUTURE = '2030-04-01T12:00:00.000Z';
const scopes = ['Workers Routes Write', 'DNS Write', 'Workers Scripts Write', 'Zone Read', 'SSL and Certificates Read'];
const accountResource = `com.cloudflare.api.account.${PHASE1_ACCOUNT_ID}`;
const zoneResource = `com.cloudflare.api.account.zone.${PHASE1_ZONE_ID}`;
const policy = (names = scopes) => [{ effect: 'allow', id: 'policy-fixture', permission_groups: names.map((name, index) => ({ id: `permission-${index}`, name })), resources: { [accountResource]: '*', [zoneResource]: '*' } }];
const ci = (extras: Record<string, unknown> = {}) => ({ id: CI, name: EXPECTED_CI_TOKEN_NAME, status: 'active', issued_on: NOW.toISOString(), last_used_on: '2026-12-27T12:42:00Z', policies: policy(), ...extras });
const legacy = (extras: Record<string, unknown> = {}) => ({ id: LEGACY_TOKEN_ID, name: 'raspy-wildflower-87d1', status: 'active', issued_on: '2026-10-30T23:27:33Z', ...extras });

function fake(options: { tokens?: Array<Record<string, unknown>>; detail?: Record<string, Record<string, unknown>>; verification?: Record<string, unknown>; listingStatus?: number; detailStatus?: number; updateStatus?: number; deleteStatus?: number; verificationStatus?: number; permissionNames?: Array<Record<string, unknown>> } = {}) {
  const tokens: Array<Record<string, unknown>> = options.tokens ?? [ci({ expires_on: FUTURE })];
  let current: Array<Record<string, unknown>> = structuredClone(tokens);
  let updated: Record<string, unknown> | undefined;
  const calls: Array<{ method: string; url: string; authorization?: string; body?: Record<string, unknown> }> = [];
  const response = (result: unknown, status = 200) => new Response(JSON.stringify(status >= 400 ? { success: false, errors: [{ code: 1000 }] } : { success: true, result }), { status });
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const headers = new Headers(init?.headers);
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : undefined;
    calls.push({ method, url, authorization: headers.get('Authorization') ?? undefined, ...(body ? { body } : {}) });
    if (url.endsWith('/user/tokens/verify') || url.endsWith(`/accounts/${PHASE1_ACCOUNT_ID}/tokens/verify`)) return response(options.verification ?? { id: CI, status: 'active' }, options.verificationStatus ?? 200);
    if (url.includes('/permission_groups')) return response(options.permissionNames ?? []);
    if (url.includes('/tokens?')) return response(current, options.listingStatus ?? 200);
    if (method === 'POST' && url.endsWith('/tokens')) {
      const temporary = { id: 'temporary-token', name: body?.name, status: 'active' };
      current.push(temporary);
      return response({ ...temporary, value: 'fixture-temporary-value' });
    }
    const id = url.split('/').at(-1)!;
    if (method === 'PUT') {
      if (options.updateStatus) return response(null, options.updateStatus);
      updated = body;
      current = current.map((item) => item.id === id ? { ...item, ...(body ?? {}) } : item);
      return response(current.find((item) => item.id === id));
    }
    if (method === 'DELETE') {
      if (options.deleteStatus) return response(null, options.deleteStatus);
      current = current.filter((item) => item.id !== id);
      return response({ id });
    }
    if (options.detailStatus) return response(null, options.detailStatus);
    return response(options.detail?.[id] ?? current.find((item) => item.id === id) ?? {});
  });
  return { fetcher, calls, get updated() { return updated; } };
}

const audit = (fixture: ReturnType<typeof fake>, options: { confirmation?: string; readToken?: string; writeToken?: string; token?: string; routingRunId?: string; routingProof?: RotationProof; runId?: string } = {}) => auditCredential({ token: options.token ?? 'fixture-routing', readToken: options.readToken ?? 'fixture-read', writeToken: options.writeToken, confirmation: options.confirmation, routingRunId: options.routingRunId, routingProof: options.routingProof, runId: options.runId, now: NOW, fetchImpl: fixture.fetcher });

const routingRun = '123456';
const proof = (credential: unknown): RotationProof => ({ run: { id: Number(routingRun), status: 'completed', conclusion: 'success', event: 'workflow_dispatch', path: '.github/workflows/phase1-live.yml' }, credential, acceptance: { status: 'passed', accountId: PHASE1_ACCOUNT_ID, zoneId: PHASE1_ZONE_ID, dnsRecords: 12, workerRoutes: 4, health: ['deploy-api', 'webhook-in', 'oauth-callback', 'tenant-router'].map((worker) => ({ worker, status: 200 })), certificates: Object.fromEntries(['anything', 'api', 'hooks', 'auth'].map((host) => [host, { authorized: true, subjectAltName: 'DNS:catalystlab.tech, DNS:*.catalystlab.tech' }])), marketing: { 'catalystlab.tech': { status: 200 }, 'www.catalystlab.tech': { status: 200 } }, deeper: { http: '000' } } });

describe('Phase 1 CI credential hygiene', () => {
  it('inspects exact token detail without counting the global permission catalog as grants', async () => {
    const target = 'candidate-fixture';
    const groups = scopes.map((name, index) => ({ id: `permission-${index}`, name }));
    const detail = { id: target, name: EXPECTED_CI_TOKEN_NAME, status: 'active', issued_on: NOW.toISOString(), expires_on: null, policies: [
      { effect: 'allow', permission_groups: [groups[2]], resources: { [accountResource]: '*' } },
      { effect: 'allow', permission_groups: [groups[0], groups[1], groups[3], groups[4]], resources: { [zoneResource]: '*' } },
    ] };
    const catalog = [...groups, ...Array.from({ length: 392 }, (_value, index) => ({ id: `catalog-${index}`, name: `Catalog only ${index}` }))];
    const fixture = fake({ detail: { [target]: detail }, permissionNames: catalog });
    const result = await inspectTokenDetail({ token: 'fixture-routing', readToken: 'fixture-read', tokenId: target, includeCatalog: true, fetchImpl: fixture.fetcher });
    expect(result).toMatchObject({ status: 'passed', endpoint: `/accounts/${PHASE1_ACCOUNT_ID}/tokens/${target}`, credential: 'separate-read', token: { id: target, name: EXPECTED_CI_TOKEN_NAME, status: 'active', expiryField: 'null', policyCount: 2, groupCount: 5 }, catalog: { endpoint: `/accounts/${PHASE1_ACCOUNT_ID}/tokens/permission_groups`, status: 'passed', groupCount: 397 } });
    expect(result.token?.policies).toEqual([
      { effect: 'allow', groupCount: 1, groups: [groups[2]], resourcesType: 'object', resources: { [accountResource]: '*' } },
      { effect: 'allow', groupCount: 4, groups: [groups[0], groups[1], groups[3], groups[4]], resourcesType: 'object', resources: { [zoneResource]: '*' } },
    ]);
    expect(fixture.calls.every((call) => call.method === 'GET')).toBe(true);
    expect(fixture.calls.find((call) => call.url.endsWith(`/tokens/${target}`))).toMatchObject({ authorization: 'Bearer fixture-read' });
    expect(fixture.calls.find((call) => call.url.endsWith('/permission_groups'))).toMatchObject({ authorization: 'Bearer fixture-read' });
    expect(JSON.stringify(result)).not.toMatch(/fixture-routing|fixture-read|Catalog only/);
  });

  it('reports 397 grants when the exact token detail itself contains 397, independently of catalog size', async () => {
    const target = 'broad-fixture';
    const groups = Array.from({ length: 397 }, (_value, index) => ({ id: `grant-${index}`, name: `Grant ${index}` }));
    const fixture = fake({ detail: { [target]: { id: target, name: EXPECTED_CI_TOKEN_NAME, status: 'active', policies: [{ effect: 'allow', permission_groups: groups, resources: { 'com.cloudflare.api.account.*': '*' } }] } }, permissionNames: [{ id: 'catalog-only', name: 'Catalog only' }] });
    const result = await inspectTokenDetail({ token: 'fixture-routing', tokenId: target, includeCatalog: true, fetchImpl: fixture.fetcher });
    expect(result).toMatchObject({ status: 'passed', credential: 'ci-self', token: { policyCount: 1, groupCount: 397, expiryField: 'absent' }, catalog: { status: 'passed', groupCount: 1 } });
    expect(result.token?.policies[0].groups).toHaveLength(397);
    expect(result.token?.policies[0].resources).toEqual({ 'com.cloudflare.api.account.*': '*' });
    expect(fixture.calls.every((call) => call.method === 'GET')).toBe(true);
  });

  it('reports raw and distinct grant counts separately when policies repeat a permission', async () => {
    const target = 'duplicate-fixture';
    const group = { id: 'same-id', name: 'Same permission' };
    const fixture = fake({ detail: { [target]: { id: target, policies: [{ permission_groups: [group] }, { permission_groups: [group] }] } } });
    const result = await inspectTokenDetail({ token: 'fixture-routing', tokenId: target, fetchImpl: fixture.fetcher });
    expect(result.token).toMatchObject({ policyCount: 2, groupCount: 2, uniqueGroupIdCount: 1, uniqueGroupNameCount: 1 });
  });

  it('preserves non-string resource selectors from exact token detail rather than reporting an empty object', async () => {
    const target = 'nested-resource-fixture';
    const resources = { 'com.cloudflare.api.account.zone.*': { '*': '*' } };
    const fixture = fake({ detail: { [target]: { id: target, policies: [{ permission_groups: [{ id: 'zone-read', name: 'Zone Read' }], resources }] } } });
    const result = await inspectTokenDetail({ token: 'fixture-routing', tokenId: target, fetchImpl: fixture.fetcher });
    expect(result.token?.policies[0]).toMatchObject({ resourcesType: 'object', resources });
  });

  it('identifies CI from its verified ID, enumerates the five permissions and records explicit expiry', async () => {
    const fixture = fake();
    const result = await audit(fixture);
    expect(result.status).toBe('passed');
    expect(result.identity).toMatchObject({ method: 'verify', id: CI, name: EXPECTED_CI_TOKEN_NAME });
    expect(result.ci).toMatchObject({ id: CI, expiryState: 'explicit', expiresOn: FUTURE });
    expect(result.scopeComparison).toEqual({ intended: INTENDED_PERMISSIONS, actual: scopes.toSorted(), missing: [], extra: [] });
    expect(credentialHygienePassed(result, NOW)).toBe(true);
    expect(fixture.calls[0]).toMatchObject({ method: 'GET', authorization: 'Bearer fixture-read' });
    expect(fixture.calls.find((call) => call.url.endsWith('/tokens/verify'))).toMatchObject({ authorization: 'Bearer fixture-routing' });
    expect(fixture.calls.every((call) => call.method === 'GET')).toBe(true);
  });

  it.each([undefined, null])('treats omitted or null expires_on as no expiry set, never a derived date (%s)', async (expiry) => {
    const fixture = fake({ tokens: [ci({ ...(expiry === undefined ? {} : { expires_on: expiry }) })] });
    const result = await audit(fixture);
    expect(result.status).toBe('open');
    expect(result.ci).toMatchObject({ expiryState: 'none', expiryField: expiry === null ? 'null' : 'absent' });
    expect(result.ci?.expiresOn).toBeUndefined();
    expect(result.issues).toContain('The CI token has no expiry set; set an explicit 90-day expiry.');
    expect(JSON.stringify(result)).not.toMatch(/derivedExpiry|provisionalExpiry/);
    expect(credentialHygienePassed(result, NOW)).toBe(false);
  });

  it('does not assume the legacy ID is CI and records its omitted expiry separately', async () => {
    const fixture = fake({ tokens: [ci({ expires_on: FUTURE }), legacy()] });
    const result = await audit(fixture);
    expect(result.ci?.id).toBe(CI);
    expect(result.legacy).toMatchObject({ id: LEGACY_TOKEN_ID, expiryState: 'none', expiryField: 'absent' });
    expect(result.warnings).toEqual([expect.stringContaining('Legacy token raspy-wildflower-87d1 remains active during zero-downtime rotation')]);
    expect(result.status).toBe('passed');
    expect(credentialHygienePassed(result, NOW)).toBe(true);
    expect(fixture.calls.every((call) => call.method === 'GET')).toBe(true);
  });

  it('identifies legacy as CI if verification says so and never revokes it', async () => {
    const fixture = fake({ tokens: [legacy({ expires_on: FUTURE, policies: policy(), last_used_on: '2026-12-27T12:42:00Z' })], verification: { id: LEGACY_TOKEN_ID, status: 'active' } });
    const result = await audit(fixture, { confirmation: 'APPLY', writeToken: 'fixture-write' });
    expect(result.identity.id).toBe(LEGACY_TOKEN_ID);
    expect(result.ci?.name).toBe('raspy-wildflower-87d1');
    expect(result.status).toBe('open');
    expect(result.issues).toEqual(expect.arrayContaining([expect.stringContaining('must be replaced, not edited in place')]));
    expect(fixture.calls.some((call) => call.method === 'DELETE')).toBe(false);
  });

  it('matches the reference GitHub run when direct verification is unavailable, without assuming the token name', async () => {
    const fixture = fake({ tokens: [ci({ name: 'actual-name', expires_on: FUTURE })], verificationStatus: 401 });
    const result = await audit(fixture);
    expect(result.identity).toMatchObject({ method: 'last-used', id: CI, name: 'actual-name' });
    expect(result.referenceMatches).toEqual([{ id: CI, name: 'actual-name', lastUsedOn: '2026-12-27T12:42:00.000Z' }]);
    expect(result.status).toBe('open');
    expect(credentialHygienePassed(result, NOW)).toBe(false);
  });

  it('does not identify a token or revoke anything when no token matches the reference run', async () => {
    const fixture = fake({ tokens: [legacy({ last_used_on: '2026-12-01T12:00:00Z' })], verificationStatus: 401 });
    const result = await audit(fixture, { confirmation: 'APPLY', writeToken: 'fixture-write' });
    expect(result.identity).toMatchObject({ possibleUserApiKey: true });
    expect(result.ci).toBeUndefined();
    expect(result.issues).toEqual(expect.arrayContaining([expect.stringContaining('may be a User API Key or user-owned token'), expect.stringContaining('No credential mutation was attempted')]));
    expect(fixture.calls.every((call) => call.method === 'GET')).toBe(true);
  });

  it('refuses ambiguous reference matches and does not use an unverified ID to revoke', async () => {
    const fixture = fake({ tokens: [ci({ expires_on: FUTURE }), legacy({ last_used_on: '2026-12-27T12:42:00Z' })], verificationStatus: 401 });
    const result = await audit(fixture, { confirmation: 'APPLY', writeToken: 'fixture-write' });
    expect(result.identity.id).toBeUndefined();
    expect(result.issues).toEqual(expect.arrayContaining([expect.stringContaining('Multiple account tokens'), expect.stringContaining('No credential mutation was attempted')]));
    expect(fixture.calls.every((call) => call.method === 'GET')).toBe(true);
  });

  it('never uses the routing token for listing but can read its own verified ID when the throwaway is absent', async () => {
    const fixture = fake();
    const result = await auditCredential({ token: 'fixture-routing', now: NOW, fetchImpl: fixture.fetcher });
    expect(result.readTokenAvailable).toBe(false);
    expect(result.listing).toMatchObject({ attempted: false, status: 'not-attempted', reason: expect.stringContaining('separate CLOUDFLARE_TOKEN_READ_API_TOKEN') });
    expect(result.verification.id).toBe(CI);
    expect(result.ci?.name).toBe(EXPECTED_CI_TOKEN_NAME);
    expect(result.detail).toEqual({ endpoint: `/accounts/${PHASE1_ACCOUNT_ID}/tokens/${CI}`, credential: 'ci-self', policyCount: 1, groupCount: 5, catalogUsed: false });
    expect(result.status).toBe('passed');
    expect(fixture.calls.some((call) => call.url.includes('/tokens?'))).toBe(false);
    expect(fixture.calls.find((call) => call.url.endsWith(`/tokens/${CI}`))).toMatchObject({ authorization: 'Bearer fixture-routing' });
  });

  it('reports verification ID even when listing and self-detail permission are unavailable; no false CI name or expiry', async () => {
    const fixture = fake({ listingStatus: 403, detailStatus: 403 });
    const result = await audit(fixture);
    expect(result.status).toBe('blocked');
    expect(result.verification.id).toBe(CI);
    expect(result.identity.id).toBe(CI);
    expect(result.ci).toBeUndefined();
    expect(result.issues).toEqual(expect.arrayContaining([expect.stringContaining('Account token listing failed'), expect.stringContaining('name and scopes still require')]));
    expect(fixture.calls.some((call) => call.url.endsWith('/tokens/verify'))).toBe(true);
  });

  it('requires a separate write credential and exact APPLY; routing permission is never broadened', async () => {
    const fixture = fake({ tokens: [ci(), legacy()] });
    const noWrite = await audit(fixture, { confirmation: 'APPLY' });
    expect(noWrite.mutation.errors).toEqual([expect.stringContaining('separate CLOUDFLARE_TOKEN_WRITE_API_TOKEN')]);
    expect(fixture.calls.every((call) => call.method === 'GET')).toBe(true);
    const wrong = await audit(fixture, { confirmation: 'apply', writeToken: 'fixture-write' });
    expect(wrong.issues).toEqual([expect.stringContaining('exactly APPLY')]);
    const same = await audit(fixture, { confirmation: 'APPLY', writeToken: 'fixture-routing' });
    expect(same.mutation.errors).toEqual([expect.stringContaining('separate CLOUDFLARE_TOKEN_WRITE_API_TOKEN')]);
  });

  it('sets 90 days from the operation, preserves scopes/resources and keeps the legacy token until routing proof', async () => {
    const fixture = fake({ tokens: [ci(), legacy()] });
    const result = await audit(fixture, { confirmation: 'APPLY', writeToken: 'fixture-write' });
    expect(result.status).toBe('passed');
    expect(result.ci?.expiresOn).toBe('2030-04-01T12:00:00.000Z');
    expect(result.legacy?.id).toBe(LEGACY_TOKEN_ID);
    expect(result.mutation.actions).toEqual([expect.stringContaining('90 days')]);
    expect(fixture.updated).toMatchObject({ name: EXPECTED_CI_TOKEN_NAME, expires_on: '2030-04-01T12:00:00Z', policies: [{ effect: 'allow', permission_groups: scopes.map((_name, index) => ({ id: `permission-${index}` })), resources: policy()[0].resources }] });
    expect(fixture.updated?.policies).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: 'policy-fixture' })]));
    expect(fixture.calls.filter((call) => call.method !== 'GET')).toEqual([expect.objectContaining({ method: 'PUT', authorization: 'Bearer fixture-write', url: expect.stringContaining(CI) })]);
  });

  it('does not revoke when a unique last-used match has an unverified, different name', async () => {
    const fixture = fake({ tokens: [ci({ name: 'another-name', expires_on: FUTURE }), legacy()], verificationStatus: 401 });
    const result = await audit(fixture, { confirmation: 'APPLY', writeToken: 'fixture-write' });
    expect(result.status).toBe('open');
    expect(result.legacy?.id).toBe(LEGACY_TOKEN_ID);
    expect(fixture.calls.some((call) => call.method === 'DELETE')).toBe(false);
  });

  it('does not mutate when policies cannot be preserved and does not revoke after a failed expiry update', async () => {
    const fixture = fake({ tokens: [ci({ policies: [] }), legacy()] });
    const result = await audit(fixture, { confirmation: 'APPLY', writeToken: 'fixture-write' });
    expect(result.mutation.errors).toEqual([expect.stringContaining('refusing to update expiry')]);
    expect(fixture.calls.every((call) => call.method === 'GET')).toBe(true);
  });

  it('rejects invalid expiry data and extra/missing scopes without silently changing them', async () => {
    const invalid = fake({ tokens: [ci({ expires_on: '2030-02-30T12:00:00Z' })] });
    expect((await audit(invalid)).status).toBe('blocked');
    const extra = fake({ tokens: [ci({ expires_on: FUTURE, policies: policy([...scopes.slice(1), 'Account API Tokens Write']) })] });
    const result = await audit(extra);
    expect(result.scopeComparison?.missing).toEqual(['Zone → Workers Routes → Edit']);
    expect(result.scopeComparison?.extra).toEqual(['Account API Tokens Write']);
    expect(result.warnings).toEqual([expect.stringContaining('1 missing; 1 extra')]);
    expect(result.status).toBe('open');
    expect(credentialHygienePassed(result, NOW)).toBe(false);
  });

  it('can set self-expiry with an existing verified Account API Tokens Write permission without broadening scopes', async () => {
    const fixture = fake({ tokens: [ci({ policies: policy([...scopes, 'Account API Tokens Write']) })] });
    const result = await auditCredential({ token: 'fixture-routing', confirmation: 'APPLY', now: NOW, fetchImpl: fixture.fetcher });
    expect(result.mutation.selfWriteAvailable).toBe(true);
    expect(result.mutation.actions).toEqual([expect.stringContaining('existing verified Account API Tokens Write permission without changing scopes')]);
    expect(result.status).toBe('open');
    expect(result.replacement?.scopes).toBe(false);
    expect(fixture.calls.filter((call) => call.method === 'PUT')).toEqual([expect.objectContaining({ authorization: 'Bearer fixture-routing' })]);
    expect(fixture.calls.some((call) => call.method === 'DELETE')).toBe(false);
  });

  it('creates and revokes a read-only throwaway for listing without exposing its value', async () => {
    const fixture = fake({ tokens: [ci({ expires_on: FUTURE, policies: policy([...scopes, 'Account API Tokens Read', 'Account API Tokens Write']) })] });
    const result = await auditCredential({ token: 'fixture-routing', confirmation: 'APPLY', runId: 'fixture-run', now: NOW, fetchImpl: fixture.fetcher });
    expect(result.listing.status).toBe('passed');
    expect(result.throwaway).toEqual({ attempted: true, created: true, revoked: true, id: 'temporary-token', name: 'clab-phase1-read-fixture-run' });
    expect(result.referenceMatches).toEqual([{ id: CI, name: EXPECTED_CI_TOKEN_NAME, lastUsedOn: '2026-12-27T12:42:00.000Z' }]);
    expect(JSON.stringify(result)).not.toContain('fixture-temporary-value');
    expect(fixture.calls.find((call) => call.method === 'POST')).toMatchObject({ authorization: 'Bearer fixture-routing', body: { policies: [{ effect: 'allow', permission_groups: [{ id: 'permission-5' }], resources: { [`com.cloudflare.api.account.${PHASE1_ACCOUNT_ID}`]: '*' } }] } });
    expect(fixture.calls.find((call) => call.url.includes('/tokens?'))).toMatchObject({ authorization: 'Bearer fixture-temporary-value' });
    expect(fixture.calls.find((call) => call.method === 'DELETE')).toMatchObject({ authorization: 'Bearer fixture-routing', url: expect.stringContaining('temporary-token') });
  });

  it('revokes the throwaway even when its listing fails', async () => {
    const fixture = fake({ tokens: [ci({ expires_on: FUTURE, policies: policy([...scopes, 'Account API Tokens Read', 'Account API Tokens Write']) })], listingStatus: 403 });
    const result = await auditCredential({ token: 'fixture-routing', confirmation: 'APPLY', now: NOW, fetchImpl: fixture.fetcher });
    expect(result.throwaway).toMatchObject({ attempted: true, created: true, revoked: true });
    expect(result.issues).toEqual(expect.arrayContaining([expect.stringContaining('Temporary Account API Tokens Read listing failed')]));
    expect(fixture.calls.some((call) => call.method === 'DELETE')).toBe(true);
  });

  it('resolves permission IDs from the catalog without adding its unrelated 392 groups to token grants', async () => {
    const unnamed = policy().map((item) => ({ ...item, permission_groups: item.permission_groups.map(({ id }) => ({ id })) }));
    const catalog = [...scopes.map((name, index) => ({ id: `permission-${index}`, name })), ...Array.from({ length: 392 }, (_value, index) => ({ id: `catalog-${index}`, name: `Catalog only ${index}` }))];
    const fixture = fake({ tokens: [ci({ expires_on: FUTURE, policies: unnamed })], permissionNames: catalog });
    const result = await audit(fixture);
    expect(result.status).toBe('passed');
    expect(result.scopeComparison?.actual).toEqual(scopes.toSorted());
    expect(result.detail).toMatchObject({ endpoint: `/accounts/${PHASE1_ACCOUNT_ID}/tokens/${CI}`, credential: 'separate-read', policyCount: 1, groupCount: 5, catalogUsed: true });
  });

  it('requires exact account/zone resources and rejects wildcard, wrong-zone and missing account selectors', async () => {
    const wrong = fake({ tokens: [ci({ expires_on: FUTURE, policies: [{ ...policy()[0], resources: { 'com.cloudflare.api.account.zone.*': '*', [accountResource]: '*' } }] })] });
    const wrongResult = await audit(wrong);
    expect(wrongResult.replacement?.resources).toBe(false);
    expect(wrongResult.issues).toEqual(expect.arrayContaining([expect.stringContaining('not restricted'), expect.stringContaining('must target only zone catalystlab.tech')]));
    const missingAccount = fake({ tokens: [ci({ expires_on: FUTURE, policies: [{ ...policy()[0], resources: { [zoneResource]: '*' } }] })] });
    expect((await audit(missingAccount)).issues).toEqual(expect.arrayContaining([expect.stringContaining('Workers Scripts Edit must target only account')]));
    const split = fake({ tokens: [ci({ expires_on: FUTURE, policies: [
      { effect: 'allow', permission_groups: policy()[0].permission_groups.filter((group) => group.name !== 'Workers Scripts Write'), resources: { [zoneResource]: '*' } },
      { effect: 'allow', permission_groups: policy()[0].permission_groups.filter((group) => group.name === 'Workers Scripts Write'), resources: { [accountResource]: '*' } },
    ] })] });
    expect((await audit(split)).status).toBe('passed');
  });

  it('accepts an exact zone selector nested under the account, as returned by Cloudflare token detail', async () => {
    const split = fake({ tokens: [ci({ expires_on: FUTURE, policies: [
      { effect: 'allow', permission_groups: policy()[0].permission_groups.filter((group) => group.name === 'Workers Scripts Write'), resources: { [accountResource]: '*' } },
      { effect: 'allow', permission_groups: policy()[0].permission_groups.filter((group) => group.name !== 'Workers Scripts Write'), resources: { [accountResource]: { [zoneResource]: '*' } } },
    ] })] });
    const result = await audit(split);
    expect(result.status).toBe('passed');
    expect(result.replacement?.resources).toBe(true);
    const wildcard = fake({ tokens: [ci({ expires_on: FUTURE, policies: [
      { effect: 'allow', permission_groups: policy()[0].permission_groups.filter((group) => group.name === 'Workers Scripts Write'), resources: { [accountResource]: '*' } },
      { effect: 'allow', permission_groups: policy()[0].permission_groups.filter((group) => group.name !== 'Workers Scripts Write'), resources: { [accountResource]: { 'com.cloudflare.api.account.zone.*': '*' } } },
    ] })] });
    expect((await audit(wildcard)).replacement?.resources).toBe(false);
  });

  it('counts a same-name permission at the wrong scope as extra and accepts explicit correct scope names', async () => {
    const wrong = fake({ tokens: [ci({ expires_on: FUTURE, policies: policy([...scopes, 'Account: SSL and Certificates Read']) })] });
    const result = await audit(wrong);
    expect(result.scopeComparison?.extra).toEqual(['Account: SSL and Certificates Read']);
    expect(result.replacement?.scopes).toBe(false);
    const explicit = fake({ tokens: [ci({ expires_on: FUTURE, policies: policy(['Zone: Workers Routes Write', 'Zone: DNS Write', 'Account: Workers Scripts Write', 'Zone: Zone Read', 'Zone: SSL and Certificates Read']) })] });
    expect((await audit(explicit)).status).toBe('passed');
  });

  it('requires 90 days from issuance, not merely any future expiry', async () => {
    const short = fake({ tokens: [ci({ expires_on: '2030-01-31T12:00:00Z' })] });
    const result = await audit(short);
    expect(result.replacement?.expiry).toBe(false);
    expect(result.issues).toEqual(expect.arrayContaining([expect.stringContaining('explicit 90-day expiry from issuance')]));
    expect(credentialHygienePassed(result, NOW)).toBe(false);
  });

  it('never revokes without a matching successful routing run and the exact replacement ID', async () => {
    const fixture = fake({ tokens: [ci({ expires_on: FUTURE }), legacy()] });
    const current = await audit(fixture, { confirmation: 'APPLY', writeToken: 'fixture-write' });
    expect(current.legacy?.id).toBe(LEGACY_TOKEN_ID);
    expect(fixture.calls.some((call) => call.method === 'DELETE')).toBe(false);
    const missing = await audit(fixture, { confirmation: 'APPLY', writeToken: 'fixture-write', routingRunId: routingRun });
    expect(missing.mutation.errors).toEqual([expect.stringContaining('downloaded evidence')]);
    expect(fixture.calls.some((call) => call.method === 'DELETE')).toBe(false);
    const matching = await audit(fake(), { runId: routingRun });
    const wrong = await audit(fixture, { confirmation: 'APPLY', writeToken: 'fixture-write', routingRunId: routingRun, routingProof: proof({ ...matching, ci: { ...matching.ci, id: 'another-token' } }) });
    expect(wrong.mutation.errors).toEqual([expect.stringContaining('exact replacement CI credential')]);
    expect(fixture.calls.some((call) => call.method === 'DELETE')).toBe(false);
  });

  it('revokes only after a successful Phase 1 run proves all seven criteria with the same replacement', async () => {
    const matching = await audit(fake(), { runId: routingRun });
    const evidence = proof(matching);
    expect(routingProofIssues(evidence, CI, routingRun, NOW)).toEqual([]);
    const failed = { ...evidence, acceptance: { ...(evidence.acceptance as Record<string, unknown>), deeper: { http: '404' } } };
    expect(routingProofIssues(failed, CI, routingRun, NOW)).toEqual([expect.stringContaining('deeper curl 000')]);
    const fixture = fake({ tokens: [ci({ expires_on: FUTURE }), legacy()] });
    const result = await audit(fixture, { confirmation: 'APPLY', writeToken: 'fixture-write', routingRunId: routingRun, routingProof: evidence });
    expect(result.status).toBe('passed');
    expect(result.mutation.revocationVerified).toBe(true);
    expect(result.legacy).toBeUndefined();
    expect(result.mutation.actions).toEqual([expect.stringContaining(`after Phase 1 routing run ${routingRun} passed 7/7`)]);
    expect(fixture.calls.filter((call) => call.method === 'DELETE')).toEqual([expect.objectContaining({ authorization: 'Bearer fixture-write', url: expect.stringContaining(LEGACY_TOKEN_ID) })]);
  });

  it('rejects stale, missing or mismatched hygiene evidence and wires separate guarded mutation in the credential workflow', async () => {
    const result = await audit(fake());
    expect(credentialHygienePassed({ ...result, status: 'open' }, NOW)).toBe(false);
    expect(credentialHygienePassed({ ...result, referenceRun: { id: 'wrong' } }, NOW)).toBe(false);
    expect(credentialHygienePassed({ ...result, ci: { ...result.ci, expiresOn: '2029-01-01T00:00:00.000Z' } }, NOW)).toBe(false);
    const workflow = readFileSync('.github/workflows/cloudflare-credential.yml', 'utf8');
    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).toContain('environment: Production');
    expect(workflow).toContain('PHASE1_CREDENTIAL_CONFIRMATION: ${{ inputs.confirm }}');
    expect(workflow).toContain('PHASE1_ROUTING_RUN_ID: ${{ inputs.routing_run_id }}');
    expect(workflow).toContain('gh run download "$ROUTING_RUN_ID"');
    expect(workflow).toContain('CLOUDFLARE_TOKEN_WRITE_API_TOKEN: ${{ secrets.CLOUDFLARE_TOKEN_WRITE_API_TOKEN }}');
    expect(workflow).toContain('token_id:');
    expect(workflow).toContain('PHASE1_TOKEN_ID: ${{ inputs.token_id }}');
    expect(workflow).toContain('npm run phase1:live -- token-detail');
    expect(workflow).toContain('npm run phase1:live -- credential');
    expect(workflow).toContain('phase1-credential-evidence');
    expect(workflow).toContain('token-detail.json');
    expect(workflow).not.toContain('wrangler deploy');
    expect(PHASE1_REFERENCE_RUN.id).toBe('52110077347');
  });
});
