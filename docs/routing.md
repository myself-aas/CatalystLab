# CLAB — Phase 1 routing foundation

## Status and scope

```text
Status: LOCALLY-COMPLETE / LIVE-VERIFIED (historical routing); replacement security gate OPEN
Live criteria 1–7: green — anything/__health 200; wildcard certificate; apex and www unchanged after header normalization; deeper hostname has no HTTP response; 12 DNS records; four routes (wildcard plus api/hooks/auth).
Criterion 8 (historical): green — GitHub Production CI secret self-verified as raspy-wildflower-87d1 (ID ff2422c5443d66ab0d0c68e4ed3d25c7); 386 permission groups enumerated (all five intended present, 381 extra); explicit expiry set to 2027-03-27T14:05:28Z. No scopes were changed and the CI token was not revoked. Named owner: Ashif Ahmed Shuvo / myself-aas (Cloudflare account owner).
Replacement: clab-ops-ci-v2 is required; an authorized operator must create it via the API with two policies, exactly **six** grants (the five below plus `Account → D1 → Edit`), exact account/zone resources and explicit expires_on 2027-03-27T00:00:00Z. Both old tokens stay active until v2 is installed, the credential workflow passes and Phase 1 routing is rerun 7/7. No v2 ID or expiry has been observed yet.
R2: unverified; highest-value retry in the same authorized operator dashboard session. If checkout requires a card, stop and keep Supabase.
ISO time: 2026-12-24T02:38:07Z (session date normalized; sandbox clock reported 2026-12-27T02:38:07Z; the discrepancy is recorded, not hidden).
```

The Worker handlers and Wrangler configurations are implemented locally. The guarded live workflow was attempted: the first Apply failed; later runs passed Apply for all four edge Workers, live API state, four health owners and first-level TLS. Run 52093343902 failed only on volatile marketing header drift; run 52098133913 passed corrected normalized marketing headers. The deeper hostname’s TLS alert 40 is correct and final: ordinary curl reports `000` and no HTTP status is reachable. Run 52103763531 failed solely because the old harness incorrectly required an HTTP status; it is not a platform regression. The corrected guarded run 52107552759 passed, including the explicit ordinary-curl `000` annotation. Earlier 403s from fallback paths were not router evidence and are not counted. Criterion 8 was historically complete: the actual CI credential was identified by name, its permissions were enumerated and an explicit 90-day expiry was set after Cloudflare confirmed none was configured. The token is broader than the intended five scopes; that is a highest-severity replacement gate, not silently changed or resolved by expiry. The user-provided live ground truth is authoritative for what existed before this remediation: zone `b7891f7284db0f965348db77264f43de`, active, `Free Website`, SSL `full`; eight DNS records; Worker routes `[]`; apex and www Custom Domains → `catalystlab`; deployed scripts `catalystlab`, `researchwithme`, `researchwithme-outbox`. The root marketing Worker default is unchanged; production routing is opt-in. The next idempotent run must reconcile existing state rather than assuming the estate is empty.

## Route precedence

Cloudflare evaluates **more-specific Worker routes before a wildcard**. The explicit control-plane routes must stay in place independently of the wildcard. Apex and www are **existing marketing Custom Domains**, not zone Worker routes; do not modify their live attachments. The fallback `tenant-router` must never treat reserved names as tenants and must never be attached as a Custom Domain.

| Host/pattern | Worker | Wrangler config | Handling |
|---|---|---|---|
| `catalystlab.tech`, `www.catalystlab.tech` | `catalystlab` (existing marketing/workspace Worker) | `wrangler.jsonc` → `env.production.routes` with `custom_domain: true` | Existing Custom Domains; marketing, public pages and existing `/api/*` proxy; no zone Worker route |
| `api.catalystlab.tech/*` | `deploy-api` | `workers/deploy-api/wrangler.jsonc` | Explicit control-plane route; `GET/HEAD /__health`, app reservation, bounded manifest registration, verified uploads and explicit atomic activation (the only publish writer to `apps.status`). Local D1/R2/Queue bindings only; production D1/Queue still await the operator. |
| `hooks.catalystlab.tech/*` | `webhook-in` | `workers/webhook-in/wrangler.jsonc` | Explicit control-plane route; currently `GET/HEAD /__health` only |
| `auth.catalystlab.tech/*` | `oauth-callback` | `workers/oauth-callback/wrangler.jsonc` | Explicit control-plane route; currently `GET/HEAD /__health` only |
| `*.catalystlab.tech/*` | `tenant-router` | `workers/tenant-router/wrangler.jsonc` | Single DNS label only; health plus the minimal Phase 4 published-file/root serving seam when D1 and asset store are bound. Unconfigured or unpublished paths return 404; broader Phase 5 routing/cache policy remains separate. |

The apex `catalystlab.tech` and `staging.catalystlab.tech` are reserved. The router explicitly rejects `www`, `staging`, `api`, `hooks` and `auth` as tenant labels, as well as the apex and deeper names. The hostname-parser unit test asserts `parseHost('a.b.catalystlab.tech')` returns `{ ok: false, reason: 'multi-label' }` and `parseHost('alice.catalystlab.tech')` returns `{ ok: true, label: 'alice' }`. This is separate from the live TLS rejection, which returns no HTTP status. The current DNS snapshot is blocked rather than empty; all newly discovered existing labels must also become reserved before publication. `www` is forwarded through the `MARKETING` service binding only as a fallback if it reaches the router; a missing binding fails closed with 503. The binding targets the existing Worker name `catalystlab`, which is preserved in the production environment. `www` must not be redirected to an unrelated host or become a tenant. The audit rejects any Custom Domain on the four edge Workers and any marketing zone route.

## DNS and certificates — live state verified; sandbox export remains blocked

