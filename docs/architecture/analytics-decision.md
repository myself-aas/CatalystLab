# Analytics store decision (WS-10/A2, D15)

Date: 2027-01-01 · Status: accepted · Scope: whether ledger-read
analytics (metrics, alerts, workspace aggregation, usage meters) need
an OLAP store — DuckDB/Parquet or equivalent — beyond the Postgres run
ledgers.

## Decision

**Stay on Postgres ledger reads. No DuckDB/Parquet store is adopted
now.** Spec WS-10/A2 already frames the baseline correctly: DuckDB is
considered *after baseline*, and the baseline is the ledger reads that
shipped in Plan 09 (per-agent metrics/alerts) and D12–D14 (retention
sweeps, workspace aggregation, usage meters). Every analytics surface
today is a windowed scan over indexed ledgers aggregated in JS:

- per-agent metrics: runs/tool calls/deployments/evals where
  `agent_id = ?` and timestamp ≥ window start (`loadMetricsInputs`);
- workspace summary + meters: the same predicates widened to
  `workspace_id = ?` (`loadUsageInputs`), plus one join from
  `run_tool_calls` to `execution_runs` for agent attribution;
- alert evaluation reuses the per-agent inputs.

These are bounded reads: the window (24h default, 720h cap; 30d for
meters, 366d cap) and the tenant predicates ride existing indexes
(`execution_runs` agent/workspace + started-at, `run_tool_calls`
created-at, `evaluation_runs_agent_created_at_idx`). There is no
cross-tenant scan, no unbounded history read, and no interactive
ad-hoc query surface. An OLAP copy would add a second store to keep
consistent (export job, schema drift, tenant isolation re-proof) to
answer questions the ledgers already answer inside their windows.

## Trigger metrics (revisit when any two fire)

The decision flips to "pilot an OLAP export" when measured production
evidence — not projections — crosses these lines. Each is measurable
with the SQL below against the deployment database.

| # | Trigger | Threshold | Why it matters |
|---|---------|-----------|----------------|
| T1 | Rows scanned per workspace-summary call (24h window) | p95 > 500k rows across `execution_runs` + `run_tool_calls` | JS-side aggregation stops being free; latency follows |
| T2 | Workspace summary latency | p95 > 800ms server-side over 7 days | Interactive surface; users feel ledger scans |
| T3 | Per-agent metrics latency | p95 > 300ms server-side over 7 days | Alert evaluation + panel share this path |
| T4 | Ledger growth | `run_tool_calls` or `run_events` > 50M rows, or largest ledger table > 20GB | Retention windows stop bounding the working set |
| T5 | Ad-hoc analytics demand | ≥ 3 distinct operator queries that cannot be expressed as a bounded windowed aggregate | The surface is becoming exploration, DuckDB's strength |

```sql
-- T1/T4 proxies (run weekly against production):
SELECT count(*) FROM execution_runs WHERE started_at > now() - interval '24 hours';
SELECT count(*) FROM run_tool_calls WHERE created_at > now() - interval '24 hours';
SELECT pg_total_relation_size('run_tool_calls'), pg_total_relation_size('run_events');
-- T2/T3: from server logs/APM, route-labelled:
--   GET /api/agents/workspaces/:id/observability
--   GET /api/agents/:id/observability/metrics
```

## If a trigger fires: pilot shape (pre-agreed, not yet built)

1. Nightly (or hourly) tenant-partitioned Parquet export of the four
   meter inputs (`execution_runs`, `run_tool_calls`,
   `deployment_jobs`, `evaluation_runs`) keyed by `workspace_id`.
2. DuckDB read-only queries over the export for workspace surfaces
   only; per-agent surfaces stay on Postgres (their windows are small).
3. The export is a *derived copy*: Postgres ledgers remain the record,
   erasure/retention must delete from both, and tenant isolation is
   re-proven with the A7 probe matrix before any route swaps.
4. Meter/summary responses keep their current shapes and honesty
   rules (sampled counts; tokens reported as counts, never currency).

## Honesty notes

- No production volume exists yet (the control plane runs mock-first
  per the master-plan `[!]` inventory), so no trigger above can be
  evaluated today; they are recorded now precisely so the future
  decision is evidence-led either way.
- `docs/query-plans.md` covers the D1 control-plane routing index and
  is unrelated to ledger analytics volume; it is not evidence for or
  against this decision.
- The G5 find-skills verification loop (leaderboard → shortlist →
  owner approval) applies before adopting any DuckDB skill/tooling;
  it was not run for this record because no tooling is adopted.
