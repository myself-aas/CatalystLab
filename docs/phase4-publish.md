# Phase 4 — local publish pipeline

Status: **implemented locally**. The selected production asset backend remains **Supabase**; local Wrangler uses an isolated R2 binding only as an offline test seam. No remote D1, Queue, R2 activation, credential change, or CPU proof was performed here.

## API

All publishing requests require a Supabase user bearer token. The server derives `owner_id` as `supabase:<uid>`; anonymous tokens, public keys and body-supplied owners are not accepted. Responses are private/no-store JSON. Timestamps are epoch milliseconds.

| Method/path | Contract |
|---|---|
| `POST /api/apps` | Exactly `{ "subdomain": "alice" }`; DNS-safe lowercase normalization, reserved-label rejection, 15-minute reservation, and a `pending` app in one D1 transaction. `201` created, `409` concurrent conflict, `400` invalid input, `401` auth, `503` no D1. |
| `POST /api/apps/:id/versions` | `{ "versionId?": "<UUID>", "entry?": "index.html", "fileCount": 200, "sizeBytes": 12345, "chunkIndex?": 0, "files?": [...] }`. The version starts `uploaded`; the first chunk may be included. Reusing the same ID and totals is idempotent. |
| `POST /api/apps/:id/versions/:versionId/manifest` | `{ "chunkIndex": 1, "files": [...] }`. Chunks are bounded to 40; every non-final chunk must contain 40 and the final chunk the remainder. Repeating the same chunk is idempotent; changed contents or duplicate paths across chunks return `409`. |
| `POST /api/apps/:id/files` | One raw `application/octet-stream` body. Required headers: `X-Version-Id`, `X-File-Path` (URL-encoded once), `X-File-Sha256`, `X-File-Size`. The path and digest must match the stored manifest; actual size and SHA-256 are verified before `AssetStore.put`. Uploads only record verified files; even the final upload leaves the version `uploaded` and never writes `apps`. |
| `POST /api/apps/:id/versions/:versionId/activate` | The only publish transition; checks manifest/verified rows and enumerates the origin under `asset_prefix` before flipping `versions` and `apps` in one D1 batch. Idempotent retries also retry a pending post-deploy dispatch. Returns `409` for incomplete/mismatched objects and never publishes a partial version. |
| `GET /api/apps/:id/versions/:versionId` | Owner-only status and counters: `manifestCount`, `manifestSize`, `uploadedCount`, `status`, `activatedAt`. |

Manifest entries are `{ "path": "assets/app.<hash>.js", "size": 123, "sha256": "<64 lowercase hex>", "contentType?": "application/javascript", "hash?": "<filename token>" }`. HTML is the only unhashed filename exception; it still requires SHA-256. Non-HTML filenames must contain a SHA-derived hex token (6–64 characters) or a base64url SHA prefix (8–43). Paths reject absolute paths, traversal, backslashes, encoded separators, control characters, URL query/fragment syntax, and ambiguous trailing dots. Files are capped at 5 MiB; HTML at 64 KiB. The entry HTML is checked for >40 distinct same-origin asset references and inline bundled payloads.

