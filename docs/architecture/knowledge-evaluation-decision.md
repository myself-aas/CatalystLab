# Knowledge and evaluation decision (Plan 05, WS-10 mock core)

Status: adopted for the Plan 05 mock-core slice. Live-provider items are
deferred/blocked, not approximated.

## 1. Scope: executable core without ingestion infrastructure

Plan 05 delivers the deterministic core of roadmap Plan 05 (knowledge +
evaluation) against the in-process simulation runtime. No embeddings
service, vector index, document parsers beyond dependency-free text
handling, or LLM judge exists in this environment. Everything labelled
"simulation" behaves like simulation; nothing is presented as live
retrieval or model-graded quality.

## 2. Knowledge ingestion (text/markdown/HTML-strip only)

- Accepted kinds: `text`, `markdown`, `html`. HTML becomes text by
  stripping tags and decoding a small fixed entity set; scripts/styles
  content is dropped with their tags. `pdf`/`docx` are refused with a
  typed error — no parser dependencies are added silently.
- Chunking is deterministic: split on blank lines, merge short
  paragraphs up to ~900 characters, hard-split longer paragraphs on
  whitespace boundaries. Each chunk stores its SHA-256 (`content_hash`)
  and `chunk_index` for provenance; citations are `sourceId:chunkIndex`.
- Ingestion is one transaction: re-ingesting a source atomically
  replaces its chunks and flips status `pending → ready`. Sources are
  soft-deleted (`deleted_at`); deleted sources never retrieve.
- Quotas are hard, server-side, and checked before insert:
  per-source bytes, chunks per source, sources per workspace, and total
  bytes per workspace (constants exported from `knowledge.ts`).
  Over-quota writes store nothing. The roadmap's literal 1 GB ingestion
  test is host/storage work and stays blocked; the quota *rules* are the
  tested contract here (decision recorded in the plan ledger).
- Audit rows carry ids/counts/statuses only — never document text.

## 3. Retrieval is lexical, behind a port

- The runtime `retrieval` node executes through an injected retriever
  (`RuntimeDeps.retriever`). The wired default is lexical: lowercase
  alphanumeric tokenization, per-term occurrence scoring capped per
  term, ties broken by chunk index, top-N (constant 3) returned as
  numbered citations into node state.
- Fail-closed: missing/foreign/deleted source, or an unwired retriever,
  fails the node — never a silent empty success and never the
  `kb.search` mock tool (a distinct mechanism kept for tool nodes).
- Embeddings/vector search remain blocked on an embeddings provider and
  index infrastructure; the lexical scorer is labelled as such in UI.

## 4. Scoped memory (additive manifest widening)

`memory.mode` gains `'scoped'` plus optional `ttlSeconds` (default
86400s when absent). Stored manifests without the field parse
unchanged; templates/compiler keep emitting `mode: 'none'`.
Memories are rows keyed (workspace, agent, key) with optional expiry;
expired rows read as absent and are purged lazily. At run start in
scoped mode, non-expired entries preload into state at flat keys
`memory.<key>` without clobbering explicit run inputs.

## 5. Evaluation: deterministic assertions, computed metrics

- A dataset is an agent-scoped fixture set; cases carry run `input`
  (string map, matching runtime state) and `expectations`
  (`statusIs`, `outputContains`, `outputEquals`, `stateEquals`,
  `toolCalled`). No LLM judge exists; every assertion is a pure
  predicate over the stored run record and its events.
- A run pins one dataset and one exact profile version, executes each
  case through the simulation runtime (approval nodes auto-decided by
  the run starter), and stores per-case results. `pass_rate` is always
  computed from stored results at completion (`passed/total`), never
  accepted from clients (WS-10: no fabricated metrics). Runs and
  results are labelled simulation in API and UI.
- Comparisons execute baseline and candidate profile versions on the
  *same* case set and record pass-rate delta plus improved/regressed
  case ids; verdict ∈ {improved, regressed, unchanged} is computed
  from those numbers. `reviewer_id` stays null until a human-approval
  workflow exists; the human gate today is the publish decision.
- No `EvaluationSuite` entity in v1: datasets are the suites. The
  shipped manifest carries only `evaluation.minPassRate` (Plan 01), and
  Plan 05 keeps that shape.

## 6. Publish gate is digest-bound and fail-closed

When `manifest.evaluation.minPassRate` is non-null, `publishAgent`
requires the *latest* completed evaluation run for the same agent to
meet the threshold, where the run's pinned profile version must have
snapshotted a manifest equal to the draft being published — compared
with the top-level `evaluation` block removed from both sides. No
qualifying run ⇒ refusal (`invalid`/`evaluation_gate`, HTTP 422) —
editing the draft after evaluating cannot launder an old pass, and a
later weaker run supersedes an earlier pass. The `evaluation` block is
excluded from the comparison because profile versions snapshot only
published manifests: arming the threshold is itself a draft edit, and
the workflow is publish → snapshot → evaluate → arm threshold →
publish. Null threshold ⇒ gate inert (all shipped templates),
preserving Plan 01–04 publish semantics exactly.

## Deferred / blocked

- Embeddings/vector retrieval and reranking (provider + index infra).
- PDF/DOCX parsers (dependencies + format fixtures).
- Literal 1 GB ingestion load test and hosted storage quotas (host).
- LLM-as-judge scoring and live-model evaluation runs (credentials).
- EvaluationSuite entity + threshold-per-suite binding (schema decision).
- Reviewer workflow on comparisons (`reviewer_id` reserved).
- ProfilePin `evaluation` purpose rename (Plan 03b purpose set stands;
  runs reference profile versions by FK).
- Scheduled memory expiry sweeps (lazy purge is the v1 contract).

## Consequences

- Sealed/inert rollback: `AGENT_STUDIO_ENABLED=false` removes every
  Plan 05 endpoint; knowledge/evaluation rows stay in Postgres unused.
- Tests prove the full negative matrix (quota, tenant bleed, fail-closed
  retrieval, gate laundering, fabricated-metric absence) with no network.
