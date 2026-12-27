# CLAB — Phase 0 feasibility and evidence

## Status

- Local Phase 0 deliverables: `BUDGET.md`, `docs/dns-baseline.json`, `docs/current-state.md`, `docs/integrations.md`, `docs/phase-0-1-2-status.md`, this document, and a local baseline audit/export utility.
- Decision: `ASSET_STORE=supabase`, declared in all environment templates and the root/tenant Worker configs. R2 activation was attempted; no account access was available, so this is a conservative fallback, not a claim that the account requires a card.
- User-confirmed Phase 0 status: **closed except R2** (unverified; highest-value operator retry). Historical external evidence still records Cloudflare account/Workers plan and D1 ID, authoritative DNS export in the sandbox, account-specific Supabase plan/card confirmation and separate project decision, GitHub App registration, OAuth client registration, Vercel PAT, and Discord application creation as not independently verified here. Universal SSL was verified historically by guarded Phase 1; the sandbox itself has no authenticated export. The budget/asset-store decision is locally satisfied.
- Phase 1 local Worker handlers, production-only route configurations, tests, local/live read-only routing audits and `docs/routing.md` are implemented. Historical guarded Phase 1 live routing passed 7/7; v2 credential/routing proof remains open. The root marketing Worker default remains unchanged. Local Phase 2 is complete and accepted; this documentation correction performed no cloud mutation.
- No credentials were requested, stored, or echoed. The Cloudflare token must be supplied through the environment by the account owner; never paste it into chat or Git.

## 1. R2 activation — attempted, blocked

Commands run from the repository root (session evidence date: 2026-12-24 UTC):

| Command | Exact relevant outcome |
|---|---|
| `npx wrangler whoami` | Exit 0; `You are not authenticated. Please run wrangler login.` |
| `npx wrangler r2 bucket list` | Exit 1; `In a non-interactive environment, it's necessary to set a CLOUDFLARE_API_TOKEN environment variable for wrangler to work.` |
| `npx wrangler r2 bucket create catalystlab-assets` | Exit 1; same authentication error. No bucket was created. |

Cloudflare’s published [R2 setup guide](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/r2/get-started/index.mdx) says an R2 subscription requires checkout; it does not establish whether this account already has a subscription or would require a payment method. The environment had no Cloudflare token/account/zone variables, and the Cloudflare connector was `unsupported`. Do not use a temporary Wrangler account: it would not prove or modify the production zone. **Highest-value operator retry:** in the same dashboard session as the credential swap, open Storage & databases → R2 → Overview and retry activation; if checkout requires a card, stop and keep Supabase. If it succeeds without a card, record non-secret account-level evidence and verify access separately before deliberately changing `ASSET_STORE`. The [R2 pricing guide](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/r2/pricing.mdx) lists 10 GB-month Standard and free/unmetered egress: ~5,000 apps at 2 MB/app versus ~500 on Supabase. No retry or bucket creation was performed here.

## 2. Supabase project — existing project verified, new project not created

