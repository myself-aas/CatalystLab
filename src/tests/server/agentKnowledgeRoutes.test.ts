// @vitest-environment node
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AgentManifest } from '../../agents/manifest';
import { AGENT_TEMPLATES } from '../../agents/templates';
import type { AgentDb } from '../../../server/agents/db';
import { createAgentRouter } from '../../../server/agents/routes';
import { createAgentTestDb, type AgentTestDb } from '../helpers/agentDb';

let server: Server;
let baseUrl: string;
let testDb: AgentTestDb;
let enabled = true;

async function call(pathname: string, init: RequestInit = {}, user: string | null = 'owner-1'): Promise<Response> {
  const headers = new Headers(init.headers);
  if (user) headers.set('x-test-user', user);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return fetch(`${baseUrl}${pathname}`, { ...init, headers });
}

const json = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });
const put = (body: unknown): RequestInit => ({ method: 'PUT', body: JSON.stringify(body) });
const del = (body: unknown = {}): RequestInit => ({ method: 'DELETE', body: JSON.stringify(body) });
const get = (): RequestInit => ({ method: 'GET' });

async function bodyOf<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

async function auditDetails(db: AgentDb, action: string): Promise<string> {
  const result = await db.execute(sql`SELECT detail::text AS d FROM audit_events WHERE action = ${action}`);
  const list = (result as { rows?: Record<string, unknown>[] }).rows ?? (result as unknown as Record<string, unknown>[]);
  return list.map((row) => String(row.d)).join('\n');
}

function llmManifest(): AgentManifest {
  const base = AGENT_TEMPLATES.find((t) => t.id === 'device-telemetry');
  if (!base) throw new Error('template missing');
  const manifest = structuredClone(base.manifest) as AgentManifest;
  manifest.workflow = {
    nodes: [
      { id: 'start', kind: 'trigger', label: 'Start', config: { inputKeys: ['question'] } },
      { id: 'draft', kind: 'llm', label: 'Draft', config: { prompt: 'Answer {{question}}', outputKey: 'answer' } },
      { id: 'done', kind: 'output', label: 'Done', config: { text: 'A: {{answer}}' } },
    ],
    edges: [
      { id: 'e1', from: 'start', fromPort: 'next', to: 'draft' },
      { id: 'e2', from: 'draft', fromPort: 'next', to: 'done' },
    ],
  };
  return manifest;
}

interface AgentBody { ok: boolean; agent?: { id: string; revision: number; latestVersion: number | null } }
interface SourceBody { ok: boolean; source?: { id: string; status: string; chunkCount: number }; error?: string }
interface SourcesBody { ok: boolean; sources?: Array<{ id: string; name: string; status: string }> }

async function createAgentViaApi(user = 'owner-1'): Promise<{ id: string; revision: number }> {
  const response = await call('/api/agents', json({ manifest: llmManifest() }), user);
  expect(response.status).toBe(201);
  const body = await bodyOf<AgentBody>(response);
  if (!body.agent) throw new Error('agent missing in response');
  return body.agent;
}

async function publishAndSnapshot(agentId: string): Promise<string> {
  const agentResponse = await call(`/api/agents/${agentId}`, get());
  const agentBody = await bodyOf<{ agent: { revision: number } }>(agentResponse);
  const published = await call(`/api/agents/${agentId}/publish`, json({ revision: agentBody.agent.revision }));
  expect(published.status).toBe(201);
  const profileResponse = await call(`/api/agents/${agentId}/profiles`, json({ name: 'Route profile', description: '' }));
  expect(profileResponse.status).toBe(201);
  const profileBody = await bodyOf<{ profile: { id: string } }>(profileResponse);
  const snapshotResponse = await call(`/api/agents/${agentId}/profiles/${profileBody.profile.id}/versions`, json({}));
  expect(snapshotResponse.status).toBe(201);
  const snapshotBody = await bodyOf<{ profileVersion: { id: string } }>(snapshotResponse);
  return snapshotBody.profileVersion.id;
}

