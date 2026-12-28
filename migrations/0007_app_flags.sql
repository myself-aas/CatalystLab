-- Phase 5 app flags. spa is the rendering mode (client-routed shell), independent of category.
-- Existing rows get a default from category; new rows are set at registration.
ALTER TABLE apps ADD COLUMN spa INTEGER NOT NULL DEFAULT 0 CHECK (spa IN (0, 1));
UPDATE apps SET spa = 1 WHERE category IN ('spa', 'data_app', 'gated', 'integration', 'ai');
