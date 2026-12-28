import { randomUUID } from 'node:crypto';
import { AssetDeleteBatchError, AssetDeleteContinuationError, SupabaseAssetStore, isSupabaseServiceRoleKey, type AssetDeleteMessage, type AssetDeleteQueueMessage } from '../src/storage/supabase';
import type { AssetFetch } from '../src/storage/types';

interface Options { files: number; readOnly: boolean; dryRun: boolean; help: boolean }
interface Observation { method: string; path: string; status: number; contentType?: string; contentLength?: string; contentRange?: string; authenticated: boolean; requestContentType?: string; requestRange?: string; bodyBytes?: number; requestedLimit?: number; offset?: number; pageSize?: number; message?: string }
interface Check { name: string; status: 'pass' | 'skip'; details?: Record<string, unknown> }

const usage = `Supabase Storage integration (explicit live opt-in)

  SUPABASE_ASSET_INTEGRATION=1 npm run test:assets:supabase
  SUPABASE_ASSET_INTEGRATION=1 npm run test:assets:supabase -- --files 1501
  SUPABASE_ASSET_INTEGRATION=1 npm run test:assets:supabase -- --read-only
  npm run test:assets:supabase -- --dry-run

Environment:
  SUPABASE_ASSET_TEST_URL       Supabase project URL (or SUPABASE_URL)
  SUPABASE_ASSET_TEST_BUCKET    Bucket name (default: assets)
  SUPABASE_ASSET_TEST_PREFIX    Optional exact __integration__/phase3/<UUID>/ fixture prefix
  SUPABASE_ASSET_TEST_WRITE_KEY  Explicit storage-scoped write credential; never a service-role key
  SUPABASE_ASSET_TEST_EXISTING_KEY  Optional existing public object for --read-only

The full run creates only synthetic files under __integration__/phase3/<random>/ and cleans them in finally.
No credential values are printed. The router itself uses public-read URLs and no key.`;

function options(args: string[]): Options {
  const result: Options = { files: 205, readOnly: false, dryRun: false, help: false };
  for (let index = 0; index < args.length; index++) {
    const value = args[index];
    if (value === '--help' || value === '-h') result.help = true;
    else if (value === '--dry-run') result.dryRun = true;
    else if (value === '--read-only') result.readOnly = true;
    else if (value === '--files') {
      const count = Number(args[++index]);
      if (!Number.isSafeInteger(count) || count < 101 || count > 2000) throw new Error('--files must be between 101 and 2000');
      result.files = count;
    } else throw new Error(`Unknown argument: ${value}`);
  }
  return result;
}

function assert(condition: unknown, message: string): asserts condition { if (!condition) throw new Error(message); }
function bytes(value: string): ArrayBuffer { return new TextEncoder().encode(value).buffer as ArrayBuffer; }
function file(index: number): string { return `file-${String(index).padStart(4, '0')}.abcdef12.js`; }
function observation(requests: Observation[], method: string, path: string): Observation | undefined { return [...requests].reverse().find((item) => item.method === method && item.path.includes(path)); }

