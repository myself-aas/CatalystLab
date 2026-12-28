-- Phase 13: a version built from a template is gated against that template's declared budgets at activation.
-- NULL means the version was not built from a template, and the publish gate does not apply to it.
ALTER TABLE versions ADD COLUMN template_id TEXT;
