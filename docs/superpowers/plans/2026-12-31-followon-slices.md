# Follow-on slices (Plan 09 inventory): PDF/DOCX, run idempotency, offline journey, browser matrices

Four queued code-only slices from the Plan 09 `[!]` disposition inventory, shipped as one PR with a commit per slice. **A** PDF/DOCX ingestion (WS-10), **B** generic server idempotency keys for run creation (IDEMP gate), **C** full offline reconciliation browser journey (OFFLINE gate; machinery exists — `useRevisionedAutosave` localStorage draft + retry/conflict UI — this slice proves it end-to-end in a real browser), **D** Firefox/WebKit browser matrices (BROWSER gate; Chromium-only evidence today).

## Slice A — PDF/DOCX ingestion (mock core)

- Kinds `pdf`/`docx` join text/markdown/html. Migration 014 widens the `knowledge_sources.kind` CHECK; drizzle `KnowledgeKind` + apiTypes union extended.
- Ingest contract: binary kinds carry `contentBase64` instead of `text` (zod discriminated union on `kind`; text branch unchanged, still text-required). Service decodes (strict base64 validation), quotas apply to decoded BYTES (1MB/source etc. unchanged), extraction failures → `invalid` outcome (422), valid-but-empty extraction (e.g. scanned PDF) → ready with 0 chunks.
- Extraction: `mammoth` (docx raw text) and `pdfjs-dist` legacy build (per-page text items joined), both lazily imported so server start doesn't pay for them; pdfjs `verbosity: 0`.
- Body size: binary ingest needs >256kb. `workspaceGuards` JSON step skips `…/knowledge-sources/:id/ingest` paths (other guards unchanged); the ingest route installs its own 2mb parser. Auth still precedes handling in the handler; the 2mb cap bounds the surface.
- Panel: binary kinds swap the textarea for a file input; file bytes → base64 → existing create+ingest flow.

Spike evidence (2026-12-31): mammoth extracted both fixture paragraphs; pdfjs-dist legacy extracted fixture text in Node 22 sandbox (one standard-font warning, silenced via verbosity 0).

## Slice B — generic idempotency keys for run creation (IDEMP)

- Migration 015: `execution_runs.idempotency_key` + partial unique index `(workspace_id, idempotency_key) WHERE idempotency_key IS NOT NULL`.
- `POST /:id/runs` accepts optional `idempotencyKey` (1–128 chars). Inside the existing advisory-locked tx (per-workspace serialization makes check-then-insert race-safe): same workspace+key+agent → replay existing run (200, no new row, no second audit); same key different agent → 409 `idempotency_conflict`. Fresh → 201 as today. No key → unchanged behavior.
- Threaded through `startRun`/`createRunRecord`. RunPanel sends a fresh key per Start click (double-submit protection at the API layer); deployments already had keys (Plan 08).

## Slice C — offline reconciliation journey (OFFLINE)

Browser leg in `scripts/studio-browser-checks.ts` (Chromium CI; no local browser claimed): go offline → edit agent name → autosave fails (Retry save banner, draft in localStorage) → reload page offline → edit retained, error re-surfaces → go online, bump server revision via API → Retry → 409 conflict banner → "Save my version" → Saved. Product code expected unchanged; leg fixes only if the journey exposes a real defect.

## Slice D — Firefox/WebKit matrices (BROWSER)

- Script: `STUDIO_BROWSER` env selects the Playwright engine (chromium default); forced-colors variant skipped on WebKit (unsupported there), run on Chromium+Firefox.
- CI: new `studio-browser-engines` job, matrix [firefox, webkit], fail-fast false, installs that engine `--with-deps`, builds, runs `audit:studio`. Existing Chromium job untouched.

## Files

| Area | Files |
| --- | --- |
| A | `server/db/014_knowledge_kinds.sql`, `agentSchema.ts`, `server/agents/knowledge.ts`, `server/agents/routes.ts`, `server/core/requestGuards.ts`, `src/agents/apiTypes.ts`, `src/pages/studio/KnowledgePanel.tsx`, tests (`knowledgeBinaryIngest` service+routes, panel) |
| B | `server/db/015_run_idempotency.sql`, `agentSchema.ts`, `server/agents/runRepository.ts`, `runtime.ts`, `routes.ts`, `RunPanel.tsx`, tests (run routes) |
| C | `scripts/studio-browser-checks.ts` only (unless leg exposes defect) |
| D | `scripts/studio-browser-checks.ts`, `.github/workflows/ci.yml` |
| Registers | checklist (WS-10 `[!]` split, IDEMP, OFFLINE, BROWSER rows), current-state Plan 11 section |

Exit gate: all four slices' tests green; full `npm run ci` + production `verify:deploy`; PR CI green incl. new engine jobs (or honest record if an engine-leg defect can't be fixed in-slice — recorded, not hidden). Not claimed: embeddings/live-eval/1GB load (still `[!]`), scanned-PDF OCR, concurrent same-key race beyond the workspace advisory lock.
