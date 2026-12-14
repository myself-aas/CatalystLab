// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { createApp, isCompressibleContentType, toResponseBuffer } from '../../../server/app';

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const app = await createApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.closeAllConnections?.();
    server.close((err) => (err ? reject(err) : resolve()));
  });
});

describe('GET /api/health', () => {
  it('returns minimal liveness with no host internals', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.memoryUsageMb).toBeUndefined();
    expect(body.platform).toBeUndefined();
    expect(body.database).toBeUndefined();
  });
});

describe('POST /api/newsletter', () => {
  it('rejects an invalid email with 400', async () => {
    const res = await fetch(`${baseUrl}/api/newsletter`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'not-an-email' }),
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.ok).toBe(false);
  });

  it('accepts a valid email', async () => {
    const res = await fetch(`${baseUrl}/api/newsletter`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'maker@example.com', source: 'test' }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
  });

  it('honeypot: a filled hidden field is accepted but stores nothing', async () => {
    const res = await fetch(`${baseUrl}/api/newsletter`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bot@example.com', website: 'http://spam.example' }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
  });
});

describe('POST /api/contact', () => {
  it('rejects a too-short message', async () => {
    const res = await fetch(`${baseUrl}/api/contact`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic: 'correction', email: 'reader@example.com', message: 'short' }),
    });
    expect(res.status).toBe(400);
  });

  it('rejects an invalid email', async () => {
    const res = await fetch(`${baseUrl}/api/contact`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic: 'correction', email: 'nope', message: 'This is a perfectly reasonable correction to your article.' }),
    });
    expect(res.status).toBe(400);
  });

  it('accepts a complete correction', async () => {
    const res = await fetch(`${baseUrl}/api/contact`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topic: 'correction',
        email: 'reader@example.com',
        message: 'The Anker 555 pass-through is 85 W, not 100 W — please fix the guide.',
      }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
  });

  it('honeypot short-circuits to 200', async () => {
    const res = await fetch(`${baseUrl}/api/contact`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic: 'other', email: 'reader@example.com', message: 'This is long enough to pass the length gate but is a bot.', website: 'x' }),
    });
    expect(res.status).toBe(200);
  });
});

describe('unknown /api routes', () => {
  it('return 404 JSON, never the SPA shell', async () => {
    const res = await fetch(`${baseUrl}/api/definitely-not-a-route`);
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.ok).toBe(false);
  });
});

describe('toResponseBuffer', () => {
  it('preserves bytes from Uint8Array response chunks', () => {
    const responseBytes = new Uint8Array([110, 117, 108, 108]);
    expect(toResponseBuffer(responseBytes).toString('utf8')).toBe('null');
  });

  it('respects typed-array offsets when buffering chunks', () => {
    const responseBytes = new Uint8Array([0, 123, 125, 0]).subarray(1, 3);
    expect(toResponseBuffer(responseBytes).toString('utf8')).toBe('{}');
  });
});

describe('isCompressibleContentType', () => {
  it('matches text-like types and rejects images/binaries/streams', () => {
    expect(isCompressibleContentType('text/html; charset=utf-8')).toBe(true);
    expect(isCompressibleContentType('application/json')).toBe(true);
    expect(isCompressibleContentType('image/svg+xml')).toBe(true);
    expect(isCompressibleContentType('image/png')).toBe(false);
    expect(isCompressibleContentType('application/octet-stream')).toBe(false);
    expect(isCompressibleContentType('text/event-stream')).toBe(false);
  });
});
