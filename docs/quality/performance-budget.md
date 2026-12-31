# Performance budget (spec §6)

Proposed initial release SLOs from the spec — not measured baselines. Validate against the
actual deployment topology. Report p50/p95/p99, throughput, error rate, saturation, test
environment and confidence intervals where available; separate application latency from
external model latency. Every row starts `Not run` with an empty Measured column; a row may
only become `Pass` with evidence, build SHA and date. Route-level JS bundle ceilings are
enforced separately by `npm run check:bundle` (Plan 01 Task 3) and their measured values are
recorded there.

| Area | Proposed initial gate | Measurement | Status | Measured | Evidence |
| --- | --- | --- | --- | --- | --- |
| Web vitals | LCP <= 2.5 s; INP <= 200 ms; CLS <= 0.1 at p75 | Real-user monitoring by device and route | Not run | | |
| Studio interaction | p95 click-to-feedback <= 150 ms for local UI actions | Playwright traces / browser Performance API | Not run | | |
| Canvas navigation | Target >= 50 fps at 100 nodes on reference laptop; no long stalls > 200 ms | Chrome performance trace | Not run | | Node-side projection/layout timings at 25/100/500 nodes published in `docs/quality/studio-performance.md` (2026-12-31, sandbox, non-reference); browser fps on the reference laptop not yet measured |
| Autosave | p95 acknowledgement <= 1 s at nominal load; no lost edits | Browser + API traces | Not run | | |
| Core API | p95 <= 500 ms and p99 <= 1 s excluding model calls | k6 + OpenTelemetry | Not run | | |
| Agent orchestration | p95 overhead <= 300 ms before provider response | Server traces with provider spans separated | Not run | | |
| Streaming | First streamed event p95 <= 2 s excluding model startup variability | Synthetic streaming tests | Not run | | |
| Availability | >= 99.9% monthly for control plane after production hardening | SLO dashboard and incident records | Blocked | | No hosted production environment or SLO dashboard exists yet; requires paid hosting decision by the owner |
| Error rate | < 1% 5xx under nominal load; no data-integrity failures | Load test + audit verification | Not run | | |
| Deployment | >= 99% successful verified installs for supported test environments | Deployment adapter E2E runs | Not run | | |

## Route-level JS bundle budgets (enforced by `npm run check:bundle`)

Per-route gzip ceilings replaced the single total budget (Plan 01 Task 3): an unvisited route
should not limit another route. A route's size excludes chunks already in `initial`.
Measured 2026-12-30 on the sandbox build (Node zlib gzip level 9, kB = bytes/1024);
ceilings for `workspace`/`chat` are the measured value + 5%, rounded up.

| Route | Entry | Measured gzip kB | Ceiling gzip kB |
| --- | --- | --- | --- |
| initial | `index.html` | 203 | 215 |
| workspace | `src/pages/LabWorkspace.tsx` | 202 | 212 |
| chat | `src/pages/ConversationPage.tsx` | 243 | 256 |
| studio | `src/pages/studio/StudioPage.tsx` | 66 | 90 |
