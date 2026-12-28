// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { AssetDeleteBatchError, AssetDeleteContinuationError, AssetDeleteQueueError, MAX_DELETE_OPERATIONS, MemoryAssetCache, MemoryAssetEgress, createAssetStore, processAssetDeleteMessage, type AssetDeleteMessage, type AssetDeleteQueueMessage, type AssetFetch } from '../../storage';
import { SupabaseAssetStore } from '../../storage/supabase';

const prefix = 'apps/a/v1/';
const file = (index: number) => `file-${String(index).padStart(4, '0')}.abcdef12.js`;
const files = (count: number) => Array.from({ length: count }, (_, index) => file(index));
const object = (name: string) => ({ name, id: `id-${name}` });

function listFetch(names: string[], deletions?: (key: string) => Response) {
  return vi.fn().mockImplementation(async (url: string, init: RequestInit) => {
    if (init.method === 'POST' && url.includes('/object/list/')) {
      const payload = JSON.parse(String(init.body)) as { prefix: string; offset: number; limit: number };
      return new Response(JSON.stringify(names.slice(payload.offset, payload.offset + payload.limit).map(object)));
    }
    if (init.method === 'DELETE') return deletions?.(decodeURIComponent(url.split('/').at(-1)!)) ?? new Response(null, { status: 200 });
    throw new Error(`Unexpected request ${init.method} ${url}`);
  });
}

function store(fetcher: unknown, queue?: { send?: (message: AssetDeleteQueueMessage) => Promise<void>; sendBatch?: (messages: { body: AssetDeleteQueueMessage }[]) => Promise<void> }) {
  return new SupabaseAssetStore({ url: 'https://project.supabase.co', key: 'test', bucket: 'assets', fetch: fetcher as AssetFetch, queue });
}

function deleteMessages(messages: AssetDeleteQueueMessage[]): AssetDeleteMessage[] {
  return messages.filter((message): message is AssetDeleteMessage => 'keys' in message);
}

