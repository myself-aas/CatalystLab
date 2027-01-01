# ADR: Execution profiles are immutable snapshots over published agent versions

Status: Accepted (Plan 03b, master annex A3 + A2 authority map).
Date: 2026-12-31.

## Context

Annex A3 requires an immutable execution profile per agent configuration:
identity (mutable) → versions (immutable snapshots of model, worker type,
published agent version + manifest digest, capability grants, config +
SHA-256). Runs must pin an exact profile version for reproducible replay.
Sequencing is decision MP-3 in `master-plan-checklist.md`.

## Decisions

1. **Authority (A2).** Profiles, versions, pins and run pins live in Supabase
   Postgres (`server/db/009_execution_profiles.sql`, drizzle mirror in
   `agentSchema.ts`), reached only through the parent agent's workspace
   membership — cross-workspace access answers 404, never 403.
2. **Snapshot source.** A profile version snapshots the agent's latest
   *published* version. Drafts can never be snapshotted, so a pin can never
   point at unpublished edits. `manifest_digest` is SHA-256 over canonical
   (key-sorted) JSON of `{manifest, grants}`; `config_sha256` covers the
   full snapshot config. Identical snapshots digest identically.
3. **Identity vs version.** Renaming a profile mutates identity only and
   never touches any version row or hash (PROFILE-01). Configuration edits
   create version N+1 transactionally (profile row locked, max+1 under
   `UNIQUE (profile_id, version)`); conflicts surface, never overwrite.
4. **Immutability is database-enforced.** `agent_profile_versions` carries
   the shared `reject_immutable_change()` trigger (004 precedent); the
   repository exposes no update/delete-version path. Pins are deletable and
   never cascade into versions.
5. **Soft delete.** Profiles get `deleted_at`; deleted identities disappear
   from lists and cannot gain versions or pins, but existing versions stay
   readable by id so pinned runs remain auditable.
6. **Run pinning.** `execution_runs.profile_version_id` + `manifest_digest`
   are nullable in this slice. A3's `NOT NULL` tightening is deferred to a
   backfill migration once every run can pin: existing runs and the legacy
   start path have no pin, and forcing one now would break them. Runs keep
   executing from their stored manifest snapshot; the pin is the
   reproducibility record. Blocked by: nothing technical — deferred pending
   the backfill + worker (Plan 03 runtime remainder).

   **Resolved 2027-01-01:** every run start now pins an immutable profile
   version. `runtime.startRun` honours an explicit pin (cross-agent pins
   rejected), else pins the agent's latest version, else auto-creates a
   "Default" profile v1 from the run's own manifest (audited) — so the
   legacy start path pins too. Migration `016` backfills history from
   existing versions and sets both columns `NOT NULL`;
   `npm run db:backfill-run-pins` covers agents whose runs predate every
   profile version (run before applying 016 there). Matches A3's
   "retained for the life of the tenant" requirement.
7. **Pin content.** MCP-server and skill pin sets are typed and stored empty
   in 03b; their content arrives with Plans 04 (connections) and 05
   (skills). Versions created now are superseded by later versions carrying
   real pins — history is never rewritten.
8. **Relation to `AgentVersion`.** Profile versions *reference* published
   agent versions (`agent_version` number + manifest digest) and the
   capability-grant snapshot; they do not replace `agent_versions` or its
   restore flow. The manifest schema does not change: profiles are a
   server-side domain beside agents, not manifest fields.
9. **Honest labels.** `worker_type = 'in-process-simulation'` and model
   fields copied from the manifest stub model. No live worker, model, MCP
   or skill claim is made by this slice; runs remain labelled `Simulation`.
10. **Pins purposes.** `ProfilePin.purpose ∈ {development, release,
    rollback, recovery}` (A10) enforced by a CHECK constraint; `release` is
    the deployable pin, `rollback` names the previous release.

## Consequences

- Rollback of profiles = `AGENT_STUDIO_ENABLED=false` hides endpoints and
  panels; rows remain for audit.
- Rejected alternative: storing profiles inside the manifest —
  `parseManifest` is closed-schema and pinned versions must outlive draft
  edits; a separate domain keeps the canonical manifest untouched.
