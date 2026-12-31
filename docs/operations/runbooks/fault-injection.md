# Runbook: fault injection (rehearsing alerts)

Purpose: prove every alert rule fires before operators need it. Mirrors the Plan 09 test suite (`src/tests/server/observability.test.ts`), which seeds synthetic incidents per rule.

Per rule, seed ledger rows, evaluate, and confirm exactly one firing occurrence with evidence:

| Rule | Synthetic incident |
| --- | --- |
| `run_error_rate_high` | ≥4 terminal runs, >25% failed/cancelled in window |
| `run_duration_p95_high` | ≥3 finished runs with p95 duration > 30s |
| `runs_stuck` | a running run with an expired lease, or queued > 1h |
| `approvals_stale` | a run waiting on approval > 1h |
| `tool_failure_rate_high` | ≥5 tool calls, >30% failed |
| `deployment_failures` | ≥2 failed deployment jobs in window |

Also rehearse the negatives: a healthy agent fires nothing; re-evaluation never duplicates an open occurrence; healing the window auto-resolves; viewer acknowledge is refused (403).

In staging (Plan 10), run the same injections against the hosted environment and attach trace replays to the evidence bundle. Never inject into a production tenant without an explicit maintenance window.