beforeAll(async () => {
  testDb = await createAgentTestDb();
  await testDb.exec(
    `INSERT INTO organizations (id, name, personal_owner_id) VALUES
     ('org-1', 'Owner One Org', 'supabase:owner-1'), ('org-2', 'Owner Two Org', 'supabase:owner-2')`,
  );
  await testDb.exec(
    `INSERT INTO workspaces (id, organization_id, name) VALUES
     ('ws-1', 'org-1', 'Workspace One'), ('ws-2', 'org-2', 'Workspace Two')`,
  );
  await testDb.exec(
    `INSERT INTO memberships (id, workspace_id, user_id, role) VALUES
     ('mem-o1', 'ws-1', 'supabase:owner-1', 'owner'),
     ('mem-v1', 'ws-1', 'supabase:viewer-1', 'viewer'),
     ('mem-o2', 'ws-2', 'supabase:owner-2', 'owner')`,
  );
  const app = express();
  // No pre-parser: production mounts the router bare and lets its workspace
  // guards parse (and bound) JSON bodies — the harness mirrors that so
  // body-size behavior under test is the production behavior.
  app.use('/api/agents', createAgentRouter({
    enabled: () => enabled,
    getDb: () => testDb.db,
    resolveUser: async (req, res) => {
      const user = req.get('x-test-user');
      if (!user) {
        res.status(401).json({ ok: false, error: 'Sign in to access your workspace.' });
        return null;
      }
      return `supabase:${user}`;
    },
  }));
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.closeAllConnections?.();
    server.close((error) => (error ? reject(error) : resolve()));
  });
  await testDb.close();
});

describe('knowledge + evaluation API flag and auth (Plan 05 Task 7)', () => {
  it('answers 404 with the flag off, before authentication', async () => {
    enabled = false;
    expect((await call('/api/agents/knowledge-sources', {}, null)).status).toBe(404);
    expect((await call('/api/agents/some-agent/memories', {}, null)).status).toBe(404);
    expect((await call('/api/agents/some-agent/evaluation-datasets', {}, null)).status).toBe(404);
    enabled = true;
  });

  it('answers 401 without a user on every new family', async () => {
    expect((await call('/api/agents/knowledge-sources', get(), null)).status).toBe(401);
    expect((await call('/api/agents/some-agent/memories', get(), null)).status).toBe(401);
    expect((await call('/api/agents/some-agent/evaluation-runs', json({}), null)).status).toBe(401);
  });
});

