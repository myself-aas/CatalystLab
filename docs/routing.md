# CLAB — Phase 1 routing foundation

## Status and scope

The Worker handlers and Wrangler configurations are implemented locally. No DNS record, Worker route, certificate, or production Worker was changed. Cloudflare account access, existing wildcard ownership, authoritative DNS/SSL and the current `api`, `hooks` and `auth` ownership must still be verified before publishing. The existing marketing Worker remains the default root configuration; production routing is opt-in through `wrangler deploy --env production`.

## Route precedence

Cloudflare evaluates **more-specific Worker routes before a wildcard**. The explicit control-plane routes must stay in place independently of the wildcard; `www` also has its own explicit marketing route. The fallback `tenant-router` must never treat reserved names as tenants.

| Host/pattern | Worker | Wrangler config | Handling |
|---|---|---|---|
| `www.catalystlab.tech/*` | `catalystlab` (existing marketing/workspace Worker) | `wrangler.jsonc` → `env.production` | Marketing, public pages and existing `/api/*` proxy; explicit production route; root default remains unchanged |
| `api.catalystlab.tech/*` | `deploy-api` | `workers/deploy-api/wrangler.jsonc` | Explicit control-plane route; currently `GET/HEAD /__health` only |
| `hooks.catalystlab.tech/*` | `webhook-in` | `workers/webhook-in/wrangler.jsonc` | Explicit control-plane route; currently `GET/HEAD /__health` only |
| `auth.catalystlab.tech/*` | `oauth-callback` | `workers/oauth-callback/wrangler.jsonc` | Explicit control-plane route; currently `GET/HEAD /__health` only |
| `*.catalystlab.tech/*` | `tenant-router` | `workers/tenant-router/wrangler.jsonc` | Single DNS label only; currently `GET/HEAD /__health` only; any other tenant path returns 404 until Phase 4/5 |

The apex `catalystlab.tech` and `staging.catalystlab.tech` are reserved. The router explicitly rejects `www`, `staging`, `api`, `hooks` and `auth` as tenant labels, as well as the apex and deeper names. The current DNS snapshot is blocked rather than empty; all newly discovered existing labels must also become reserved before publication. `www` is forwarded through the `MARKETING` service binding only as a fallback if it reaches the router; a missing binding fails closed with 503. The binding targets the existing Worker name `catalystlab`, which is preserved in the production environment. `www` must not be redirected to an unrelated host or become a tenant.

## DNS and certificates — pending operator verification

Before creating anything, inspect current ownership and the authoritative DNS snapshot; do not overwrite any existing record or Worker route blindly. The intended records are:

| Type | Name | Content | Proxy |
|---|---|---|---|
| AAAA | `*` | `100::` | Proxied |
| AAAA | `api` | `100::` | Proxied |
| AAAA | `hooks` | `100::` | Proxied |
| AAAA | `auth` | `100::` | Proxied |

The existing `www` and apex records are not replaced by this phase. Confirm the `www` record, its proxy status and ownership separately. `100::` is Cloudflare’s documented placeholder address for a proxied record; it is not an origin to contact. The plan requires Universal SSL coverage for apex and first-level names only. A multi-label name such as `a.b.catalystlab.tech` must return a clean 404 from the router when the request reaches it; certificate coverage for deeper names is not promised and paid ACM is out of scope. An unauthenticated client cannot validate a wildcard route or certificate from a local Wrangler dry run.

## Health contract

`GET /__health` returns JSON; `HEAD /__health` returns the same status and headers with no body. `OPTIONS` returns 204; other methods return 405. All health responses are `Cache-Control: no-store` and `X-Robots-Tag: noindex, nofollow`. The response shape is:

```json
{
  "ok": true,
  "worker": "tenant-router",
  "buildSha": "<Git commit SHA>",
  "routePattern": "*.catalystlab.tech/*",
  "bindings": { "marketing": "configured", "database": "not_configured", "assetStore": "not_configured" },
  "dailyRequestBudget": { "limit": 100000, "used": 25, "remaining": 99975, "source": "environment" }
}
```

