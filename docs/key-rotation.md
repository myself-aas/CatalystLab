# Key rotation — data keys and session signing

Status: **implemented and tested locally** (`src/crypto/*`, `src/auth/session.ts`, `src/tests/unit/crypto.test.ts`). No Worker reads these keys yet, no D1 table stores sealed secrets yet, and no secret is provisioned in any environment. The first consumer (Phase 9+ connectors) adds the table and provisions the secrets in its own deploy.

## What exists

| Name | Where | Purpose |
|---|---|---|
| `DATA_KEY_<n>` | Wrangler secret | base64 of 32 random bytes (AES-256-GCM). Generate with `openssl rand -base64 32`. |
| `DATA_KEY_CURRENT` | Wrangler variable or secret | Version used for new writes. Must name a loaded `DATA_KEY_<n>`. |
| `SESSION_SIGNING_KEY` | Wrangler secret | base64 of at least 32 random bytes; HMAC-SHA256 for control-plane session JWTs. |

Envelope (stored as JSON): `{ "v": 1, "kv": <key version>, "iv": <12 bytes b64>, "ct": <b64>, "tag": <16 bytes b64> }`. The context string (for example `app:<id>:token`) is authenticated as AAD, so an envelope cannot be moved to another row. Every open failure returns the same error. No plaintext, key or token is logged or placed in an error message; a test asserts this.

Session tokens are HS256 JWTs with `iss=catalystlab`, `aud=api.catalystlab.tech`, and a lifetime of at most one hour (default 15 minutes). The browser cookie is `__Host-clab_session` with `Secure; HttpOnly; SameSite=Strict; Path=/` and **no `Domain` attribute**.

## Rotating a data key (`key_version`)

Rule: **keep the key version readable until no envelope references it. Revert the writer, never the reader.**

1. **Add the new key without changing the writer.** `wrangler secret put DATA_KEY_<n+1>` and deploy so every reader holds both keys. `DATA_KEY_CURRENT` is still `<n>`.
2. **Move the writer.** Set `DATA_KEY_CURRENT=<n+1>` and deploy. New seals use `kv=<n+1>`; existing `kv=<n>` envelopes still open.
3. **Re-seal old rows** (`kv < n+1`) by opening and sealing again. This job belongs to the first consumer; it is not built yet.
4. **Verify.** Count envelopes that still reference `kv=<n>`. Do not continue until the count is zero.
5. **Retire the old key** only after step 4: remove `DATA_KEY_<n>`. Removing it earlier makes every `kv=<n>` row unreadable, and there is no recovery.

**Rollback:** set `DATA_KEY_CURRENT` back to `<n>`. Do not remove any loaded key during rollback.

The local test `keeps v1 ciphertext readable after rotating to v2` runs steps 1–2 and checks that v1 still opens. The test `cannot open ... after v1 is removed` documents why step 5 must wait.

## Rotating the session signing key

`SESSION_SIGNING_KEY` is a single key with no `kid` yet. Rotating it **signs out every session** immediately. That is acceptable at the current scale; adding `kid` support is a deliberate later change, not a silent one.

## Rules

- Never log, return or store plaintext secrets, tokens or key material outside Wrangler secrets.
- Never set a `Domain` attribute on any session or platform cookie.
- Never accept an unsigned or non-HS256 session token. `alg: none` is rejected by test.
- Session lifetime is capped at one hour in code, regardless of the requested TTL.
