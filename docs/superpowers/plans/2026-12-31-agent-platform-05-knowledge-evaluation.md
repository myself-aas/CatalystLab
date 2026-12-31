# Agent Platform 05: Knowledge and Evaluation — Mock Core (master WS-10 + §2 knowledge) Implementation Plan

**Goal:** Deliver the executable core of roadmap Plan 05 without live providers or ingestion infrastructure: tenant-scoped knowledge sources with deterministic text ingestion, chunking, quotas and lexical retrieval wired into the simulation runtime's `retrieval` node; scoped persistent memory with TTL; and an evaluation system — datasets, deterministic assertion runs against pinned profile versions, baseline/candidate comparisons, and a publish gate that refuses publication below the manifest's declared pass rate. Everything runs against the in-process simulation runtime (`mode: 'simulation'`, tools `mode: 'mock'` labelled); nothing is claimed as live retrieval, embeddings, or LLM-judged scoring.

**Architecture:** New server domains `server/agents/knowledge.ts` (sources, ingestion, chunks, lexical retrieval, memories) and `server/agents/evaluations.ts` (datasets, cases, runs, comparisons), over migration `011_knowledge_evaluation.sql` (additive/idempotent): `knowledge_sources`, `knowledge_chunks`, `agent_memories`, `evaluation_datasets`, `evaluation_cases`, `evaluation_runs`, `evaluation_case_results`, `evaluation_comparisons`. Ingestion is synchronous and transactional: text/markdown payloads (HTML tag-stripped) are chunked deterministically (paragraph-aware, SHA-256 per chunk for provenance) under hard quotas (per-source bytes/chunks, per-workspace sources/bytes); PDF/DOCX parsing does not exist (no dependencies) and is refused explicitly. Retrieval is lexical only (tokenized term-frequency ranking, chunk-index tie-break) behind an injected retriever port; the runtime `retrieval` node fails closed when the source is missing, foreign, disabled, or the retriever is unwired. Evaluation runs execute fixtures through the existing simulation runtime against an exact pinned profile version (never "latest"), auto-approve approval nodes with the run starter as actor, and score with deterministic assertions (status/output/state/tool-called) — metrics are computed from real run records, never fabricated (WS-10 gate). The publish gate lives inside `publishAgent`: when `manifest.evaluation.minPassRate` is set, publication requires a completed evaluation run for the same agent whose profile version's `manifest_digest` equals the draft's digest and whose pass rate meets the threshold. Scoped memory widens the manifest enum additively (`mode: 'scoped'` + optional `ttlSeconds`); non-expired entries preload into run state at `memory.<key>` flat keys.

**Tech Stack:** TypeScript 6, Express (existing agents router), drizzle-orm over PGlite/Postgres, Vitest 5 (`// @vitest-environment node`). No new dependencies; no network in tests (runtime/deps injected).

**Spec:** `docs/CatalystLab Technical Specification.md` WS-10, §2 knowledge/memory/evaluation manifest blocks, A3 data contract (`EvaluationComparison`, profile lifecycle: "Compare two versions on identical evaluation fixtures; gate release on regression thresholds and human approval"), §16.7 testing UX (fixtures, expected-output assertions, suite runs, comparisons). Roadmap Plan 05 exit gate, mock-core reading: publish refused below the manifest's pass rate (tested); ingestion quota rules enforced and boundary-tested (the literal 1 GB load test stays blocked on host/storage — ledgered, not claimed).

**Depends on:** Plans 01–04 merged (tenancy, manifest with `evaluation.minPassRate` + `knowledge.sourceIds` + `memory.mode`, simulation runtime, profiles with immutable versions/digests, connections panel patterns). Flag: everything behind `AGENT_STUDIO_ENABLED` + auth; cross-workspace 404.

**Exit gate:** ingestion quota tests (over-limit refused, boundaries exact); retrieval node test (citations, tenant isolation, fail-closed); memory TTL/expiry/deletion tests; evaluation run test (deterministic assertions over real simulation runs); comparison verdict test (improved/regressed/unchanged on identical fixtures); **publish-gate test (below pass rate ⇒ refused; digest mismatch ⇒ refused; null threshold ⇒ inert)**; no-content-leak audit assertions (audit rows carry ids/counts, never document text); panels + browser leg in CI. Live embeddings/vector search, PDF/DOCX parsing, LLM judging, and the 1 GB ingestion load test explicitly **not** claimed.

## Global Constraints