async function main(): Promise<void> {
  const opts = options(process.argv.slice(2));
  if (opts.help) { console.log(usage); return; }
  if (opts.dryRun || process.env.SUPABASE_ASSET_INTEGRATION !== '1') {
    console.log(JSON.stringify({ mode: 'dry-run', checks: ['public-read-no-key', 'range', 'missing-object', 'head', 'content-type', 'pagination-and-delete'], files: opts.files, readOnly: opts.readOnly, liveOptIn: process.env.SUPABASE_ASSET_INTEGRATION === '1', urlConfigured: Boolean(process.env.SUPABASE_ASSET_TEST_URL || process.env.SUPABASE_URL), writeCredentialConfigured: Boolean(process.env.SUPABASE_ASSET_TEST_WRITE_KEY || process.env.SUPABASE_ASSET_WRITE_KEY) }, null, 2));
    if (!opts.dryRun) { console.error('Live checks were not run. Set SUPABASE_ASSET_INTEGRATION=1 and provide the scoped test credential.'); process.exitCode = 2; }
    return;
  }

  const url = process.env.SUPABASE_ASSET_TEST_URL || process.env.SUPABASE_URL;
  const bucket = process.env.SUPABASE_ASSET_TEST_BUCKET || 'assets';
  const writeKey = process.env.SUPABASE_ASSET_TEST_WRITE_KEY || process.env.SUPABASE_ASSET_WRITE_KEY;
  const existingKey = process.env.SUPABASE_ASSET_TEST_EXISTING_KEY;
  if (!url) throw new Error('SUPABASE_ASSET_TEST_URL (or SUPABASE_URL) is required');
  if (!opts.readOnly && !writeKey) throw new Error('SUPABASE_ASSET_TEST_WRITE_KEY (or SUPABASE_ASSET_WRITE_KEY) is required for fixture writes');
  if (writeKey && isSupabaseServiceRoleKey(writeKey)) throw new Error('Service-role keys are not accepted; provide a storage-scoped test credential');

  const configuredPrefix = process.env.SUPABASE_ASSET_TEST_PREFIX;
  if (configuredPrefix && !/^__integration__\/phase3\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/$/i.test(configuredPrefix)) throw new Error('SUPABASE_ASSET_TEST_PREFIX must be an isolated __integration__/phase3/<UUID>/ prefix');
  const prefix = configuredPrefix ?? `__integration__/phase3/${randomUUID()}/`;
  const main = `${prefix}main.abcdef12.js`;
  const payload = 'console.log("CatalystLab Supabase Storage integration");\n';
  const requests: Observation[] = [];
  const checks: Check[] = [];
  const uploaded: string[] = [];
  let cleanupNeeded = false;

  const observedFetch: AssetFetch = async (input, init) => {
    const headers = new Headers(init?.headers);
    const response = await fetch(input, init);
    const item: Observation = { method: init?.method ?? 'GET', path: new URL(String(input)).pathname, status: response.status, authenticated: headers.has('authorization') || headers.has('apikey') };
    if (response.headers.get('content-type')) item.contentType = response.headers.get('content-type')!;
    if (response.headers.get('content-length')) item.contentLength = response.headers.get('content-length')!;
    if (response.headers.get('content-range')) item.contentRange = response.headers.get('content-range')!;
    if (headers.get('content-type')) item.requestContentType = headers.get('content-type')!;
    if (headers.get('range')) item.requestRange = headers.get('range')!;
    if (item.method === 'HEAD') item.bodyBytes = response.body === null ? 0 : (await response.clone().arrayBuffer()).byteLength;
    if (item.path.includes('/object/list/')) {
      try { const payload = JSON.parse(String(init?.body)) as { limit?: number; offset?: number }; item.requestedLimit = payload.limit; item.offset = payload.offset; } catch { /* not a JSON list */ }
      try { const page = await response.clone().json() as unknown; if (Array.isArray(page)) item.pageSize = page.length; else if (page && typeof page === 'object' && 'message' in page && typeof page.message === 'string' && /limit|max/i.test(page.message)) item.message = page.message; } catch { /* report status only */ }
    }
    requests.push(item);
    return response;
  };

  const reader = () => new SupabaseAssetStore({ url, bucket, publicRead: true, fetch: observedFetch });
  const writer = (queue?: { send(message: AssetDeleteQueueMessage): Promise<void> }) => new SupabaseAssetStore({ url, bucket, publicRead: true, writeKey, fetch: observedFetch, queue });

  async function probeList(limit: number): Promise<Observation> {
    const response = await observedFetch(`${new URL(url!).origin}/storage/v1/object/list/${encodeURIComponent(bucket)}`, { method: 'POST', headers: { apikey: writeKey!, Authorization: `Bearer ${writeKey}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ prefix: prefix.slice(0, -1), limit, offset: 0, sortBy: { column: 'name', order: 'asc' } }) });
    await response.body?.cancel().catch(() => undefined);
    return requests.at(-1)!;
  }

  async function drainDelete(): Promise<void> {
    const queued: AssetDeleteQueueMessage[] = [];
    const queue = { async send(message: AssetDeleteQueueMessage) { queued.push(message); } };
    await writer(queue).deletePrefix(prefix);
    let iterations = 0;
    while (queued.length) {
      if (++iterations > 100) throw new Error('Deletion queue did not drain');
      await writer(queue).processDeleteMessage(queued.shift()!);
    }
  }

  try {
    if (!opts.readOnly) {
      cleanupNeeded = true;
      await writer().put(main, bytes(payload), { contentType: 'application/javascript' }); uploaded.push(main);
      for (let start = 1; start < opts.files; start += 10) {
        const results = await Promise.allSettled(Array.from({ length: Math.min(10, opts.files - start) }, async (_, offset) => {
          const index = start + offset; const key = `${prefix}${file(index)}`;
          await writer().put(key, bytes(`export const fixture = ${index};\n`), { contentType: 'application/javascript' }); uploaded.push(key);
        }));
        const failure = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');
        if (failure) throw failure.reason;
      }
    }

    const target = opts.readOnly ? existingKey : main;
    if (target) {
      const publicReader = reader();
      const full = await publicReader.get(target);
      assert(full?.body, 'Public GET returned no object');
      const fullBody = Buffer.from(await new Response(full.body).arrayBuffer());
      if (!opts.readOnly) assert(fullBody.toString() === payload, 'Public GET body did not match upload');
      const publicRequest = observation(requests, 'GET', target);
      assert(publicRequest && publicRequest.path.includes('/object/public/') && !publicRequest.authenticated, 'Public GET used credentials or a private endpoint');
      checks.push({ name: 'public-read-no-key', status: 'pass', details: { status: publicRequest.status, transferredBytes: full.transferredBytes ?? fullBody.byteLength } });

      assert(fullBody.byteLength > 0, 'Existing object is empty; Range cannot be checked');
      const offset = Math.min(5, fullBody.byteLength - 1); const length = Math.min(10, fullBody.byteLength - offset);
      const range = await publicReader.get(target, { offset, length });
      assert(range?.body, 'Range returned no body');
      const rangeBody = Buffer.from(await new Response(range.body).arrayBuffer());
      assert(rangeBody.equals(fullBody.subarray(offset, offset + length)), 'Range bytes do not match the requested slice');
      const rangeRequest = observation(requests, 'GET', target);
      assert(rangeRequest && !rangeRequest.authenticated, 'Range used credentials');
      const rangeTransferred = range.transferredBytes ?? range.range?.length;
      if (rangeRequest.status === 206) assert(rangeTransferred === length, 'Partial origin transfer was not reported as partial');
      if (rangeRequest.status === 200) assert(rangeTransferred === fullBody.byteLength, 'Ignored Range did not report full origin transfer');
      checks.push({ name: 'range', status: 'pass', details: { originStatus: rangeRequest.status, contentRange: rangeRequest.contentRange, originContentLength: rangeRequest.contentLength, adapterStatus: range.status, requestedBytes: length, returnedBytes: rangeBody.byteLength, transferredBytes: rangeTransferred, fullBytes: fullBody.byteLength } });

      const head = await publicReader.head(target);
      assert(head && head.size === fullBody.byteLength, 'HEAD size did not match the object');
      const headRequest = observation(requests, 'HEAD', target);
      assert(headRequest && !headRequest.authenticated && headRequest.bodyBytes === 0, 'HEAD used credentials or returned a body');
      const headFallback = requests.filter((item) => item.method === 'GET' && item.path.includes(target) && item.requestRange === 'bytes=0-0').at(-1);
      if (headRequest.contentLength === undefined && headFallback?.status === 206) assert(head.transferredBytes === 1, 'HEAD fallback did not report the one-byte range transfer');
      checks.push({ name: 'head', status: 'pass', details: { originStatus: headRequest.status, contentLength: headRequest.contentLength, bodyBytes: headRequest.bodyBytes, fallbackStatus: headFallback?.status, fallbackContentRange: headFallback?.contentRange, fallbackBytes: head.transferredBytes ?? 0 } });
      const upload = observation(requests, 'POST', target);
      checks.push({ name: 'content-type', status: 'pass', details: { upload: upload?.requestContentType, provider: publicRequest.contentType, head: headRequest.contentType, adapter: head.contentType } });
      if (target.endsWith('.js')) assert(head.contentType === 'application/javascript', 'Published .js content type was not application/javascript');
    } else {
      for (const name of ['public-read-no-key', 'range', 'head', 'content-type']) checks.push({ name, status: 'skip', details: { reason: 'Set SUPABASE_ASSET_TEST_EXISTING_KEY for read-only mode' } });
    }

    const missingKey = `${prefix}missing.abcdef12.js`;
    assert(await reader().get(missingKey) === null, 'Missing object did not resolve to null');
    const missing = observation(requests, 'GET', missingKey);
    assert(await reader().head(missingKey) === null, 'Missing HEAD did not resolve to null');
    const missingHead = observation(requests, 'HEAD', missingKey);
    const missingFallback = requests.filter((item) => item.method === 'GET' && item.path.includes(missingKey)).at(-1);
    checks.push({ name: 'missing-object', status: 'pass', details: { getStatus: missing?.status, headStatus: missingHead?.status, fallbackGetStatus: missingFallback?.status } });

    const keylessList = await observedFetch(`${new URL(url).origin}/storage/v1/object/list/${encodeURIComponent(bucket)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefix: prefix.slice(0, -1), limit: 100, offset: 0 }) });
    await keylessList.body?.cancel().catch(() => undefined);
    assert([400, 401, 403].includes(keylessList.status), 'Keyless private listing unexpectedly succeeded');
    checks.push({ name: 'keyless-private-list-denied', status: 'pass', details: { status: keylessList.status } });

    if (opts.readOnly) checks.push({ name: 'pagination-and-delete', status: 'skip', details: { reason: 'read-only mode' } });
    else {
      const capProbes = [await probeList(100), await probeList(101), await probeList(1000), await probeList(1001), await probeList(1500), await probeList(1501), await probeList(10000)];
      assert(capProbes.some((probe) => probe.status === 200 && (probe.pageSize ?? 0) > 0), 'Storage listing did not return fixture objects');
      const queued: AssetDeleteQueueMessage[] = [];
      const queue = { async send(message: AssetDeleteQueueMessage) { queued.push(message); } };
      const listStart = requests.length;
      await writer(queue).deletePrefix(prefix);
      const messages = queued.filter((message): message is AssetDeleteMessage => 'keys' in message);
      assert(messages.every((message) => message.keys.length <= 40), 'A deletion message exceeded 40 keys');
      assert(messages.flatMap((message) => message.keys).length === opts.files, 'Pagination missed objects');
      const pageSizes = requests.slice(listStart).filter((item) => item.path.includes('/object/list/')).map((item) => item.pageSize).filter((value): value is number => value !== undefined);
      for (const message of queued) await writer(queue).processDeleteMessage(message);
      const remaining: AssetDeleteQueueMessage[] = [];
      await writer({ async send(message) { remaining.push(message); } }).deletePrefix(prefix);
      assert(remaining.length === 0, 'Objects remained after deletion');
      const empty = await probeList(100);
      assert(empty.status === 200 && empty.pageSize === 0, 'Fixture prefix was not empty after deletion');
      await writer().processDeleteMessage({ type: 'asset-delete', prefix, keys: [main] });
      const repeatDelete = observation(requests, 'DELETE', main);
      assert(repeatDelete && [400, 404].includes(repeatDelete.status), 'Repeated deletion did not return a missing-object status');
      cleanupNeeded = false;
      const observedCap = Math.max(...capProbes.map((probe) => probe.pageSize ?? 0));
      const capReached = capProbes.some((probe) => probe.status === 200 && (probe.requestedLimit ?? 0) > observedCap && probe.pageSize === observedCap) && observedCap < opts.files;
      checks.push({ name: 'pagination-and-delete', status: 'pass', details: { files: opts.files, messages: messages.length, messageSizes: messages.map((message) => message.keys.length), adapterPageSizes: pageSizes, capProbes: capProbes.map(({ requestedLimit, status, pageSize, message }) => ({ requestedLimit, status, pageSize, message })), observedCap, capReached, repeatDeleteStatus: repeatDelete.status, cleanupVerified: true } });
    }
  } finally {
    if (cleanupNeeded) {
      try { await drainDelete(); }
      catch (error) {
        const fallback = uploaded.slice();
        for (let index = 0; index < fallback.length; index += 40) {
          try { await writer().processDeleteMessage({ type: 'asset-delete', prefix, keys: fallback.slice(index, index + 40) }); }
          catch (cleanupError) { if (!(cleanupError instanceof AssetDeleteBatchError || cleanupError instanceof AssetDeleteContinuationError)) throw cleanupError; }
        }
        if (error instanceof Error) console.error(`Cleanup retry: ${error.message}`);
      }
    }
  }

  console.log(JSON.stringify({ project: new URL(url).hostname, bucket, prefix: opts.readOnly ? undefined : prefix, checks }, null, 2));
}

main().catch((error: unknown) => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; });