The default deploy policy is **1,000 files**. The independent Supabase classic list cap is **1,500**; at 1,500 or above the server returns `file_count N >= Supabase list cap 1500`, even if a modified client tries to raise the policy. Declared counts, actual manifest rows, aggregate size, verified upload rows and origin object count must all agree before activation; the stored paths must match the manifest exactly and the entry must be present and uploaded. A failed upload (including upload #47 of 200) leaves `versions.status='uploaded'` and `apps.current_version` unchanged; storage failures return `502` and can be retried with the same version ID and bytes. An origin listing failure never flips the app; exceeding the Supabase external-call allowance returns `503`. The storage-scoped Supabase credential must permit listing under the published version prefixes.

## Atomicity and queue

- D1 batches atomically reserve the app, register quota/manifest chunks, record verified uploads and activate a complete version. Only explicit activation changes an existing app’s `status`/`current_version`: it checks the origin first, then atomically updates `versions` and `apps` and inserts the outbox job. The previous active version becomes `superseded` only when the new version is active; a newer active version cannot be overwritten by an older concurrent activation; equal-millisecond registrations use D1 insertion order.
- `version_manifest` stores each path/hash/size and `uploaded_at`. The immutable object key is `apps/<app>/<version>/<path>`; an identical retry does not rewrite it, and a different body is rejected before storage. If storage succeeds but D1 fails, retrying the same verified bytes is safe. Uploads never activate, enqueue or change an existing live version.
- `postdeploy_jobs` is a durable outbox inserted in the activation transaction. Queue dispatch is claimed atomically; failures remain retryable. The consumer purges only hostname-scoped route/root cache keys, then performs one root GET to warm the route. A completed duplicate is ignored; cache deletes are idempotent and a failed warm is retried. Queue messages are bounded to one per batch and three retries in local config.
- The tenant router serves exact files, directory/index resolution, the root entry, HEAD/OPTIONS, ranges and conditionals. Route metadata is cached for 10 seconds (Phase 5): activation and suspension purge the key in their own data center, and other data centers expire within 10 seconds. See [routing.md](routing.md).

## Quota and request math

**Chosen policy: 5 accepted deploy versions per verified user per UTC day**, across all apps; retries of the same version ID do not consume another slot. An accepted version that is abandoned still consumes one slot; invalid manifests rolled back by D1 do not. Quota exhaustion returns `429` with `Retry-After` to midnight UTC. The counter is enforced in D1, not in the CLI.

The earlier “2% per deploy” wording is not silently reconciled: **200 uploads / 100,000 daily Worker requests = 0.2% per deploy**; 2% would be **2,000 requests** (about ten 200-file deploys), not 200. The CLI’s successful 200-file deploy uses **207 API requests** when creating a new app: 1 app + 1 registration with the first 40-file chunk + 4 remaining chunks + 200 uploads + 1 explicit activation (required for visibility; retries are idempotent). The queue warm adds one separate root request (208 total including it). Origin storage-list calls occur inside the activation Worker invocation; they are not extra CLI API requests. Five deploys are about **1,035 API requests (~1.035%) per user/day**, excluding retries and unrelated traffic. This is a conservative default; if 2% meant a different denominator or a per-user daily allowance, record that change explicitly rather than treating it as the same math.

## CLI and local verification

```sh
npm run db:migrate:control
npm run dev:deploy-api                 # 0.0.0.0:8788, local D1/R2/Queue
npm run dev:tenant-router              # optional, 0.0.0.0:8789, same local state
npm run deploy:cli -- --help
npm run deploy:cli -- ./dist --dry-run --manifest /tmp/clab-manifest.json
CATALYSTLAB_TOKEN='<Supabase user access token>' npm run deploy:cli -- ./dist --subdomain alice --api http://127.0.0.1:8788
npx vitest run src/tests/server/deployApps.test.ts src/tests/server/deployPublish.test.ts src/tests/unit/deployCli.test.ts
```

The CLI accepts a directory, `.zip`, `.tar`, `.tar.gz` or `.tgz`; it rejects symlinks/hardlinks, traversal, duplicate paths, unhashed non-HTML files and files above 5 MiB. It computes SHA-256 from bytes, validates the entry with the full parser, and optionally writes gzip/brotli sidecars with `--precompress-dir /absolute/output` (outside the source). Sidecars are local artifacts, not extra upload requests; the serving layer currently sends raw bytes. Use `--app-id` for an existing app and `--version-id <UUID>` to resume a failed deploy. The token is read from `CATALYSTLAB_TOKEN`, never written to Git or printed.

The local Wrangler environment binds `DB`, `R2_ASSETS` and `PUBLISH_QUEUE`; R2 is local-only and is **not** a production switch. The local API still verifies real Supabase tokens unless a test injects a verifier; set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (or `SUPABASE_ANON_KEY`) through Wrangler’s local environment/secrets. The automated E2E uses real Miniflare D1/R2 and an injected verifier; it verifies 207 CLI API requests, `uploaded` and tenant `404` after all 200 files, and tenant `200` only after explicit activation. The **local-only** 5-second observation is measured from the final local upload through explicit activation; it proves neither edge propagation nor production CPU. Live timing and CPU must be measured separately.

## One authorized operator session — no separate interruption

After local Phase 4 is ready, batch these five items in one session. Do not ask for them separately or put credentials in Git/chat.

1. **Phase 1:** swap `clab-ops-ci-v2` into exact GitHub `Production`, verify its ID/expiry/scopes, and rerun guarded routing 7/7. Follow [routing credential and live commands](routing.md); keep both old tokens active until proof passes.
2. **Phase 2:** provision or locate remote `clab-control-plane`; record the real UUID. Insert it in `wrangler.d1.jsonc` and bind `DB` to that same database in both `workers/deploy-api/wrangler.jsonc` and `workers/tenant-router/wrangler.jsonc` (top-level production). Run `npm run db:migrate:control -- --remote` and record migration evidence. Do not fabricate an ID or reset remote data.
3. **Phase 4:** create/locate Queue `clab-postdeploy` (`npx wrangler queues create clab-postdeploy` if absent); add top-level `PUBLISH_QUEUE` producer and consumer bindings to deploy-api (consumer `max_batch_size: 1`, `max_retries: 3`). Configure `SUPABASE_URL` and public auth key on deploy-api; configure a storage-scoped `SUPABASE_ASSET_WRITE_KEY` as a Wrangler secret on deploy-api only (`npx wrangler secret put SUPABASE_ASSET_WRITE_KEY --config workers/deploy-api/wrangler.jsonc --env=""`); configure `SUPABASE_URL` on tenant-router for public reads. Deploy deploy-api and tenant-router with the real D1 binding (`npx wrangler deploy --config workers/deploy-api/wrangler.jsonc --env=""` and `npx wrangler deploy --config workers/tenant-router/wrangler.jsonc --env=""`). In one terminal run `npx wrangler tail deploy-api --config workers/deploy-api/wrangler.jsonc --env="" --format pretty`; in another run the 200-file CLI fixture and record final-upload-to-root timing, request count, and **every** CPU value. Acceptance: <250 CLI API requests, root live within 5 seconds of final upload (including explicit activation), and no invocation above 10 ms CPU. The local 5-second assertion is not edge propagation proof; the live 10 ms CPU measurement remains the offline-blocked item. Run the manual Supabase integration per [the release checklist](release/checklist.md) before release.

   Production binding shapes (insert the real ID, never a placeholder):

   ```jsonc
   "d1_databases": [{ "binding": "DB", "database_name": "clab-control-plane", "database_id": "<real UUID>", "migrations_dir": "../../migrations" }],
   "queues": {
     "producers": [{ "binding": "PUBLISH_QUEUE", "queue": "clab-postdeploy" }],
     "consumers": [{ "queue": "clab-postdeploy", "max_batch_size": 1, "max_retries": 3 }]
   }
   ```
4. **Phase 0:** retry R2 activation in the same Cloudflare dashboard session. If checkout requires a card, stop and keep Supabase selected; if it activates without one, record account-level evidence and verify access separately. Do not broaden the five-scope CI routing token for R2. Local R2 tests are not a substitute for live Supabase proof.

5. **Phase 19:** build the Cron rollup and provision a read-scoped `Analytics:Read` token (Cloudflare GraphQL Analytics API) as a Wrangler secret. The rollup is the detector behind the daily-budget residual above. It is parked, not built: the GraphQL source needs a token and live traffic to test, and self-counting in D1 would spend the 100,000-write budget it is meant to watch. Until this item completes, a daily-budget incident is detected manually.

No remote operation is performed by this document or the local tests.

## Burst control and the daily budget residual

This is written down rather than implied away. Phase 5's criterion, *one noisy tenant cannot exhaust the daily budget*, is met **approximately**.

- **The per-tenant limiter is a burst control.** It admits 60 requests per tenant per minute (`RATE_LIMITER` binding, or a per-location Cache API counter without it). Sustained at the limit, that is 86,400 requests per day, or **86% of the 100,000-request platform budget for one tenant**. It stops a burst. It does not stop a sustained drain.
- **Daily protection is detection plus suspension, not prevention.** The design is a Cron rollup that flags a tenant's daily request total within 15 minutes, then `suspendApp`, which returns `451` after a purge. **The Cron rollup is not implemented in this repository**: there is no `scheduled` handler or Cron trigger. Until it exists, detection is manual and the 15-minute figure is a target, not a property of the system. `suspendApp` exists and is tested, but no public operator endpoint exists yet.
- **Residual loss.** If detection takes 15 minutes at the 60-per-minute limit, one tenant can consume about **900 requests (0.9% of the daily budget)** per incident. A tenant that is not detected for a full day can consume 86%.
- **Why there is no precise per-tenant daily counter.** A counter that is exact per request costs a D1 write or Durable Object storage on every request. That spends the budget it is meant to protect. The Free tier cannot offer a precise daily per-tenant limit at this scale, so the residual is accepted rather than engineered away.
- **Route cache.** The 10-second route TTL bounds how often a hostname reads D1 (about 6 reads per minute per data center), so an active tenant costs little D1 quota.

**Phase 17 dependency:** the Discord Activity target needs `apps.csp_profile` before it deploys. Until then every tenant uses the `web` CSP profile.
