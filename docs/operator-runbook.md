# Operator runbook — catalystlab.tech

Zone `b7891f7284db0f965348db77264f43de` · Account `74d241df16b8aaa80914e3dbb6e16758`

This runbook is for the operator, who runs every step that touches the production account. Nothing here is run by CI or by the agent. Each step has a verify and a rollback.

Status at writing: **the offline preflight fails with nine errors** (see "Current state"). The steps below close them.

## Rules that hold throughout

- Do not revoke any token before Phase 1 passes 7/7.
- Migrations run **before** the Workers deploy, so no Worker ever has `DB` without its tables.
- `keep_vars: true` stays until every dashboard-set variable is in config. Removing it is a separate, deliberate change.
- A config fault answers 503 naming the binding. It is not a 404 and not a missing tenant.

## Current state (offline preflight, read-only)

    node scripts/check-wrangler-preflight.mjs

The preflight is the work list. Run it, fix each error it prints, and repeat until it exits 0. Do not work from a copy of this list, which can drift from the code.

At writing, three errors remain, one per config, all the same placeholder:

1. `migrations` (`wrangler.d1.jsonc`): `database_id` is `REPLACE_WITH_D1_UUID`.
2. `tenant-router`: `DB` `database_id` is `REPLACE_WITH_D1_UUID`.
3. `deploy-api`: `DB` `database_id` is `REPLACE_WITH_D1_UUID`.

The top-level `DB` entries are already in both Workers' configs. The one operator action is to replace the placeholder in all three files with the real UUID.

Already set in config (Steps 3–4 below): `SUPABASE_URL`, the production queue, and the cron.

## Step 1 — Token: add `Account → D1 → Edit`

Dashboard → API Tokens → `clab-ops-ci-v2` → Edit → add the permission. Editing permissions does not change the secret.

- Verify: run the credential workflow (`cloudflare-credential.yml`) and confirm the grant count is **6, not 5**. The exact output text is not yet confirmed.
- Note: D1 Edit is account-wide (see `docs/routing.md`).
- Rollback: remove the permission. Nothing else depends on it.

## Step 2 — Create D1 and set the UUID everywhere

    npx wrangler d1 create clab-control-plane

Put the returned UUID at **top level** in all three configs:

- `wrangler.d1.jsonc`
- `workers/tenant-router/wrangler.jsonc` (`d1_databases`, binding `DB`)
- `workers/deploy-api/wrangler.jsonc` (`d1_databases`, binding `DB`)

- Verify: the preflight exits 0. Nothing else should remain.
- Rollback: revert the config commit. No data exists yet.

## Step 3 — `SUPABASE_URL` in both Worker configs (set)

Set to `https://kkmexaevkpwdobxbzbff.supabase.co` on `tenant-router` and `deploy-api`. The ref was confirmed against the Supabase account (project `CatalystLab`, ACTIVE_HEALTHY, eu-west-1). It is public, not a secret. Public reads resolve at `/storage/v1/object/public/assets/<key>`; the bucket name defaults to `assets`.

Do **not** add a write key to `tenant-router`. The bucket is public-read, and the router must hold no Supabase secret. The write key belongs only to `deploy-api`, set as a secret after deploy.

- Verify: the preflight reports no `SUPABASE_URL` error. DNS for the ref is not checked offline: a wrong ref gives a DNS failure that looks like a network problem, so confirm it resolves before the deploy.
- Rollback: revert the commit.

## Step 4 — Queue, consumer and cron for `deploy-api` (set)

In `workers/deploy-api/wrangler.jsonc`:

- `queues.producers` and `queues.consumers`: queue `clab-postdeploy`. **The queue must exist in the account before deploy:** `npx wrangler queues create clab-postdeploy`. A deploy that references a missing queue fails.
- `triggers.crons`: `*/15 * * * *`. This is a default, not a decision: a stuck publish recovers within a quarter hour. Tighten it later if needed.

- Verify: the preflight reports no queue or cron error.
- Rollback: revert the commit.

