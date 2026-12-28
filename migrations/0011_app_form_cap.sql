-- Phase 12 (form endpoint): the daily submission cap is a column, so it can differ per app. 200 is the default
-- (DEFAULT_FORM_DAILY_CAP in src/forms/submit.ts). The ceiling of 10,000 bounds D1 writes for any single app.
ALTER TABLE apps ADD COLUMN form_daily_cap INTEGER NOT NULL DEFAULT 200 CHECK (form_daily_cap BETWEEN 0 AND 10000);