- Tenant isolation everywhere: knowledge sources, chunks, memories, datasets, runs and comparisons resolve only inside the caller's workspace; cross-workspace or foreign ids are `missing` (404), never 403.
- No fabricated metrics (WS-10 gate): every pass rate/verdict is computed from stored run records and labelled `mode: 'simulation'`; evaluation output states simulation honestly in UI and audit.
- Retrieval is lexical and labelled as such; there is no embeddings/vector path and no silent fallback to the `kb.search` mock tool (distinct mechanisms: tool ≠ retrieval node).
- Ingestion bounds are hard server-side quotas (bytes/chunks/sources per workspace), enforced before chunk insert in one transaction; over-quota writes store nothing. PDF/DOCX are refused with a typed error, never half-parsed.
- Document text never enters audit rows, logs, or error messages (ids, counts, statuses, hashes only). Chunk text is retrievable only through run state/citations in the owning workspace.
- Evaluation pins exact profile versions (A3: never resolve latest during replay); comparisons run baseline and candidate on identical case sets; the publish gate binds by `manifest_digest`, not by recency alone.
- Publish gate is inert when `minPassRate` is null (all shipped templates) — back-compatible; when set, it is fail-closed (no qualifying run ⇒ refuse).
- Manifest edits only via `ManifestOp`/draft dispatch; the memory widening is additive (new mode value + optional field) so stored manifests parse unchanged.
- UI: tokens only (`check:colors` 0/0), labelled controls, honest "Lexical retrieval — simulation only" and "Simulation" labelling; nothing renders document text beyond the owner's own sources.

## Review Focus

1. Tenant bleed: source/memory/dataset/run ids from workspace A read, retrieved, or evaluated under workspace B — 404 everywhere, retrieval returns nothing cross-tenant (MCP-01 pattern).
2. Quota bypass: ingest splitting across calls, huge single payloads, chunk-count explosions — boundary tests at and over each constant.
3. Fabricated metrics: pass rates not derived from stored case results; comparisons over different case sets; LLM-judge or "expected" outputs invented server-side.
4. Gate laundering: publishing a digest that was never evaluated; evaluating an old profile then editing the draft; null-threshold confusion.
5. Content leaks: document/chunk text or case inputs in audit details, logs, error bodies, or other tenants' responses.
6. Memory persistence surprises: expired entries still preloaded; viewer mutations; cross-agent preload.

## File Structure

| File | Change |
| --- | --- |
| `docs/architecture/knowledge-evaluation-decision.md` | New ADR: lexical-only retrieval, ingestion formats/quotas, deterministic assertions, digest-bound publish gate, scoped-memory widening, deferred live items. |
| `server/db/011_knowledge_evaluation.sql` | New. `knowledge_sources`, `knowledge_chunks`, `agent_memories`, `evaluation_datasets`, `evaluation_cases`, `evaluation_runs`, `evaluation_case_results`, `evaluation_comparisons`. |
| `server/db/agentSchema.ts` | Drizzle mirror for the eight tables + types. |
| `src/agents/manifest.ts` | Additive memory widening: `mode: 'scoped'`, optional `ttlSeconds` (interface + zod). |
| `server/agents/knowledge.ts` | New. Source CRUD + ingest/chunk/quota, lexical retriever, memory store (TTL). |
| `server/agents/evaluations.ts` | New. Datasets/cases, run harness over the simulation runtime, assertions, comparisons. |
| `server/agents/runtime.ts` | `retrieval` node case via injected retriever port; scoped-memory preload at run start. |
| `server/agents/repository.ts` | `publishAgent` pass-rate gate (digest-bound, fail-closed). |
| `server/agents/routes.ts` | Knowledge/memory/evaluation endpoints under flag+auth; runtime retriever wiring. |
| `src/agents/apiTypes.ts` | Knowledge/memory/evaluation summaries + request shapes. |
| `src/pages/studio/KnowledgePanel.tsx` | New. Studio-home panel: sources, ingest form, memories (compact). |
| `src/pages/studio/EvaluationPanel.tsx` | New. Studio-home panel: datasets/cases, run, pass rate, comparison. |
| `src/pages/studio/StudioPage.tsx` | Mount both panels on studio home below connections. |
| `server/db/010_connections.sql` | Unchanged (precedent: additive migrations only). |
| `src/tests/server/agentKnowledge.test.ts` | New. Schema, ingestion/quota, retrieval ranking + tenant isolation, memory TTL. |
| `src/tests/server/agentEvaluations.test.ts` | New. Run harness assertions, comparisons, publish gate. |
| `src/tests/server/agentKnowledgeRoutes.test.ts` | New. HTTP surface, AUTH negative matrix, no-content-in-audit assertions. |
| `src/tests/unit/knowledgePanels.test.tsx` | New. Panel interactions with fake server. |
| `scripts/studio-browser-checks.ts` | Legs: ingest a source (panel) → dataset/run evaluation shows pass rate. |
| checklist / current-state | WS-10 evaluation rows (mock core done, live blocked), §9 EVAL row, Plan 05 status. |

### Task 1: ADR + schema (migration 011)
- [ ] Write failing schema tests first (tables exist idempotently double-applied; FK RESTRICT; unique (source, chunk_index); unique memory (workspace, agent, key); run aggregates nullable until completed).
- [ ] ADR `knowledge-evaluation-decision.md`: lexical-only retrieval labelled; ingestion text/markdown/HTML-strip only (PDF/DOCX refused); quota constants; deterministic assertions (no LLM judge); comparison verdict semantics; digest-bound publish gate; memory widening; deferred live items (embeddings, 1 GB load test, suite entity, reviewer workflow).
- [ ] Migration 011 + drizzle mirror; manifest memory widening is Task 4, not here.
- Acceptance: schema tests green; migration idempotent under the double-apply harness.