describe('knowledge sources API', () => {
  it('create → ingest → list → delete lifecycle; response never echoes document text', async () => {
    const created = await call('/api/agents/knowledge-sources', json({ name: 'Help markdown', kind: 'markdown' }));
    expect(created.status).toBe(201);
    const createdBody = await bodyOf<SourceBody>(created);
    const sourceId = createdBody.source?.id;
    if (!sourceId) throw new Error('source id missing');
    expect(createdBody.source?.status).toBe('pending');

    const marker = 'UNIQUE-DOC-MARKER-777';
    const ingestResponse = await call(`/api/agents/knowledge-sources/${sourceId}/ingest`, json({
      kind: 'markdown',
      text: `# Reset\n\nPasswords reset via ${marker} in settings.`,
    }));
    expect(ingestResponse.status).toBe(200);
    const ingestText = await ingestResponse.text();
    expect(ingestText).not.toContain(marker);
    const ingested = JSON.parse(ingestText) as SourceBody;
    expect(ingested.source?.status).toBe('ready');
    expect(ingested.source?.chunkCount).toBeGreaterThan(0);

    const audits = await auditDetails(testDb.db, 'knowledge.source.ingested');
    expect(audits).not.toContain(marker);

    const listed = await bodyOf<SourcesBody>(await call('/api/agents/knowledge-sources', get()));
    expect(listed.sources?.some((s) => s.id === sourceId)).toBe(true);

    const deleted = await call(`/api/agents/knowledge-sources/${sourceId}`, del());
    expect(deleted.status).toBe(200);
    const afterDelete = await call(`/api/agents/knowledge-sources/${sourceId}`, get());
    expect(afterDelete.status).toBe(404);
  });

  it('strict bodies: unknown keys 400, binary kind without contentBase64 400', async () => {
    const smuggled = await call('/api/agents/knowledge-sources', json({ name: 'X', kind: 'text', workspaceId: 'ws-2' }));
    expect(smuggled.status).toBe(400);
    const created = await bodyOf<SourceBody>(await call('/api/agents/knowledge-sources', json({ name: 'Strict', kind: 'text' })));
    const sourceId = created.source?.id;
    if (!sourceId) throw new Error('source id missing');
    const pdf = await call(`/api/agents/knowledge-sources/${sourceId}/ingest`, json({ kind: 'pdf', text: 'x' }));
    expect(pdf.status).toBe(400);
  });

  it('tenant isolation: foreign source ids are 404; viewer mutations 403', async () => {
    const created = await bodyOf<SourceBody>(await call('/api/agents/knowledge-sources', json({ name: 'Mine', kind: 'text' })));
    const sourceId = created.source?.id;
    if (!sourceId) throw new Error('source id missing');

    expect((await call(`/api/agents/knowledge-sources/${sourceId}`, get(), 'owner-2')).status).toBe(404);
    expect((await call(`/api/agents/knowledge-sources/${sourceId}/ingest`, json({ kind: 'text', text: 'x' }), 'owner-2')).status).toBe(404);
    // Knowledge is scoped to the caller's personal workspace: another
    // user's mutations against this source are tenant misses (404), and a
    // workspace viewer of the agent workspace likewise cannot reach it.
    expect((await call(`/api/agents/knowledge-sources/${sourceId}/ingest`, json({ kind: 'text', text: 'x' }), 'viewer-1')).status).toBe(404);
    expect((await call(`/api/agents/knowledge-sources/${sourceId}`, del(), 'viewer-1')).status).toBe(404);
  });
});

