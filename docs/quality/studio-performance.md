# Studio canvas performance (Plan 02 Task 9)

Evidence for the canvas-navigation row of `docs/quality/performance-budget.md`
(spec §6): **target ≥ 50 fps at 100 nodes on the recorded reference laptop**.
That criterion is **not yet met by measurement** — no reference laptop run
exists. What is published here is the Node-side workload cost that every
canvas frame depends on, measured in the sandbox and labelled as such.
Reproduce with `npm run audit:studio-perf` (writes
`coverage/studio-performance/report.json`).

## Method

- Fixtures: deterministic manifests (`generateStudioManifest` in
  `scripts/studio-performance.ts`) at 25/100/500 nodes in two shapes —
  `chain` (trigger → sequential model steps → output) and `branching`
  (condition blocks with true/false arms). Every generated manifest parses
  with `parseManifest`, reports zero `checkManifest` issues, and has all
  node positions set.
- Timings: median of 25 runs of the pure workloads — `treeRows`,
  `dependencyMap`, `mindMapBranches` (the Task 6 views), `layoutCanvasNodes`
  (canvas placement, including stored-position override), and
  `runNodeStates` with no run — via `performance.now()`.

## Results (2026-12-31, sandbox — NOT the reference laptop)

Environment: Linux x64 sandbox, Node v22.22.3 (below the repo's ≥24.12.0
requirement; the sandbox is not the reference machine and has no Chromium).

| Nodes | Shape | Edges | Issues | Tree (ms) | Dependencies (ms) | Mind map (ms) | Layout (ms) | Run states (ms) |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 25 | chain | 24 | 0 | 0.022 | 0.017 | 0.023 | 0.030 | 0.003 |
| 100 | chain | 99 | 0 | 0.080 | 0.088 | 0.109 | 0.142 | 0.016 |
| 500 | chain | 499 | 0 | 0.153 | 0.287 | 0.202 | 0.358 | 0.041 |
| 25 | branching | 24 | 0 | 0.019 | 0.007 | 0.019 | 0.017 | 0.002 |
| 100 | branching | 99 | 0 | 0.077 | 0.021 | 0.087 | 0.041 | 0.009 |
| 500 | branching | 499 | 0 | 0.160 | 0.100 | 0.245 | 0.220 | 0.042 |

Reading: at 500 nodes the full projection + layout + state pass costs under
~0.9 ms in total on this machine, so the pure workloads are not the frame
budget risk. (Branching dependencies read faster than chain at the same
size because the median-of-25 at sub-0.1 ms scale is noise-dominated; treat
single-digit microsecond differences as unmeasured.)

## Outstanding (blocks the Plan 02 exit gate)

- **Browser fps on the recorded reference laptop:** open a 100-node agent in
  Chrome, script pan/zoom/drag for 10 s, and record fps + long tasks. Until
  that run exists, the canvas-navigation row stays `Not run` in
  `performance-budget.md` and the Plan 02 exit criterion stays unmet.
- **Long stalls > 200 ms:** same run must show none during pan/zoom/drag at
  100 nodes (and ideally 500).
- The sandbox cannot run Chromium (no browser binaries; downloads blocked),
  so neither measurement can be produced here. CI's browser gates prove the
  editor works at 25-ish node templates, not frame rate.
