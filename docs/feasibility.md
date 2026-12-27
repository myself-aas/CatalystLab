# CLAB — Phase 0 feasibility and evidence

## Status

- Local Phase 0 deliverables: `BUDGET.md`, `docs/dns-baseline.json`, `docs/current-state.md`, this document, and a local baseline audit/export utility.
- Decision: `ASSET_STORE=supabase`. R2 was not activated; this is a conservative fallback, not a claim that the account requires a card.
- External Phase 0 steps remain open: Cloudflare account/plan and D1, authoritative DNS, Universal SSL, a separate Supabase Free project if required, GitHub App registration, OAuth client registration, and Discord application creation. The formal budget/asset-store acceptance is locally satisfied; production verification remains blocked.
- Phase 1 local Worker handlers, production-only route configurations, tests, a no-network routing audit and `docs/routing.md` are implemented. No DNS record, Worker route, certificate, cloud resource or production configuration was changed; the root marketing Worker default remains unchanged. The live Phase 1 acceptance has not run.
- No credentials were requested, stored, or echoed.

## 1. R2 activation — attempted, blocked

Commands run from the repository root:

| Command | Exact relevant outcome |
|---|---|
| `npx wrangler whoami` | Exit 0; `You are not authenticated. Please run wrangler login.` |
| `npx wrangler r2 bucket list` | Exit 1; `In a non-interactive environment, it's necessary to set a CLOUDFLARE_API_TOKEN environment variable for wrangler to work.` |
| `npx wrangler r2 bucket create catalystlab-assets` | Exit 1; same authentication error. No bucket was created. |

Cloudflare’s published [R2 setup guide](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/r2/get-started/index.mdx) says an R2 subscription requires checkout; it does not establish whether this account already has a subscription or would require a payment method. The environment had no Cloudflare token/account/zone variables, and the Cloudflare connector was `unsupported`. Do not use a temporary Wrangler account: it would not prove or modify the production zone. Supabase Storage is selected until account activation is verified without a card.

## 2. Supabase project — existing project verified, new project not created

