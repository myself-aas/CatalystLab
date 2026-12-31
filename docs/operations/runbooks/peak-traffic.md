# Runbook: peak traffic

Purpose: health during load peaks, before queues become user-visible failures.

1. Watch saturation first: queued count, stuck count, oldest approval wait. Waiting approvals are the control plane's backpressure signal — runs paused for humans are not failures.
2. Check duration p95 against the 30s alert threshold; remember provider time is excluded from orchestration overhead claims (Appendix 9), so compare against the agent's own baseline, not the SLO table.
3. If `runs_stuck` fires: identify the stuck runs by trace (per-run replay), cancel them, and check whether leases are expiring normally.
4. Token totals are a cost signal only — never treat them as currency estimates.
5. Close when queuedStale = 0 and stuck = 0 for a full window.

Note: load/soak evidence (k6 numbers) is Plan 10 staging work; this runbook governs the mock-core signals that exist today.
