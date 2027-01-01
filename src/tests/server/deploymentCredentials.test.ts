// @vitest-environment node
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AgentDb } from '../../../server/agents/db';
import type { Outcome } from '../../../server/agents/repository';
import { keyringFromEntries } from '../../../src/crypto/keys';
import { createSecretStore, SecretsUnavailableError, type SecretStore } from '../../../server/agents/secrets';
import {
  createDeploymentCredential, deleteDeploymentCredential, extractCredentialRefs,
  listDeploymentCredentials, resolveDeploymentCredentials, stripCredentialRefs,
  CredentialRefsError, CredentialResolutionError,
} from '../../../server/agents/deploymentCredentials';
import { createAgentTestDb, type AgentTestDb } from '../helpers/agentDb';

/**
 * D9 credential service: sealed storage (values never persisted or
 * returned in plaintext), metadata listing, fail-closed resolution,
 * and credentialRefs config validation/stripping.
 */

let testDb: AgentTestDb;
let store: SecretStore;
let noStore: SecretStore;

function ok<T>(outcome: Outcome<T>): T {
  if (outcome.kind !== 'ok') throw new Error(`expected ok, got ${JSON.stringify(outcome)}`);
  return outcome.value;
}

async function rows(db: AgentDb, query: ReturnType<typeof sql>): Promise<Record<string, unknown>[]> {
  const result = await db.execute(query);
  return (result as { rows?: Record<string, unknown>[] }).rows ?? (result as unknown as Record<string, unknown>[]);
}

beforeAll(async () => {
  testDb = await createAgentTestDb();
  const keyB64 = Buffer.from(new Uint8Array(32).fill(7)).toString('base64');
  store = createSecretStore(await keyringFromEntries({ 1: keyB64 }, 1));
  noStore = createSecretStore(null);
  await testDb.exec("INSERT INTO organizations (id, name) VALUES ('org-1', 'Org One')");
  await testDb.exec(
    "INSERT INTO workspaces (id, organization_id, name) VALUES ('ws-1', 'org-1', 'Workspace 1'), ('ws-2', 'org-1', 'Workspace 2')",
  );
  await testDb.exec(
    `INSERT INTO memberships (id, workspace_id, user_id, role) VALUES
     ('mem-c-owner', 'ws-1', 'owner-1', 'owner'),
     ('mem-c-viewer', 'ws-1', 'viewer-1', 'viewer'),
     ('mem-c-other', 'ws-2', 'owner-2', 'owner')
     ON CONFLICT (workspace_id, user_id) DO NOTHING`,
  );
});

afterAll(async () => {
  await testDb.close();
});

describe('credentialRefs extraction', () => {
  it('returns null when absent or empty, validates shapes otherwise', () => {
    expect(extractCredentialRefs({})).toBeNull();
    expect(extractCredentialRefs({ credentialRefs: {} })).toBeNull();
    expect(extractCredentialRefs({ credentialRefs: { publishKey: 'cred-1' } })).toEqual({ publishKey: 'cred-1' });
    expect(() => extractCredentialRefs({ credentialRefs: 'nope' })).toThrow(CredentialRefsError);
    expect(() => extractCredentialRefs({ credentialRefs: ['x'] })).toThrow(CredentialRefsError);
    expect(() => extractCredentialRefs({ credentialRefs: { k: '' } })).toThrow(CredentialRefsError);
    expect(() => extractCredentialRefs({ credentialRefs: { k: 42 } })).toThrow(CredentialRefsError);
    expect(() => extractCredentialRefs({
      credentialRefs: Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`k${i}`, 'id'])),
    })).toThrow(CredentialRefsError);
  });

  it('strips refs for adapter-facing config without mutating the original', () => {
    const config = { endpointUrl: 'https://x', credentialRefs: { k: 'cred-1' } };
    expect(stripCredentialRefs(config)).toEqual({ endpointUrl: 'https://x' });
    expect(config.credentialRefs).toEqual({ k: 'cred-1' });
    expect(stripCredentialRefs({ a: 1 })).toEqual({ a: 1 });
  });
});

