# Runbook: deployments (failed installs and rollbacks)

Purpose: respond to failed deployment jobs and verify releases.

1. Deployments panel: a job is **Active** only after server-side verification — never trust the apply click alone.
2. `deployment_failures` alert (≥2 failed jobs in window): open the newest failed job; read its steps (preflight/apply/verify) and the recorded detail.
3. Common mock-core causes: preflight rejection (422, no job persisted), verification mismatch (compensated to rolled_back), adapter error.
4. Roll back from the panel: the prior superseded release reactivates; the failed job stays in history for audit.
5. **Reconcile** after any external change of mind; drift is reported, never silently fixed.
6. Metrics deployment success rate should recover as verified installs accumulate; failed installs stay counted in the window.

Real external installs remain `[!]` (staging leg); this runbook covers the simulated control plane.