// --- Slice A fixtures: minimal STORE zip writer + DOCX builder -----------
const CRC32_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC32_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function storeZip(entries: Array<[string, Buffer]>): Buffer {
  const chunks: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    chunks.push(local, nameBuf, data);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(20, 4);
    dir.writeUInt16LE(20, 6);
    dir.writeUInt32LE(crc, 16);
    dir.writeUInt32LE(data.length, 20);
    dir.writeUInt32LE(data.length, 24);
    dir.writeUInt16LE(nameBuf.length, 28);
    dir.writeUInt32LE(offset, 42);
    central.push(dir, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, centralBuf, end]);
}
function makeDocx(paragraph: string): Buffer {
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${paragraph}</w:t></w:r></w:p></w:body></w:document>`;
  return storeZip([
    ['[Content_Types].xml', Buffer.from('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>', 'utf8')],
    ['_rels/.rels', Buffer.from('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>', 'utf8')],
    ['word/document.xml', Buffer.from(document, 'utf8')],
  ]);
}

interface IngestBody { ok: boolean; source?: { id: string; status: string; chunkCount: number; kind?: string }; error?: string }

const PDF_B64 = 'JVBERi0xLjQKMSAwIG9iago8PCAvVHlwZSAvQ2F0YWxvZyAvUGFnZXMgMiAwIFIgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL1BhZ2VzIC9LaWRzIFszIDAgUl0gL0NvdW50IDEgPj4KZW5kb2JqCjMgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAgMCA2MTIgNzkyXSAvQ29udGVudHMgNCAwIFIgL1Jlc291cmNlcyA8PCAvRm9udCA8PCAvRjEgNSAwIFIgPj4gPj4gPj4KZW5kb2JqCjQgMCBvYmoKPDwgL0xlbmd0aCA2NiA+PgpzdHJlYW0KQlQgL0YxIDI0IFRmIDcyIDczMCBUZCAoUXVhcnRlcmx5IHN1cHBvcnQgc3VtbWFyeSBmcm9tIFBERi4pIFRqIEVUCmVuZHN0cmVhbQplbmRvYmoKNSAwIG9iago8PCAvVHlwZSAvRm9udCAvU3VidHlwZSAvVHlwZTEgL0Jhc2VGb250IC9IZWx2ZXRpY2EgPj4KZW5kb2JqCnhyZWYKMCA2CjAwMDAwMDAwMDAgNjU1MzUgZiAKMDAwMDAwMDAwOSAwMDAwMCBuIAowMDAwMDAwMDU4IDAwMDAwIG4gCjAwMDAwMDAxMTUgMDAwMDAgbiAKMDAwMDAwMDI0MSAwMDAwMCBuIAowMDAwMDAwMzU3IDAwMDAwIG4gCnRyYWlsZXIKPDwgL1NpemUgNiAvUm9vdCAxIDAgUiA+PgpzdGFydHhyZWYKNDI3CiUlRU9GCg==';

describe('binary knowledge ingestion API (Slice A)', () => {
  it('create pdf source → ingest base64 PDF → ready without echoing text', async () => {
    const created = await call('/api/agents/knowledge-sources', json({ name: 'Route PDF', kind: 'pdf' }));
    expect(created.status).toBe(201);
    const sourceId = (await bodyOf<SourceBody>(created)).source?.id;
    if (!sourceId) throw new Error('source id missing');
    const res = await call(`/api/agents/knowledge-sources/${sourceId}/ingest`, json({ kind: 'pdf', contentBase64: PDF_B64 }));
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain('Quarterly support summary');
    const body = JSON.parse(text) as IngestBody;
    expect(body.source?.status).toBe('ready');
    expect(body.source?.chunkCount).toBeGreaterThanOrEqual(1);
  });

  it('corrupt docx payload is 422 and stores nothing', async () => {
    const created = await bodyOf<SourceBody>(await call('/api/agents/knowledge-sources', json({ name: 'Route DOCX', kind: 'docx' })));
    const sourceId = created.source?.id;
    if (!sourceId) throw new Error('source id missing');
    const garbage = Buffer.from('definitely not a zip archive', 'utf8').toString('base64');
    const res = await call(`/api/agents/knowledge-sources/${sourceId}/ingest`, json({ kind: 'docx', contentBase64: garbage }));
    expect(res.status).toBe(422);
    const listed = await bodyOf<SourcesBody>(await call('/api/agents/knowledge-sources', get()));
    expect(listed.sources?.find((s) => s.id === sourceId)?.status).toBe('pending');
  });

  it('a DOCX whose JSON body exceeds the 256kb guard still ingests', async () => {
    const created = await bodyOf<SourceBody>(await call('/api/agents/knowledge-sources', json({ name: 'Big DOCX', kind: 'docx' })));
    const sourceId = created.source?.id;
    if (!sourceId) throw new Error('source id missing');
    const big = makeDocx(`Padding sentence for size. `.repeat(9000));
    const contentBase64 = big.toString('base64');
    expect(contentBase64.length).toBeGreaterThan(256 * 1024);
    const res = await call(`/api/agents/knowledge-sources/${sourceId}/ingest`, json({ kind: 'docx', contentBase64 }));
    expect(res.status).toBe(200);
    const body = await bodyOf<IngestBody>(res);
    expect(body.source?.status).toBe('ready');
    expect(body.source?.chunkCount).toBeGreaterThan(0);
  });

  it('an ingest body beyond the 2mb route cap is 413', async () => {
    const created = await bodyOf<SourceBody>(await call('/api/agents/knowledge-sources', json({ name: 'Huge DOCX', kind: 'docx' })));
    const sourceId = created.source?.id;
    if (!sourceId) throw new Error('source id missing');
    const contentBase64 = Buffer.alloc(1_600_000, 97).toString('base64');
    const res = await call(`/api/agents/knowledge-sources/${sourceId}/ingest`, json({ kind: 'docx', contentBase64 }));
    expect(res.status).toBe(413);
  });
});

describe('scoped memories API', () => {
  it('PUT/GET/DELETE round-trip; viewer forbidden; foreign agent 404', async () => {
    const agent = await createAgentViaApi();
    const putResponse = await call(`/api/agents/${agent.id}/memories`, put({ key: 'tone', value: 'formal' }));
    expect(putResponse.status).toBe(200);

    const listed = await bodyOf<{ ok: boolean; memories?: Array<{ key: string; value: string }> }>(
      await call(`/api/agents/${agent.id}/memories`, get()),
    );
    expect(listed.memories).toContainEqual(expect.objectContaining({ key: 'tone', value: 'formal' }));

    expect((await call(`/api/agents/${agent.id}/memories`, put({ key: 'x', value: 'y' }), 'viewer-1')).status).toBe(403);
    expect((await call(`/api/agents/${agent.id}/memories`, get(), 'owner-2')).status).toBe(404);
    expect((await call('/api/agents/no-such-agent/memories', put({ key: 'x', value: 'y' }))).status).toBe(404);

    const badKey = await call(`/api/agents/${agent.id}/memories`, put({ key: 'bad key!', value: 'y' }));
    expect(badKey.status).toBe(400);

    const deleted = await call(`/api/agents/${agent.id}/memories/tone`, del());
    expect(deleted.status).toBe(200);
    const afterDelete = await bodyOf<{ memories?: Array<{ key: string }> }>(
      await call(`/api/agents/${agent.id}/memories`, get()),
    );
    expect(afterDelete.memories?.some((m) => m.key === 'tone')).toBe(false);
  });
});

describe('evaluation API', () => {
  it('dataset → case → run → results over HTTP with computed pass rate', async () => {
    const agent = await createAgentViaApi();
    const profileVersionId = await publishAndSnapshot(agent.id);

    const datasetResponse = await call(`/api/agents/${agent.id}/evaluation-datasets`, json({ name: 'HTTP suite' }));
    expect(datasetResponse.status).toBe(201);
    const datasetBody = await bodyOf<{ dataset?: { id: string } }>(datasetResponse);
    const datasetId = datasetBody.dataset?.id;
    if (!datasetId) throw new Error('dataset id missing');

    const caseResponse = await call(`/api/agents/${agent.id}/evaluation-datasets/${datasetId}/cases`, json({
      name: 'basic',
      input: { question: 'hi' },
      expectations: { statusIs: 'succeeded', outputContains: 'A: ' },
    }));
    expect(caseResponse.status).toBe(201);

    const runResponse = await call(`/api/agents/${agent.id}/evaluation-runs`, json({
      datasetId, profileVersionId,
    }));
    expect(runResponse.status).toBe(201);
    const runBody = await bodyOf<{ run?: { id: string; status: string; total: number; passed: number; passRate: number | null; mode: string } }>(runResponse);
    expect(runBody.run?.status).toBe('completed');
    expect(runBody.run?.total).toBe(1);
    expect(runBody.run?.passed).toBe(1);
    expect(runBody.run?.passRate).toBe(1);
    expect(runBody.run?.mode).toBe('simulation');
    const runId = runBody.run?.id;
    if (!runId) throw new Error('run id missing');

    const results = await bodyOf<{ results?: Array<{ status: string }> }>(
      await call(`/api/agents/${agent.id}/evaluation-runs/${runId}/results`, get()),
    );
    expect(results.results).toHaveLength(1);
    expect(results.results?.[0]?.status).toBe('passed');
  });

  it('foreign dataset/profile and viewer runs are refused correctly', async () => {
    const agent = await createAgentViaApi();
    const datasetResponse = await call(`/api/agents/${agent.id}/evaluation-datasets`, json({ name: 'Guard suite' }));
    const datasetBody = await bodyOf<{ dataset?: { id: string } }>(datasetResponse);
    const datasetId = datasetBody.dataset?.id;
    if (!datasetId) throw new Error('dataset id missing');

    expect((await call(`/api/agents/${agent.id}/evaluation-runs`, json({
      datasetId, profileVersionId: 'pv-foreign',
    }), 'owner-2')).status).toBe(404);
    expect((await call(`/api/agents/${agent.id}/evaluation-runs`, json({
      datasetId, profileVersionId: 'pv-foreign',
    }), 'viewer-1')).status).toBe(403);
    expect((await call(`/api/agents/${agent.id}/evaluation-datasets`, json({ name: 'Nope' }), 'viewer-1')).status).toBe(403);
    expect((await call('/api/agents/no-such-agent/evaluation-datasets', json({ name: 'Nope' }))).status).toBe(404);
  });
});

describe('runtime wiring through HTTP runs (Plan 05 Task 7)', () => {
  it('retrieval node executes against the default lexical retriever', async () => {
    const created = await bodyOf<SourceBody>(await call('/api/agents/knowledge-sources', json({ name: 'Run docs', kind: 'text' })));
    const sourceId = created.source?.id;
    if (!sourceId) throw new Error('source id missing');
    const ingested = await call(`/api/agents/knowledge-sources/${sourceId}/ingest`, json({
      kind: 'text', text: 'Passwords reset in account settings under Security.',
    }));
    expect(ingested.status).toBe(200);

    const manifest = llmManifest();
    manifest.knowledge = { sourceIds: [sourceId] };
    manifest.workflow = {
      nodes: [
        { id: 'start', kind: 'trigger', label: 'Start', config: { inputKeys: ['question'] } },
        { id: 'lookup', kind: 'retrieval', label: 'Lookup', config: { sourceId, query: '{{question}}', outputKey: 'hits' } },
        { id: 'done', kind: 'output', label: 'Done', config: { text: '{{hits}}' } },
      ],
      edges: [
        { id: 'e1', from: 'start', fromPort: 'next', to: 'lookup' },
        { id: 'e2', from: 'lookup', fromPort: 'next', to: 'done' },
      ],
    };
    const agentResponse = await call('/api/agents', json({ manifest }));
    expect(agentResponse.status).toBe(201);
    const agentBody = await bodyOf<AgentBody>(agentResponse);
    const agentId = agentBody.agent?.id;
    if (!agentId) throw new Error('agent id missing');

    const runResponse = await call(`/api/agents/${agentId}/runs`, json({ input: { question: 'password reset' } }));
    expect(runResponse.status).toBe(201);
    const runBody = await bodyOf<{ run?: { status: string; output: string | null } }>(runResponse);
    expect(runBody.run?.status).toBe('succeeded');
    expect(runBody.run?.output).toContain(`[${sourceId}:0]`);
    expect(runBody.run?.output).toContain('Passwords reset in account settings');
  });

  it('scoped memory preloads into HTTP-started runs', async () => {
    const manifest = templateMemoryManifest();
    const agentResponse = await call('/api/agents', json({ manifest }));
    expect(agentResponse.status).toBe(201);
    const agentBody = await bodyOf<AgentBody>(agentResponse);
    const agentId = agentBody.agent?.id;
    if (!agentId) throw new Error('agent id missing');

    const putResponse = await call(`/api/agents/${agentId}/memories`, put({ key: 'tone', value: 'formal' }));
    expect(putResponse.status).toBe(200);

    const runResponse = await call(`/api/agents/${agentId}/runs`, json({ input: {} }));
    expect(runResponse.status).toBe(201);
    const runBody = await bodyOf<{ run?: { status: string; output: string | null } }>(runResponse);
    expect(runBody.run?.status).toBe('succeeded');
    expect(runBody.run?.output).toBe('tone=formal');
  });
});

function templateMemoryManifest(): AgentManifest {
  const base = AGENT_TEMPLATES.find((t) => t.id === 'device-telemetry');
  if (!base) throw new Error('template missing');
  const manifest = structuredClone(base.manifest) as AgentManifest;
  manifest.memory = { mode: 'scoped' };
  manifest.workflow = {
    nodes: [
      { id: 'start', kind: 'trigger', label: 'Start', config: { inputKeys: [] } },
      { id: 'done', kind: 'output', label: 'Tone', config: { text: 'tone={{memory.tone}}' } },
    ],
    edges: [{ id: 'e1', from: 'start', fromPort: 'next', to: 'done' }],
  };
  return manifest;
}
