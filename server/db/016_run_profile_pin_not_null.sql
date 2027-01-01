-- Mandatory run profile pins (D4; ADR ruling 6 resolved).
--
-- execution_runs.profile_version_id / manifest_digest become NOT NULL:
-- the runtime now resolves or auto-creates a profile pin for every run
-- (server/agents/profiles.ts resolveOrCreateRunPin), and this migration
-- backfills history:
--   1. Runs whose agent already has profile versions pin the agent's
--      most recent version (created_at desc, version desc) — done here.
--   2. Agents whose runs predate every profile version need the
--      application backfill first (it creates a Default profile v1 with
--      TypeScript-canonical digests):  npm run db:backfill-run-pins
--      The SET NOT NULL below then fails loudly if that step was skipped
--      on a database that already has legacy rows. Fresh databases have
--      no runs yet and pass trivially.
-- Safe to rerun (scripts/migrate-db.mjs reruns every file): the UPDATEs
-- only touch NULL rows and SET NOT NULL is idempotent.

UPDATE public.execution_runs AS r
SET profile_version_id = pv.id,
    manifest_digest = pv.manifest_digest
FROM public.agent_profile_versions AS pv
JOIN public.agent_profiles AS p
  ON p.id = pv.profile_id
WHERE r.profile_version_id IS NULL
  AND p.agent_id = r.agent_id
  AND pv.id = (
    SELECT pv2.id
    FROM public.agent_profile_versions AS pv2
    JOIN public.agent_profiles AS p2
      ON p2.id = pv2.profile_id
    WHERE p2.agent_id = r.agent_id
    ORDER BY pv2.created_at DESC, pv2.version DESC
    LIMIT 1
  );

UPDATE public.execution_runs AS r
SET manifest_digest = pv.manifest_digest
FROM public.agent_profile_versions AS pv
WHERE r.profile_version_id = pv.id
  AND r.manifest_digest IS NULL;

ALTER TABLE public.execution_runs
  ALTER COLUMN profile_version_id SET NOT NULL;

ALTER TABLE public.execution_runs
  ALTER COLUMN manifest_digest SET NOT NULL;
