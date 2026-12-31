# Runbook: nominal traffic

Purpose: routine steady-state review (daily or per-shift).

1. Metrics (24h window): error rate ≤ 25%, tool failure rate ≤ 30%, latest evaluation pass rate at or above the agent's gate.
2. Saturation: stuck = 0, queuedStale = 0, oldest approval wait < 1h.
3. Deployments: failed jobs in window < 2; success rate stable.
4. Audit tail: no unexpected actors or mass mutations; evaluations complete normally.
5. **Evaluate alerts** and acknowledge anything firing; note the occurrence ids in the shift log.

Escalate to spike/agent-executions runbooks when a threshold rule fires.
