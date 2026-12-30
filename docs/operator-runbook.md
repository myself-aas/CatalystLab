# Operator runbook — catalystlab.tech

Zone `b7891f7284db0f965348db77264f43de` · Account `74d241df16b8aaa80914e3dbb6e16758`

This runbook is for the operator, who runs every step that touches the production account. Nothing here is run by CI or by the agent. Each step has a verify and a rollback.

Status at writing: **the offline preflight fails with three errors**, all the placeholder D1 UUID (see "Current state"). The steps below close them.

## Rules that hold throughout

- Do not revoke any token before Phase 1 passes 7/7.
- Migrations run **before** the Workers deploy, so no Worker ever has `DB` without its tables.
- `keep_vars: true` stays until every dashboard-set variable is in config. Removing it is a separate, deliberate change.
- A config fault answers 503 naming the binding. It is not a 404 and not a missing tenant.
- **Every "nothing happened" assertion needs a positive control.** A cold cache and a working cache give the same reading, and so do a limiter that is absent and one that is working. Before you assert that something did not happen, first show that the same probe can make it happen: the counter rises on the first request, the first 60 requests are admitted before the 61st is refused.
- **Markers.** `verified` means checked by a read, query, or observed result, with the date. `assumed` means taken from a source or memory and not yet checked. Remove the marker when someone confirms the claim.
- **Every write to an external config is read-modify-write.** `update_auth_config` treats every field you omit as cleared: a partial update nulled `security_captcha_provider`, `sessions_inactivity_timeout` and `sessions_timebox` on the live auth project. Read the full config, send the complete payload with only the intended field changed, then read it back and compare the fields you did not mean to touch. Fields the connector cannot set (`password_min_length`, SMTP) are set in the dashboard, not by a partial write.

## Operator items

### Blocks testing

- **SMTP.** See the note below. Until it is set, auth email is throttled to 2 per hour.
- **D1 UUID and deploy.** Nothing is live until the placeholder UUID is replaced. Steps 1–7: add the D1 token scope, create D1 and set the UUID in the three configs, create the queue `clab-postdeploy`, deploy and run the verification ladder, then create the first tenant.

Everything else is set in config. `ratelimit` `namespace_id` `"1001"` is final: it is a positive integer you choose, unique in the account. Nothing to look up or confirm.

### Blocks launch

Do not share the first public link until all four are closed.

Order: Supabase first is a convenience, not a requirement. It unblocks signup testing while the Cloudflare deploy settles. Neither half blocks the other, so do not wait on SMTP before deploying.

- **Captcha.** `security_captcha_enabled` is `false` and `security_captcha_secret` is null, so public signup and login have no bot protection. `security_captcha_provider` is `hcaptcha`, so the setup was started and not finished, which is easy to misread as configured. Enable it in the dashboard with an hCaptcha secret. Verify: read the config back and confirm `security_captcha_enabled` is `true` and the secret is set. Until then, Supabase's own auth rate limits are the only control. They are real but weak against distributed signups.
- **Password minimum.** Supabase enforces `password_min_length` 6 while the app requires 8, so anyone bypassing the form sets a 6-character password. Set Auth › Password minimum length to 8 in the dashboard. The connector cannot set this field. Verify: read-back shows `password_min_length` 8, and a 7-character signup is refused.
- **Preview origin.** `assumed`: the sandbox preview is blocked from framing until `PREVIEW_FRAME_ANCESTORS` names its parent. Open the preview inside its embedding page and read the browser console. The CSP violation names the blocked parent origin. Copy that origin exactly, with no wildcard. Set it, then restart the server. Verify: the iframe renders.
- **CI secrets.** Confirm `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (or `VITE_SUPABASE_ANON_KEY`) are set as GitHub secrets or variables. `deploy.yml` already fails the build before `npm run build` when they are missing, so a missing value stops a deploy and does not ship a broken bundle. The agent could not read them (403).
- **Runtime fallback (added 2026-12-30).** The Cloudflare Worker and Express server also serve the public values from runtime variables at `/__clab/config.js` (`SUPABASE_URL` + `SUPABASE_PUBLISHABLE_KEY`, carried in `wrangler.jsonc` `vars`), and the browser client falls back to them when the bundle was built without `VITE_SUPABASE_*` values. This is what caused the live "Account services are temporarily unavailable" warning after a Workers Builds deploy with no build variables. Only validated public keys are emitted — secret/service-role keys produce an inert script. Verify after a deploy: `curl https://www.catalystlab.tech/__clab/config.js` should assign `window.__CLAB_PUBLIC_CONFIG__` with the `sb_publishable_` key. The same fix takes effect on the next production deploy of the branch that changed `wrangler.jsonc`.

