// @vitest-environment node
import { createHash, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createAgentTestDb, type AgentTestDb } from '../helpers/agentDb';
import { OutboundUrlError, validateOutboundUrl } from '../../../server/agents/outboundUrl';
import {
  createLiveProviderAdapter,
  createMockProviderAdapter,
  ProviderCallbackError,
  ProviderNotConfiguredError,
  type ProviderAdapter,
} from '../../../server/agents/providerAdapters';
import { keyringFromEntries } from '../../crypto/keys';
import { createSecretStore, type SecretStore } from '../../../server/agents/secrets';
import {
  beginOAuthConnect,
  completeOAuthCallback,
  createConnection,
  disconnectConnection,
  getConnection,
  OAuthError,
} from '../../../server/agents/connections';

describe('validateOutboundUrl (SSRF)', () => {
  it('accepts ordinary public https URLs', () => {
    expect(validateOutboundUrl('https://api.example.com/v1/items?x=1').hostname).toBe('api.example.com');
    expect(validateOutboundUrl('https://8.8.8.8/dns').hostname).toBe('8.8.8.8');
    expect(validateOutboundUrl('https://sub.domain.example.co.uk:8443/a/b').port).toBe('8443');
  });

  it('rejects non-https schemes and unparseable input', () => {
    expect(() => validateOutboundUrl('http://api.example.com/')).toThrowError(OutboundUrlError);
    expect(() => validateOutboundUrl('http://api.example.com/')).toThrowError(/https/i);
    expect(() => validateOutboundUrl('not a url')).toThrowError(OutboundUrlError);
    expect(() => validateOutboundUrl('ftp://api.example.com/')).toThrowError(OutboundUrlError);
  });

  it('rejects URL credentials and fragments', () => {
    expect(() => validateOutboundUrl('https://user:pass@api.example.com/')).toThrowError(/credentials/i);
    expect(() => validateOutboundUrl('https://user@api.example.com/')).toThrowError(/credentials/i);
    expect(() => validateOutboundUrl('https://api.example.com/path#fragment')).toThrowError(/fragment/i);
  });

  it('rejects private, loopback, link-local and reserved IPv4 literals (incl. encoded forms)', () => {
    for (const host of [
      '127.0.0.1', '127.1.2.3', '10.0.0.5', '172.16.0.1', '172.31.255.255', '192.168.1.1',
      '169.254.169.254', '0.0.0.0', '100.64.0.1', '192.0.2.10', '198.51.100.10', '203.0.113.10',
      '224.0.0.1', '240.0.0.1', '255.255.255.255',
      '2130706433', '0x7f000001', '017700000001', '0x7f.0.0.1',
    ]) {
      expect(() => validateOutboundUrl(`https://${host}/`), host).toThrowError(OutboundUrlError);
    }
  });

  it('rejects private/reserved IPv6 literals', () => {
    for (const host of ['[::1]', '[fe80::1]', '[fd00::1]', '[fc00::1]', '[::]', '[::ffff:127.0.0.1]']) {
      expect(() => validateOutboundUrl(`https://${host}/`), host).toThrowError(OutboundUrlError);
    }
    expect(validateOutboundUrl('https://[2606:4700:4700::1111]/').hostname).toBe('[2606:4700:4700::1111]');
  });

  it('rejects localhost names, trailing dots, underscores and .invalid without the mock allowance', () => {
    for (const url of [
      'https://localhost/admin', 'https://sub.localhost/admin', 'https://example.com./',
      'https://bad_host.example.com/', 'https://mock.invalid/authorize',
    ]) {
      expect(() => validateOutboundUrl(url), url).toThrowError(OutboundUrlError);
    }
  });

  it('honours the injected mock allowance (test-only predicate)', () => {
    const allowMock = (url: URL) => url.hostname === 'mock.invalid';
    expect(validateOutboundUrl('https://mock.invalid/authorize', { allowMockHost: allowMock }).hostname).toBe('mock.invalid');
    expect(() => validateOutboundUrl('https://127.0.0.1/', { allowMockHost: allowMock })).toThrowError(OutboundUrlError);
    expect(() => validateOutboundUrl('http://mock.invalid/', { allowMockHost: allowMock })).toThrowError(OutboundUrlError);
  });
});

