import express from 'express';
import { get } from 'node:http';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { startServer } from '../src/main.js';

describe('graceful HTTP shutdown', () => {
  it('stops accepting connections and drains a request already in flight', async () => {
    const app = express();
    let releaseSlowResponse!: () => void;
    let slowRequestStarted!: () => void;
    const started = new Promise<void>((resolve) => { slowRequestStarted = resolve; });
    const release = new Promise<void>((resolve) => { releaseSlowResponse = resolve; });
    app.get('/slow', async (_req, res) => {
      slowRequestStarted();
      await release;
      res.status(200).send('finished');
    });

    const config = { ...loadConfig({}), port: 0 };
    const handle = await startServer(config, app);
    const address = handle.server.address();
    if (!address || typeof address === 'string') throw new Error('Expected TCP server address.');
    const activeRequest = new Promise<number>((resolve, reject) => {
      const incoming = get({ host: '127.0.0.1', port: address.port, path: '/slow' }, (response) => {
        response.resume();
        response.once('end', () => resolve(response.statusCode ?? 0));
      });
      incoming.once('error', (error) => { console.error('test diagnostic: request error', error); reject(error); });
    });

    try {
      await Promise.race([
        started,
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`Slow endpoint not reached at port ${address.port}`)), 1000)),
      ]);
      const closePromise = handle.close('SIGTERM');
      expect(handle.server.listening).toBe(false);
      releaseSlowResponse();
      expect(await activeRequest).toBe(200);
      expect(await closePromise).toBeUndefined();
    } finally {
      releaseSlowResponse();
      await handle.close('test-cleanup');
    }
  });
});