## Supabase project pausing (before auth goes live)

- `verified`: Supabase pauses Free-plan projects after about a week of low database activity, and sends a warning about a week before. Paid plans are not paused. Source: Supabase's project-pausing docs (updated 2026-09-22).
- `verified`: the project `kkmexaevkpwdobxbzbff` is `ACTIVE_HEALTHY` (read 2026-12-24). Its plan is not shown by the connector, so `assumed` Free until the dashboard confirms it.
- `assumed`: a ping to `/auth/v1/health` keeps the project active. Supabase counts database activity, and that endpoint is served by GoTrue, not Postgres. Reports also describe a keep-alive that called a database function and still got a pause warning. Do not rely on the auth health ping.
- Chosen: an RPC keep-alive. `supabase/migrations/0001_keepalive.sql` adds `public.keepalive()`, which does one real read of `auth.users` and returns only `true`. The workflow `.github/workflows/supabase-keepalive.yml` calls it twice a day through REST with the publishable key. `assumed`: that this counts as activity. A constant-`true` function was reported not to, which is why this one reads the database.
- Operator steps, all by hand (the agent does not run them):
  1. Apply `supabase/migrations/0001_keepalive.sql` in the Supabase SQL editor on project `kkmexaevkpwdobxbzbff`.
  2. Run `supabase/tests/keepalive.sql` in the same editor. Each block raises an error on failure; the final `SELECT` should return `true`.
  3. Set repository secrets `SUPABASE_URL` (`https://kkmexaevkpwdobxbzbff.supabase.co`) and `SUPABASE_PUBLISHABLE_KEY`. Do not use the service-role key or the database connection string.
  4. Run the workflow once by hand and confirm the log reads `keepalive returned: true`.
  5. `verified` (GitHub docs, checked 2026-12-24): in a public repository, scheduled workflows are disabled after 60 days with no repository activity. This repository is public (`gh repo view`, read 2026-12-24). A scheduled run is not repository activity, so the keep-alive will stop after 60 quiet days unless a commit lands. When it stops, it does so silently: no failed run, no alert. Check the state with `gh workflow view supabase-keepalive.yml`, re-enable with `gh workflow enable supabase-keepalive.yml`, or keep the repository private, which removes this rule.
     - Decision (2026-12-24): stay public. Private repositories have a monthly Actions minutes cap, and this CI runs about 980 tests per push. Any commit resets the 60-day clock, so the risk is a long quiet period, not active development.
     - Quiet-period check: when the repository has had no commits for about 45 days, check the workflow state and re-enable it if needed. The trigger is an external calendar reminder, set by the operator at 45 days after the last commit and at each launch anniversary. This runbook is not the trigger, because a quiet repository is also the condition that stops anyone reading it. Set the reminder before the first quiet period starts.
- Also `assumed`: the Free plan. The connector does not show the plan. Upgrading to a paid plan makes this section unnecessary.

## Auth email — SMTP via Resend (blocks testing)

The configured send limit on the built-in sender is 2 emails per hour (`verified`: `rate_limit_email_sent` is 2 in the live config, read 2026-12-24). That is not enough for real signups: the third signup in an hour gets no confirmation email. Whether Supabase documents the built-in sender as testing-only is `assumed`; check Supabase's docs before quoting it.

Resend's free plan (no card) allows 100 emails a day and 3,000 a month, on up to 3 domains (`assumed`: from Resend's pricing docs as read by web search, not checked against the account). Its daily count resets at **00:00 UTC**, not 24 hours after your first send. Sent and received mail both count, and so does each extra recipient. Test sends count too.

Supabase fields (Auth → SMTP Settings):

    Host:     smtp.resend.com
    Port:     465
    Username: resend
    Password: <Resend API key, entered in the dashboard only>
    Sender:   noreply@catalystlab.tech

**Domain verification comes first.** Resend will not send from `catalystlab.tech` until you verify it. Add the DKIM record it gives you in the Resend dashboard, and add its SPF include to the existing SPF record:

