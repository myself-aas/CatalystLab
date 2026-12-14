import { describe, expect, it, vi } from 'vitest';
import worker, { type WorkerBindings } from './worker';

function makeEnv(stream = new ReadableStream<Uint8Array>()): {
  env: WorkerBindings;
  run: ReturnType<typeof vi.fn>;
  assetFetch: ReturnType<typeof vi.fn>;
} {
  const run = vi.fn(async () => stream);
  const assetFetch = vi.fn(async () => new Response('asset'));
  return {
    env: {
      AI: { run },
      ASSETS: { fetch: assetFetch },
    },
    run,
    assetFetch,
  };
}

function chatRequest(body: unknown, headers: HeadersInit = {}): Request {
  return new Request('https://chat.example/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

describe('Workers AI chat endpoint', () => {
  it('streams the selected model response and forwards validated messages', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"response":"Hello"}\n\n'));
        controller.close();
      },
    });
    const { env, run } = makeEnv(stream);
    const request = chatRequest({
      model: '@cf/zai-org/glm-4.7-flash',
      messages: [{ role: 'user', content: 'Say hello.' }],
    });

    const response = await worker.fetch(request, env);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    expect(await response.text()).toContain('data: {"response":"Hello"}');
    expect(run).toHaveBeenCalledWith(
      '@cf/zai-org/glm-4.7-flash',
      expect.objectContaining({ stream: true, max_tokens: 1_024 }),
    );
  });

  it('rejects unsupported models before calling the AI binding', async () => {
    const { env, run } = makeEnv();
    const response = await worker.fetch(chatRequest({
      model: 'arbitrary/model',
      messages: [{ role: 'user', content: 'Hello.' }],
    }), env);

    expect(response.status).toBe(400);
    expect(run).not.toHaveBeenCalled();
  });

  it('rejects conversation history that does not end with a user message', async () => {
    const { env, run } = makeEnv();
    const response = await worker.fetch(chatRequest({
      model: '@cf/zai-org/glm-4.7-flash',
      messages: [{ role: 'assistant', content: 'Hello.' }],
    }), env);

    expect(response.status).toBe(400);
    expect(run).not.toHaveBeenCalled();
  });

  it('bounds request bodies before parsing or inference', async () => {
    const { env, run } = makeEnv();
    const request = new Request('https://chat.example/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': String(24 * 1024 + 1) },
      body: '{}',
    });

    const response = await worker.fetch(request, env);

    expect(response.status).toBe(413);
    expect(run).not.toHaveBeenCalled();
  });

  it('serves non-API paths from the static assets binding', async () => {
    const { env, assetFetch } = makeEnv();
    const request = new Request('https://chat.example/');

    const response = await worker.fetch(request, env);

    expect(response.status).toBe(200);
    expect(assetFetch).toHaveBeenCalledWith(request);
  });
});
