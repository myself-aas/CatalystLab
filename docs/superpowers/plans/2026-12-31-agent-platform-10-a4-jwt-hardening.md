# Agent Platform 10 (A4): Supabase JWT verification via pinned JWKS (WS-08/11) Implementation Plan

**Goal:** Replace per-request `GoTrueClient.getUser()` network verification in `src/lib/serverAuth.ts` with local JWT verification against the project's published JWKS — pinned issuer (`<project origin>/auth/v1`), pinned audience (`authenticated`), pinned algorithms (ES256/RS256 only, never HS256/none), JWKS cached with expiry via `jose`'s `createRemoteJWKSet`, fail-closed on every error path. Spec A4: "Verify Supabase access JWT in Workers using trusted JWKS and fixed issuer/audience; cache JWKS with expiry and fail closed when validation cannot be established." The live project publishes an ES256 key at `/auth/v1/.well-known/jwks.json` (verified 2026-12-31), so asymmetric verification is available; the agents API mounts in Express today (Workers entry serves public routes only), and `jose` is runtime-agnostic across both.

**Architecture:** Interface unchanged (`verifySupabaseAccessToken(token) -> {uid, email} | null`, `supabaseOwnerId`); sole production caller `requireVerifiedOwner` untouched. Config gates unchanged (project URL via `supabaseProjectUrl`, public key required via `isPublicSupabaseKey`, token-equal-to-public-key rejected, token length bounds). Verification becomes: `jwtVerify(token, remoteJwks, { issuer, audience, algorithms })` → `sub` is the uid, `is_anonymous === true` rejected (today's getUser check becomes a claim check), `email` claim passed through when a string. JWKS fetched from `<origin>/auth/v1/.well-known/jwks.json` (public endpoint, no apikey header), cached per-origin (10 min) with kid-miss refetch cooldown — `jose` `createRemoteJWKSet` defaults made explicit. Any error (bad signature, expired, wrong iss/aud, alg confusion, JWKS outage, unknown kid) → `null` + warn log (no token material logged). One new dependency: `jose`.

**Spec:** Appendix A4 (identity/JWKS paragraph + negative-test list), checklist WS-08 JWT item + AUTH gate row. Live JWKS confirmed ES256 P-256 key (kid present). Anonymous-claim and email-claim semantics mirror the current getUser behavior exactly.

**Depends on:** Plan 09 merged (`745a562`). No schema change; no new env vars (existing `SUPABASE_URL`/`VITE_SUPABASE_URL` + publishable/anon key config reused verbatim).

**Exit gate:** `verifySupabaseAccessToken` accepts a correctly signed token from a stubbed JWKS and rejects: expired, wrong issuer, wrong audience, tampered payload, HS256/none alg confusion, anonymous claim, public-key-as-bearer, oversized/non-string tokens; fails closed with no fetch when unconfigured and when JWKS is unreachable; second verification reuses cached JWKS (one fetch). No production code path calls getUser or `/auth/v1/user`. Full CI + `verify:deploy` green.

## Global Constraints

- Fail closed everywhere: unconfigured, unreachable JWKS, unknown kid, any `jwtVerify` error → `null`.
- Pin, don't negotiate: issuer and audience are constants derived from the validated project origin; algorithms allowlist ES256/RS256 only.
- Never log token material; warn logs carry the error only.
- Keep the existing config gates (public-key requirement, secret-key rejection) — JWKS verification removes the need for the apikey during verify, not the need for a configured public project.
- No client-bundle impact: `serverAuth.ts` is server-only today; `jose` must not enter any browser chunk (bundle budget proves it).

## File Structure

| File | Change |
| --- | --- |
| `package.json` / `package-lock.json` | Add `jose` |
| `src/lib/serverAuth.ts` | JWKS verification via jose; interface + gates preserved |
| `src/tests/server/supabaseServerAuth.test.ts` | Rewritten around stubbed JWKS + real ES256 signing |
| `src/tests/server/supabaseSdkContract.test.ts` | Replaced by `supabaseJwksContract.test.ts` (fetch-url + cache contract) |
| checklist / current-state | WS-08 JWT item + AUTH row flipped; Plan 10 status |

### Task 1: plan + ledger + jose install
- [ ] This doc; SDD ledger; `npm i jose`; tsc clean baseline.
- Acceptance: `jose` in dependencies; `tsc --noEmit` exit 0.

### Task 2: JWKS verification + rewritten auth tests
- [ ] RED: rewritten tests (valid ES256 via stubbed JWKS; rejects expired/wrong-iss/wrong-aud/tampered/HS256/none/anonymous/key-as-bearer; no-config no-fetch fail-closed; JWKS outage fail-closed; Vite-env fallback; owner namespacing; cache single-fetch).
- [ ] `serverAuth.ts` implementation per sketch above.
- Acceptance: both auth suites green; grep shows no `getUser`/`GoTrueClient` in `src/lib/serverAuth.ts`; adjacent suites (requestGuards consumers, agent routes) unaffected.

### Task 3: registers + full CI + verify:deploy + ship
- [ ] Checklist WS-08 item `[x]` + AUTH row done; current-state Plan 10 section (incl. "in Workers" topology note: agents API mounts in Express today; verifier is Workers-compatible).
- [ ] `npm run ci` exit 0; production `verify:deploy` PASS; PR + CI + merge.
- Acceptance: exit gate above; no client bundle regression.

## Review Focus

1. Alg confusion: HS256 signed with public-key material, `none`, or cross-alg tokens must never verify (pinned `algorithms`).
2. Claim gaps: missing/empty `sub`, `is_anonymous` true, non-string email — mirror getUser semantics exactly.
3. Fail-open paths: JWKS fetch timeout/error, unknown kid after refetch, clock-skew tolerance silently widening exp checks.
4. Config regressions: secret/service-role key configs still rejected; token === public key still rejected; localhost-http dev URLs still work via `supabaseProjectUrl`.
5. Cache poisoning/expiry: per-origin cache keyed by validated origin only; expiry explicit (not infinite).