- The current SPF record is `v=spf1 include:_spf.firebasemail.com include:_spf.mx.cloudflare.net -all` (read by DNS query on the date of writing). **Edit that one record to add Resend's `include:` value from the Resend dashboard. Keep both existing includes and keep `-all`.**
- Do not publish a second `v=spf1` TXT record. Two SPF records make the domain fail SPF, which breaks Firebase mail as well as auth mail.
- DMARC is `v=DMARC1; p=none; adkim=r; aspf=r`. Leave it as it is.
- **SPF lookup budget.** `verified` by a recursive TCP walk on 2026-12-24: 5 lookups. Each nested `include:` counts, not just the top-level terms. `_spf.google.com` has no `include:` of its own on this date. Recount recursively after each new include, including Resend's, and query over TCP: a UDP answer can be truncated and come back empty. A permerror means SPF does not pass; under `p=none` nothing is rejected, so the damage shows in DMARC reports and Authentication-Results headers, not in bounces.
- **Checked, not a fault.** `sendgrid.net` has a valid SPF record (`include:ab.sendgrid.net`). An earlier "no SPF" reading came from a truncated UDP answer and is withdrawn. Confirm with an `Authentication-Results` header from a real Firebase message if you want a second source: it should show `spf=pass` for `catalystlab.tech`.

Steps:

1. Verify the domain in Resend and add the DKIM record it gives you.
2. Edit the one SPF record as described above.
3. Enter the four Supabase fields and save.
4. Verify with a **real signup**, not a test send. A test send proves the credentials. A signup proves the whole path, including the confirmation link.
5. `assumed` until read: re-run the Firebase mail check you use today. Confirm `Authentication-Results` shows `spf=pass` for `catalystlab.tech` on a real Firebase message.

- Verify: `smtp_host` is non-null in the config read-back, and a new signup gets its confirmation email with a working link.
- Rollback: clear the SMTP fields. The built-in sender returns with its 2-per-hour cap.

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
- Generation model: `GENERATION_MODEL` in `src/generate/workersAi.ts`. Embedding model: `EMBEDDING_MODEL` in the same file (`@cf/baai/bge-small-en-v1.5`). The code is the source of truth for the ID.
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

- Verify the AI binding: the `deploy-api` settings list an `AI` binding of type `ai`.
- Rollback: `wrangler rollback` per Worker. The D1 schema is additive; leave it in place. A wildcard DNS record created by `apply` is rolled back by the workflow if the apply fails.

### Verification ladder

One deploy turns on three things at once: routing, caching, and rate limiting. Run the checks in order, and stop at the first failure. Each check isolates one layer.

| # | Check | Proves |
|---|---|---|
| 1 | `https://anything.catalystlab.tech/__health` returns 200 with the new `buildSha`. Apex and `www` return 200. | Deploy landed |
| 2 | `https://unknown.catalystlab.tech` returns 404 | Router works; no app exists yet |
| 3 | Publish an app (Step 7). Its URL returns 200. | D1 routing works |
| 4 | Read the app's egress counter, request one hashed asset, read it again, request it again, read it again. The first request must raise the counter. The second must leave it unchanged. | Cache wiring works (see the procedure below) |
| 5 | 60 requests to one tenant within a minute are all admitted (not 429). The 61st returns 429. | Limiter works (the first 60 are the positive control) |

Check 4 is the one that catches the defect fixed in Step 8. If the second request reaches origin, `cache` is not wired, and you learn that in seconds rather than from an egress bill.

**Check 4 procedure.** The signal is the `asset_usage` row that `D1AssetEgress` increments. It is written only when a request misses the cache and goes to origin (`CachedAssetStore.get` and `head` call `egress.begin` only after a cache hit has returned). No response header is needed, and none is sent.

1. Pick a **hashed** asset of the app, for example `apps/<app_id>/<version>/assets/<name>.<hash>.js`. Only hashed, non-HTML assets are cached, so an unhashed file cannot prove this. `<app_id>` is the second path segment of the key.
2. Read the counter for the app and the UTC day (production uses the default `day` period):

       SELECT origin_misses, html_origin_misses, egress_bytes, html_egress_bytes
       FROM asset_usage WHERE app_id = :app_id AND period = :today_utc;

   No row means all zero. Record the reading.
