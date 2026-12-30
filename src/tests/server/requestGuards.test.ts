// @vitest-environment node
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { workspaceGuards } from '../../../server/core/requestGuards';

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const app = express();
  app.use(workspaceGuards());
  app.all('/echo', (req, res) => {
    res.json({ ok: true, body: req.body ?? null });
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

describe('workspaceGuards', () => {
  it('rejects a POST from a cross-site origin with 403', async () => {
    const response = await fetch(`${baseUrl}/echo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: JSON.stringify({ hello: 'world' }),
    });
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ ok: false });
  });

  it('rejects a POST that is not JSON with 415', async () => {
    const response = await fetch(`${baseUrl}/echo`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: 'hello',
    });
    expect(response.status).toBe(415);
    await expect(response.json()).resolves.toMatchObject({ ok: false });
  });

  it('sets Cache-Control: private, no-store on a GET', async () => {
    const response = await fetch(`${baseUrl}/echo`);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });

  it('passes a POST with no Origin and parses its JSON body', async () => {
    const response = await fetch(`${baseUrl}/echo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hello: 'world' }),
    });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true, body: { hello: 'world' } });
  });
});
