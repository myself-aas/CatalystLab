-- Phase 12 (form endpoint): submissions from a published app's own forms. Each row is one accepted POST.
-- Payload is the flat string fields as JSON, already validated by src/forms/submit.ts. Visitor data: it is personal
-- data and needs a retention rule and an owner read path before any app depends on it; neither is built here.
CREATE TABLE IF NOT EXISTS form_submissions (
  id TEXT PRIMARY KEY NOT NULL,
  app_id TEXT NOT NULL REFERENCES apps(id),
  form TEXT NOT NULL,
  payload TEXT NOT NULL,
  received_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_form_submissions_app_time ON form_submissions(app_id, received_at);
