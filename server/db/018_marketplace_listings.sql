-- Marketplace persistence leg (D7, WS-04/Plan 06 remainder). Additive
-- only; safe to rerun (migrate-db.mjs reruns every file), so every
-- statement is idempotent.
--
-- A listing pins one published agent version (source_agent_id +
-- source_version) offered through the workspace marketplace. Listings
-- flow draft → pending_review → approved/rejected (publisher-review:
-- a reviewer other than the publisher decides), and approved listings
-- can be withdrawn by the publisher. Cost disclosure is a snapshot
-- derived server-side from the pinned manifest at submit time
-- (consequential tools / model use / neither), so the UI never has to
-- guess and later catalog changes don't rewrite published listings.

CREATE TABLE IF NOT EXISTS public.marketplace_listings (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE RESTRICT,
  publisher_id text NOT NULL,
  source_agent_id text NOT NULL REFERENCES public.agents (id) ON DELETE RESTRICT,
  source_version integer NOT NULL CHECK (source_version >= 1),
  title varchar(120) NOT NULL,
  description text NOT NULL DEFAULT '',
  category varchar(60) NOT NULL DEFAULT 'General',
  status varchar(20) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending_review', 'approved', 'rejected', 'withdrawn')),
  cost_tier varchar(20) NOT NULL DEFAULT 'model'
    CHECK (cost_tier IN ('none', 'model', 'consequential')),
  uses_consequential_tools boolean NOT NULL DEFAULT false,
  cost_disclosure text NOT NULL DEFAULT '',
  reviewer_id text,
  reviewed_at timestamptz,
  review_note text NOT NULL DEFAULT '',
  submitted_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS marketplace_listings_agent_created_at_idx
  ON public.marketplace_listings (source_agent_id, created_at DESC);

CREATE INDEX IF NOT EXISTS marketplace_listings_workspace_status_idx
  ON public.marketplace_listings (workspace_id, status, updated_at DESC);

-- One live listing per pinned version: re-listing the same version
-- reuses the existing row (withdrawn/rejected rows may be resubmitted
-- or edited instead of duplicated).
CREATE UNIQUE INDEX IF NOT EXISTS marketplace_listings_one_live_per_version_idx
  ON public.marketplace_listings (workspace_id, source_agent_id, source_version)
  WHERE deleted_at IS NULL;
