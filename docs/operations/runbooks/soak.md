# Runbook: soak (long-duration stability)

Purpose: periodic long-window review (weekly).

1. Metrics with `windowHours=168`: error-rate and duration trends vs the previous week; token totals per finished run.
2. Duration drift: p95 rising week over week without traffic change suggests ledger growth or environment decay — check retention posture.
3. Retention: run **Purge old detail** (default 90 days) on agents with heavy history; confirm counts in the notice and the audit row.
4. Confirm sampled counts grow with traffic — a flat sampled count while runs execute means metrics are being read from the wrong agent/workspace.
5. Record: window, error rate, p95, tokens/run, deployments failed, eval pass rate.

SLO baselines remain the Appendix 9 proposed gates until Plan 10 evidence replaces them; do not report soak impressions as measured SLOs.
