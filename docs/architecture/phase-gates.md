# Phase gates register (A12)

Date: 2026-12-31 · Status: accepted · Scope: roadmap Plans 01–11 mapped
against the standing execution rule (master plan A12). This register is
the single place to read "which gate, which plan, what evidence".

## Execution rule (already the working method, Plans 01–03 onward)

Every plan slice travels the same pipeline; a slice is not done until
the evidence column can point at artifacts:

1. **PRD/ADR** — scope and consequential decisions recorded before code
   (`docs/architecture/*-decision.md`, roadmap plan docs).
2. **Tests-first** — failing or contract tests land with (or before) the
   implementation; suites run in CI on every push.
3. **Review** — changes land via reviewed PRs on the session branch;
   merges require green checks.
4. **Dry-run** — build, bundle budget, and `wrangler deploy --dry-run`
   (top-level and edge workers) pass before merge.
5. **Evidence** — registers (`master-plan-checklist.md`,
   `current-state.md`, this file) updated with pointers; `[!]` items
   name their external blocker instead of closing on intent.

## Plan-by-plan gate status

| Plan | Delivers | PRD/ADR | Tests | Review/Dry-run | Evidence state |
|---|---|---|---|---|---|
| 01 Foundation | Tenancy, manifest, versions, simulated runs + approvals, outline editor | ✓ roadmap + `current-state.md` | ✓ agent suites | ✓ PR #130 | **Exit gate passed** (template → edit → publish → simulate → approve in browser; isolation green). |
| 02 Studio editor | Canvas/views, palette, themes, projections | ✓ `studio-theme-decision.md` | ✓ editor/canvas suites, perf fixtures | ✓ PRs #130–135 | Shipped; exit-gate fps criterion `[!]` (reference-laptop hardware; harness in `scripts/studio-performance.ts`). |
| 03 Production runtime | Worker, live provider, SSE, budgets | ✓ roadmap conflicts 2–3 | ✓ compiler/runtime/streaming suits | ✓ PRs #130–133 | Mock core shipped (compiler, stub runs, idempotency, offline reconciliation); live runtime `[!]` (API host + provider credentials). |
| 04 Connections | Sealed secrets, OAuth/PKCE, MCP, grants, SSRF | ✓ `connections-decision.md` | ✓ `mcpGateway`, SSRF matrix | ✓ PRs #130–136 | Core shipped; live OAuth/MCP registrations `[!]`; protocol order per `protocol-order-decision.md`. |
| 05 Knowledge & evaluation | Ingestion (incl. OCR), retrieval, scoped memory, publish gates | ✓ `knowledge-evaluation-decision.md` | ✓ knowledge/eval suites (45/45) | ✓ PRs #130–134 | Shipped; live embeddings + 1 GB ingestion `[!]` (hosted staging). |
| 06 Templates & marketplace | Registry, gallery, golden tests, remix/install | ✓ roadmap | ✓ template suites | ✓ PRs #130–133 | Registry/gallery shipped; publisher-review/install legs per current-state register. |
| 07 Generative UI | Allowlisted schema, renderer, streaming updates | ✓ `generative-ui-decision.md` | ✓ fuzz + renderer suites | ✓ PRs #130–133 | Shipped (mock core); live-model generation `[!]` credentials. |
| 08 Deployment control plane | Adapter contract, lifecycle, outbox | ✓ `deployment-decision.md` | ✓ deployment suites | ✓ PRs #130–133 | Control plane shipped with mock adapters; real staging installs `[!]` (hosted env). |
| 09 Observability & governance | Derived traces/metrics, alerts, audit, retention/erasure | ✓ `observability-decision.md` | ✓ observability suites + probes | ✓ PRs #130–135 | Derivation/evaluation core shipped; OTLP delivery + alert routing `[!]` (collector/credentials). |
| 10 Performance & accessibility evidence | Load/soak/fault-injection reports, WCAG execution | ✓ `docs/quality/load-test-plan.md` | ✓ browser audits (Chromium/Firefox/WebKit), zoom/RTL passes | ✓ PRs #130–136 | Local execution reports shipped (`docs/quality/load-report.md`); hosted profiles (500-user, 8 h soak) `[!]` staging + paid hosting; manual AT sessions `[!]` people. |
| 11 Security & release | Pentest + retest, SBOM, signing, canary, sign-offs | ✓ this register + A2 ADR | ✓ audits, `check:env` census, secret scan | ✓ PRs #130–136 | Self-assessment evidence green (`npm audit` 0; SBOM generation shipped); independent pentest/retest, signing, canary, named sign-offs `[!]` hosted env + people. |

## Cross-plan standing gates (every PR)

- `npm run ci` (env census → phase audit → colors → acceptance → lint →
  typecheck → tests → build → bundle → cloudflare dry-runs → deps) via
  the Gates job; browser evidences via Chromium/Firefox/WebKit jobs.
- Registers updated in the same PR as the change they describe
  (`check:acceptance` refuses unsupported passes).
- `[!]` discipline: an item closes only on evidence; external blockers
  (entitlements, credentials, people, hardware) narrow the item's text
  but never silently close it.

Updating this register: flip a cell only with a commit/PR/artifact
pointer in the same change; hostile-to-inflate on purpose — a `[!]`
with a named blocker is a correct state, a green cell without evidence
is a defect.
