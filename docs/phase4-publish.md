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

## Operator session — first live deployment of Phases 2–5

**Reported live state (operator, 2026-12-27T14:21Z):** the four Workers (`tenant-router`, `deploy-api`, `webhook-in`, `oauth-callback`) were deployed with Phase 1 code. Remote D1 has never been created. Phases 2–5 have only run against Miniflare. The live `tenant-router` has no `DB` binding, so every tenant request returns 404 and only `/__health` responds.

**Confirm first (read-only):** the live `buildSha` must be one of the commits dated between `e443e135` (02:57Z) and `30a7dbab` (14:22Z). Those commits share Worker code, except for the parser refactor in `5aeb4900` (12:19Z). Any SHA in that window confirms Phase 1 code is live; any later SHA means the report is wrong. Check each Worker:

```bash
curl -s https://anything.catalystlab.tech/__health | jq .        # tenant-router
curl -s https://api.catalystlab.tech/__health | jq .             # deploy-api
curl -s https://hooks.catalystlab.tech/__health | jq .           # webhook-in
curl -s https://auth.catalystlab.tech/__health | jq .            # oauth-callback
```

**Checkpoints.** Stop after each step and verify before continuing. The steps are not one bundle.

1. **Credentials (Phase 1):** the `Cloudflare credential` workflow resolves to the expected account. The `Phase 1 live routing` workflow passes 7/7 once the `preflight` job (below) passes. The re-verify does not depend on operator ordering: `apply` applies the migrations before it deploys any Worker. Revoke the two old tokens only after 7/7.
2. **Remote D1 (Phase 2):** create `clab-control-plane` and record its real UUID in all three configs: `wrangler.d1.jsonc` (migrations), `workers/tenant-router/wrangler.jsonc` and `workers/deploy-api/wrangler.jsonc`. The pre-flight rejects any mismatch. Do not reset remote data or fabricate an ID. **The pipeline applies `0001`–`0007` in the `apply` job, before any Worker deploy** (`npm run db:migrate:control -- --remote`, which fails closed on a non-zero exit). `0005_asset_usage` therefore exists before `DB` is bound to any Worker. You do not need to run the migration by hand; to inspect, run `npx wrangler d1 migrations list clab-control-plane --remote --config wrangler.d1.jsonc`. If `DB` were bound without `0005`, the Supabase asset store's egress accounting would throw: origin misses return 503 while cache hits keep serving. That state is diagnosable, not silent.

   **Token requirement (decided: one token).** The migrate step runs on the same CI token as the deploy: `clab-ops-ci-v2` must hold six grants, including **Account → D1 → Edit**. D1 Edit is account-wide: it reaches every D1 database in the account, not only `clab-control-plane`. A separate D1 token would have the same reach and would only narrow which step can use it, so one token was chosen. The Phase 1 credential audit expects six grants, so it blocks the current five-grant token until D1 Edit is added in the dashboard. That block is the gate working, not a fault. Until then, the migrate step cannot authenticate and the job stops before any deploy. The grant itself must be added by an authorized operator; it is not made by the repository.
3. **deploy-api (Phase 4):** deploy with its `DB`, `PUBLISH_QUEUE` and Supabase bindings, and the `SUPABASE_ASSET_WRITE_KEY` secret. Publishing works, but nothing is served yet. The production config must carry `DB` (real UUID), the `PUBLISH_QUEUE` producer and consumer, a `triggers.crons` entry (the only driver of the pending post-deploy retry sweep), and `vars.SUPABASE_URL`; the pre-flight enforces these. Missing `SUPABASE_URL` or publishable key returns **503 naming the binding**, not 401: a signed-in user must never be told their session failed because the operator forgot a binding. The write key is a secret, so check it with `check-worker-bindings.mjs` after deploy.
4. **tenant-router (Phase 5): the first behavior change.** Live `tenant-router` has `ASSET_STORE=supabase`, `BUILD_SHA` and `MARKETING`, but **no `DB` and no `SUPABASE_URL`** (read from the Workers settings API, 2026-12-27). Add the missing bindings before deploying, in this order:
   - **4a. `DB`:** bind D1 `clab-control-plane` (the real UUID from step 2). This also makes the Supabase asset store meter egress in D1. The pipeline applies `0005_asset_usage` before any deploy, so the table exists.
   - **4b. Supabase URL, and a read key only if the bucket is private.** Public-read is the default: with no `SUPABASE_ASSET_READ_KEY`, GET and HEAD send no credentials, so bind `SUPABASE_URL` only. Set `SUPABASE_ASSET_BUCKET` only if the bucket is not named `assets`. Never bind `SUPABASE_ASSET_WRITE_KEY` to the router. The assertion below fails on it.
   - **4c. Deploy `tenant-router`** from the repo config. The top-level config currently has no `d1_databases` entry, so add one with the real UUID first. Wrangler replaces bindings defined in config, so check the dashboard-only bindings first.
   - **4d. Verify with a published test app:** the HTML and one hashed asset must both return 200. Configuration faults are **503, never 404**, and the body names the binding: a missing `DB` or `SUPABASE_URL` (or an asset store that cannot be built from its config) returns 503 with `Service misconfigured: <BINDING>`. The check is cached per env object (a `WeakMap`), so it runs once per binding set, not per request. Tenant-not-found stays 404. An unreachable asset store returns 503. Run the binding assertion before and after 4c.

   Pre-deploy assertion, read-only, from the Workers settings API:

   ```bash
   curl -sS -H "Authorization: Bearer $TOKEN" \
     "https://api.cloudflare.com/client/v4/accounts/<account-id>/workers/scripts/tenant-router/settings" > tr-settings.json
   node scripts/check-worker-bindings.mjs --worker tenant-router --file tr-settings.json --expect-sha <build-sha>
   ```

   The script exits 1 and names each missing or mistyped binding. It prints no binding values. `deploy-api` uses `--worker deploy-api` with the same shape.
   Repo pre-flight, in the `Phase 1 live routing` workflow as its own `preflight` job. `apply` depends on it (`needs: preflight`), so a failure shows as a red `preflight` job with a named cause before any mutation. It is config-only and offline: `node scripts/check-wrangler-preflight.mjs` reads `wrangler.d1.jsonc`, `tenant-router` and `deploy-api`. It requires: a real D1 UUID in all three, identical across them; `vars.SUPABASE_URL` (a real https project URL; public, not a secret); `ASSET_STORE=supabase` and `MARKETING` on `tenant-router`; and on `deploy-api` a `PUBLISH_QUEUE` producer and consumer with a production queue name and a `triggers.crons` entry. Both Workers are gated: `deploy-api` has the same missing-binding gap and real logic. It fails on the current repo, and that is the gate working.

   **Consequence to accept:** once the pre-flight passes, the next `apply` run deploys `tenant-router` with `DB` bound, which is the 404→serving change. Running `apply` is therefore the decision point for step 4. The migrate step guarantees the schema exists before that deploy, but it does not decide that serving should begin.

   **Config-only, not dashboard-only.** A binding added only in the dashboard or through the API does not satisfy the pre-flight, and the workflow stays red. This is deliberate: deploys must be reproducible from the repository. Put the value in `wrangler.jsonc`, not the dashboard.

   **`keep_vars: true` is a transition setting** on both Workers. Without it, a config deploy replaces every dashboard-set plain-text var, so a value that lives only in the dashboard is removed on the next deploy. It stays set while bindings migrate into config. Each pre-flight run prints a warning while it is set. Removing it is a deliberate change, made once every var is in config.

