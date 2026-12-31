-- Slice A (follow-on slices): widen knowledge_sources.kind to admit the
-- binary document kinds 'pdf' and 'docx' (WS-10 PDF/DOCX parsers). The
-- constraint added inline by 011 is named knowledge_sources_kind_check by
-- Postgres; drop-if-exists keeps this migration idempotent under the
-- double-apply test harness.

ALTER TABLE public.knowledge_sources
  DROP CONSTRAINT IF EXISTS knowledge_sources_kind_check;

ALTER TABLE public.knowledge_sources
  ADD CONSTRAINT knowledge_sources_kind_check
  CHECK (kind IN ('text', 'markdown', 'html', 'pdf', 'docx'));
