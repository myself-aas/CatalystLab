# CLAB — current state before refactoring

> Agent-platform refactor: see [`docs/architecture/current-state.md`](architecture/current-state.md) for the Plan 01 measured baseline, compatibility matrix and rollback plan.

## Scope and baseline

This repository is the existing CatalystLab coding workspace, not an empty project. The target is the multi-tenant publishing platform described in [CLAB-REFACTORING-PLAN.md](../CLAB-REFACTORING-PLAN.md). Phase 0 is user-confirmed closed except R2; Phase 1 historical guarded live routing passed while v2 credential/routing proof remains open; Phase 2 is complete locally and accepted. Phase 3’s contract is ready and implementation has not started. R2 is the highest-value operator retry in the same dashboard session as the credential swap; no cloud mutation was performed in this documentation correction.

## What exists today

| Area | Observed implementation | Evidence |
|---|---|---|
| Product | Private React/Vite coding workspace with project editing, isolated previews, revisioned autosave and public marketing/docs routes | `README.md`, `src/pages/WorkspacePage.tsx`, `src/pages/ProjectWorkspace.tsx`, `server/core/workspaceRoutes.ts` |
| Runtime | React 19 + Vite 8 host; Express 5 API; Sandpack isolates project code; only React/Vite is supported | `package.json`, `AGENTS.md`, `src/pages/workspaceFrameworks.ts` |
| Identity | Supabase Auth for email/password and Google; server derives owner from a verified Supabase access token | `src/lib/supabase.ts`, `src/lib/serverAuth.ts`, `server/core/workspaceRoutes.ts` |
| Workspace persistence | Neon/Postgres through Drizzle; project/revision/legacy-owner tables and migrations | `server/db/index.ts`, `server/db/schema.ts`, `server/db/001_lab_platform.sql`, `server/db/002_project_revisions.sql`, `server/db/003_auth_owner_aliases.sql` |
| Edge | Existing `catalystlab` marketing Worker serves static assets, explicit public/private routes and proxies `/api/*` to `API_ORIGIN`; Phase 1 adds four local edge Worker handlers/configurations. Apex and www are existing marketing Custom Domains, not zone routes; root default remains unchanged | `wrangler.jsonc`, `workers/`, `server/cloudflare-worker.ts`, `server/publicRoutes.ts`, `docs/routing.md` |
| DNS assumptions in repository | `www.catalystlab.tech` is the canonical origin; `staging.catalystlab.tech` is referenced by workflows/docs; apex-to-`www` redirect is documented as a Cloudflare Redirect Rule | `wrangler.jsonc`, `README.md`, `.github/workflows/deploy.yml` |
| CI/deploy | `npm run ci` covers the local Phase 1 routing audit, lint, typecheck, tests, build, bundle, Cloudflare dry-runs and dependency checks; GitHub Deploy workflow builds/verifies an artifact but does not deploy | `package.json`, `.github/workflows/ci.yml`, `.github/workflows/deploy.yml` |
| Separate AI chat | Optional, separately deployed Worker app under `apps/cloudflare-ai-chat`; does not change the root workspace runtime | `README.md`, `apps/cloudflare-ai-chat/README.md` |
| Connected Supabase | Existing `CatalystLab` project (`kkmexaevkpwdobxbzbff`), region `eu-west-1`, `ACTIVE_HEALTHY`; Auth, database and Storage health checks returned healthy; a prior read-only query reported 11,146,931 database bytes and zero Storage buckets/objects | Supabase connector: `list_projects`, `get_project`, `get_project_health`, `execute_query` |
| Live Cloudflare estate (user-provided) | Zone `catalystlab.tech` ID `b7891f7284db0f965348db77264f43de`, active, `Free Website`, SSL `full`; 8 DNS records; Worker routes `[]`; Custom Domains apex and www → `catalystlab`; deployed scripts `catalystlab` (modified `2026-12-26T19:00Z`), `researchwithme`, `researchwithme-outbox` | User-provided live ground truth; not independently fetched in this session |

## What the plan replaces or adds

- Phase 1 adds separate tenant-router, deploy-api, webhook-in and oauth-callback handlers with local health endpoints; historical guarded Actions published and verified the four routes. The existing Worker’s API proxy is not a tenant publishing control plane; no routing operation was performed in this local correction.
- D1 control-plane schema and local tooling are added in Phase 2; a live D1 ID is still unavailable. A tenant asset store, repository bindings runtime, connector credentials, queues, artifact indexing and generation gates are not implemented in the root product. The plan introduces them sequentially.
- The target control-plane registry is D1, not Supabase or Neon. The current Neon workspace project/revision store remains authoritative for existing workspace data; do not dual-write it into D1 or Supabase. Any future migration requires an explicit boundary and data reconciliation.
- The asset-store decision is `ASSET_STORE=supabase`. R2 is removed permanently (no billing profile), so Supabase egress is the permanent first ceiling. No Supabase Storage bucket was created during this baseline.
- The plan’s new tenant-data model belongs in Supabase Postgres; existing workspace persistence is not silently migrated. Identity remains in Supabase Auth.

## What is kept

- Current public marketing routes and apex/www Custom Domain attachments; historical Phase 1 preserved them, and this local correction changed no DNS or route. The `catalystlab` Worker and unrelated `researchwithme` / `researchwithme-outbox` scripts are kept.
- Existing React/Vite workspace, Sandpack boundary, owner authorization, revision checks and tests.
- Existing Supabase Auth integration and public build-time configuration model; do not replace it with tenant cookies or a second identity store.
- Existing Express/Neon workspace persistence, public route registry, and separate AI chat app.
- The plan’s paid features remain explicitly out of scope; no account upgrade, card, or paid service was requested or provisioned.

## Known gaps and reconciliations

- Cloudflare authentication is unavailable in this environment. The checked-in `docs/dns-baseline.json` is an explicitly blocked placeholder, not an empty DNS export; known `www`, `staging`, `api`, `hooks` and `auth` labels are reserved conservatively.
- The Supabase connector exposes project/health data but not subscription plan, billing method, or egress usage. No new project was created. The plan’s separate Free-project provisioning step remains open; reuse of the connected project is a documented candidate, not a claim that it is Free or a new tenant-data project.
- The plan says D1 Free Time Travel is 30 days; current public D1 limits document 7 days on Free (30 days on Paid). The budget records the published Free value.
- The plan’s `static` landing template and `static_form` classifier rule for `landing` are distinct categories; reconcile that classification when Phase 11/12 is reached rather than changing behavior during Phase 0.
- Phase 1 historical live routing passed; the replacement credential/routing gate is still open: v2 must pass read-only credential verification and routing 7/7 before both old tokens are revoked. The authoritative DNS export remains blocked in the sandbox; the historical user-reported certificate-pack 403 was a missing SSL read scope, not the later guarded live certificate verification. The local route and Worker tests are separate from that external gate.
- Sequencing: local Phase 2 is complete and accepted and did not require the replacement token; live D1 remains a separate external operation. Phase 3 is ready with hard cache, egress and asset-gate criteria but is not implemented; `ASSET_STORE=supabase` remains selected until the operator’s R2 retry is verified.