5. **10 ms CPU proof:** run `wrangler tail` against the tenant route while serving real requests. This is the Phase 4 proof gate.
6. **R2 retry (Phase 0):** retry R2 activation in the same dashboard session. If checkout requires a card, stop and keep Supabase selected. Local R2 tests are not a substitute for live proof.
7. **Cron rollup and `Analytics:Read` token (Phase 19):** the detector behind the daily-budget residual. Parked until this step.

Production binding shapes (insert the real ID, never a placeholder):

```jsonc
"d1_databases": [{ "binding": "DB", "database_name": "clab-control-plane", "database_id": "<real UUID>", "migrations_dir": "../../migrations" }],
"queues": {
  "producers": [{ "binding": "PUBLISH_QUEUE", "queue": "clab-postdeploy" }],
  "consumers": [{ "queue": "clab-postdeploy", "max_batch_size": 1, "max_retries": 3 }]
}
```

No remote operation is performed by this document or the local tests.

## Burst control and the daily budget residual

This is written down rather than implied away. Phase 5's criterion, *one noisy tenant cannot exhaust the daily budget*, is met **approximately**.

- **The per-tenant limiter is a burst control.** It admits 60 requests per tenant per minute (`RATE_LIMITER` binding, or a per-location Cache API counter without it). Sustained at the limit, that is 86,400 requests per day, or **86% of the 100,000-request platform budget for one tenant**. It stops a burst. It does not stop a sustained drain.
- **Daily protection is detection plus suspension, not prevention.** The design is a Cron rollup that flags a tenant's daily request total within 15 minutes, then `suspendApp`, which returns `451` after a purge. **The Cron rollup is not implemented in this repository**: there is no `scheduled` handler or Cron trigger. Until it exists, detection is manual and the 15-minute figure is a target, not a property of the system. `suspendApp` exists and is tested, but no public operator endpoint exists yet.
- **Residual loss.** If detection takes 15 minutes at the 60-per-minute limit, one tenant can consume about **900 requests (0.9% of the daily budget)** per incident. A tenant that is not detected for a full day can consume 86%.
- **Why there is no precise per-tenant daily counter.** A counter that is exact per request costs a D1 write or Durable Object storage on every request. That spends the budget it is meant to protect. The Free tier cannot offer a precise daily per-tenant limit at this scale, so the residual is accepted rather than engineered away.
- **Route cache.** The 10-second route TTL bounds how often a hostname reads D1 (about 6 reads per minute per data center), so an active tenant costs little D1 quota.

**Phase 17 dependency:** the Discord Activity target needs `apps.csp_profile` before it deploys. Until then every tenant uses the `web` CSP profile.

## Threat model: the router holds no Supabase secret

`tenant-router` binds `SUPABASE_URL` and the public read path only. It never binds `SUPABASE_ASSET_WRITE_KEY`, and it does not bind a read key while the bucket is public-read. This is a deliberate tradeoff, not an accident: the bucket serves published static assets to anyone, so a router compromise cannot widen write access, and a read credential would add nothing a public URL does not already expose. If the bucket is ever made private, the router needs `SUPABASE_ASSET_READ_KEY` as a secret, and the binding assertion must be updated in the same change.