- The connected Supabase `list_projects` result contained one accessible project: `CatalystLab`, ref `kkmexaevkpwdobxbzbff`, organization `DevAAS`, region `eu-west-1`, status `ACTIVE_HEALTHY`.
- `get_project` confirmed the same ref/region/status; `get_project_health` returned healthy for `auth`, `db` and `storage`.
- A read-only SQL query returned `database_bytes=11146931` (about 10.63 MiB), `bucket_count=0`, `object_count=0`. This is a snapshot, not an entitlement or egress measurement.
- Published [Supabase pricing data](https://github.com/supabase/supabase/blob/master/packages/shared-data/pricing.ts) lists 500 MB database per project, 1 GB Storage, 5 GB database egress and 5 GB cached Storage egress. [Billing docs](https://github.com/supabase/supabase/blob/master/apps/docs/content/guides/platform/billing-on-supabase.mdx) list two active Free projects across owned/administered organizations; paused projects do not count. [Pausing](https://github.com/supabase/supabase/blob/master/apps/docs/content/guides/platform/free-project-pausing.mdx) is after about 7 days of low database activity; [backups](https://github.com/supabase/supabase/blob/master/apps/docs/content/guides/platform/backups.mdx) are not automatic on Free.
- The connector does not expose subscription plan or card requirement. [Supabase billing setup](https://github.com/supabase/supabase/blob/master/apps/docs/content/guides/platform/get-set-up-for-billing.mdx) says paid plans require a card; it does not prove what was used to create this project.
- The plan explicitly asks to create a Free project. No new project was created: the connected project already serves workspace identity, and secure database-password handoff is unavailable here. The separate-project step remains open; reuse is a candidate only if the owner confirms the plan and project capacity. Do not modify production Auth or create a second project blindly.

## 3. D1 — attempted, blocked

| Command | Exact relevant outcome |
|---|---|
| `npx wrangler d1 list` | Exit 1; `In a non-interactive environment, it's necessary to set a CLOUDFLARE_API_TOKEN environment variable for wrangler to work.` |
| `npx wrangler d1 create catalystlab-control-plane` | Exit 1; same authentication error. No database ID was returned and no database was created. |

The account’s Workers plan could not be confirmed. Public [D1 limits](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/d1/platform/limits.mdx) list 10 databases, 500 MB per database and 5 GB total on Free; [D1 pricing](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/partials/workers/d1-pricing.mdx) lists 5M rows read/day and 100k written/day. The plan’s 30-day Time Travel statement is not a Free-tier guarantee: current public limits show 7 days on Free and 30 days on Paid.

## 4. DNS — authoritative export blocked

- The Cloudflare connector is `unsupported`; Wrangler has no authenticated account. No DNS API request was made and no records were modified.
- `docs/dns-baseline.json` is explicitly `blocked`, with `recordCount: null` and `records: []`. That empty array is not an assertion that DNS is empty.
- Conservative reserved labels: `@` (apex), `www` and `staging` (repository references), `api`, `hooks`, `auth` (plan control-plane names). The exporter adds every existing relative DNS name and the first label of deeper names when authenticated.
- After configuring Cloudflare access outside chat, run `npm run audit:phase0 -- --export-dns`. It discovers the active zone if `CLOUDFLARE_ZONE_ID` is absent, paginates all records, verifies counts, and atomically replaces the baseline only after success. `npm run audit:phase0 -- --require-complete` is the strict external gate.

## 5. Universal SSL — not verified

No Cloudflare account access means the certificate status and exact coverage could not be checked. The plan requires apex plus first-level subdomains only; deeper names must not be represented as covered. No certificate or DNS route was changed. The existing `www` marketing configuration remains untouched.

## 6. GitHub App — not registered

- GitHub CLI is authenticated as `myself-aas`; `gh repo view myself-aas/CatalystLab --json isPrivate` returned `false` (public repository).
- `gh api /user/installations` exposed only `arena-ai-coding-agent`; that is not a CLab publishing GitHub App. `gh api /repos/myself-aas/CatalystLab/installation` returned HTTP 401 `A JSON web token could not be decoded`; this endpoint requires a GitHub App JWT and cannot establish or register the requested app.
- No CLab GitHub App ID, client ID, client secret, webhook secret, or private key was created or recorded. Register a GitHub App (not an OAuth App) in the GitHub UI when authorized; keep secrets in the platform secret manager, never in the repo or chat.

## 7. OAuth clients — not registered

| Provider | Evidence and remaining action |
|---|---|
| Google | Arena connector returned `unsupported`; no platform OAuth client registration or verification-cap check was possible. Existing Supabase Google sign-in is not evidence of a new platform OAuth client. |
| Notion | Arena connector is `disconnected`; no registration or verification review was performed. |
| Vercel | Arena connector is enabled and `validate_credential` succeeded; `list_projects` filtered to `catalystlab` returned no accessible project. No platform OAuth client registration or verification review was performed. |
| Supabase | Arena connector is connected for the existing project; that does not register a separate platform OAuth client or establish its scopes/verification requirements. |

Record public client IDs and verification requirements when registration is completed; keep client secrets outside Git and chat. The plan’s Google unverified-user cap remains an assumption until the provider’s current policy is checked.

## 8. Discord — not registered

The Arena Discord connector returned `unsupported`; no application ID, public key, or bot token was created or recorded. The plan’s HTTP-interactions design remains future work; no Gateway or bot credential was provisioned.

## 9–10. Budget and current state

- `BUDGET.md` records all 11 Part 2 resources with `verified` or `assumed` status and named fallbacks; it also records preliminary 10/100/1,000-tenant projections and the first modeled ceiling.
- `docs/current-state.md` records what exists, what the plan replaces, and what is kept. Existing Neon workspace persistence and Supabase Auth are preserved; no dual-write migration is implied.

## Local verification

- `npm run audit:phase0` checks all budget rows and the asset-store decision; it reports DNS as blocked, not as an empty zone.
- `npm run audit:phase0 -- --require-complete` exits nonzero while DNS is blocked. `npm run audit:phase0 -- --export-dns` exits nonzero without Cloudflare authentication and leaves the placeholder unchanged.
- `npm test -- --run src/tests/unit/phase0Baseline.test.ts` covers the budget fallback, DNS pagination and reserved labels, credential redaction, and incomplete snapshots.
- `npm run audit:phase1` validates all five local Wrangler configurations and reports the DNS snapshot as blocked; `--require-complete` exits nonzero while the authoritative export is unavailable. It performs no network calls and does not verify live route ownership or Universal SSL.
- `npm run ci` and `npm run sec:secrets` are run before committing; they do not verify external account entitlements.

## Next gate

Complete the external prerequisites above, especially Cloudflare account authentication, D1 creation, DNS export and SSL verification. Do not publish Phase 1 routing changes until those facts are reconciled and Phase 0 external acceptance is explicitly complete. The local budget/asset-store gate and Phase 1 code can pass independently; that is not proof that external feasibility or live routing is complete. See [`docs/routing.md`](routing.md) for the remaining checks and rollback.