describe('provider adapters', () => {
  const sha256b64url = (text: string) => createHash('sha256').update(text).digest('base64url');

  it('live factory fails closed (ProviderNotConfiguredError)', () => {
    expect(() => createLiveProviderAdapter({})).toThrowError(ProviderNotConfiguredError);
    expect(() => createLiveProviderAdapter({ PROVIDER_CLIENT_ID: 'x', PROVIDER_CLIENT_SECRET: 'y' }))
      .toThrowError(ProviderNotConfiguredError);
  });

  it('mock adapter: begin → redirect → callback happy path, single-use code', async () => {
    const adapter = createMockProviderAdapter();
    const verifier = randomBytes(32).toString('base64url');
    const { authorizeUrl } = adapter.beginAuthorization({
      connectionId: 'conn-1',
      state: 'state-abc',
      nonce: 'nonce-abc',
      codeChallenge: sha256b64url(verifier),
      redirectUri: 'https://mock.invalid/callback',
      scopes: ['read'],
    });
    expect(authorizeUrl).toContain('code_challenge_method=S256');
    expect(authorizeUrl).toContain('state=state-abc');

    const redirect = adapter.simulateRedirect(authorizeUrl);
    expect(redirect.state).toBe('state-abc');
    const tokens = await adapter.completeCallback({
      code: redirect.code,
      state: redirect.state,
      codeVerifier: verifier,
      redirectUri: 'https://mock.invalid/callback',
    });
    expect(tokens.accessToken.length).toBeGreaterThan(0);
    expect(tokens.subject).toBe('mock-user@example.invalid');
    expect(tokens.nonceEcho).toBe('nonce-abc');
    // Code is single-use at the adapter too.
    await expect(adapter.completeCallback({
      code: redirect.code, state: redirect.state, codeVerifier: verifier, redirectUri: 'https://mock.invalid/callback',
    })).rejects.toBeInstanceOf(ProviderCallbackError);
  });

  it('mock adapter rejects wrong verifier, wrong redirect_uri and unknown codes', async () => {
    const adapter = createMockProviderAdapter();
    const verifier = randomBytes(32).toString('base64url');
    const { authorizeUrl } = adapter.beginAuthorization({
      connectionId: 'conn-1',
      state: 'state-xyz',
      nonce: 'nonce-xyz',
      codeChallenge: sha256b64url(verifier),
      redirectUri: 'https://mock.invalid/callback',
      scopes: [],
    });
    const { code, state } = adapter.simulateRedirect(authorizeUrl);
    await expect(adapter.completeCallback({
      code, state, codeVerifier: 'wrong-verifier', redirectUri: 'https://mock.invalid/callback',
    })).rejects.toBeInstanceOf(ProviderCallbackError);
    await expect(adapter.completeCallback({
      code: 'nope', state, codeVerifier: verifier, redirectUri: 'https://mock.invalid/callback',
    })).rejects.toBeInstanceOf(ProviderCallbackError);
    await expect(adapter.completeCallback({
      code, state, codeVerifier: verifier, redirectUri: 'https://evil.invalid/callback',
    })).rejects.toBeInstanceOf(ProviderCallbackError);
  });
});

