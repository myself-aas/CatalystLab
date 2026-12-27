# CLAB — Budget and free-tier gates

- Decision: `ASSET_STORE=supabase`
- Scope: published free-tier ceilings and the connected Supabase project were checked; the Cloudflare account plan, R2 activation, DNS, and SSL were not accessible. No payment method was supplied or requested.
- `verified` means the public provider documentation was checked or a read-only connected-service result was observed; it does **not** imply the production Cloudflare account entitlement was verified. `assumed` requires a named fallback. Recheck ceilings before provisioning or publishing.

## Part 2 ceiling table

| Resource | Free ceiling / constraint | Status | Fallback | Evidence |
|---|---|---|---|---|
| Workers requests | 100,000/day; resets 00:00 UTC; over-limit is Error 1027 | verified | Edge cache, static fallback, per-tenant and global limits | [Cloudflare Workers limits](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/workers/platform/limits.mdx) |
| Workers CPU | 10 ms per invocation on Workers Free | verified | Move extraction, transformation and large parsing to the CLI or GitHub Actions | [Cloudflare Workers limits](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/workers/platform/limits.mdx) |
| Workers subrequests | 50 external fetches and 1,000 internal Cloudflare-service subrequests per invocation | verified | Queue chunks of at most 40 GitHub blobs; bound connector fan-out | [Cloudflare Workers subrequest limits](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/workers/platform/limits.mdx#subrequests) |
| D1 | 5M rows read/day; 100,000 rows written/day; 5 GB account storage; 10 databases; 500 MB per database on Free | verified | Cache hot lookups; serve cached or static content on quota errors; keep control-plane data compact | [D1 pricing](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/partials/workers/d1-pricing.mdx), [D1 limits](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/d1/platform/limits.mdx) |
| KV | 100,000 reads/day; 1,000 writes/day; 1,000 deletes/day; 1 GB stored | verified | Use D1 for durable facts and Cache API for hot data; never use KV for sessions or counters | [KV pricing](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/partials/workers/kv_pricing.mdx), [KV limits](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/kv/platform/limits.mdx) |
| R2 | 10 GB-month; 1M Class A and 10M Class B operations/month; free egress; R2 subscription checkout is documented | assumed | Supabase Storage behind the AssetStore interface; cap per-file and aggregate sizes | [R2 pricing](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/r2/pricing.mdx), [R2 setup](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/r2/get-started/index.mdx); account activation unverified |
| Queues | 10,000 operations/day; 24h retention; 10,000 queues; typically 3 operations per delivered message | verified | Debounce, batch and cap retries; do not queue per-request traffic | [Queues pricing](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/partials/workers/queues_pricing.mdx), [Queues limits](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/queues/platform/limits.mdx) |
| Durable Objects | 5 GB storage; 5M rows read/day; 100,000 rows written/day; SQLite only on Free | verified | Avoid for ordinary routing; use D1 or Queue-based serialization if needed | [Durable Objects pricing](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/partials/durable-objects/durable-objects-pricing.mdx), [limits](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/durable-objects/platform/limits.mdx) |
| Cron Triggers | Included with Workers; 5 triggers per account on Free | verified | Consolidate schedules; use CI or manual operations for noncritical work | [Cloudflare Workers limits](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/workers/platform/limits.mdx) |
| GitHub Actions | Public standard hosted runners are free; Free accounts currently show $12 included compute, equivalent to 2,000 standard Linux minutes at $0.006/min; the repository is public | verified | Use public standard Linux runners; cap private-runner usage and move heavy work to CLI if visibility changes | [GitHub Actions billing](https://github.com/github/docs/blob/main/content/billing/concepts/product-billing/github-actions.md), [included quotas](https://github.com/github/docs/blob/main/data/reusables/billing/actions-included-quotas.md) |
| Supabase | 500 MB Postgres database per project; 1 GB Storage; 5 GB database egress and 5 GB cached Storage egress; 2 active Free projects across owned/administered organizations; pauses after about 7 days of low activity; no automatic Free backups | verified | Daily database keep-alive, nightly exports, storage caps, and edge caching; reuse the existing project unless a separate project is explicitly provisioned | [Supabase pricing data](https://github.com/supabase/supabase/blob/master/packages/shared-data/pricing.ts), [billing](https://github.com/supabase/supabase/blob/master/apps/docs/content/guides/platform/billing-on-supabase.mdx), [pausing](https://github.com/supabase/supabase/blob/master/apps/docs/content/guides/platform/free-project-pausing.mdx), [backups](https://github.com/supabase/supabase/blob/master/apps/docs/content/guides/platform/backups.mdx) |

## Additional feasibility notes

- R2 public setup requires an R2 subscription checkout. Wrangler was unauthenticated; this run cannot determine whether the account already has R2 or whether checkout would request a payment method. The zero-card constraint makes Supabase Storage the conservative decision. Do not design around R2 until the account is verified and the fallback is deliberately changed.
- The connected Supabase project `CatalystLab` (`kkmexaevkpwdobxbzbff`) is `ACTIVE_HEALTHY`; Auth, database and Storage health checks were healthy. The project list shows one accessible project. The connector did not expose the subscription plan or card requirement; no new project was created. The existing project is not a claim that a separate Free tenant-data project was provisioned.
- D1 Time Travel is 7 days on Free in the current public documentation; the plan’s 30-day statement is not a Free-tier guarantee. The plan’s 2026-09-01 D1 enforcement date was not independently checked; quota degradation is still mandatory.
- Vectorize is a Phase 8 decision, not a Phase 0 dependency. Public documentation lists 30M queried dimensions/month and 5M stored dimensions on Free. Fallback: a local vector column plus cosine search in D1, as specified in the plan. [Vectorize pricing](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/partials/vectorize/vectorize-pricing.mdx)
- The plan’s explicitly unavailable paid services remain out of scope: Workers Paid, Workers for Platforms, Containers, Analytics Engine, Load Balancing, Argo, Cache Reserve, Advanced Certificate Manager, Total TLS, Cloudflare for SaaS, Zero Trust paid seats, GitHub Enterprise, Vercel Pro, and paid connector tiers.

## Preliminary tenant projections

Assumptions, not measured traffic: 10 page views/tenant/day; 4 Worker requests/page view (the plan’s conservative model); one deploy/tenant/day; one post-deploy Queue message (3 operations); one D1 routing lookup per tenant/day after cache absorption; 30-day month. Static asset requests can differ by routing and caching configuration.

| Tenants | Worker requests/day | D1 routing reads/day | Queue operations/day | First ceiling under this model |
|---:|---:|---:|---:|---|
| 10 | 400 | 10 | 30 | Workers requests at 2,500 tenants; no modeled ceiling reached |
| 100 | 4,000 | 100 | 300 | Workers requests at 2,500 tenants; no modeled ceiling reached |
| 1,000 | 40,000 | 1,000 | 3,000 | Workers requests at 2,500 tenants; no modeled ceiling reached |

At 200 files/deploy, R2 would consume 200 Class A operations per deploy (60,000 / 600,000 / 6,000,000 per 30 days at 10 / 100 / 1,000 tenants), so its 1M monthly ceiling would bind at about 167 tenants if every tenant deployed daily. R2 is not selected. Supabase Storage has 1 GB and 5 GB egress; asset size, retained versions and cache misses can bind sooner than Worker requests. The dashboard must measure these separately; no usage is claimed here.

## Phase 1 — routing foundation

- Implementation budget: **0** additional production requests; no DNS, Worker, or certificate was changed. Wrangler dry runs are local and do not validate cloud entitlements.
- The four edge Workers and existing marketing Worker expose `GET/HEAD /__health`. The default published Worker Free ceiling is 100,000 requests/day; actual account usage is not available and is reported as `null` until a non-secret UTC usage snapshot is supplied as `REQUESTS_USED_TODAY`. The health response identifies that source instead of presenting an invented balance.
- Production Wrangler configurations disable `workers.dev` and preview URLs. The existing root default remains unchanged; explicit production routing is opt-in. `npm run audit:phase1` checks local configs and the DNS snapshot without network calls; `--require-complete` fails while authoritative DNS is blocked. See [`docs/routing.md`](docs/routing.md) for ownership checks, precedence, rollback and live acceptance.
- R2 remains unverified and unselected; `ASSET_STORE=supabase` remains unchanged. No D1 database, R2 bucket, Queue, or asset binding was added in this phase.

## Verification

- `npm run audit:phase0` checks the budget decision, all 11 resource rows, and DNS snapshot structure. A blocked DNS snapshot is explicitly reported, not treated as an empty zone.
- `npm run audit:phase0 -- --require-complete` fails until a complete Cloudflare DNS export exists.
- `npm run audit:phase0 -- --export-dns` reads `CLOUDFLARE_API_TOKEN` and optional `CLOUDFLARE_ZONE_ID` from the environment. It never writes credentials to the repository.
