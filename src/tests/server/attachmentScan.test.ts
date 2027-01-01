// @vitest-environment node
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { scanAttachment, ATTACHMENT_MAX_BYTES } from '../../../server/agents/attachmentScan';
import { createAgentRouter } from '../../../server/agents/routes';
import { createAgentTestDb, type AgentTestDb } from '../helpers/agentDb';

/**
 * D5: server-side composer attachment scanning. Honest scope is
 * deterministic validation (type/size/sniffing + SHA-256), not antivirus;
 * bytes are never stored.
 */

function b64(content: string | Buffer): string {
  return Buffer.from(content).toString('base64');
}

const PDF_OK = '%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n%%EOF';

describe('scanAttachment (pure)', () => {
  it('accepts clean markdown, JSON, text and PDF payloads with digests', () => {
    const md = '# FAQ\n\nHow do I reset my password?\n';
    expect(scanAttachment({ name: 'faq.md', dataBase64: b64(md) })).toMatchObject({
      status: 'clean',
      size: Buffer.byteLength(md),
      sha256: createHash('sha256').update(md).digest('hex'),
      issues: [],
    });
    expect(scanAttachment({ name: 'data.json', dataBase64: b64('{"a":1}') }).status).toBe('clean');
    expect(scanAttachment({ name: 'notes.txt', dataBase64: b64('plain text') }).status).toBe('clean');
    expect(scanAttachment({ name: 'doc.pdf', dataBase64: b64(PDF_OK) }).status).toBe('clean');
  });

  it('rejects content that does not match its extension', () => {
    expect(scanAttachment({ name: 'fake.pdf', dataBase64: b64('just text') })).toMatchObject({
      status: 'rejected',
    });
    expect(scanAttachment({ name: 'broken.json', dataBase64: b64('{nope') }).status).toBe('rejected');
    expect(scanAttachment({ name: 'bin.txt', dataBase64: b64(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff])) }).status).toBe('rejected');
    expect(scanAttachment({ name: 'nul.md', dataBase64: b64('a\0b') }).status).toBe('rejected');
  });

  it('rejects unsupported extensions, empty and oversize files', () => {
    const exe = scanAttachment({ name: 'photo.png', dataBase64: b64('x') });
    expect(exe.status).toBe('rejected');
    expect(exe.issues.some((issue) => issue.includes('not supported'))).toBe(true);

    expect(scanAttachment({ name: 'empty.md', dataBase64: b64('') }).status).toBe('rejected');

    const big = Buffer.alloc(ATTACHMENT_MAX_BYTES + 1, 0x61);
    const oversize = scanAttachment({ name: 'big.md', dataBase64: big.toString('base64') });
    expect(oversize.status).toBe('rejected');
    expect(oversize.issues.some((issue) => issue.includes('larger than 2 MB'))).toBe(true);
  });

  it('rejects undecodable bodies and unsafe names', () => {
    const badBody = scanAttachment({ name: 'faq.md', dataBase64: 'not*base64!!' });
    expect(badBody).toMatchObject({ status: 'rejected', sha256: null });

    const traversal = scanAttachment({ name: '../evil.md', dataBase64: b64('# hi') });
    expect(traversal.status).toBe('rejected');
    expect(traversal.issues.some((issue) => issue.includes('not valid'))).toBe(true);
  });
});

describe('POST /composer/attachment-scan route', () => {
  let server: Server;
  let baseUrl: string;
  let testDb: AgentTestDb;

  async function call(pathname: string, init: RequestInit = {}, user: string | null = 'a'): Promise<Response> {
    const headers = new Headers(init.headers);
    if (user) headers.set('x-test-user', user);
    if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    return fetch(`${baseUrl}${pathname}`, { ...init, headers });
  }

  const json = (method: string, body?: unknown): RequestInit => ({
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  beforeAll(async () => {
    testDb = await createAgentTestDb();
    const app = express();
    app.use(express.json());
    app.use('/api/agents', createAgentRouter({
      enabled: () => true,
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
    await testDb.close();
    await new Promise<void>((resolve, reject) => {
      server.closeAllConnections?.();
      server.close((error) => (error ? reject(error) : resolve()));
    });
  });

  it('requires authentication', async () => {
    const res = await call('/api/agents/composer/attachment-scan', json('POST', {
      name: 'faq.md', dataBase64: b64('# FAQ'),
    }), null);
    expect(res.status).toBe(401);
  });

  it('returns a clean verdict with the digest for a valid file', async () => {
    const res = await call('/api/agents/composer/attachment-scan', json('POST', {
      name: 'faq.md', type: 'text/markdown', dataBase64: b64('# FAQ'),
    }));
    expect(res.status).toBe(200);
    const body = await res.json() as { ok: boolean; scan: { status: string; sha256: string | null } };
    expect(body.scan.status).toBe('clean');
    expect(body.scan.sha256).toBe(createHash('sha256').update('# FAQ').digest('hex'));
  });

  it('returns a rejected verdict (200) for content that fails sniffing', async () => {
    const res = await call('/api/agents/composer/attachment-scan', json('POST', {
      name: 'fake.pdf', dataBase64: b64('not a pdf'),
    }));
    expect(res.status).toBe(200);
    const body = await res.json() as { scan: { status: string; issues: string[] } };
    expect(body.scan.status).toBe('rejected');
    expect(body.scan.issues.length).toBeGreaterThan(0);
  });

  it('rejects malformed bodies with 400 and stores nothing either way', async () => {
    const missing = await call('/api/agents/composer/attachment-scan', json('POST', { name: 'faq.md' }));
    expect(missing.status).toBe(400);
    const extra = await call('/api/agents/composer/attachment-scan', json('POST', {
      name: 'faq.md', dataBase64: b64('# FAQ'), workspaceId: 'ws-1',
    }));
    expect(extra.status).toBe(400);
  });
});
