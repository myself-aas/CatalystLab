# Deployment control-plane decision (WS-09, mock core)

Date: 2026-12-31 · Status: accepted · Scope: Agent Studio deployment
orchestration (spec §8, A9–A10, roadmap Plan 08).

## Decision

1. **Ledger in the existing Postgres migration directory.** Spec A9
   illustrates five D1 tables (`deployment_jobs`, `deployment_steps`,
   `deployment_outbox`, `deployment_approvals`,
   `deployment_installations`) and explicitly says the summaries are not
   verbatim SQL. All Plans 01–07 data lives in Postgres (`server/db/*.sql`
   + the Drizzle mirror in `server/db/agentSchema.ts`), so migration 012
   adapts the A9 shape to Postgres instead of splitting authority across
   D1 and Supabase. If a future D1/edge deployment tier lands, these
   tables are the migration source, not a parallel ledger.
2. **Adapter contract (§8) verbatim, mock implementations.**
   `describeCapabilities → preflight → plan → apply → verify → rollback →
   reconcile`. The three first adapters (website widget, REST/webhook,
   Docker) are deterministic in-process simulations: `apply` derives a
   content-addressed external id and artifact (embed snippet, endpoint
   descriptor, compose descriptor); `verify` independently re-derives the
   artifact digest — and, for webhooks, runs an injected probe that is
   simulated-ok by default and labelled as such. No adapter contacts a
   real external system in this core, and nothing claims a live install.
3. **No Active without verification (VERIFY gate).** A job reaches
   `active` only through its own verify step. Failed verification runs
   the adapter's rollback compensation in the same operation, records it
   as a step, and leaves nothing active (DEPLOY-03).
4. **Approval binds the immutable plan hash.** `plan` freezes target
   kind, adapter version, agent/profile version, manifest digest, config,
   and step list into `plan_hash`. `apply` requires the latest approval
   to be `approved`, unexpired (24h, injected clock), and scoped to that
   hash. Missing/stale consent pauses deployment (DEPLOY gate).
5. **Idempotency is structural.** Jobs carry
   `UNIQUE(workspace_id, idempotency_key)`; plan replay returns the
   existing job. Adapter external ids are content-derived, so re-apply
   converges instead of duplicating (DEPLOY-01). Exactly one installation
   per (agent, target kind) is active; a verified update supersedes the
   prior release, and rollback reactivates it (DEPLOY-04).
6. **Outbox rows are the audit.** A10 catalog events
   (`deployment.plan_created`, `deployment.authorization_required`,
   `deployment.started`, `deployment.verified`, `deployment.failed`,
   `deployment.rolled_back`, plus `deployment.uninstalled` /
   `deployment.superseded`) are written in the same transaction as the
   state change. There is no publisher/consumer in the mock core;
   delivery is deferred and the rows are published_at = NULL until a
   real consumer exists. Payloads carry ids, digests, and states only —
   never manifest content, config secrets, or credentials.

## Deferred / blocked

- Real staging installs for the three adapters (roadmap Plan 08 exit
  gate's staging leg): blocked on a real destination + credentials, the
  same `[!]` class as live providers in Plans 04–06. GitHub App, GitLab
  OAuth, and React SDK adapters follow the same contract later.
- Outbox publisher, retry/backoff worker, and scheduled reconciliation
  sweeps (A9 background-work row).
- Credential references for external applies (Plan 04 sealed-store
  pattern is the seam; mock adapters need none).
- Cross-store (D1/Postgres) deployment authority if an edge tier lands.