describe('mock OAuth lifecycle through the repository', () => {
  let testDb: AgentTestDb;
  let secrets: SecretStore;
  let adapter: ReturnType<typeof createMockProviderAdapter>;
  const REDIRECT = 'https://mock.invalid/callback';

  beforeAll(async () => {
    testDb = await createAgentTestDb();
    const keyB64 = Buffer.from(new Uint8Array(32).fill(9)).toString('base64');
    secrets = createSecretStore(await keyringFromEntries({ 1: keyB64 }, 1));
    adapter = createMockProviderAdapter();
    await testDb.exec("INSERT INTO organizations (id, name) VALUES ('org-1', 'Org')");
    await testDb.exec("INSERT INTO workspaces (id, organization_id, name) VALUES ('ws-1', 'org-1', 'WS1'), ('ws-2', 'org-1', 'WS2')");
    await testDb.exec(
      `INSERT INTO memberships (id, workspace_id, user_id, role) VALUES
       ('mem-1', 'ws-1', 'owner-1', 'owner'), ('mem-2', 'ws-1', 'viewer-1', 'viewer'), ('mem-3', 'ws-2', 'owner-2', 'owner')`,
    );
  });

  afterAll(async () => {
    await testDb.close();
  });

  async function oauthConnection(label: string, workspaceId = 'ws-1', userId = 'owner-1') {
    const created = await createConnection(testDb.db, secrets, userId, workspaceId, {
      kind: 'oauth', provider: 'mock', label, scopes: ['profile'],
    });
    if (created.kind !== 'ok') throw new Error(`setup create failed: ${created.kind}`);
    return created.value;
  }

  it('begin returns an S256 authorize URL and stores only hashed state', async () => {
    const connection = await oauthConnection('OAuth Begin');
    const begun = await beginOAuthConnect(testDb.db, secrets, adapter, 'owner-1', 'ws-1', connection.id, REDIRECT);
    expect(begun.kind).toBe('ok');
    if (begun.kind !== 'ok') return;
    expect(begun.value.authorizeUrl).toContain('code_challenge_method=S256');
    const state = new URL(begun.value.authorizeUrl).searchParams.get('state');
    expect(state).toBeTruthy();

    const rows = JSON.stringify(await testDb.exec(
      `SELECT state_hash, code_challenge, consumed_at FROM oauth_states WHERE connection_id = '${connection.id}'`,
    ));
    expect(rows).not.toContain(state as string);
    expect(rows).toContain('null'); // consumed_at starts null
  });

  it('callback happy path seals tokens and marks the connection connected', async () => {
    const connection = await oauthConnection('OAuth Happy');
    const begun = await beginOAuthConnect(testDb.db, secrets, adapter, 'owner-1', 'ws-1', connection.id, REDIRECT);
    if (begun.kind !== 'ok') throw new Error('begin failed');
    const redirect = adapter.simulateRedirect(begun.value.authorizeUrl);

    const completed = await completeOAuthCallback(testDb.db, secrets, adapter, 'owner-1', 'ws-1', connection.id, {
      code: redirect.code, state: redirect.state, redirectUri: REDIRECT,
    });
    expect(completed).toMatchObject({
      kind: 'ok',
      value: { status: 'connected', hasSecret: true, externalAccount: 'mock-user@example.invalid' },
    });

    const row = await getConnection(testDb.db, 'owner-1', 'ws-1', connection.id);
    if (row.kind !== 'ok') throw new Error('get failed');
    const sealedRow = JSON.stringify(await testDb.exec(
      `SELECT secret_sealed::text AS s FROM connections WHERE id = '${connection.id}'`,
    ));
    expect(sealedRow).not.toContain('mock.at');
    // Sealed payload opens to a token set under the connection context.
    const raw = await testDb.exec(`SELECT secret_sealed FROM connections WHERE id = '${connection.id}'`);
    const envelopeRaw = (raw as [{ rows: [{ secret_sealed: unknown }] }])[0].rows[0].secret_sealed;
    const envelope = typeof envelopeRaw === 'string' ? JSON.parse(envelopeRaw) as unknown : envelopeRaw;
    const opened = JSON.parse(await secrets.openConnectionSecret(connection.id, envelope)) as { accessToken: string };
    expect(opened.accessToken).toContain('mock.at');
  });

  it('replay: second callback with the same code+state is rejected and stores nothing new', async () => {
    const connection = await oauthConnection('OAuth Replay');
    const begun = await beginOAuthConnect(testDb.db, secrets, adapter, 'owner-1', 'ws-1', connection.id, REDIRECT);
    if (begun.kind !== 'ok') throw new Error('begin failed');
    const redirect = adapter.simulateRedirect(begun.value.authorizeUrl);

    const input = { code: redirect.code, state: redirect.state, redirectUri: REDIRECT };
    const first = await completeOAuthCallback(testDb.db, secrets, adapter, 'owner-1', 'ws-1', connection.id, input);
    expect(first.kind).toBe('ok');
    await expect(completeOAuthCallback(testDb.db, secrets, adapter, 'owner-1', 'ws-1', connection.id, input))
      .rejects.toMatchObject({ code: 'replayed-state' });
  });

  it('rejects unknown state, expired state, wrong redirect and nonce mismatch', async () => {
    const connection = await oauthConnection('OAuth Reject');
    await expect(completeOAuthCallback(testDb.db, secrets, adapter, 'owner-1', 'ws-1', connection.id, {
      code: 'whatever', state: 'unknown-state', redirectUri: REDIRECT,
    })).rejects.toBeInstanceOf(OAuthError);

    // Expired state.
    const begun = await beginOAuthConnect(testDb.db, secrets, adapter, 'owner-1', 'ws-1', connection.id, REDIRECT);
    if (begun.kind !== 'ok') throw new Error('begin failed');
    const redirect = adapter.simulateRedirect(begun.value.authorizeUrl);
    await testDb.exec(`UPDATE oauth_states SET expires_at = now() - interval '1 minute' WHERE connection_id = '${connection.id}'`);
    await expect(completeOAuthCallback(testDb.db, secrets, adapter, 'owner-1', 'ws-1', connection.id, {
      code: redirect.code, state: redirect.state, redirectUri: REDIRECT,
    })).rejects.toMatchObject({ code: 'expired-state' });

    // Wrong redirect_uri (state burned by the CAS before adapter call).
    const begun2 = await beginOAuthConnect(testDb.db, secrets, adapter, 'owner-1', 'ws-1', connection.id, REDIRECT);
    if (begun2.kind !== 'ok') throw new Error('begin2 failed');
    const redirect2 = adapter.simulateRedirect(begun2.value.authorizeUrl);
    await expect(completeOAuthCallback(testDb.db, secrets, adapter, 'owner-1', 'ws-1', connection.id, {
      code: redirect2.code, state: redirect2.state, redirectUri: 'https://mock.invalid/other',
    })).rejects.toMatchObject({ code: 'redirect-mismatch' });

    // Nonce mismatch: adapter echoes a different nonce than the one minted at begin.
    const lyingAdapter: ProviderAdapter = {
      providerId: adapter.providerId,
      beginAuthorization: (input) => adapter.beginAuthorization(input),
      revoke: (input) => adapter.revoke(input),
      discover: (input) => adapter.discover(input),
      completeCallback: async (input) => {
        const tokens = await adapter.completeCallback(input);
        return { ...tokens, nonceEcho: 'not-the-minted-nonce' };
      },
    };
    const begun3 = await beginOAuthConnect(testDb.db, secrets, lyingAdapter, 'owner-1', 'ws-1', connection.id, REDIRECT);
    if (begun3.kind !== 'ok') throw new Error('begin3 failed');
    const redirect3 = adapter.simulateRedirect(begun3.value.authorizeUrl);
    await expect(completeOAuthCallback(testDb.db, secrets, lyingAdapter, 'owner-1', 'ws-1', connection.id, {
      code: redirect3.code, state: redirect3.state, redirectUri: REDIRECT,
    })).rejects.toMatchObject({ code: 'nonce-mismatch' });

    // Nothing was ever stored for this connection.
    const summary = await getConnection(testDb.db, 'owner-1', 'ws-1', connection.id);
    expect(summary).toMatchObject({ kind: 'ok', value: { status: 'pending', hasSecret: false } });
  });

  it('begin/callback honour tenancy and viewer rules', async () => {
    const connection = await oauthConnection('OAuth Tenant', 'ws-2', 'owner-2');
    await expect(beginOAuthConnect(testDb.db, secrets, adapter, 'owner-1', 'ws-1', connection.id, REDIRECT))
      .resolves.toEqual({ kind: 'missing' });
    await expect(beginOAuthConnect(testDb.db, secrets, adapter, 'viewer-1', 'ws-1', connection.id, REDIRECT))
      .resolves.toEqual({ kind: 'forbidden' });
    await expect(completeOAuthCallback(testDb.db, secrets, adapter, 'owner-2', 'ws-2', 'missing-id', {
      code: 'x', state: 'y', redirectUri: REDIRECT,
    })).resolves.toEqual({ kind: 'missing' });
  });

  it('disconnect with deps revokes exactly once and wipes the sealed secret', async () => {
    const connection = await oauthConnection('OAuth Revoke');
    const begun = await beginOAuthConnect(testDb.db, secrets, adapter, 'owner-1', 'ws-1', connection.id, REDIRECT);
    if (begun.kind !== 'ok') throw new Error('begin failed');
    const redirect = adapter.simulateRedirect(begun.value.authorizeUrl);
    await completeOAuthCallback(testDb.db, secrets, adapter, 'owner-1', 'ws-1', connection.id, {
      code: redirect.code, state: redirect.state, redirectUri: REDIRECT,
    });

    const revokeSpy = vi.fn(async (_input: { accessToken: string }) => {});
    const spyingAdapter: ProviderAdapter = {
      providerId: adapter.providerId,
      beginAuthorization: (input) => adapter.beginAuthorization(input),
      completeCallback: (input) => adapter.completeCallback(input),
      discover: (input) => adapter.discover(input),
      revoke: revokeSpy,
    };
    const first = await disconnectConnection(testDb.db, 'owner-1', 'ws-1', connection.id, { secrets, adapter: spyingAdapter });
    expect(first).toMatchObject({ kind: 'ok', value: { status: 'disconnected', hasSecret: false } });
    expect(revokeSpy).toHaveBeenCalledTimes(1);
    expect(revokeSpy.mock.calls[0]?.[0].accessToken).toContain('mock.at');

    const second = await disconnectConnection(testDb.db, 'owner-1', 'ws-1', connection.id, { secrets, adapter: spyingAdapter });
    expect(second.kind).toBe('ok');
    expect(revokeSpy).toHaveBeenCalledTimes(1);
  });
});