- `buildSha` is supplied through the non-secret `BUILD_SHA` runtime variable; it is `null` if unset. The deployment commands below inject `git rev-parse HEAD`.
- `bindings` contains names and statuses only: `configured`, `missing` or `not_configured`. No origin, token, secret or other binding value is exposed. Future D1, Queue, OAuth and asset-store bindings are explicitly `not_configured`; they are not simulated as healthy.
- `dailyRequestBudget.limit` defaults to the published 100,000 Workers Free requests/day. `REQUESTS_USED_TODAY` is an optional non-secret, operator-supplied account-wide snapshot (UTC reset); if absent or invalid, `used` and `remaining` are `null`, and `source` is `not_configured`. The endpoint never fabricates a measured balance. If supplied, remaining is clamped to zero and the `environment` source is explicit. `DAILY_REQUEST_LIMIT` may override the documented default when the account plan is verified; do not claim a paid entitlement from this field.
- Local/dev hostnames are accepted only to allow local tests; reserved hosts and deeper labels are rejected even if a matching route is accidentally misassigned.

## Validation and publishing

Local, no-cloud validation (also wired into `npm run ci`):

```sh
npm run audit:phase1
npm run check:cloudflare:edge
npm test -- --run src/tests/unit/phase1RoutingAudit.test.ts src/tests/server/edgeRouting.test.ts src/tests/server/cloudflareWorker.test.ts
npm run audit:phase0 -- --require-complete
npm run audit:phase1 -- --require-complete
```

`audit:phase1` is a local, read-only config and DNS-snapshot audit; it makes no network calls. It checks all five production Worker names, entrypoints, exact route patterns and zones, disabled `workers.dev`/preview URLs, the marketing origin and the tenant-to-marketing service binding. It reports a blocked DNS snapshot explicitly; `--require-complete` exits nonzero until an authoritative snapshot contains the intended proxied records and `www`. It does not verify live route ownership, DNS propagation, certificate coverage or HTTP behavior. The strict Phase 0/1 audits will fail until the Cloudflare DNS export is complete; do not interpret a dry run or snapshot audit as DNS, routing or SSL proof. After account authentication, reconcile `docs/dns-baseline.json` and existing wildcard/control-plane Worker ownership. Then explicitly deploy **the marketing Worker first** so the `MARKETING` service binding has a target:

```sh
SHA=$(git rev-parse HEAD)
npx wrangler deploy --env production --var BUILD_SHA:$SHA
npx wrangler deploy --config workers/deploy-api/wrangler.jsonc --var BUILD_SHA:$SHA
npx wrangler deploy --config workers/webhook-in/wrangler.jsonc --var BUILD_SHA:$SHA
npx wrangler deploy --config workers/oauth-callback/wrangler.jsonc --var BUILD_SHA:$SHA
npx wrangler deploy --config workers/tenant-router/wrangler.jsonc --var BUILD_SHA:$SHA
```

These commands are intentionally not run here. `API_ORIGIN` for the existing marketing Worker must be supplied separately through its production secret manager; it is never committed. Set `BUILD_SHA` and, if available, `REQUESTS_USED_TODAY` as non-secret deployment variables for each Worker. All production configurations set `workers_dev=false` and `preview_urls=false`; the root’s historical default is left alone for existing local/preview workflows. The explicit root production environment preserves the Worker name `catalystlab`.

Live acceptance, once DNS/SSL and deployment are authorized:

```sh
curl -I https://anything.catalystlab.tech/__health
curl -I https://hooks.catalystlab.tech/__health
curl -I https://www.catalystlab.tech
curl -I https://a.b.catalystlab.tech
curl -fsS https://hooks.catalystlab.tech/__health
```

Expect 200 and a valid certificate without warnings for `anything` and `hooks`; confirm that `hooks` reports `webhook-in`, not `tenant-router`. `www` must retain its marketing response. The deeper hostname must return 404 when the request reaches a Worker; certificate coverage for it is not asserted. Never add a deeper wildcard or use a paid certificate service as a workaround.

## Rollback

Delete only the wildcard record and `*.catalystlab.tech/*` route; retain the independent explicit `api`, `hooks`, and `auth` records/routes. Keep `www` and its marketing Worker untouched. The `tenant-router` fallback to marketing is defensive, not a replacement for the explicit route. No rollback was needed or performed in this session because no live changes were made.
