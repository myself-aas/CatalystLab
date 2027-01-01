# Load / soak / spike / fault-injection report — local execution (item 316)

Date: 2026-12-30 (sandbox clock recorded 2027-01-01T06:26Z in the raw
JSON). Harness: `npm run load:smoke` (`scripts/load-smoke.ts`), raw output
in `load-smoke-2026-12-30.json`. Studio graph timings:
`npm run audit:studio-perf`.

## Scope — read this first

This executes everything in `load-test-plan.md` that is runnable without a
hosted staging environment. The app/API ran **in-process against an
in-memory PGlite database** (the same boot the server test suites use):
single-connection embedded Postgres, loopback HTTP, simulation-mode runs
with mock tools. Numbers below are therefore *local harness* numbers, not
hosted-staging numbers. The hosted scenarios (nominal/peak/spike/soak at
100–500 users, 1 GB ingestion, restore drills) remain **Blocked** in the
plan until a hosted staging environment exists; they are not claimed here.

## Results

### Read load — 20 workers × 25 rounds (list + detail)

| Metric | Value |
| --- | --- |
| Requests | 1000 (all 200) |
| Server errors (5xx / transport) | 0 |
| p50 / p95 / p99 / max | 36.6 ms / 53 ms / 156.5 ms / 205.3 ms |
| Wall time | 1.97 s |

### Edit load — 10 writers × 10 revision-chasing PUTs on one agent

| Metric | Value |
| --- | --- |
| Attempts | 100 |
| Applied (200) | 10 |
| Conflicts (409) | 90 |
| Other errors | 0 |
| Revision advance | 10 — **equals applied count: no lost writes, no silent overwrite** |
| Final stored description | Written by a successful PUT (verified) |

Conflicts dominate by design (all writers chase the same revision head);
every conflict surfaced as 409 rather than overwriting.

### Run submissions — 30 concurrent POST /runs

| Metric | Value |
| --- | --- |
| Accepted (201) | 10 |
| Throttled (429) | 20 — per-user run limiter engaged under burst, as designed |
| Server errors | 0 |
| p50 / p95 | 26.8 ms / 195.7 ms |
| Detail fetches after submission | 10/10 readable |

### Fault probes (deterministic)

| Probe | Result |
| --- | --- |
| Unauthenticated request | 401 ✓ |
| Cross-tenant agent read | 404 ✓ (no data leak) |
| Cross-tenant runs list | 404 ✓ |
| Invalid-manifest PUT | 400 ✓, agent revision unchanged afterwards ✓ |
| Missing agent | 404 ✓ |
| Unknown route | 404 ✓ |

7/7 probes pass, including "agent unchanged after fault probes".

### Spike ramp (local) — concurrent readers 1 → 5 → 15 → 30 → 50

Zero errors at every step. Latency degrades gracefully with concurrency
(p95: 1.6 ms @1 → 10.3 ms @5 → 25.8 ms @15 → 152 ms @30 → 265.6 ms @50),
consistent with PGlite's single-connection serialization rather than
application failure. No autoscaling exists locally to observe.

### Soak-lite — 45 s mixed reads

35,200 reads, 0 server errors. Heap sampled every 5 s oscillated
48–102 MB (GC cycles), ending +24 MB vs the first sample — no unbounded
growth signal at this duration. The plan's 8-hour hosted soak remains
Blocked; this only rules out gross leaks in the read path.

### Studio graph performance (`audit:studio-perf`, deterministic fixtures)

| Nodes | Shape | Tree | Dependencies | Mind map | Layout | Run states |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 25 | chain | 0.023 ms | 0.017 ms | 0.022 ms | 0.045 ms | 0.003 ms |
| 100 | chain | 0.080 ms | 0.069 ms | 0.106 ms | 0.140 ms | 0.014 ms |
| 500 | chain | 0.182 ms | 0.291 ms | 0.221 ms | 0.378 ms | 0.044 ms |
| 500 | branching | 0.168 ms | 0.109 ms | 0.215 ms | 0.228 ms | 0.041 ms |

All view-model computations stay sub-millisecond at 500 nodes locally.
Browser fps (≥50 @ 100 nodes) is **not** measured here — that gate needs
the reference laptop (see `studio-performance.md`).

## Findings

1. **Run-submission limiter works under burst** (10 accepted / 20×429, no
   5xx) — the backpressure behavior the spike scenario asks for, at local
   scale.
2. **No lost writes under edit contention**: revision advance always
   equals applied PUTs; conflicts are explicit 409s.
3. **Tenant isolation holds during load** (cross-tenant probes 404
   mid-run sequence).
4. Latency under concurrency is dominated by the embedded single-connection
   database in this harness; hosted Postgres numbers will differ and must
   be re-measured in staging.

## Rerun

```bash
npm run load:smoke          # ~60 s; prints JSON summary
npm run audit:studio-perf   # writes coverage/studio-performance/report.json
```

## Still blocked (unchanged, honestly)

Hosted staging load program (nominal/peak/spike/soak at 100–500 users,
1 GB knowledge ingestion, deployment storm, restore drills, RPO/RTO) —
requires a hosted environment with Postgres, providers, and paid hosting
decisions. Status per scenario now tracked in `load-test-plan.md`.
