import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import request from 'supertest';

const appSourceExists = existsSync(new URL('../src/app.ts', import.meta.url));

describe('assessment HTTP contract', () => {
  it('serves the required root, health and Prometheus metrics responses', async () => {
    expect(appSourceExists).toBe(true);
    const [{ createApp }, { loadConfig }] = await Promise.all([
      import('../src/app.js'),
      import('../src/config.js'),
    ]);
    const app = createApp(loadConfig({}));

    expect((await request(app).get('/').expect(200)).body).toEqual({
      message: 'Hello from DevOps Task!', status: 'running', version: '1.0.0',
    });
    expect((await request(app).get('/health').expect(200)).body.status).toBe('ok');
    const metricsResponse = await request(app).get('/metrics').expect(200);
    expect(metricsResponse.headers['content-type']).toMatch(/text\/plain/);
    expect(metricsResponse.text).toContain('http_requests_total');
    expect(metricsResponse.text).toContain('http_errors_total');
    expect(metricsResponse.text).toContain('http_request_duration_seconds_bucket');
  });

  it('uses a JSON not-found response and increments bounded error metrics', async () => {
    expect(appSourceExists).toBe(true);
    const [{ createApp }, { loadConfig }] = await Promise.all([
      import('../src/app.js'),
      import('../src/config.js'),
    ]);
    const app = createApp(loadConfig({}));

    const missing = await request(app).get('/private/users/alice?token=do-not-log').expect(404);
    expect(missing.headers['content-type']).toMatch(/application\/json/);
    expect(missing.body).toMatchObject({ error: 'Not found' });

    const metrics = (await request(app).get('/metrics').expect(200)).text;
    expect(metrics).toContain('http_errors_total');
    expect(metrics).not.toContain('alice');
    expect(metrics).not.toContain('do-not-log');
  });
});