- The connected Supabase `list_projects` result contained one accessible project: `CatalystLab`, ref `kkmexaevkpwdobxbzbff`, organization `DevAAS`, region `eu-west-1`, status `ACTIVE_HEALTHY`.
- `get_project` confirmed the same ref/region/status; `get_project_health` returned healthy for `auth`, `db` and `storage`.
- A read-only SQL query returned `database_bytes=11146931` (about 10.63 MiB), `bucket_count=0`, `object_count=0`. This is a snapshot, not an entitlement or egress measurement.
- Published [Supabase pricing data](https://github.com/supabase/supabase/blob/master/packages/shared-data/pricing.ts), checked 2026-12-24, lists 500 MB database per project, 1 GB Storage, 5 GB database egress and 5 GB cached Storage egress. [Billing docs](https://github.com/supabase/supabase/blob/master/apps/docs/content/guides/platform/billing-on-supabase.mdx) list two active Free projects across owned/administered organizations; paused projects do not count. [Pausing](https://github.com/supabase/supabase/blob/master/apps/docs/content/guides/platform/free-project-pausing.mdx) is after about 7 days of low database activity; [backups](https://github.com/supabase/supabase/blob/master/apps/docs/content/guides/platform/backups.mdx) are not automatic on Free (use regular exports).
- The connector does not expose subscription plan or card requirement. [Supabase billing setup](https://github.com/supabase/supabase/blob/master/apps/docs/content/guides/platform/get-set-up-for-billing.mdx) explicitly says **paid plans require a credit card on file**; it does not explicitly say whether a new Free project prompts for one. The [official pricing page](https://supabase.com/pricing) advertises Free at $0 but does not state a no-card guarantee. No card was requested or supplied here; account-specific card status remains unverified.
- The plan explicitly asks to create a Free project. No new project was created: the connected project already serves workspace identity, and secure database-password handoff is unavailable here. The separate-project step remains open; reuse is a candidate only if the owner confirms the plan and project capacity. Do not modify production Auth or create a second project blindly.

## 3. D1 — attempted, blocked

| Command | Exact relevant outcome |
|---|---|
| `npx wrangler d1 list` | Exit 1; `In a non-interactive environment, it's necessary to set a CLOUDFLARE_API_TOKEN environment variable for wrangler to work.` |
| `npx wrangler d1 create catalystlab-control-plane` | Exit 1; same authentication error (earlier attempt; no database ID was returned). |
| `npx wrangler d1 create clab-control-plane` | Exit 1; same authentication error. No database ID was returned and no database was created. |

The requested database name is `clab-control-plane`. `wrangler.d1.jsonc` declares that name and a `DB` binding for local tooling; it deliberately omits `database_id` until Cloudflare returns the actual UUID. The account’s Workers plan could not be confirmed; the user-provided `Free Website` zone plan is not proof of the Workers plan. The exact routing token scope set does not include D1 creation; the Cloudflare account owner must use a separate, explicitly authorized D1-capable operation or dashboard if required. Public [D1 limits](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/d1/platform/limits.mdx) list 10 databases, 500 MB per database and 5 GB total on Free; [D1 pricing](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/partials/workers/d1-pricing.mdx) lists 5M rows read/day and 100k written/day. The plan’s 30-day Time Travel statement is not a Free-tier guarantee: current public limits show 7 days on Free and 30 days on Paid.

## 4. DNS — authoritative export blocked

- The Cloudflare connector is `unsupported`; Wrangler has no authenticated account. No DNS API request was made and no records were modified. The user-provided live ground truth says zone `b7891f7284db0f965348db77264f43de` is active on `Free Website`, SSL mode `full`, with exactly eight records: apex and www `AAAA 100::` proxied; four TXT records (SPF, Firebase mail verification, `hosting-site=clabhub`, plus one unspecified); and two DKIM CNAMEs. The exact names/content/TTL of all eight were not supplied, so they cannot be fabricated into an authoritative export.
- `docs/dns-baseline.json` is explicitly `blocked`, with `recordCount: null` and `records: []`. That empty array is not an assertion that DNS is empty. The user-reported count of eight is documented separately, not presented as an API export.
- Conservative reserved labels: `@` (apex), `www` and `staging` (repository references), `api`, `hooks`, `auth` (plan control-plane names). The exporter adds every existing relative DNS name and the first label of deeper names when authenticated; Phase 1 audit now asserts that the reserved-label set is a superset of the derived labels.
- After configuring Cloudflare access outside chat, run `npm run audit:phase0 -- --export-dns`. It discovers the active zone if `CLOUDFLARE_ZONE_ID` is absent, paginates all records, verifies counts, and atomically replaces the baseline only after success. `npm run audit:phase0 -- --require-complete` is the strict external gate.

## 5. Universal SSL — sandbox unverified; historical live verification recorded

No Cloudflare account access means the certificate status and exact coverage could not be checked in the sandbox. The user reports certificate-pack inspection returned HTTP `403` because the previous token lacked SSL read scope; the exact response body was not supplied. Historical guarded Phase 1 runs subsequently verified an active Universal pack and first-level coverage, including `*.catalystlab.tech`; deeper names are not covered. The published [Universal SSL limitations](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/ssl/edge-certificates/universal-ssl/limitations.mdx) cover apex and first-level subdomains only on a full setup. No certificate or DNS route was changed in this local correction. The existing apex/www marketing Custom Domains remain untouched in the cloud and are represented accurately in local Wrangler configuration.

## 6. GitHub App — not registered

- GitHub CLI is authenticated as `myself-aas`; `gh repo view myself-aas/CatalystLab --json isPrivate` returned `false` (public repository).
- `gh api /user/installations` exposed only `arena-ai-coding-agent`; that is not a CLab publishing GitHub App. `gh api /repos/myself-aas/CatalystLab/installation` returned HTTP 401 `A JSON web token could not be decoded`; this endpoint requires a GitHub App JWT and cannot establish or register the requested app.
- No CLab GitHub App ID, client ID, client secret, webhook secret, or private key was created or recorded. Register a GitHub App (not an OAuth App) in the GitHub UI when authorized; keep secrets in the platform secret manager, never in the repo or chat. The CLI cannot create a GitHub App registration; the owner must complete the UI/manifest flow. See `docs/integrations.md` for proposed least-privilege permissions and required IDs.

## 7. OAuth clients — not registered

| Provider | Evidence and remaining action |
|---|---|
| Google | Arena connector returned `unsupported`; no platform OAuth client registration or verification-cap check was possible. Existing Supabase Google sign-in is not evidence of a new platform OAuth client. |
| Notion | Arena connector is `disconnected`; no registration or verification review was performed. |
| Vercel | Arena connector is enabled and `validate_credential` succeeded; `list_projects` filtered to `catalystlab` returned no accessible project. No platform OAuth client registration or verification review was performed. |
| Supabase | Arena connector is connected for the existing project; that does not register a separate platform OAuth client or establish its scopes/verification requirements. |

Record public client IDs and verification requirements when registration is completed; keep client secrets outside Git and chat. Google’s published policy was checked: External apps in Testing allow up to 100 listed test users, and unverified sensitive/restricted scopes have a 100-new-user cap; basic identity scopes are exempt from the testing allowlist/expiry. Notion public OAuth can be used without Marketplace listing; listing requires security review. Supabase publishes Management API OAuth apps through the organization dashboard and documents read/write scopes; no CLab OAuth app was registered. Vercel PATs are project/team/account scoped and shown once; the Arena connector can validate credentials but cannot mint a PAT. See `docs/integrations.md` for the capability table and sources.

## 8. Discord — not registered

The Arena Discord connector returned `unsupported`; no application ID, public key, or bot token was created or recorded. The target is `https://hooks.catalystlab.tech/discord`; it is not registered. The plan’s HTTP-interactions design remains future work; no Gateway or bot credential was provisioned. The public key and application ID are non-secret once issued; the bot token is secret and must stay in the secret store.

## 9–10. Budget and current state

- `BUDGET.md` records all 11 Part 2 resources with `verified` plus an ISO date or `assumed` plus a named fallback; it also records preliminary 10/100/1,000-tenant projections with selected Supabase Storage egress as the first modeled ceiling, and distinguishes assumptions from absent traffic telemetry.
- `docs/current-state.md` records what exists, what the plan replaces, and what is kept. Existing Neon workspace persistence and Supabase Auth are preserved; no dual-write migration is implied.

## Local verification

- `npm run audit:phase0` checks all budget rows and the asset-store decision; it reports DNS as blocked, not as an empty zone.
- `npm run audit:phase0 -- --require-complete` exits nonzero while DNS is blocked. `npm run audit:phase0 -- --export-dns` exits nonzero without Cloudflare authentication and leaves the placeholder unchanged.
- `npm test -- --run src/tests/unit/phase0Baseline.test.ts` covers the budget fallback, DNS pagination and reserved labels, credential redaction, and incomplete snapshots.
- `npm run audit:phase1` validates all five local Wrangler configurations and reports the DNS snapshot as blocked; `--require-complete` exits nonzero while the authoritative export is unavailable. Default mode performs no network calls. `--live` is a read-only Cloudflare API audit; it exits nonzero without `CLOUDFLARE_API_TOKEN` and does not mutate cloud state.
- `npm run ci` and `npm run sec:secrets` are run before committing; they do not verify external account entitlements.

## Next gate

The user has closed Phase 0 except R2; the highest-value operator action is retrying R2 in the same dashboard session as the credential swap. Historical guarded Phase 1 routing passed and verified SSL; v2 replacement and 7/7 rerun remain open before revoking either old token. Local Phase 2 is complete and accepted; live D1 remains a separate external operation and no remote ID or billed-row evidence is claimed here. The local budget/asset-store gate and Phase 1 code do not prove account entitlement or v2 routing. See [`docs/routing.md`](routing.md) for the operator handoff, remaining checks and rollback.