describe('Phase 3 Supabase bounded deletion queue', () => {
  it('queues 200 file deletions in five messages of at most 40 and performs one request per object', async () => {
    const fetcher = listFetch(files(200)); const sendBatch = vi.fn().mockResolvedValue(undefined);
    await store(fetcher, { sendBatch }).deletePrefix(prefix);
    const messages = sendBatch.mock.calls.flatMap(([batch]) => batch.map((entry: { body: AssetDeleteQueueMessage }) => entry.body)) as AssetDeleteQueueMessage[];
    const deletes = deleteMessages(messages);
    expect(fetcher).toHaveBeenCalledTimes(3); expect(fetcher.mock.calls.every(([, init]) => init.method === 'POST')).toBe(true);
    expect(deletes.map((message) => message.keys.length)).toEqual([40, 40, 40, 40, 40]);
    expect(deletes.every((message) => message.keys.length <= MAX_DELETE_OPERATIONS && message.prefix === prefix)).toBe(true);
    expect(deletes.flatMap((message) => message.keys)).toEqual(files(200).map((name) => `${prefix}${name}`));
    for (const message of deletes) {
      const before = fetcher.mock.calls.filter(([, init]) => init.method === 'DELETE').length;
      await store(fetcher).processDeleteMessage(message);
      expect(fetcher.mock.calls.filter(([, init]) => init.method === 'DELETE').length - before).toBe(40);
    }
    expect(fetcher.mock.calls.filter(([, init]) => init.method === 'DELETE')).toHaveLength(200);
  });

  it('continues pagination when Supabase caps a requested 100-item page at 50', async () => {
    const fetcher = vi.fn().mockImplementation(async (_url: string, init: RequestInit) => {
      const payload = JSON.parse(String(init.body)) as { offset: number; limit: number };
      return new Response(JSON.stringify(files(200).slice(payload.offset, payload.offset + Math.min(payload.limit, 50)).map(object)));
    });
    const send = vi.fn().mockResolvedValue(undefined);
    await store(fetcher, { send }).deletePrefix(prefix);
    const messages = send.mock.calls.map(([message]) => message) as AssetDeleteQueueMessage[];
    expect(fetcher).toHaveBeenCalledTimes(5);
    expect(deleteMessages(messages).flatMap((message) => message.keys)).toHaveLength(200);
  });

  it('caps sendBatch groups at 40 messages as well as 40 keys per message', async () => {
    const fetcher = listFetch(files(1601)); const sendBatch = vi.fn().mockResolvedValue(undefined);
    await store(fetcher, { sendBatch }).deletePrefix(prefix);
    const groups = sendBatch.mock.calls.map(([batch]) => batch) as { body: AssetDeleteQueueMessage }[][];
    expect(groups.map((group) => group.length)).toEqual([40, 1]);
    expect(groups.flat().every(({ body }) => 'keys' in body && body.keys.length <= 40)).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(18);
  });

  it('reports a partial failure and resumes only failed/unattempted keys; 404 is idempotent', async () => {
    let fail = true;
    const fetcher = listFetch([], (key) => key === file(1) && fail ? new Response(null, { status: 503 }) : key === file(2) ? new Response(null, { status: 404 }) : new Response(null, { status: 200 }));
    const message: AssetDeleteMessage = { type: 'asset-delete', prefix, keys: files(3).map((name) => `${prefix}${name}`) };
    let error: AssetDeleteBatchError | undefined;
    try { await store(fetcher).processDeleteMessage(message); } catch (caught) { error = caught as AssetDeleteBatchError; }
    expect(error).toBeInstanceOf(AssetDeleteBatchError);
    expect(error).toMatchObject({ status: 503, failedKey: `${prefix}${file(1)}`, completedKeys: [`${prefix}${file(0)}`], pendingKeys: [`${prefix}${file(1)}`, `${prefix}${file(2)}`] });
    expect(fetcher).toHaveBeenCalledTimes(2);
    fail = false;
    await store(fetcher).processDeleteMessage(error!.retryMessages[0]);
    expect(fetcher.mock.calls.filter(([, init]) => init.method === 'DELETE').map(([url]) => decodeURIComponent(url.split('/').at(-1)!))).toEqual([file(0), file(1), file(1), file(2)]);
  });

  it('treats Supabase 400 object-not-found as idempotent but preserves unrelated 400s', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ statusCode: '404', error: 'not_found', message: 'Object not found', code: 'NoSuchKey' }), { status: 400 })).mockResolvedValueOnce(new Response(JSON.stringify({ statusCode: '400', error: 'invalid', message: 'Invalid key' }), { status: 400 }));
    const backend = store(fetcher); const message = { type: 'asset-delete' as const, prefix, keys: [`${prefix}${file(0)}`] };
    await expect(backend.processDeleteMessage(message)).resolves.toBeUndefined();
    await expect(backend.processDeleteMessage(message)).rejects.toMatchObject({ status: 400 });
  });

  it('without a queue, stops at 40 external calls and returns explicit resumable chunks', async () => {
    const fetcher = listFetch(files(200));
    let error: AssetDeleteContinuationError | undefined;
    try { await store(fetcher).deletePrefix(prefix); } catch (caught) { error = caught as AssetDeleteContinuationError; }
    expect(error).toBeInstanceOf(AssetDeleteContinuationError);
    expect(fetcher).toHaveBeenCalledTimes(40);
    expect(error?.completedKeys).toHaveLength(37);
    const pending = deleteMessages(error!.pendingMessages);
    expect(pending.map((message) => message.keys.length)).toEqual([40, 40, 40, 40, 3]);
    expect(pending.flatMap((message) => message.keys)).toEqual(files(200).slice(37).map((name) => `${prefix}${name}`));
    for (const message of pending) await store(fetcher).processDeleteMessage(message);
    expect(fetcher.mock.calls.filter(([, init]) => init.method === 'DELETE')).toHaveLength(200);
  });

  it('does not exceed 40 external calls when multiple queue messages share one invocation', async () => {
    const fetcher = listFetch([]); const backend = store(fetcher);
    const first: AssetDeleteMessage = { type: 'asset-delete', prefix, keys: files(40).map((name) => `${prefix}${name}`) };
    const second: AssetDeleteMessage = { type: 'asset-delete', prefix, keys: files(80).slice(40).map((name) => `${prefix}${name}`) };
    await backend.processDeleteMessage(first);
    let error: AssetDeleteBatchError | undefined;
    try { await backend.processDeleteMessage(second); } catch (caught) { error = caught as AssetDeleteBatchError; }
    expect(error).toBeInstanceOf(AssetDeleteBatchError); expect(error?.status).toBe(429); expect(error?.pendingKeys).toEqual(second.keys);
    expect(fetcher).toHaveBeenCalledTimes(40);
    await store(fetcher).processDeleteMessage(error!.retryMessages[0]);
    expect(fetcher).toHaveBeenCalledTimes(80);
  });

  it('reports unsent queue messages after a partial enqueue failure', async () => {
    const fetcher = listFetch(files(81)); const send = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('queue unavailable'));
    let error: AssetDeleteQueueError | undefined;
    try { await store(fetcher, { send }).deletePrefix(prefix); } catch (caught) { error = caught as AssetDeleteQueueError; }
    expect(error).toBeInstanceOf(AssetDeleteQueueError);
    expect(deleteMessages(error!.pendingMessages).map((message) => message.keys.length)).toEqual([40, 1]);
    expect(fetcher.mock.calls.every(([, init]) => init.method === 'POST')).toBe(true);
  });

  it('rejects oversized and out-of-prefix queue messages before any fetch', async () => {
    const fetcher = listFetch([]); const backend = store(fetcher);
    await expect(backend.processDeleteMessage({ type: 'asset-delete', prefix, keys: files(41).map((name) => `${prefix}${name}`) })).rejects.toThrow(/at most 40/);
    await expect(backend.processDeleteMessage({ type: 'asset-delete', prefix, keys: ['apps/b/v1/file.abcdef12.js'] })).rejects.toThrow(/escapes prefix/);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('continues deep listings across queue messages without exceeding 40 list calls', async () => {
    const fetcher = vi.fn().mockImplementation(async (_url: string, init: RequestInit) => {
      const payload = JSON.parse(String(init.body)) as { prefix: string; offset: number };
      if (payload.offset > 0) return new Response('[]');
      if (payload.prefix === 'apps/a/v1') return new Response(JSON.stringify(Array.from({ length: 41 }, (_, index) => ({ name: `folder-${index}`, id: null }))));
      return new Response('[]');
    });
    const send = vi.fn().mockResolvedValue(undefined);
    await store(fetcher, { send }).deletePrefix(prefix);
    expect(fetcher).toHaveBeenCalledTimes(40);
    const messages = send.mock.calls.map(([message]) => message) as AssetDeleteQueueMessage[];
    expect(messages).toHaveLength(3); expect(messages.every((message) => 'folder' in message && message.type === 'asset-delete-list')).toBe(true);
    for (const message of messages) await store(fetcher, { send }).processDeleteMessage(message);
    expect(fetcher).toHaveBeenCalledTimes(43);
  });

  it('exposes the same queue consumer through the structural factory seam', async () => {
    const fetcher = listFetch([]); const queue = { send: vi.fn().mockResolvedValue(undefined) };
    const backend = createAssetStore({ ASSET_STORE: 'supabase', SUPABASE_URL: 'https://project.supabase.co' }, { cache: new MemoryAssetCache(), egress: new MemoryAssetEgress(), fetch: fetcher as AssetFetch, queue, supabase: { url: 'https://project.supabase.co', writeKey: 'test', fetch: fetcher as AssetFetch, queue } });
    await expect(processAssetDeleteMessage(backend, { type: 'asset-delete', prefix, keys: [] })).resolves.toBeUndefined();
  });
});
