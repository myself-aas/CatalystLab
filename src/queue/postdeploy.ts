import type { D1Database } from '../api/apps';
import type { AssetCache } from '../storage/types';
import { validVersionId } from '../storage/publishManifest';
import { ZONE } from '../workers/routes';

export interface PostdeployMessage { type: 'postdeploy'; versionId: string; appId: string; hostname: string }
export interface PostdeployQueue { send(message: PostdeployMessage): Promise<void> }
export interface QueueMessage { body: unknown; ack(): void; retry(): void }
export interface QueueBatch { messages: QueueMessage[]; ackAll(): void; retryAll(): void }
export interface PostdeployJob { version_id: string; app_id: string; hostname: string; sent_at: number | null; completed_at: number | null; attempts: number }
export interface PostdeployDependencies { db: D1Database; cache?: AssetCache; fetch?: typeof fetch; now?: () => number }

const RETRY_MS = 5 * 60 * 1000;

export function routeCacheKey(hostname: string): string { return `https://${hostname}/__clab-route`; }
export function rootCacheKey(hostname: string): string { return `https://${hostname}/`; }

function defaultCache(): AssetCache | undefined { return typeof caches === 'undefined' ? undefined : (caches as CacheStorage & { default?: AssetCache }).default; }

export async function dispatchPostdeploy(db: D1Database, queue: PostdeployQueue | undefined, versionId: string, now = Date.now()): Promise<'completed' | 'queued' | 'pending'> {
  const job = await db.prepare('SELECT version_id, app_id, hostname, sent_at, completed_at, attempts FROM postdeploy_jobs WHERE version_id = ?').bind(versionId).first<PostdeployJob>();
  if (!job) return 'pending';
  if (job.completed_at !== null) return 'completed';
  if (!queue) return 'pending';
  if (job.sent_at !== null && job.sent_at > now - RETRY_MS) return 'queued';
  const claimed = await db.prepare('UPDATE postdeploy_jobs SET sent_at = ?, attempts = attempts + 1 WHERE version_id = ? AND completed_at IS NULL AND (sent_at IS NULL OR sent_at <= ?) RETURNING version_id').bind(now, versionId, now - RETRY_MS).first<{ version_id: string }>();
  if (!claimed) return 'queued';
  try { await queue.send({ type: 'postdeploy', versionId: job.version_id, appId: job.app_id, hostname: job.hostname }); }
  catch (error) { await db.prepare('UPDATE postdeploy_jobs SET sent_at = NULL WHERE version_id = ? AND sent_at = ? AND completed_at IS NULL').bind(versionId, now).run(); throw error; }
  return 'queued';
}

/** A scheduled/manual retry seam; only unsent or stale jobs are selected, bounded to 10. */
export async function retryPendingPostdeploy(db: D1Database, queue: PostdeployQueue | undefined, now = Date.now()): Promise<number> {
  if (!queue) return 0;
  const rows = await db.prepare('SELECT version_id FROM postdeploy_jobs WHERE completed_at IS NULL AND (sent_at IS NULL OR sent_at <= ?) ORDER BY created_at LIMIT 10').bind(now - RETRY_MS).all<{ version_id: string }>();
  let sent = 0;
  for (const row of rows.results) if (await dispatchPostdeploy(db, queue, row.version_id, now) === 'queued') sent++;
  return sent;
}

function message(value: unknown): value is PostdeployMessage {
  if (!value || typeof value !== 'object') return false;
  const data = value as Record<string, unknown>;
  return data.type === 'postdeploy' && validVersionId(data.versionId) && typeof data.appId === 'string' && typeof data.hostname === 'string';
}

/** Purge only hostname-scoped, version-independent keys; immutable asset keys are never purged. */
export async function purgeHostname(cache: AssetCache, hostname: string): Promise<void> {
  if (cache.delete) {
    await cache.delete(routeCacheKey(hostname));
    await cache.delete(rootCacheKey(hostname));
  }
}

/** Repeating a delivery is safe: cache deletes are idempotent and a warm is a single GET. */
export async function processPostdeploy(value: unknown, dependencies: PostdeployDependencies): Promise<void> {
  if (!message(value)) throw new Error('Invalid postdeploy message');
  const now = dependencies.now?.() ?? Date.now();
  const job = await dependencies.db.prepare('SELECT j.version_id, j.app_id, j.hostname, j.completed_at, a.subdomain, a.status, a.current_version FROM postdeploy_jobs j JOIN apps a ON a.id = j.app_id WHERE j.version_id = ? AND j.app_id = ?').bind(value.versionId, value.appId).first<PostdeployJob & { subdomain: string; status: string; current_version: string | null }>();
  if (!job) throw new Error('Postdeploy job not found');
  if (job.completed_at !== null) return;
  const hostname = `${job.subdomain}.${ZONE}`;
  if (job.hostname !== hostname || value.hostname !== hostname) throw new Error('Postdeploy hostname mismatch');
  const cache = dependencies.cache ?? defaultCache();
  if (!cache?.delete) throw new Error('Postdeploy requires caches.default.delete');
  await purgeHostname(cache, hostname);
  if (job.status === 'live' && job.current_version) {
    const response = await (dependencies.fetch ?? globalThis.fetch)(new Request(rootCacheKey(hostname), { method: 'GET', redirect: 'manual' }));
    if (!response.ok) { await response.body?.cancel().catch(() => undefined); throw new Error(`Route warm failed (${response.status})`); }
    // The entry shell is capped at 64 KiB; consume it so duplicate warm requests remain independent.
    await response.arrayBuffer();
  }
  await dependencies.db.prepare('UPDATE postdeploy_jobs SET completed_at = ? WHERE version_id = ? AND completed_at IS NULL').bind(now, value.versionId).run();
}

export async function consumePostdeploy(batch: QueueBatch, dependencies: PostdeployDependencies): Promise<void> {
  for (const item of batch.messages) {
    try { await processPostdeploy(item.body, dependencies); item.ack(); }
    catch { item.retry(); }
  }
}
