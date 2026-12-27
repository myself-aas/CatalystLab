# Phase 2 — D1 query plans and control-plane operations

## Scope and results

- Database name: `clab-control-plane`; binding name for tooling: `DB`; dedicated config: `wrangler.d1.jsonc`. The production Workers are not bound to D1 in Phase 2; do not add a fake UUID or deploy a binding.
- Local execution is the default; no `--remote` was used for a successful operation. Live provisioning is separately deferred under P0-04/P2-01: owner Ashif Ahmed Shuvo / `myself-aas`; authenticated Cloudflare account and D1 ID are required. `npx wrangler d1 create clab-control-plane` and `npx wrangler d1 list` failed unauthenticated; no cloud database was created or mutated by this session.
- `npm run db:reset` drops/rebuilds local tables from migrations and seeds one demo route. `npm run db:migrate:control` repeated after a reset returned `No migrations to apply!`. `npm run db:seed` is idempotent and verifies `route:demo -> demo-app/demo-v1 (live; asset bytes intentionally absent in Phase 2)`.
- The existing `npm run db:migrate` remains a separate Neon migration command; the new `db:migrate:control` is exclusively for D1. This is not dual-writing; the existing application database is not used as an app-registry mirror.

## Local commands

```sh
npm run db:reset
npm run db:migrate:control
npm run db:seed
npm run db:plans
npm test -- --run src/tests/unit/controlPlaneDb.test.ts
```

All commands default to local Wrangler D1 (`--local`). For isolated local state append `-- --persist-to /absolute/path`. To intentionally target a provisioned cloud database, first insert its real `database_id` in `wrangler.d1.jsonc`, then pass `-- --remote`; resetting remote data is destructive and must be explicitly authorized. No D1 ID is fabricated.

## Acceptance: routing index

Command: `npm run db:plans` (Wrangler 4.176.0, local D1, 2026-12-24).

```sql
EXPLAIN QUERY PLAN
SELECT id, owner_id, status, current_version FROM apps WHERE subdomain='demo';
```

Actual output:

```json
{
  "id": 3,
  "parent": 0,
  "notused": 39,
  "detail": "SEARCH apps USING INDEX idx_apps_subdomain (subdomain=?)"
}
```

The exact hot routing predicate is the indexed point lookup; this is not a scan. The `subdomain` column is declared `NOT NULL` and the named `UNIQUE` index enforces uniqueness; an implicit SQLite autoindex is deliberately avoided so the plan visibly uses `idx_apps_subdomain`.

The seed verifies the full demo routing join (including the active version):

```sql
EXPLAIN QUERY PLAN
SELECT apps.id, apps.subdomain, apps.owner_id, apps.status,
       versions.id AS version_id, versions.asset_prefix, versions.entry
FROM apps JOIN versions ON versions.id=apps.current_version AND versions.app_id=apps.id
WHERE apps.subdomain='demo' AND apps.status='live' AND versions.status='active';
```

```text
SEARCH apps USING INDEX idx_apps_subdomain (subdomain=?)
SEARCH versions USING INDEX sqlite_autoindex_versions_1 (id=?)
```

### Rows read per request

| Path | Apps rows returned / read (per cold route) | Versions rows | Total logical rows |
|---|---:|---:|---:|
| Hot router query (planned Phase 5): `SELECT … FROM apps WHERE subdomain=?` | 1 for a live match; 0 for no match | 0 | 1 or 0 |
| Demo seed verification, joining current active version | 1 | 1 | 2 |
| Cache hit (future Phase 5) | 0 | 0 | 0 |

The `UNIQUE` index means a match can return at most one app regardless of whether the table contains 1 or 1,000 apps. The seed join additionally uses the primary-key index for one version. These are logical returned-row counts from point lookups, not a claim about D1’s internal billed B-tree page/index work. Wrangler’s local JSON `meta` only showed `duration: 0`; it did not expose `rows_read`. The remote D1 dashboard must be used to verify billed row counts if needed. At 1,000 apps the routing lookup still selects 0 or 1 app rows; a scan would violate the invariant.

## Secondary indexes

All six indexes required by Part 8 are created with their exact names:

| Index | Columns | Purpose |
|---|---|---|
| `idx_apps_subdomain` | `apps(subdomain)` unique | Router point lookup |
| `idx_connections_owner` | `connections(owner_id)` | Owner connector list |
| `idx_connections_expiry` | `connections(token_expires_at)` | Bounded token refresh |
| `idx_artifacts_retrieve` | `artifacts(kind, status, usage_count DESC)` | Retrieval ranking |
| `idx_generations_prompt` | `generations(prompt_hash)` | Prompt-hash cache |
| `idx_targets_app` | `deploy_targets(app_id)` | App deployment targets |

Actual connector-expiry plan:

```sql
EXPLAIN QUERY PLAN SELECT id, owner_id, connector_id, token_expires_at
FROM connections WHERE token_expires_at IS NOT NULL AND token_expires_at <= 1700000000
ORDER BY token_expires_at;
```

```json
{
  "id": 4,
  "parent": 0,
  "notused": 182,
  "detail": "SEARCH connections USING INDEX idx_connections_expiry (token_expires_at>? AND token_expires_at<?)"
}
```

Actual artifact retrieval plan:

```sql
EXPLAIN QUERY PLAN SELECT id, kind, status, usage_count FROM artifacts
WHERE kind='template' AND status='active' ORDER BY usage_count DESC LIMIT 10;
```

```json
{
  "id": 5,
  "parent": 0,
  "notused": 61,
  "detail": "SEARCH artifacts USING INDEX idx_artifacts_retrieve (kind=? AND status=?)"
}
```

## Tests and rollback

`src/tests/unit/controlPlaneDb.test.ts` starts with an isolated local D1 directory, applies all migrations, verifies idempotence, removes a stale demo reservation, verifies route/version, asserts all six named indexes and these query plans, and resets twice. No external service or token is used. It is included in `npm run ci`.

Rollback for a local database: `npm run db:reset`. For an authorized remote reset: back up data, then use `npx wrangler d1 delete clab-control-plane` followed by `npx wrangler d1 create clab-control-plane` (the new ID must be recorded); this is intentionally not executed here. The `--remote` reset command drops tables and should never run without approval.