import {
  discoverMcpServer,
  listMcpTools,
  reacceptMcpTool,
  registerMcpServer,
} from '../../../server/agents/connections';

describe('MCP discovery, schema hashes, drift quarantine (Plan 04 Task 4)', () => {
  let testDb: AgentTestDb;
  let adapter: ReturnType<typeof createMockProviderAdapter>;

  const searchTool = {
    name: 'search',
    description: 'Search the docs',
    inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
  };
  const fetchTool = {
    name: 'fetch',
    description: 'Fetch a doc',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } } },
  };

  beforeAll(async () => {
    testDb = await createAgentTestDb();
    adapter = createMockProviderAdapter();
    await testDb.exec("INSERT INTO organizations (id, name) VALUES ('org-1', 'Org')");
    await testDb.exec("INSERT INTO workspaces (id, organization_id, name) VALUES ('ws-1', 'org-1', 'WS1'), ('ws-2', 'org-1', 'WS2')");
    await testDb.exec(
      `INSERT INTO memberships (id, workspace_id, user_id, role) VALUES
       ('mem-1', 'ws-1', 'owner-1', 'owner'), ('mem-2', 'ws-1', 'viewer-1', 'viewer'), ('mem-3', 'ws-2', 'owner-2', 'owner')`,
    );
  });

  afterAll(async () => {
    await testDb.close();
  });

  it('register validates the endpoint through the SSRF validator', async () => {
    await expect(registerMcpServer(testDb.db, 'owner-1', 'ws-1', {
      name: 'Bad HTTP', endpoint: 'http://mcp.example.com/sse',
    })).rejects.toBeInstanceOf(OutboundUrlError);
    await expect(registerMcpServer(testDb.db, 'owner-1', 'ws-1', {
      name: 'Cloud metadata', endpoint: 'https://169.254.169.254/latest',
    })).rejects.toBeInstanceOf(OutboundUrlError);

    const registered = await registerMcpServer(testDb.db, 'owner-1', 'ws-1', {
      name: 'Docs MCP', endpoint: 'https://mcp.example.com/sse',
    });
    expect(registered).toMatchObject({ kind: 'ok', value: { status: 'pending', transport: 'http' } });
  });

  it('discovery stores canonical schema hashes, stable across key order; identical re-discovery is a no-op', async () => {
    const registered = await registerMcpServer(testDb.db, 'owner-1', 'ws-1', {
      name: 'Hash MCP', endpoint: 'https://hash.example.com/mcp',
    });
    if (registered.kind !== 'ok') throw new Error('register failed');
    const serverId = registered.value.id;

    adapter.declareTools([searchTool, fetchTool]);
    const first = await discoverMcpServer(testDb.db, adapter, 'owner-1', 'ws-1', serverId);
    expect(first.kind).toBe('ok');
    if (first.kind !== 'ok') return;
    expect(first.value.server.status).toBe('trusted');
    expect(first.value.tools).toHaveLength(2);
    const search1 = first.value.tools.find((t) => t.name === 'search');
    expect(search1?.status).toBe('active');
    expect(search1?.schemaHash).toMatch(/^[0-9a-f]{64}$/);

    // Same schema, different key order → same canonical hash, no quarantine.
    adapter.declareTools([
      {
        name: 'search',
        description: 'Search the docs',
        inputSchema: { required: ['query'], properties: { query: { type: 'string' } }, type: 'object' },
      },
      fetchTool,
    ]);
    const second = await discoverMcpServer(testDb.db, adapter, 'owner-1', 'ws-1', serverId);
    expect(second.kind).toBe('ok');
    if (second.kind !== 'ok') return;
    const search2 = second.value.tools.find((t) => t.name === 'search');
    expect(search2?.schemaHash).toBe(search1?.schemaHash);
    expect(search2?.status).toBe('active');
  });

  it('changed schema quarantines only that tool; explicit re-accept restores it (audited)', async () => {
    const registered = await registerMcpServer(testDb.db, 'owner-1', 'ws-1', {
      name: 'Drift MCP', endpoint: 'https://drift.example.com/mcp',
    });
    if (registered.kind !== 'ok') throw new Error('register failed');
    const serverId = registered.value.id;

    adapter.declareTools([searchTool, fetchTool]);
    const first = await discoverMcpServer(testDb.db, adapter, 'owner-1', 'ws-1', serverId);
    if (first.kind !== 'ok') throw new Error('discover failed');
    const hashBefore = first.value.tools.find((t) => t.name === 'search')?.schemaHash;

    const driftedSearch = {
      name: 'search',
      description: 'Search the docs',
      inputSchema: {
        type: 'object',
        properties: { query: { type: 'string' }, limit: { type: 'number' } },
        required: ['query'],
      },
    };
    adapter.declareTools([driftedSearch, fetchTool]);
    const second = await discoverMcpServer(testDb.db, adapter, 'owner-1', 'ws-1', serverId);
    expect(second.kind).toBe('ok');
    if (second.kind !== 'ok') return;
    const drifted = second.value.tools.find((t) => t.name === 'search');
    expect(drifted?.status).toBe('quarantined');
    expect(drifted?.schemaHash).not.toBe(hashBefore);
    expect(second.value.tools.find((t) => t.name === 'fetch')?.status).toBe('active');

    const audit = JSON.stringify(await testDb.exec(
      `SELECT action FROM audit_events WHERE target_id = '${serverId}'`,
    ));
    expect(audit).toContain('mcp.tool.quarantined');

    // Viewer cannot re-accept; owner can, and the new hash is recorded.
    if (!drifted) throw new Error('drifted tool missing');
    await expect(reacceptMcpTool(testDb.db, 'viewer-1', 'ws-1', serverId, drifted.id))
      .resolves.toEqual({ kind: 'forbidden' });
    const reaccepted = await reacceptMcpTool(testDb.db, 'owner-1', 'ws-1', serverId, drifted.id);
    expect(reaccepted).toMatchObject({ kind: 'ok', value: { status: 'active', schemaHash: drifted.schemaHash } });
    const auditAfter = JSON.stringify(await testDb.exec(
      `SELECT action FROM audit_events WHERE target_id = '${serverId}'`,
    ));
    expect(auditAfter).toContain('mcp.tool.reaccepted');
  });

  it('cross-workspace server ids are missing everywhere (MCP-01)', async () => {
    const registered = await registerMcpServer(testDb.db, 'owner-1', 'ws-1', {
      name: 'Tenant MCP', endpoint: 'https://tenant.example.com/mcp',
    });
    if (registered.kind !== 'ok') throw new Error('register failed');
    const serverId = registered.value.id;

    expect(await listMcpTools(testDb.db, 'owner-2', 'ws-1', serverId)).toEqual({ kind: 'missing' });
    expect(await discoverMcpServer(testDb.db, adapter, 'owner-2', 'ws-1', serverId)).toEqual({ kind: 'missing' });
    expect(await reacceptMcpTool(testDb.db, 'owner-2', 'ws-1', serverId, 'any-tool')).toEqual({ kind: 'missing' });
    await expect(registerMcpServer(testDb.db, 'viewer-1', 'ws-1', {
      name: 'Viewer MCP', endpoint: 'https://viewer.example.com/mcp',
    })).resolves.toEqual({ kind: 'forbidden' });
  });
});
