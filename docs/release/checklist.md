# Release checklist

## Phase 4+ releases

- [ ] Before any Phase 4+ release, run the Supabase integration manually and record the successful GitHub Actions run URL and artifact in the release evidence. The live integration is opt-in because it needs a storage-scoped credential; passing offline CI or the local R2 suite is not a substitute.
  - Open [Supabase asset integration](https://github.com/myself-aas/CatalystLab/actions/workflows/supabase-assets-integration.yml), select the release ref, enter the Supabase project URL and use `1501` fixtures to exercise the list cap. The credential must remain in the Actions secret or an explicitly scoped manual input; never use a service-role key.
  - Verify `capReached: true`, `observedCap: 1500`, `repeatDeleteStatus: 400` (inner 404/`NoSuchKey`), and `cleanupVerified: true` in the JSON evidence. Reuse only an exact `__integration__/phase3/<UUID>/` fixture prefix; do not point it at published data.
  - Local dry-run (no credentials): `npm run test:assets:supabase -- --dry-run --files 1501`.
