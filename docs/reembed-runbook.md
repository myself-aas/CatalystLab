# Runbook: changing the library embedder

Status: procedure only. No code exists for it, and none is needed until the first real change.

## When this applies

The embedder changes (for example `hashing-256` to `workers-ai-bge-small-en-v1.5`, or a new model version) **and** `artifacts` already holds rows.

If `artifacts` is empty, do nothing. Captures under the new embedder simply start the library.

## Where the embedder is recorded

Each row in `artifacts` holds one `embedding` BLOB. The embedder that produced it is in `provenance` as JSON: `json_extract(provenance, '$.embedder')`. Candidate lookups filter on that value (`src/library/d1Ingest.ts`), so vectors from different models are never compared.

## Why it is not a correctness problem

Because of that filter, a change of embedder cannot merge a new section into an old, incomparable vector. Rows written under the old embedder are simply not candidates under the new one.

What is lost without a re-embed is only **deduplication across the change**: a section captured under the new embedder will not be recognised as a variant of an identical one captured under the old. That is a cleanup, not a safety issue.

## Procedure, when it is needed

1. Confirm the new embedder's `name`, `dimensions` and `similarityThreshold` (`src/library/embed.ts`). The threshold is a property of the embedder and must be recalibrated, not copied.
2. Count rows per embedder: `SELECT json_extract(provenance, '$.embedder') AS embedder, COUNT(*) FROM artifacts GROUP BY embedder;`
3. Back up first: export `id, embedding, provenance` for the rows to be changed.
4. For each `status = 'active'` row, compute the new embedding from the same skeleton text (`embeddingText` in `src/library/ingest.ts`) and update `embedding` and `provenance.embedder` in place. The row id does not change.
5. Verify on a sample: a known duplicate pair must merge under the new threshold, and a known distinct pair must not.
6. Cut over by switching the embedder binding. Rows not re-embedded stay in the table, inert under the new filter.

## Not covered

- Re-embedding changes `artifacts` rows, which are what the scrubber promised was clean. Only the `embedding` and `provenance.embedder` fields change; the skeleton and body must not. Check that in step 4.
- Deleting unmigrated rows is a separate decision, after the cutover has run for a while.