3. Request the asset. Read the counter again. It must **rise**. This is the positive control: it proves the counter moves for this asset. If it does not rise, the asset was already cached, so pick another hashed asset and start again.
4. Request the same asset again. Read the counter. It must be **unchanged**. Unchanged proves the second request was served from cache and did not reach origin.

Check 4 is a precise reading of the counter that protects the Supabase budget, which is the thing you care about. Caveats: the Cache API is per data center, so a second request that lands elsewhere misses and raises the counter. Repeat the sequence from the same location before you conclude. If the counter rises on every request, the cache is not holding entries; treat that as a failure. If `:today_utc` changes between readings, the counter moved to a new row; rerun.

**Baseline timing.** The counter is per app, and the app does not exist before Step 7. So the baseline is the reading taken in step 2 above, after the app is published (check 3) and immediately before the first request of check 4. Do not use a reading from earlier testing as the baseline; an existing non-zero value would make "unchanged" pass for the wrong reason.

## Step 7 — First tenant

    curl -sX POST https://api.catalystlab.tech/api/apps \
      -H "Authorization: Bearer $SESSION" \
      -d '{"subdomain":"testapp"}'

Publish a build, then confirm `https://testapp.catalystlab.tech` serves.

- A 503 naming a binding is a config fault, not a missing tenant.

## Step 8 — Cache and rate limiting

Two states, and they differ. Do not describe production with the wrong one.

- **Live (Phase 1 code, currently deployed): no cache, no limiter.** The default export had no `cache`, so every request was admitted and nothing was cached. Do not describe production as rate limited or cached.
- **Committed, takes effect at Step 6: cache wired, `RATE_LIMITER` at top level.** The default exports of `tenant-router` and `deploy-api` pass `workersCache()` (`caches.default`). `cache` is a required argument, so omitting it is a type error. `RATE_LIMITER` (`namespace_id` `"1001"`, 60 per 60 seconds) is a top-level production binding. The preflight checks it.

Free-plan availability of the `ratelimit` binding is unverified. If it is unavailable, the Cache API counter in `admitTenant` applies instead (approximate, per data center). Step 6's ladder, check 5, confirms the limiter is active.

## Step 9 — Watch the refusal rate (first live calls)

The first real model call is the first test of the prompt shapes. Watch the rate of refusals in D1:

    SELECT status, refusal_stage, refusal_reason, COUNT(*) AS n
    FROM generations
    WHERE created_at >= :since
    GROUP BY status, refusal_stage, refusal_reason
    ORDER BY n DESC;

Each validation refusal (stage `intent`, `compose`, `capabilities`, `content` or `polish`) also logs the raw model output as one Worker log line, `event: "generate.refused"`. The log carries the `generationId`, which is the `id` of the `generations` row, so the two join. The output is truncated at 4000 characters and is never stored in D1 or returned to the client. Read the raw line before you change anything: it separates prose, a wrong enum, and a shape mismatch, which need three different fixes.

Triage the first run with this table:

| Refusal stage | Most likely cause | First thing to change |
|---|---|---|
| `invalid-intent` (intent) | the model emitted prose, or a wrong enum | add a one-shot example to the intent prompt |
| `invalid-intent` (compose, capabilities) | JSON parses but the fields are wrong | check the schema the prompt is generated from |
| `content` | a value is too long or contains markup | loosen `maxWords`, or state the limit in the prompt |
| `polish` | polish named a slot that does not exist | pass the actual slot list into the polish prompt |
| `no-template` | the classifier matched nothing | not a bug: a demand signal. Read the distribution over time to choose the next template |
| 503 | quota or timeout | check `generate: model unavailable` in the logs |

The `no-template` row is the one to watch over time. It is the answer to "which template do I build next."

A high share of `refusal_stage = 'content'` or `'intent'` means the model's JSON is failing validation, and the prompts in `src/generate/workersAi.ts` need work. A high share of `no-template` means the classifier, not the model, is the problem.

Model failures (quota, outage, a wrong model ID) are not in D1. They are logged by the Worker: `generate: model unavailable`. Check the Worker logs for those.

## Step 10 — Cron rollup

Not built. Budget detection stays manual until it exists. Do not describe it as existing.

## After the session

Record in `docs/routing.md`: the token scopes and expiry, the D1 UUID, the live `buildSha`, and which steps passed. That file is the only record that survives the session.

