# Runbook: spike (sudden error-rate rise)

Purpose: respond when `run_error_rate_high` or `tool_failure_rate_high` fires.

1. **Evaluate alerts** to persist the occurrence with its evidence values (error rate, sampled count).
2. Acknowledge the occurrence so the shift log shows an owner.
3. Open metrics: is the sampled count meaningful (≥4 terminal runs / ≥5 tool calls) or small-sample noise?
4. Pick a failed run from the window and load its trace replay; look for the first error span and its redacted detail.
5. Check the audit tail for a correlated change (new version published, profile pinned, deployment applied).
6. If a bad version or profile correlates: roll back via the Deployments panel (prior release reactivates) or republish the previous version.
7. Re-evaluate: the occurrence auto-resolves when the window clears.

Never edit ledger rows by hand to make a spike disappear — purge only via retention (leaf detail, summaries kept).
