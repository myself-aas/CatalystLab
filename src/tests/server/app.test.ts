// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { createApp, isCompressibleContentType, toResponseBuffer } from '../../../server/app';

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const app = await createApp();
  app.get('/__test/events', (_req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.write('data: ready\n\n');
    res.end();
  });
  app.get('/__test/bytes', (_req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.end(new Uint8Array(Buffer.from('null')));
  });
  app.get('/__test/large-json', (_req, res) => {
    res.json({ payload: 'x'.repeat(2048) });
  });
  // Mirrors Vite/sirv static serving: headers flushed before the body is
  // piped (e.g. /brand/clab-mark.svg in dev). Compression must not set
  // headers afterwards (ERR_HTTP_HEADERS_SENT crashed the dev server).
  app.get('/__test/flushed-large', (_req, res) => {
    const body = `<svg>${'x'.repeat(2048)}</svg>`;
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Content-Length', String(Buffer.byteLength(body)));
    res.flushHeaders();
    res.end(body);
  });
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.closeAllConnections?.();
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

async function withoutStorageConfiguration<T>(operation: () => Promise<T>): Promise<T> {
  const databaseUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    return await operation();
  } finally {
    if (databaseUrl !== undefined) process.env.DATABASE_URL = databaseUrl;
  }
}

describe('security headers', () => {
  it('allows Supabase Auth and removes retired Firebase endpoints from the static CSP', async () => {
    const headers = await import('node:fs/promises').then(({ readFile }) => readFile('public/_headers', 'utf8'));
    const policy = headers.match(/Content-Security-Policy:\s*([^\r\n]+)/)?.[1] ?? '';
    expect(policy).toContain('https://*.supabase.co');
    expect(policy).not.toContain('identitytoolkit.googleapis.com');
    expect(policy).not.toContain('accounts.google.com');
    expect(policy).not.toContain('firebaseapp.com');
    // Scripts stay strict; inline style *attributes* are allowed for positioned
    // chatcn graph nodes, while inline style elements remain 'self'-only.
    expect(policy).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(policy).toContain("style-src-attr 'unsafe-inline'");
    const response = await fetch(`${baseUrl}/api/health`);
    expect(response.headers.get('content-security-policy')).toContain('https://*.supabase.co');
  });
});

describe('GET /api/health', () => {
  it('returns minimal liveness for the coding platform', async () => {
    const response = await fetch(`${baseUrl}/api/health`);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.ok).toBe(true);
    expect(body.mode).toBe('coding-platform');
    expect(body.memoryUsageMb).toBeUndefined();
    expect(body.platform).toBeUndefined();
  });
});

describe('workspace authorization', () => {
  it('fails closed when workspace storage is not configured', async () => {
    await withoutStorageConfiguration(async () => {
      const [retiredAuth, projects, legacyProjects] = await Promise.all([
        fetch(`${baseUrl}/api/auth/get-session`),
        fetch(`${baseUrl}/api/workspace/projects`),
        fetch(`${baseUrl}/api/lab/projects`),
      ]);
      // The retired session endpoints answer 404; Supabase is client-managed.
      expect(retiredAuth.status).toBe(404);
      expect(projects.status).toBe(503);
      // Stage-1 legacy alias: /api/lab serves the same router.
      expect(legacyProjects.status).toBe(503);
    });
  });

  it('rejects cross-origin project mutations before auth or database access', async () => {
    const response = await fetch(`${baseUrl}/api/workspace/projects`, {
      method: 'POST',
      headers: { Origin: 'https://untrusted.example', 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'not created', framework: 'react-vite', files: { '/App.js': 'x' } }),
    });
    expect(response.status).toBe(403);
  });

  it('rejects non-JSON project mutations', async () => {
    const response = await fetch(`${baseUrl}/api/workspace/projects`, { method: 'POST', body: 'not-json' });
    expect(response.status).toBe(415);
  });

  it('returns client errors for malformed and oversized project JSON', async () => {
    const malformed = await fetch(`${baseUrl}/api/workspace/projects`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{invalid' });
    expect(malformed.status).toBe(400);
    expect((await malformed.json()).error).toContain('valid JSON');
    const oversized = await fetch(`${baseUrl}/api/workspace/projects`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: 'x'.repeat(256 * 1024) }) });
    expect(oversized.status).toBe(413);
    expect((await oversized.json()).error).toContain('too large');
  });
});

describe('unknown API routes', () => {
  it('return 404 JSON rather than the application shell', async () => {
    const response = await fetch(`${baseUrl}/api/unknown`);
    expect(response.status).toBe(404);
    expect((await response.json()).ok).toBe(false);
  });
});

describe('response compression and byte handling', () => {
  it('compresses text responses larger than the threshold', async () => {
    const response = await fetch(`${baseUrl}/__test/large-json`, { headers: { 'Accept-Encoding': 'gzip' } });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-encoding')).toBe('gzip');
    expect((await response.json()).payload).toHaveLength(2048);
  });

  it('passes through large bodies whose headers were already flushed', async () => {
    const response = await fetch(`${baseUrl}/__test/flushed-large`, { headers: { 'Accept-Encoding': 'gzip' } });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-encoding')).toBeNull();
    const text = await response.text();
    expect(text.startsWith('<svg>')).toBe(true);
    expect(text.length).toBeGreaterThan(2048);
    const health = await fetch(`${baseUrl}/api/health`);
    expect(health.status).toBe(200);
  });

  it('preserves bytes from Uint8Array chunks', async () => {
    const response = await fetch(`${baseUrl}/__test/bytes`);
    expect(await response.text()).toBe('null');
  });

  it('passes streaming responses through safely', async () => {
    const response = await fetch(`${baseUrl}/__test/events`, { headers: { 'Accept-Encoding': 'gzip' } });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-encoding')).toBeNull();
    expect(await response.text()).toContain('data: ready');
  });

  it('classifies compressible content types', () => {
    expect(isCompressibleContentType('text/html; charset=utf-8')).toBe(true);
    expect(isCompressibleContentType('application/json')).toBe(true);
    expect(isCompressibleContentType('image/svg+xml')).toBe(true);
    expect(isCompressibleContentType('image/png')).toBe(false);
    expect(isCompressibleContentType('application/octet-stream')).toBe(false);
    expect(isCompressibleContentType('text/event-stream')).toBe(false);
  });

  it('respects typed-array view offsets', () => {
    const view = new Uint8Array([0, 110, 117, 108, 108, 0]).subarray(1, 5);
    expect(toResponseBuffer(view).toString('utf8')).toBe('null');
  });
});