Before creating anything, inspect current ownership and the authoritative DNS snapshot; do not overwrite any existing record or Worker route blindly. The user reports eight existing records (apex/www AAAA `100::` proxied, four TXT, two DKIM CNAMEs), with no wildcard or api/hooks/auth records and no Worker routes. The exact eight-record export is still blocked: the sandbox has no token, and the user-provided summary did not include all exact names/content/TTL tuples. The intended **four additional** records are:

| Type | Name | Content | Proxy |
|---|---|---|---|
| AAAA | `*` | `100::` | Proxied |
| AAAA | `api` | `100::` | Proxied |
| AAAA | `hooks` | `100::` | Proxied |
| AAAA | `auth` | `100::` | Proxied |

The existing `www` and apex records are not replaced by this phase. They are user-reported `AAAA 100::`, proxied. `100::` is Cloudflare’s documented placeholder address for a proxied record; it is not an origin to contact. Expected final estate: **12 DNS records and exactly four zone Worker routes** (wildcard plus api/hooks/auth); marketing Custom Domains are separate. The wildcard DNS record and wildcard route must be created in the **same operation**; if route creation fails, roll back the wildcard DNS record. The three explicit records/routes are independent and must remain if wildcard rollback is needed. Universal SSL covers apex and first-level names only; deeper names are not covered by a full-setup Universal pack. An unauthenticated client cannot validate a wildcard route or certificate from a local Wrangler dry run.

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
- `bindings` contains names and statuses only: `configured`, `missing` or `not_configured`. No origin, token, secret or other binding value is exposed. Production D1, Queue and OAuth remain unconfigured; production asset-store health is `not_configured` until URL/write credentials are supplied where required. The explicit local deploy/tenant environments report D1 and local R2 as configured when bound; local R2 is not a production selection. Marketing health reports `catalystlab.tech, www.catalystlab.tech` as Custom Domains, not a zone Worker route.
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

Read-only live audit (separate; requires `CLOUDFLARE_API_TOKEN`):

```sh
npm run audit:phase1 -- --live
```

`audit:phase1` is a local, read-only config and DNS-snapshot audit; it makes no network calls. It checks all five production Worker names, entrypoints, exact route patterns and zones, disabled `workers.dev`/preview URLs, marketing origin, marketing apex/www Custom Domains, no edge Custom Domains, exactly one wildcard route globally, and the tenant-to-marketing service binding. It reports a blocked DNS snapshot explicitly; `--require-complete` exits nonzero until an authoritative snapshot contains the intended proxied records and apex/www. `--live` is a separate read-only Cloudflare API audit: it requires `CLOUDFLARE_API_TOKEN`, reads zone/routes/Custom Domains/certificate packs/DNS, asserts exactly 12 records and four routes, and never mutates cloud state. It does not replace HTTP curl evidence.

The strict Phase 0/1 audits will fail until the Cloudflare DNS export is complete; do not interpret a dry run or snapshot audit as DNS, routing or SSL proof. After account authentication, reconcile `docs/dns-baseline.json` and existing wildcard/control-plane ownership. The marketing Worker already exists and owns apex/www Custom Domains; do not redeploy or alter those attachments as part of this phase. Deploy only the four edge Workers, in this order (not run here):

```sh
SHA=$(git rev-parse HEAD)
npx wrangler deploy --config workers/deploy-api/wrangler.jsonc --var BUILD_SHA:$SHA
npx wrangler deploy --config workers/webhook-in/wrangler.jsonc --var BUILD_SHA:$SHA
npx wrangler deploy --config workers/oauth-callback/wrangler.jsonc --var BUILD_SHA:$SHA
npx wrangler deploy --config workers/tenant-router/wrangler.jsonc --var BUILD_SHA:$SHA
```

`API_ORIGIN` for the existing marketing Worker must be supplied separately through its production secret manager; it is never committed. Set `BUILD_SHA` and, if available, `REQUESTS_USED_TODAY` as non-secret deployment variables for each edge Worker. All production configurations set `workers_dev=false` and `preview_urls=false`; the root’s historical default is left alone for existing local/preview workflows. The explicit root production environment preserves the Worker name `catalystlab`.

## Audit regression assertions — P1-05/P1-06

The local audit fails on deliberate drift with these messages (tested):

```text
tenant: expected exactly one route *.catalystlab.tech/* in zone catalystlab.tech.
wildcard route must be declared exactly once across all configs; found 2.
wildcard route must be owned only by tenant-router; found in webhook.
tenant: Custom Domains are forbidden on edge Workers (apex/www must stay on marketing).
marketing: apex and www must remain declared as Custom Domains (catalystlab.tech and www.catalystlab.tech).
marketing: Worker routes are forbidden; apex/www must remain Custom Domains.
```

The `--live` audit also asserts exactly four zone routes, exact script ownership, no Custom Domains on any edge Worker, marketing apex/www Custom Domain ownership, active Universal SSL coverage, and 12 DNS records. It is read-only and does not deploy anything.

## Highest-value operator handoff — retry R2 activation

R2 is still **unverified and unselected**. The authorized operator should retry it in the **same Cloudflare dashboard session** as the credential swap; this is the highest-value remaining item. The prior sandbox attempt could not authenticate, so it did not establish whether this account already has R2 or whether checkout requests a card. The sandbox and the five-scope CI token must not be used to activate or broaden R2 access.

1. In the Cloudflare dashboard, open **Storage & databases → R2 → Overview** for account `74d241df16b8aaa80914e3dbb6e16758`. Check whether R2 is already enabled; if not, attempt the published subscription/checkout flow. Do not add a card or accept a paid commitment.
2. If checkout requires a card, stop and record that exact outcome. Keep `ASSET_STORE=supabase`; no further action is required and the Supabase cache/egress gates still apply.
3. If activation succeeds without a card, record the account, UTC date and non-secret confirmation. Use separate authorized operator access to verify R2 access (for example, `npx wrangler r2 bucket list`); do not broaden the CI routing token. Only after that evidence should the asset-store selection be deliberately changed; do not switch automatically or claim a bucket was created.

