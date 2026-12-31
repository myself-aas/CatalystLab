# Runbook: baseline smoke

Purpose: prove a fresh deployment of the control plane works end to end.
Applies after every deploy. See `docs/operations/observability.md`.

1. `GET /api/health` returns 200.
2. Open Agent Studio with `AGENT_STUDIO_ENABLED=1`; create an agent from a template and publish version 1.
3. Start one simulation run and let it finish (approve if the workflow asks).
4. Open the Observability panel: **Runs sampled ≥ 1**, **Error rate** matches the run outcome, **p95 duration** is non-empty.
5. Click **Evaluate alerts**: evaluation completes and no healthy agent gains a firing occurrence.

Pass criteria: all five steps succeed with no console errors. Fail criteria: any 5xx, a sampled count that disagrees with the run list, or a metrics panel stuck on "Loading".