### Task 2: Knowledge ingestion — sources, chunking, quotas, provenance
- [ ] RED tests: create/list/get/delete (soft) sources tenant-scoped; ingest markdown → deterministic chunks (paragraph merge, hard-cap split, SHA-256 each); HTML stripped to text; PDF/DOCX kinds refused typed; quota boundaries (bytes/chunk/source/workspace totals exact); delete excludes from retrieval; audit rows contain no document text.
- [ ] Implement `server/agents/knowledge.ts`: source CRUD, `ingestSource` (single transaction: status pending→ready, chunks replaced atomically on re-ingest), chunker, quota constants exported.
- Acceptance: quota + provenance + tenant tests green; `tsc` clean.

### Task 3: Lexical retrieval + runtime `retrieval` node
- [ ] RED tests: ranking (term frequency, chunk-index tie-break, limit constant); runtime node end-to-end (query templated from state, citations written to outputKey); missing/foreign/deleted source ⇒ node failure fail-closed; unwired retriever ⇒ failure, never silent empty success.
- [ ] Implement retriever port (`RuntimeDeps.retriever`, default DB lexical wired in routes) + runtime case; events carry hit count/ids only.
- Acceptance: retrieval via real runs green; cross-tenant retrieval returns failure not data.

### Task 4: Scoped memory — manifest widening, TTL store, run preload
- [ ] RED tests: old manifests still parse; `mode: 'scoped'` with/without ttl parses; store put/get/list/delete with expiry (expired ⇒ missing + lazy purge); viewer forbidden; cross-agent/workspace missing; startRun preloads `memory.<key>` only in scoped mode and never clobbers explicit inputs.
- [ ] Implement manifest widening (interface + zod + any parse goldens), memory repository in `knowledge.ts`, preload in `startRun` via injected loader (default DB).
- Acceptance: all existing manifest/template/compiler suites green unchanged; memory tests green.

### Task 5: Evaluation core — datasets, runs, assertions, comparisons
- [ ] RED tests: dataset/case CRUD tenant-scoped; run executes cases through simulation runtime against pinned profile version (approvals auto-decided), assertions deterministic (statusIs/outputContains/outputEquals/stateEquals/toolCalled), aggregates computed from stored results; comparison on identical fixtures yields improved/regressed/unchanged + case deltas; viewer forbidden; audit counts only.
- [ ] Implement `server/agents/evaluations.ts` incl. bounded advance loop over `advanceRun`.
- Acceptance: a failing-then-passing case pair proves metrics derive from real runs; comparison verdicts exact.

### Task 6: Publish pass-rate gate
- [ ] RED tests: null threshold ⇒ publish unaffected; threshold set + no qualifying run ⇒ refused `invalid`; latest run below threshold ⇒ refused; run pass-rate ≥ threshold but different manifest digest ⇒ refused; matching digest + passing ⇒ published. Route returns 422 with issue code.
- [ ] Implement gate inside `publishAgent` transaction (after revision check, before insert): digest via `manifestDigest`, latest completed run lookup joined to profile versions.
- Acceptance: gate tests green; all pre-existing publish suites unchanged.

### Task 7: API routes + AUTH negative matrix
- [ ] RED route tests: flag-off 404 pre-auth; 401 unauthenticated; 403 viewer mutations; 404 cross-tenant for every new id family; strict zod bodies (unknown keys 400); ingest/eval flows end-to-end over HTTP; response/audit bodies contain no document text beyond owner's samples.
- [ ] Implement endpoints in `routes.ts` (knowledge sources + ingest + delete; memories; datasets/cases; evaluation runs + results read; comparisons) + `apiTypes` shapes; wire default retriever in `runtimeFor`.
- Acceptance: route suite green; existing route suites unaffected.

### Task 8: Panels, browser legs, registers, ship
- [ ] RED UI tests (fake server): knowledge panel lists sources with status/chunk count, ingest form adds a ready source, delete hides it; evaluation panel creates dataset+case, runs evaluation against selected profile version, shows computed pass rate; honest simulation/lexical labelling; no secret/document text beyond owner input in DOM.
- [ ] Implement `KnowledgePanel` + `EvaluationPanel`, mount on studio home below connections, token-only CSS; browser legs (ingest via panel; dataset+case+run shows pass rate) in `studio-browser-checks.ts` (harness may seed profile snapshot via its own API).
- [ ] Registers: WS-10 evaluation rows → mock core done with evidence, live/vector/1GB rows `[!]`; §9 EVAL row; current-state Plan 05 section (rollback = flag off; rows inert).
- [ ] Full gate `npm run ci` + `verify:deploy` (production server); PR, CI green (incl. `frontend-browser`), merge.
- Acceptance: gates green locally and in CI; no live capability claimed anywhere.