Cloudflare’s [R2 pricing](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/r2/pricing.mdx) lists 10 GB-month Standard plus free, unmetered egress; at 2 MB/app that is ~5,000 apps versus ~500 on Supabase and removes the Supabase egress constraint. R2 operation quotas remain. The [setup guide](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/r2/get-started/index.mdx) documents checkout but does not prove this account’s card requirement. No R2 activation or bucket creation was performed in this sandbox.

## P1-04 — scoped token and account gate

The intended replacement scope set is listed below. The **historical** CI token includes all five and **381 additional permission groups** (386 total); the full enumeration is in the credential workflow summary/artifact. The dashboard-created `clab-ops-ci` candidate was also over-granted: exact detail returned **404 distinct grant IDs / 397 distinct names** (392 extra names), a nested all-zone selector and no expiry. The dashboard form was defective for both attempts; do not use it again. Expiry does not fix scope exposure. An authorized operator must create a fresh `clab-ops-ci-v2` through the API with explicit JSON, verify it before installation, and install it in exact GitHub `Production`. Both old tokens stay active until that credential workflow passes and Phase 1 routing is rerun 7/7.

```text
Account → Workers Scripts → Edit
Account → D1 → Edit
Zone → Workers Routes → Edit
Zone → DNS → Edit
Zone → Zone → Read
Zone → SSL and Certificates → Read
```

**`Account → D1 → Edit` is account-wide, not limited to `clab-control-plane`.** Cloudflare D1 permissions have no per-database resource selector, so this grant reaches every D1 database in account `74d241df16b8aaa80914e3dbb6e16758`, including any database unrelated to CatalystLab. It is needed only for the pipeline's remote migration step (`npm run db:migrate:control -- --remote`). It was added to the single CI token on purpose: a separate D1 token would have the same blast radius and only narrow exposure to the migrate step. The Phase 1 credential audit expects six grants and blocks the current five-grant token until D1 Edit is added.

| Replacement field | Required value / current evidence |
|---|---|
| Name | `clab-ops-ci-v2` (not `clab-ops` or `clab-ops-ci`; exact name and ID exclusion are checked) |
| Account policy | Exactly one policy: Account → Workers Scripts → Edit and Account → D1 → Edit on `com.cloudflare.api.account.74d241df16b8aaa80914e3dbb6e16758` only; Cloudflare does not support a zone resource for these account-scoped permissions. D1 Edit is account-wide (see above) |
| Zone policy | Exactly one policy: Workers Routes Edit, DNS Edit, Zone Read, SSL and Certificates Read on `com.cloudflare.api.account.zone.b7891f7284db0f965348db77264f43de` only; no `*` zone selector or additional zones |
| Expiry | Explicit `expires_on: "2027-03-27T00:00:00Z"` in the API POST body; dashboard expiry selection failed on both prior tokens, so exact detail must return it (milliseconds are equivalent). Never infer an expiry or repair v2 in place |
| GitHub secret | An authorized operator must install v2 as `CLOUDFLARE_API_TOKEN` in exact `Production` only after exact detail passes; the current integration cannot set that secret (HTTP 403). Do not put the value in Git/chat |
| Old tokens | `raspy-wildflower-87d1`, ID `ff2422c5443d66ab0d0c68e4ed3d25c7`; and rejected `clab-ops-ci`, ID `d21afde8d5a60491142f3307a1db1b25`. Both remain active pending v2 credential proof and routing 7/7; neither has been revoked |
| Owner | `Ashif Ahmed Shuvo` / `myself-aas` (`74d241df16b8aaa80914e3dbb6e16758`) |