describe('deployment credential CRUD + resolution', () => {
  it('seals on create: plaintext never persists, metadata never carries it', async () => {
    const { db } = testDb;
    const created = ok(await createDeploymentCredential(db, store, 'owner-1', 'ws-1', {
      label: 'Docker Hub', kind: 'registry_token', secret: 'super-secret-value-123',
    }));
    expect(created.label).toBe('Docker Hub');
    expect(created.kind).toBe('registry_token');
    expect(JSON.stringify(created)).not.toContain('super-secret-value-123');

    const stored = await rows(db, sql`SELECT secret_sealed FROM deployment_credentials WHERE id = ${created.id}`);
    expect(JSON.stringify(stored[0].secret_sealed)).not.toContain('super-secret-value-123');

    const listed = ok(await listDeploymentCredentials(db, 'viewer-1', 'ws-1'));
    expect(listed.some((row) => row.id === created.id)).toBe(true);
    expect(JSON.stringify(listed)).not.toContain('super-secret-value-123');

    // Round-trip through the resolver returns the original value.
    const resolved = await resolveDeploymentCredentials(db, store, 'ws-1', { publishKey: created.id });
    expect(resolved).toEqual({ publishKey: 'super-secret-value-123' });
  });

  it('enforces roles and tenancy on create/list/delete', async () => {
    const { db } = testDb;
    expect((await createDeploymentCredential(db, store, 'viewer-1', 'ws-1', {
      label: 'Viewer attempt', kind: 'api_key', secret: 'x',
    })).kind).toBe('forbidden');
    expect((await createDeploymentCredential(db, store, 'owner-2', 'ws-1', {
      label: 'Foreign attempt', kind: 'api_key', secret: 'x',
    })).kind).toBe('missing');
    expect((await listDeploymentCredentials(db, 'owner-2', 'ws-1')).kind).toBe('missing');

    const mine = ok(await createDeploymentCredential(db, store, 'owner-1', 'ws-1', {
      label: 'To delete', kind: 'api_key', secret: 'delete-me',
    }));
    expect((await deleteDeploymentCredential(db, 'viewer-1', 'ws-1', mine.id)).kind).toBe('forbidden');
    expect((await deleteDeploymentCredential(db, 'owner-2', 'ws-1', mine.id)).kind).toBe('missing');
    ok(await deleteDeploymentCredential(db, 'owner-1', 'ws-1', mine.id));
    expect((await deleteDeploymentCredential(db, 'owner-1', 'ws-1', mine.id)).kind).toBe('missing');
  });

  it('resolution fails closed: unknown, deleted, cross-workspace, tampered', async () => {
    const { db } = testDb;
    await expect(resolveDeploymentCredentials(db, store, 'ws-1', { ghost: 'no-such-id' }))
      .rejects.toBeInstanceOf(CredentialResolutionError);
    await expect(resolveDeploymentCredentials(db, store, 'ws-1', { ghost: 'no-such-id' }))
      .rejects.toThrow(/ghost/);

    const created = ok(await createDeploymentCredential(db, store, 'owner-1', 'ws-1', {
      label: 'Short-lived', kind: 'webhook_signing_key', secret: 'whsec-1',
    }));
    // Cross-workspace resolution cannot see the row.
    await expect(resolveDeploymentCredentials(db, store, 'ws-2', { hook: created.id }))
      .rejects.toBeInstanceOf(CredentialResolutionError);

    // Tamper with the sealed envelope: opening must fail closed.
    const sealed = await rows(db, sql`SELECT secret_sealed FROM deployment_credentials WHERE id = ${created.id}`);
    const tampered = { ...(sealed[0].secret_sealed as Record<string, unknown>), ct: 'AAAA' };
    await db.execute(sql`UPDATE deployment_credentials SET secret_sealed = ${JSON.stringify(tampered)}::jsonb WHERE id = ${created.id}`);
    await expect(resolveDeploymentCredentials(db, store, 'ws-1', { hook: created.id }))
      .rejects.toThrow(/hook/);

    // Restore + delete → unavailable afterwards.
    await db.execute(sql`UPDATE deployment_credentials SET secret_sealed = ${JSON.stringify(sealed[0].secret_sealed)}::jsonb WHERE id = ${created.id}`);
    await expect(resolveDeploymentCredentials(db, store, 'ws-1', { hook: created.id }))
      .resolves.toEqual({ hook: 'whsec-1' });
    ok(await deleteDeploymentCredential(db, 'owner-1', 'ws-1', created.id));
    await expect(resolveDeploymentCredentials(db, store, 'ws-1', { hook: created.id }))
      .rejects.toBeInstanceOf(CredentialResolutionError);
  });

  it('missing keyring fails closed on seal and open', async () => {
    const { db } = testDb;
    await expect(createDeploymentCredential(db, noStore, 'owner-1', 'ws-1', {
      label: 'No keyring', kind: 'api_key', secret: 'x',
    })).rejects.toBeInstanceOf(SecretsUnavailableError);

    const created = ok(await createDeploymentCredential(db, store, 'owner-1', 'ws-1', {
      label: 'Needs keyring', kind: 'api_key', secret: 'needs-key',
    }));
    await expect(resolveDeploymentCredentials(db, noStore, 'ws-1', { k: created.id }))
      .rejects.toBeInstanceOf(SecretsUnavailableError);
  });
});