## Step 5 — Workers AI for generation (verified; no action)

`deploy-api` now declares an `AI` binding (`"ai": { "binding": "AI" }`). Workers AI must be enabled on the account first, or the deploy fails.

- Verified before deploy: Workers AI is enabled on the account (53 models returned, `success: true`). No action needed. Free allocation: 10,000 Neurons/day, resets 00:00 UTC.
- Models confirmed present: `@cf/meta/llama-3.3-70b-instruct-fp8-fast` (generation) and `@cf/baai/bge-small-en-v1.5` (embeddings).
- The preflight does **not** check the `ai` binding. Verify it after deploy (Step 6).

## Step 6 — Deploy (phase1-live workflow, manual)

`phase1-live.yml` is `workflow_dispatch` only. Typing `APPLY` in its input mutates production routing. Order inside the workflow:

1. `preflight`: the offline checks (`scripts/check-wrangler-preflight.mjs`). Must pass.
2. `apply` job:
   - credential check
   - `audit:phase1`
   - `phase1:live -- preflight`
   - `db:migrate:control -- --remote` (migrations 0001–0013, including `0005_asset_usage`)
   - `phase1:live -- apply` (deploys the Workers, reconciles DNS and routes)
   - `phase1:live -- accept`

After it finishes:

    curl -s https://anything.catalystlab.tech/__health | jq .buildSha
    curl -sI https://www.catalystlab.tech
    curl -sI https://catalystlab.tech

- Verify: the new SHA is reported (`BUILD_SHA` is not yet verified via `/__health`; this step verifies it). Apex and `www` return 200.
- Verify the AI binding: the `deploy-api` settings list an `AI` binding of type `ai`.
- Rollback: `wrangler rollback` per Worker. The D1 schema is additive; leave it in place. A wildcard DNS record created by `apply` is rolled back by the workflow if the apply fails.

## Step 7 — First tenant

    curl -sX POST https://api.catalystlab.tech/api/apps \
      -H "Authorization: Bearer $SESSION" \
      -d '{"subdomain":"testapp"}'

Publish a build, then confirm `https://testapp.catalystlab.tech` serves.

- A 503 naming a binding is a config fault, not a missing tenant.

## Step 8 — `ratelimit` on the Free plan

**Current production state: no rate limiting is active.** The `ratelimit` binding exists only under `env.local`. The Cache API fallback exists in `admitTenant` (`src/workers/tenant-router.ts`), but the default export is `createTenantRouter()` with no `cache` dependency, so the fallback never runs. Every request is admitted. This is a defect, not a configured control. Do not describe production as rate limited.

Fixing it needs a decision, because wiring the cache changes what production serves (edge caching of HTML and assets), and the Range and 304 coverage required before the operator session is not yet done. The minimal fix is to pass `cache: caches.default` in the default export, or to fall back to it when present.

To close the gap for the limiter itself: deploy a throwaway Worker with the `ratelimit` binding (`namespace_id` `"1001"`: a string holding a positive integer, unique within the account) and confirm it limits. Free-plan availability is unverified.

## Step 9 — Watch the refusal rate (first live calls)

The first real model call is the first test of the prompt shapes. Watch the rate of refusals in D1:

    SELECT status, refusal_stage, refusal_reason, COUNT(*) AS n
    FROM generations
    WHERE created_at >= :since
    GROUP BY status, refusal_stage, refusal_reason
    ORDER BY n DESC;

A high share of `refusal_stage = 'content'` or `'intent'` means the model's JSON is failing validation, and the prompts in `src/generate/workersAi.ts` need work. A high share of `no-template` means the classifier, not the model, is the problem.

Model failures (quota, outage, a wrong model ID) are not in D1. They are logged by the Worker: `generate: model unavailable`. Check the Worker logs for those.

## Step 10 — Cron rollup

Not built. Budget detection stays manual until it exists. Do not describe it as existing.

## After the session

Record in `docs/routing.md`: the token scopes and expiry, the D1 UUID, the live `buildSha`, and which steps passed. That file is the only record that survives the session.
