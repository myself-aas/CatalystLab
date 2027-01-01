-- Deployment outbox publisher delivery state (D8, WS-09/A9 remainder).
-- Additive only; safe to rerun (migrate-db.mjs reruns every file), so
-- every statement is idempotent.
--
-- The 012 ledger writes outbox rows transactionally with every state
-- transition; until now nothing consumed them (published_at stayed
-- NULL forever). These columns carry the publisher's delivery state:
-- claim fields for multi-instance safety (SKIP LOCKED batch claims),
-- exponential-backoff scheduling (next_attempt_at + attempts), the
-- last failure (last_error), and dead-lettering (dead_at) once the
-- attempt budget is exhausted.

ALTER TABLE public.deployment_outbox
  ADD COLUMN IF NOT EXISTS next_attempt_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.deployment_outbox
  ADD COLUMN IF NOT EXISTS last_error text;
ALTER TABLE public.deployment_outbox
  ADD COLUMN IF NOT EXISTS dead_at timestamptz;
ALTER TABLE public.deployment_outbox
  ADD COLUMN IF NOT EXISTS claimed_at timestamptz;
ALTER TABLE public.deployment_outbox
  ADD COLUMN IF NOT EXISTS claim_token text;

CREATE INDEX IF NOT EXISTS deployment_outbox_claim_idx
  ON public.deployment_outbox (next_attempt_at, created_at)
  WHERE published_at IS NULL AND dead_at IS NULL;
