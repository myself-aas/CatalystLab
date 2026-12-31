# Runbook: agent executions (stuck, queued, or runaway runs)

Purpose: handle individual runs that stop making progress.

1. Metrics saturation: `stuck` counts running runs past their lease; `queuedStale` counts queued runs older than 1h.
2. Load the run's trace replay: the last event span shows where execution stopped; tool spans show failed calls with error status.
3. Approvals: a `waiting_approval` run is paused, not stuck — check the approval queue age before intervening.
4. Cancel a genuinely stuck run from the Run panel rather than deleting rows.
5. **Evaluate alerts** (`runs_stuck`, `approvals_stale`) and acknowledge with the run id in the shift log.
6. If stuck runs cluster after a deploy, suspect the runtime, not the agents: check newest audit events and deployment states.

Close criteria: stuck = 0 and queuedStale = 0; any cancelled runs visible in run summaries (retention purge never removes summaries).