GitHub Actions and a local shell are separate credential contexts. GitHub’s environment API confirmed the exact name **`Production`** (capital `P`) and reported no protection rules; the current GitHub integration cannot read the environment-secret public key or set its value (HTTP 403). An authorized operator—not this sandbox or the user without token/GitHub access—must create v2 via the API and update the GitHub `Production` secret through [repository environment settings](https://github.com/myself-aas/CatalystLab/settings/environments); no token value is requested or stored here. Environment protections reduce, but do not eliminate, exposure: any workflow referencing that environment can read its secret. The replacement is also a prerequisite for Phase 14 GitHub webhook/push handling.

The dedicated manual `Cloudflare credential` workflow names `Production` explicitly; it never deploys. It verifies the exact account ID and owner name and audits token identity, two policies, the exact five scopes, exact account/zone resources and the fixed v2 expiry. It defaults to read-only. The historical expiry-only repair is retained only for the known historical ID; v2 is never repaired in place. **Neither old token is revoked unless `confirm=APPLY`, a successful Phase 1 routing run ID, and its artifact prove the same directly verified v2 ID and all seven routing criteria.** A separate reader verifies both old IDs are absent afterward. The existing manual `Deploy` workflow is artifact-only and now also names `Production` for the `production` input. The credential and routing workflows run `npx wrangler whoami --json`, and if Wrangler cannot enumerate accounts with the limited token, they use the CI token’s Zone Read permission to fetch the exact zone and verify its account owner; they print only account name/ID. The `CI` workflow’s dry-runs do not need the secret.

### Authorized-operator API-only creation and pre-install verification

The operator must have Account → API Tokens → Write to create the token; a read-only credential cannot create it. `OPERATOR_TOKEN` and `READ_TOKEN` below are shell placeholders for credentials already available to that authorized operator, not values to send here. The catalog and exact-detail calls need Account → API Tokens → Read; the same operator credential may supply it if it has that permission. Do not use the dashboard or infer grants from the catalog: selecting an expiry in the dashboard demonstrably did not persist on **either** prior token (`raspy-wildflower-87d1` and `clab-ops-ci`). The API POST body must explicitly contain `expires_on: "2027-03-27T00:00:00Z"`; exact token detail must confirm it before GitHub installation. The historical token’s expiry was later set separately, but that does not validate dashboard selection or repair a v2 candidate. If scope metadata is absent or names are ambiguous, stop and report that upstream; do not guess IDs. The API must return exactly **two policies and five token grants**, not 404. A 404-grant response is an upstream token-grant failure; an HTTP 404 that prevents exact detail is a verification failure. Neither is a scoped token.

```sh
set -euo pipefail
umask 077
API='https://api.cloudflare.com/client/v4'
ACCOUNT='74d241df16b8aaa80914e3dbb6e16758'
ZONE='b7891f7284db0f965348db77264f43de'
EXPIRY='2027-03-27T00:00:00Z'
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

curl -fsS -H "Authorization: Bearer ${READ_TOKEN:?}" \
  "$API/accounts/$ACCOUNT/tokens/permission_groups?per_page=1000" > "$TMP/catalog.json"
jq -e '
  def one($scope; $names):
    [.result[] | select(.name as $n | $names | index($n)) |
      select(((.scopes // .meta.scopes // []) | if type == "array" then . else [.] end) | index($scope)) | .id] |
    if length == 1 then .[0] else error("missing or ambiguous permission: " + ($names | join("/"))) end;
  {scripts: one("com.cloudflare.api.account"; ["Workers Scripts Edit", "Workers Scripts Write"]),
   routes: one("com.cloudflare.api.account.zone"; ["Workers Routes Edit", "Workers Routes Write"]),
   dns: one("com.cloudflare.api.account.zone"; ["DNS Edit", "DNS Write"]),
   zone: one("com.cloudflare.api.account.zone"; ["Zone Read"]),
   ssl: one("com.cloudflare.api.account.zone"; ["SSL and Certificates Read"])}
' "$TMP/catalog.json" > "$TMP/ids.json"

jq -n --arg account "$ACCOUNT" --arg zone "$ZONE" --arg expiry "$EXPIRY" --slurpfile ids "$TMP/ids.json" '{
  name: "clab-ops-ci-v2",
  policies: [
    {effect: "allow", permission_groups: [{id: $ids[0].scripts}], resources: {("com.cloudflare.api.account." + $account): "*"}},
    {effect: "allow", permission_groups: [{id: $ids[0].routes}, {id: $ids[0].dns}, {id: $ids[0].zone}, {id: $ids[0].ssl}], resources: {("com.cloudflare.api.account.zone." + $zone): "*"}}
  ],
  expires_on: $expiry
}' > "$TMP/body.json"

curl -fsS -X POST -H "Authorization: Bearer ${OPERATOR_TOKEN:?}" -H 'Content-Type: application/json' \
  --data-binary @"$TMP/body.json" "$API/accounts/$ACCOUNT/tokens" > "$TMP/create.json"
TOKEN_ID=$(jq -er '.result.id' "$TMP/create.json")
curl -fsS -H "Authorization: Bearer ${READ_TOKEN:?}" \
  "$API/accounts/$ACCOUNT/tokens/$TOKEN_ID" > "$TMP/detail.json"

jq -e --arg account "$ACCOUNT" --arg zone "$ZONE" --arg expiry "$EXPIRY" --slurpfile ids "$TMP/ids.json" '
  def resource: if type == "string" then fromjson else . end;
  def exact_account($id): resource == {("com.cloudflare.api.account." + $id): "*"};
  def exact_zone($account; $zone): resource as $r |
    ($r == {("com.cloudflare.api.account.zone." + $zone): "*"} or
     $r == {("com.cloudflare.api.account." + $account): {("com.cloudflare.api.account.zone." + $zone): "*"}});
  .result as $t | ($t.id != null) and ($t.name == "clab-ops-ci-v2") and
  ($t.policies | length == 2) and ([$t.policies[].permission_groups[]] | length == 5) and
  ([$t.policies[] | select(any(.permission_groups[]; .id == $ids[0].scripts))] | length == 1) and
  ([$t.policies[] | select(any(.permission_groups[]; .id == $ids[0].routes))] | length == 1) and
  ([$t.policies[] | select(any(.permission_groups[]; .id == $ids[0].scripts)) | .permission_groups[].id] == [$ids[0].scripts]) and
  (([$t.policies[] | select(any(.permission_groups[]; .id == $ids[0].routes)) | .permission_groups[].id] | sort) == ([$ids[0].routes, $ids[0].dns, $ids[0].zone, $ids[0].ssl] | sort)) and
  ([$t.policies[] | select(any(.permission_groups[]; .id == $ids[0].scripts)) | .resources | exact_account($account)] == [true]) and
  ([$t.policies[] | select(any(.permission_groups[]; .id == $ids[0].routes)) | .resources | exact_zone($account; $zone)] == [true]) and
  ($t.expires_on == $expiry or $t.expires_on == "2027-03-27T00:00:00.000Z")
' "$TMP/detail.json" > /dev/null
jq '{id:.result.id,name:.result.name,expires_on:.result.expires_on,policies:[.result.policies[]|{groups:(.permission_groups|length),resources}]}' "$TMP/detail.json"
```

Only after that verification passes may the authorized operator install the value as `CLOUDFLARE_API_TOKEN` in exact GitHub `Production`. The POST response contains a sensitive `value`; the commands above never print it. Use the operator’s secure GitHub secret mechanism, not Git or chat. The sandbox cannot mint the token or set that secret; the user cannot mint it or write the GitHub secret, so no further token action is requested of them in this session. An authorized operator with the necessary access must perform the handoff. The user can independently read the zone once v2 is live (wildcard DNS, four routes and 12 records), but that does not replace credential proof. If the API returns 404 grants, report the upstream failure and do not install or describe it as scoped; preserve exact detail and the separate catalog count as distinct evidence.

Run the credential-only workflow after installation (no deploy or artifact smoke occurs):

```sh
gh workflow run cloudflare-credential.yml --ref arena/fdd6f17e-catalystlab
gh run list --workflow cloudflare-credential.yml --limit 5
```

The `Verify credential` step should print `Cloudflare account: <name> (<id>)`. [Manual run 52054082097](https://github.com/myself-aas/CatalystLab/actions/runs/52054082097) completed that step successfully and emitted the notice `Cloudflare account: Ashif Ahmed Shuvo (74d241df16b8aaa80914e3dbb6e16758)`. The overall artifact workflow later failed in the separate `Smoke the artifact locally` step; that does not invalidate the credential result. The [dedicated credential-only run 52055511160](https://github.com/myself-aas/CatalystLab/actions/runs/52055511160) completed green and emitted the same account; it did not deploy or mutate DNS/routes. The Phase 1 live workflow also asserts that exact account ID before mutation. A 403 from a read-only routing audit is a scope problem, not evidence that the workflow secret was empty; account identity alone does not prove DNS/routes edit or deployment permission. Do not use a real deploy as the first credential test.

The local shell is optional for the Actions-only live operation. If an operator chooses to run local audits, it must be configured separately (never paste the token into Git or chat):

```sh
export CLOUDFLARE_API_TOKEN='...'  # set in your own shell; never commit or send it
npx wrangler whoami --json
```

Observed in the prior sandbox session (plain Wrangler exit `0`, but unauthenticated):

```text
 ⛅️ wrangler 4.176.0 (update available 4.177.0)
───────────────────────────────────────────────
Getting User settings...
You are not authenticated. Please run `wrangler login`.
To deploy without logging in, run a command like `wrangler deploy --temporary` to use a temporary preview account.
```

No account name/ID was returned. `CLOUDFLARE_API_TOKEN` and `CF_API_TOKEN` were still unset in the current sandbox; earlier checks also found account/zone env vars unset. The zone ID above is user-provided, not an authenticated result. The intended routing scope does not include D1/R2 account permissions. Both observed old CI candidates were broader than intended; that does not authorize D1/R2 provisioning, and no such operation or scope change was performed. The Cloudflare connector is `unsupported`.

```text
$ npm run audit:phase1 -- --live
[phase1] Local Wrangler routing: 5 Workers verified.
[phase1] CLOUDFLARE_API_TOKEN is required for live routing; no live claim.
EXIT=1
```

### Criterion 8 — CI credential identity, permissions and expiry

| Field | Value |
|---|---|
| Identity | GitHub `Production` run [52117104847](https://github.com/myself-aas/CatalystLab/actions/runs/52117104847) self-verified the CI secret as ID `ff2422c5443d66ab0d0c68e4ed3d25c7`. That matches the historical exact account-token lookup named `raspy-wildflower-87d1`; the prior assumption that it was unrelated is superseded by direct verification. The owner’s intended name `clab-ops` was not assumed. |
| Observed token metadata | Runs 52108932437 and 52110077347 returned `name=raspy-wildflower-87d1`, `issued_on=2026-10-30T23:27:33Z`, `status=active`; Cloudflare omitted `expires_on`. That means **no expiry set** for that ID, not an unknown or derived expiry. Run [52119972823](https://github.com/myself-aas/CatalystLab/actions/runs/52119972823) set and read back explicit expiry **2027-03-27T14:05:28Z** (90 days from that operation). No date was inferred from issuance. |
| Permission audit | Run [52120981703](https://github.com/myself-aas/CatalystLab/actions/runs/52120981703) enumerated **386 permission groups**: all five intended groups are present and **381 are extra**. The full list is in that run’s job summary and `phase1-credential-evidence` artifact. No scopes were changed. |
| Reference activity | GitHub run [52110077347](https://github.com/myself-aas/CatalystLab/actions/runs/52110077347) ran `2026-12-27T12:41:24Z`–`2026-12-27T12:42:32Z`. The throwaway listing in run 52120981703 found no reference-window match; later use advanced `last_used_on` to `2026-12-27T14:13:36Z` in final routing run [52121877373](https://github.com/myself-aas/CatalystLab/actions/runs/52121877373). Direct self-verification is the identity evidence; no broader User API Key conclusion is drawn. |
| Read-only listing | The separate GitHub `Production` secret `CLOUDFLARE_TOKEN_READ_API_TOKEN` was unavailable. The guarded run created a throwaway with only `Account → API Tokens → Read`, used it to list account tokens, and revoked it; `created=true, revoked=true`. Its value was never logged or stored. The routing token was not broadened. |
| Mutation, separately guarded | The credential-only workflow defaults to read-only. Historical expiry-only repair is retained solely for the known `raspy-wildflower-87d1` ID; it preserves policies/resources and never broadens scopes. V2 must be API-created with the fixed expiry and is never repaired in place. The live historical expiry run used its already-present Account API Tokens Write permission. Automated revocation of both old IDs requires separate writer/reader credentials and Phase 1 7/7 proof. No calendar event is maintained. |
| Owner | Ashif Ahmed Shuvo / `myself-aas` (Cloudflare account owner). |
| Rejected dashboard candidate | Read-only run [52139234401](https://github.com/myself-aas/CatalystLab/actions/runs/52139234401) called exact `GET /accounts/74d241df16b8aaa80914e3dbb6e16758/tokens/d21afde8d5a60491142f3307a1db1b25` with the CI token itself (no separate reader) and verified `clab-ops-ci`: **2 policies, 404 distinct grant IDs / 397 distinct names**; the separate global catalog had **444** groups and was not used for names. Policy 1 had 305 groups on the exact account; policy 2 had 99 groups on nested `com.cloudflare.api.account.zone.*` (all zones), not `b7891f7284db0f965348db77264f43de`; `expires_on` was absent/null (`NONE`). No token was created, changed or revoked; routing was not rerun. Prior run [52134574571](https://github.com/myself-aas/CatalystLab/actions/runs/52134574571) reported 397 distinct names; the raw count and endpoint provenance are now explicit. |
| V2 handoff | `clab-ops-ci-v2` has no observed ID or expiry yet. The operator must use API-only explicit JSON with `expires_on: "2027-03-27T00:00:00Z"` in the POST body; dashboard expiry selection did not persist on either old token. Verify 2 policies / 5 total grants / exact zone / populated fixed expiry before installation, then run the credential workflow read-only. Both old IDs remain active until v2 routing passes 7/7. |

The read-only account-token list and CI self-verification requests use different credentials. The list is paginated; no token value belongs in chat or Git. If Cloudflare denies self-detail for the five-scope replacement, an authorized operator must set a separate GitHub `Production` secret `CLOUDFLARE_TOKEN_READ_API_TOKEN` with only Account → API Tokens → Read on account `74d241df16b8aaa80914e3dbb6e16758`; this is an audit credential, not part of the five-scope CI token. Automated revocation of **both** old IDs also requires a separate `CLOUDFLARE_TOKEN_WRITE_API_TOKEN` with Account → API Tokens → Write on that account; otherwise an authorized operator must revoke both manually after the same proof. Neither separate credential is available in the sandbox.

```sh
curl -fsS -H "Authorization: Bearer $CLOUDFLARE_TOKEN_READ_API_TOKEN" \
  'https://api.cloudflare.com/client/v4/accounts/74d241df16b8aaa80914e3dbb6e16758/tokens?per_page=50'
curl -fsS -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" \
  https://api.cloudflare.com/client/v4/accounts/74d241df16b8aaa80914e3dbb6e16758/tokens/verify
```

After the operator installs v2 in Production, run the credential workflow read-only, then rerun guarded Phase 1 routing. The credential workflow must directly verify the v2 ID (not infer it from historical `last_used_on`). If the permission count is disputed, request exact account token detail; it reports policy count, raw grant count, distinct IDs/names, resources and expiry separately from the global catalog. The separate reader is preferred; if unavailable, the CI token may read its own exact ID after installation. The catalog is optional and never contributes to grant counts; it may resolve names for IDs already in exact detail. Cloudflare can nest a zone selector under the exact account key; the audit accepts `{"com.cloudflare.api.account.<account_id>":{"com.cloudflare.api.account.zone.<zone_id>":"*"}}` but rejects `com.cloudflare.api.account.zone.*`. No token is created, changed or revoked by this diagnostic.

```sh
# Optional historical diagnostic for the rejected dashboard candidate:
gh workflow run cloudflare-credential.yml --ref arena/fdd6f17e-catalystlab -f token_id=d21afde8d5a60491142f3307a1db1b25
# After v2 installation, the credential workflow must pass read-only:
gh workflow run cloudflare-credential.yml --ref arena/fdd6f17e-catalystlab
# Then rerun Phase 1 7/7 with the verified v2 ID:
gh workflow run phase1-live.yml --ref arena/fdd6f17e-catalystlab -f confirm=APPLY
# Only after routing succeeds, use its numeric run ID (separate writer/reader required):
gh workflow run cloudflare-credential.yml --ref arena/fdd6f17e-catalystlab -f confirm=APPLY -f routing_run_id=<run-id>
```

The old historical token’s self-write permission was used only to set expiry without changing scopes; it must not justify leaving either broad token in Production. Creating a token through `POST /accounts/{account_id}/tokens` requires Account → API Tokens → Write; a read-only token cannot create it. The sandbox cannot mint v2 or set the GitHub Production secret (HTTP 403), and it will not dispatch routing while v2 is uninstalled. The routing artifact is retained for 14 days; if it expires, rerun Phase 1 before revocation. Local Phase 2 is complete and accepted and does not require the token; live D1 remains a separate external operation, not a local Phase 2 gate. Keep both `raspy-wildflower-87d1` and `clab-ops-ci` active until v2 is directly verified and Phase 1 passes 7/7 with that ID; then revoke both. `ASSET_STORE=supabase` is selected, with R2 unverified.

If a staging job is later added, use a separate unprotected GitHub environment (for example `staging`, if created); do not reuse `Production` or its approval policy. The current GitHub API listed `Production`, `Preview` and `copilot`; it did not list `staging`. The manual artifact workflow’s existing `staging` input is unchanged.

## Guarded Actions application — live criteria 1–7 historically green; replacement gate open

`.github/workflows/phase1-live.yml` is manual-only. It requires the exact typed input `confirm=APPLY`, uses GitHub’s exact `Production` environment and `CLOUDFLARE_API_TOKEN` secret, and verifies Wrangler account `74d241df16b8aaa80914e3dbb6e16758` before mutation. It uses Node from `.nvmrc` (24), not Node 22. The workflow is serialized and uploads sanitized evidence even on failure.

```sh
gh workflow run phase1-live.yml --ref arena/fdd6f17e-catalystlab -f confirm=APPLY
gh run list --workflow phase1-live.yml --limit 5
```

Preflight reads the fixed zone `b7891f7284db0f965348db77264f43de`, DNS, Worker routes, marketing Custom Domains and certificate packs; it refuses conflicting or unexpected ownership and captures raw apex/www headers before mutation. It preserves the eight existing non-target DNS records and never deploys or changes the `catalystlab` marketing Worker or apex/www Custom Domains. Run 52090525489 passed credential and preflight, then failed in Apply; acceptance was skipped. Runs 52091241145, 52092265236 and 52093343902 passed Apply (all four edge deployments), live API state, four health owners and first-level TLS. Run 52093343902 recorded the deeper strict TLS failure (OpenSSL alert 40) and apex/www HTTP 200; only volatile `Report-To`/`Server-Timing` drift failed the old comparison. Run 52098133913 passed the corrected marketing comparison. Run 52103763531 passed those live checks but failed solely on the old, incorrect deeper HTTP-status requirement. The four edge configs are deployed in order: `deploy-api`, `webhook-in`, `oauth-callback`, `tenant-router`. Wrangler’s configured routes are allowed to attach automatically; the script rechecks them and only calls the zone route API if they are still absent after a finite wait. The wildcard DNS is created immediately before the tenant deployment; if that deployment or route attachment fails, only a wildcard DNS record created by this run is deleted. Pre-existing matching records are never overwritten or deleted. The three explicit records/routes remain independent of wildcard rollback.

Acceptance retries propagation for a finite 18 attempts, 10 seconds apart; permission errors fail immediately. It asserts exactly 12 DNS records and four routes, an active Universal pack, first-level certificate chain/hostname/SAN validation (including `*.catalystlab.tech`), four health owners and build SHAs, intentional `anything` root 404, and apex/www HTTP 200 with normalized header equality. It normalizes only `Server-Timing` `dur` values, `Report-To` endpoint `s` tokens and `max_age` (as applicable), `CF-Ray`, `Date`, `Age`, `NEL` endpoint tokens, and the existing `CF-Request-ID`/`X-Request-ID` exemptions. `Report-To` must still parse as JSON and contain `group` and `endpoints[].url`; `Server-Timing` must contain a metric matching `^(cfEdge|cfOrigin);dur=\d+`. The headers themselves are never exempted.

For `a.b.catalystlab.tech`, the **sole live assertion** is ordinary curl reporting `000`: no HTTP response, rejected at TLS (alert 40). There is no HTTP status to assert, no certificate-validation bypass and no fallback; any other curl code fails immediately. Router rejection is covered separately by the hostname-parser unit test.

```sh
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 https://a.b.catalystlab.tech 2>/dev/null); [ "$code" = "000" ] && echo "PASS: no HTTP response — rejected at TLS" || { echo "FAIL: got $code"; exit 1; }
```

The routing workflow’s credential step independently verifies the CI secret’s own ID and reads exact account detail; it never uses the routing token to list account tokens and never mutates in this routing workflow. Omitted `expires_on` means **no expiry set**; no date is derived from issuance. The standalone `Cloudflare credential` workflow retains historical expiry-only repair and throwaway-reader cleanup for the known old ID; v2 must arrive with its fixed expiry in the API POST. Final historical guarded routing run [52121877373](https://github.com/myself-aas/CatalystLab/actions/runs/52121877373) annotated `Phase 1 LIVE-VERIFIED` and deeper curl `000`. V2 routing has not been rerun; local Phase 2 is complete, and live D1 remains a separate external operation.

## Ordered live operation — historical sandbox attempt; guarded Actions runs recorded above

1. Capture raw apex/www headers before any cloud change (the sandbox attempt below received no headers; the guarded Actions runs captured them).
2. Deploy `deploy-api`, `webhook-in`, `oauth-callback`, `tenant-router` as shown above. Do not deploy or modify marketing Custom Domains.
3. In one operation, create wildcard DNS `AAAA * 100::` proxied **and** Worker route `*.catalystlab.tech/* → tenant-router`; if either half fails, do not leave wildcard DNS without its route (remove the DNS record if the route failed). Do not attach `tenant-router` as a Custom Domain.
4. Create three explicit proxied `AAAA` records and routes: `api → deploy-api`, `hooks → webhook-in`, `auth → oauth-callback`. These remain independent of the wildcard.
5. Verify exactly 12 DNS records and four routes, then run the curl commands below; compare apex/www headers after changes, normalizing only the volatile fields listed above and separately validating `Report-To` and `Server-Timing` structure.

## Live curl evidence — historical sandbox attempt, not verification

Raw output from the sandbox (its clock reported `2026-12-27T02:28:07Z`; session date is 2026-12-24 UTC):

```text
UTC: 2026-12-27T02:28:07Z

$ curl -I https://anything.catalystlab.tech/__health
  % Total    % Received % Xferd  Average Speed   Time    Time     Time  Current
                                 Dload  Upload   Total   Spent    Left  Speed

  0     0    0     0    0     0      0      0 --:--:-- --:--:-- --:--:--     0curl: (6) Could not resolve host: anything.catalystlab.tech
EXIT=6

$ curl -I https://api.catalystlab.tech/__health
  % Total    % Received % Xferd  Average Speed   Time    Time     Time  Current
                                 Dload  Upload   Total   Spent    Left  Speed

  0     0    0     0    0     0      0      0 --:--:-- --:--:-- --:--:--     0curl: (6) Could not resolve host: api.catalystlab.tech
EXIT=6

$ curl -I https://hooks.catalystlab.tech/__health
  % Total    % Received % Xferd  Average Speed   Time    Time     Time  Current
                                 Dload  Upload   Total   Spent    Left  Speed

  0     0    0     0    0     0      0      0 --:--:-- --:--:-- --:--:--     0curl: (6) Could not resolve host: hooks.catalystlab.tech
EXIT=6

$ curl -I https://auth.catalystlab.tech/__health
  % Total    % Received % Xferd  Average Speed   Time    Time     Time  Current
                                 Dload  Upload   Total   Spent    Left  Speed

  0     0    0     0    0     0      0      0 --:--:-- --:--:-- --:--:--     0curl: (6) Could not resolve host: auth.catalystlab.tech
EXIT=6

$ curl -I https://www.catalystlab.tech
  % Total    % Received % Xferd  Average Speed   Time    Time     Time  Current
                                 Dload  Upload   Total   Spent    Left  Speed

  0     0    0     0    0     0      0      0 --:--:-- --:--:-- --:--:--     0
  0     0    0     0    0     0      0      0 --:--:-- --:--:-- --:--:--     0
curl: (35) OpenSSL SSL_connect: SSL_ERROR_SYSCALL in connection to www.catalystlab.tech:443
EXIT=35

$ curl -I https://catalystlab.tech
  % Total    % Received % Xferd  Average Speed   Time    Time     Time  Current
                                 Dload  Upload   Total   Spent    Left  Speed

  0     0    0     0    0     0      0      0 --:--:-- --:--:-- --:--:--     0
  0     0    0     0    0     0      0      0 --:--:-- --:--:-- --:--:--     0
curl: (35) OpenSSL SSL_connect: SSL_ERROR_SYSCALL in connection to catalystlab.tech:443
EXIT=35

$ curl -I https://a.b.catalystlab.tech
  % Total    % Received % Xferd  Average Speed   Time    Time     Time  Current
                                 Dload  Upload   Total   Spent    Left  Speed

  0     0    0     0    0     0      0      0 --:--:-- --:--:-- --:--:--     0curl: (6) Could not resolve host: a.b.catalystlab.tech
EXIT=6

$ curl -fsS https://hooks.catalystlab.tech/__health
curl: (6) Could not resolve host: hooks.catalystlab.tech
EXIT=6
```

A separate header-only baseline attempt (same sandbox, before any cloud change) also produced no headers:

```text
$ curl -sS -D - -o /dev/null --max-time 12 https://catalystlab.tech
curl: (35) OpenSSL SSL_connect: SSL_ERROR_SYSCALL in connection to catalystlab.tech:443
EXIT=35
$ curl -sS -D - -o /dev/null --max-time 12 https://www.catalystlab.tech
curl: (35) OpenSSL SSL_connect: SSL_ERROR_SYSCALL in connection to www.catalystlab.tech:443
EXIT=35
```

These are historical sandbox observations, not evidence that live DNS or TLS is broken; later GitHub Actions runs did mutate and verify live state as described above. Expected live behavior: `anything` and `hooks` return 200 with valid first-level certificates; `hooks` body reports `webhook-in`, not `tenant-router`; apex/www preserve marketing; ordinary curl to `a.b.catalystlab.tech` reports `000` (no HTTP response). The hostname-parser unit test separately covers multi-label rejection. CI credential identity, permission audit and explicit expiry are verified; the token is broader than intended and its scopes were not changed. Never add a deeper wildcard or buy ACM as a workaround.

## Rollback

Delete only the wildcard record and `*.catalystlab.tech/*` route; retain the independent explicit `api`, `hooks`, and `auth` records/routes. Keep apex/www Custom Domains and the marketing Worker untouched. The `tenant-router` fallback to marketing is defensive, not a replacement for those Custom Domains. The guarded workflow performs rollback only for a wildcard DNS record it created in that run; no rollback was reported by the historical successful Apply steps.

## Phase 5 runtime serving

- **Route lookup is cache-first.** A live route is cached under `routeCacheKey(<label>.catalystlab.tech)` for at most 10 seconds. D1 is read only on a miss. Activation and suspension both delete that key in the data center that handles the request. The Cache API is per data center, so other data centers' copies expire within the 10-second bound. Activation may therefore appear up to 10 seconds late elsewhere, and suspension may keep serving elsewhere for up to 10 seconds. At this TTL, a hostname costs at most about 6 D1 reads per minute per data center.
- **D1 degradation.** A D1 error serves the cached route when one exists. Otherwise the router returns a static `503 Temporarily unavailable` with `Retry-After: 60` and `X-Robots-Tag: noindex`. The raw error is never returned.
- **SPA fallback is a per-app flag.** `apps.spa` (migration `0007_app_flags.sql`) sets the rendering mode and is independent of category. It defaults from category for existing rows and is set at registration with an optional boolean `spa` in `POST /api/apps`. With `spa=1`, a path with no extension that is a navigation (`Accept` absent or containing `text/html`) receives the entry shell. Any path with an extension returns 404, never HTML.
- **Suspension.** `suspendApp` sets `apps.status='suspended'`, then purges the route key. The next lookup returns `451 Unavailable For Legal Reasons` with `noindex`. Owner activation returns 409 for a suspended app, and every activation statement repeats a `status <> 'suspended'` guard, so a deploy cannot flip it live. No public suspend endpoint exists yet: operator authentication belongs to the Phase 7 takedown flow.
- **Rate limiting.** Each tenant request is admitted before any D1 read. With the Workers `RATE_LIMITER` binding present, `limit({ key: label })` decides. Without it, a per-tenant Cache API counter applies (60 requests per minute, approximate and per data center). A rejected request returns `429` with `Retry-After: 60`. The binding is configured in the `local` environment at 60 per 60 seconds. Production needs an operator-chosen `namespace_id`. This is a **burst control, not a budget control**: see [phase4-publish.md](phase4-publish.md#burst-control-and-the-daily-budget-residual).
- **Free-plan binding status: unverified.** Cloudflare's docs define the binding's periods (10 or 60 seconds) and per-location counting, but they do not state a Free-plan restriction. Community posts report no separate charge, and no live deploy has confirmed it. Verify with one test deploy during the operator session before relying on it.
- **CSP profiles.** `src/security/csp.ts` maps `web` to `frame-ancestors 'none'` and `discord` to the Discord origins. Every tenant response gets the `web` profile until a template property exists. Phase 7 extends the map.
- **Reserved labels.** `www` is forwarded to the marketing Worker. `api`, `hooks`, `auth` and `staging` 404 in the router even when a D1 row exists. Punycode (`xn--`) labels are rejected by the parser, so homoglyph names cannot register or route.
- **Not in this phase.** A per-tenant daily request budget, which needs a durable counter (D1 or a Durable Object). Live CPU and edge-cache behavior still belong to the batched operator session.
