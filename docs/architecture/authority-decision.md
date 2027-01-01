# Data and domain authority decision (A2, MP-5)

Date: 2026-12-31 · Status: accepted · Scope: per-domain data authority,
tenancy model, configuration and secrets authority (master plan A2/MP-5;
evidence in `inventory.json`, `current-state.md`, and the WS-01 probes).

## Decision

1. **One authority per domain; no store is silently re-authoritative**
   (MP-5, restated as a binding rule). The table below is the map. Any
   new store must enter the map by amending this ADR *before* it holds
   authoritative data. There are no dual-writes between stores;
   cross-store consistency (e.g. the deployment outbox, Plan 08) is
   eventual and ledger-backed, never transactional across stores.
2. **Identity authority is Supabase Auth.** CatalystLab keeps no
   identity store and sets no session cookie. The server verifies
   Supabase access tokens locally against the project JWKS (ES256/RS256
   only, issuer `<origin>/auth/v1`, audience `authenticated`,
   fail-closed — Plan 10). *Authorization* — workspace memberships and
   roles — is CatalystLab data and lives in Postgres.
3. **Postgres is the designated application-data authority**
   (`server/db` migrations 001–015, Drizzle schemas). Designated is not
   yet exercised: the live Supabase project's `public` schema is empty
   except migration `0001 keepalive` (`inventory.json`, 2026-12-31). No
   production data may be promoted into Postgres until the staging leg
   applies the migrations to a hosted database.
4. **Tenancy is application-layer today** — membership-scoped queries
   with cross-workspace 404 discipline (`tenantIsolationMatrix.test.ts`,
   20 surfaces). Migrations carry zero RLS policies across 39 tables.
   Decision: enabling Postgres RLS policies is a **precondition** for
   applying migrations 001–015 to any hosted (staging or production)
   database; the policy set is reviewed against the shipped probe
   matrix at that time. App-layer tenancy remains the primary control
   either way (defense in depth, not replacement).
5. **Edge and control-plane authority is Cloudflare.** Workers
   (`catalystlab`, plus tenant-router / deploy-api / webhook-in /
   oauth-callback) serve public routes and custom domains
   `catalystlab.tech` / `www.catalystlab.tech`; D1 is designated for
   control-plane/edge metadata. Known gap: `wrangler.d1.jsonc` still
   carries the `REPLACE_WITH_D1_UUID` placeholder — D1 authority is
   designated, not provisioned.
6. **Binary-asset authority is Supabase Storage** (single public bucket
   `assets`; storage tables RLS-enabled) behind the exactly-one-backend
   `ASSET_STORE=supabase` selection, which fails closed on any other
   value (`src/storage/factory.ts`).
7. **Configuration authority is the four env templates**
   (`.env.example`, `.env.local.example`, `.env.staging.example`,
   `.env.production.example`) with key-parity and code-census
   enforcement (`npm run check:env`, first step of `npm run ci`).
   Templates carry names and non-secret defaults only; secret values
   live in platform secret stores or local env files, never in the
   repository. Wrangler `vars` carry only public/non-secret values
   (canonical origin, asset-store selection, publishable key).
8. **Commerce authority: none.** No payment processor, wallet, or
   commerce store exists; A5/A8 commerce protocols are sandbox mocks
   only (MP-4). A future commerce authority requires its own ADR plus
   legal/processor authorization.

## Per-domain authority map

| Domain | Authority | Evidence | Status |
|---|---|---|---|
| Identity (sign-in, tokens) | Supabase Auth — github, google providers | `inventory.json`; Plan 10 local JWKS | live |
| Authorization (memberships, roles) | Postgres `memberships` (migration 001) | `agentSchema.ts`; tenant probe | designated, not applied live |
| Application data (projects, revisions, agents, runs, knowledge, profiles, evaluations, deployments, observability) | Postgres — `server/db` 001–015 | `inventory.json` (public schema empty) | designated `[!]` staging leg |
| Tenancy enforcement | App-layer membership scoping, 404 discipline | `tenantIsolationMatrix.test.ts` | shipped; DB RLS gated (Decision 4) |
| Public web serving | Cloudflare Workers `catalystlab` | `wrangler.jsonc`; `inventory.json` | live |
| Edge control plane / routing metadata | Cloudflare D1 | `wrangler.d1.jsonc`; `db:seed` | designated; database id placeholder `[!]` |
| Binary assets | Supabase Storage `assets` bucket | `inventory.json`; `src/storage/factory.ts` | bucket live |
| Configuration & secrets | 4 env templates + platform secret stores | `check:env` census; `envTemplates.test.ts` | shipped |
| Release / CI | GitHub Actions least-privilege; Workers Builds previews | `inventory.json` (`ciPermissions`) | live |
| Commerce / payments | none — sandbox mocks only | MP-4; A8 `[!]` | n/a until authorized |

## MP-5 verify items — disposition

- **Formal inventory artifact** — shipped (`inventory.json`: repo +
  live probes; provider names only, never secret values).
- **RLS two-tenant + unauthenticated probe** — shipped as the API-
  contract matrix; DB RLS enablement gated by Decision 4.
- **Environment definitions + seed data** — shipped (four templates,
  census, `db:seed:local`); hosted staging itself remains `[!]`.
- **Rollback posture** — recorded in `current-state.md` (additive agent
  tables, flag kill-switch rehearsal evidence); unchanged here.
- **Free-tier posture** — per `BUDGET.md`; unchanged. No authority
  promotion may assume paid entitlements (the Supabase branching
  `402 entitlement_required` denial is the standing example).

## Outstanding risks / follow-ups

1. **Rotate the GitHub/Google OAuth client secrets.** Their values were
   returned in plaintext by the 2026-12-31 auth-config probe; the
   inventory records names only. Owner action, outside the repository.
2. **Provision D1** (replace `REPLACE_WITH_D1_UUID`) before control-plane
   authority is exercised.
3. **Apply migrations 001–015 only via the staging leg** (`[!]` —
   Supabase branching entitlement, Pro+ org plan), executing
   Decision 4's RLS precondition as an entry criterion.
4. **Approval-route validation ordering** (body schema before ownership
   check: 400 precedes 404, no data exposure) — recorded observation;
   revisit if enumeration-resistance requirements tighten.

Any proposal to add or change an authority store amends this ADR first;
reviewers check new tables against the map above.
