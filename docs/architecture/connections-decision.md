# ADR: Connections store sealed references only; MCP drift quarantines, never rewrites

Status: Accepted (Plan 04 mock core, master WS-08 + annexes A2/A4/A10/A13).
Date: 2026-12-31.

## Context

WS-08 requires workspace-scoped connections (OAuth/OIDC, API key, MCP
servers), per-agent capability grants, and MCP tool pinning in execution
profile snapshots (A3). The roadmap sequences Plan 04 after the Plan 03
production runtime — which remains deferred for lack of an API host and
provider credentials. This ADR records the executable mock core shipped
now (migration `010_connections.sql`, drizzle mirror in `agentSchema.ts`)
and the decisions that keep live work blocked-but-safe rather than
simulated-as-live.

## Decisions

1. **Mock core, fail-closed live paths.** Provider operations run behind
   an adapter interface. The in-repo mock adapter (fixed
   `https://mock.invalid` endpoints, deterministic code→token mapping)
   implements the whole lifecycle in simulation. The live adapter
   factory throws `ProviderNotConfiguredError` unless real provider
   credentials exist in the environment — they do not in this
   deployment. Nothing live is claimed; UI copy says "Mock provider —
   no live connection" wherever a connection surfaces.
2. **Sealed references only.** Credential material is stored solely as
   the `src/crypto` AEAD envelope in `connections.secret_sealed`
   (`jsonb` object, database-enforced), sealed with a context bound to
   the row (`connection:<id>`; OAuth verifiers use `oauth-state:<id>`).
   Keys come from the env keyring (`DATA_KEY_*`); a missing keyring
   fails closed on every write path — there is no plaintext fallback.
   API summaries expose only `hasSecret: boolean`; ciphertext and
   plaintext never appear in responses, audit rows, logs, or exports.
3. **Tenancy.** Connections, MCP servers/tools and grants carry
   `workspace_id` and resolve through workspace membership; ids from
   another workspace answer 404, never 403 (MCP-01). Grants additionally
   bind an agent and its workspace must agree with the connection's.
   Every FK is `ON DELETE RESTRICT`: referenced rows cannot be deleted
   out from under grants, pins, or audit history.
4. **OAuth posture (A4).** PKCE S256 only (no plain). `state` and
   `nonce` are ≥128-bit random values stored hashed (`state_hash`
   unique), single-use via a `consumed_at` CAS stamp, expiring after
   ≤10 minutes. `redirect_uri` must match the registered value exactly.
   The code verifier is sealed at rest for the exchange and dies with
   the state row. Replay (second callback with the same code/state),
   expired state, foreign-workspace state and nonce mismatch are all
   rejected before any token is stored.
5. **SSRF posture (A10).** Every outbound endpoint URL passes
   `validateOutboundUrl`: https only, no URL credentials, no
   fragment-bearing endpoints, no `localhost`/trailing-dot hostnames,
   no literal private/loopback/link-local/reserved IPs (including
   decimal/octal-looking forms where parseable), and redirects are
   refused. The mock allowance (`https://mock.invalid`) is an injected
   test predicate, never compiled-in behaviour. **DNS-resolution
   pinning is deferred**: literal/name checks are the tested contract
   until an API host exists to own resolution (ledgered deferral).
6. **MCP discovery + drift (MCP-02…04).** Discovery stores each tool's
   schema with a canonical-JSON SHA-256 `schema_hash` (stable across
   key order). Re-discovery with an identical hash is a no-op; a
   changed hash sets that tool `quarantined` — it cannot be granted or
   pinned — until an explicit editor re-accept action records the new
   hash. Drift is never silently absorbed, and historical profile
   versions keep the hash they pinned.
7. **Grants deny by default; disconnect cascades.** No grant row ⇒ an
   agent resolves zero usable connections/tools. Disconnect flips the
   connection to `disconnected`, wipes `secret_sealed` (row nulled),
   revokes via the adapter exactly once, and grants to it resolve as
   suspended. Immutable profile versions are never rewritten — their
   `mcpPins` remain as historical records.
8. **Profile pin content (A3 completion).** New profile snapshots carry
   real `mcpPins: [{serverId, toolId, schemaHash}]` resolved from the
   agent's active grants (connected connection + active tool). Agents
   without grants keep the Plan 03b empty pin sets and digests.

## Deferred / blocked

- Live OAuth/provider registration and real MCP endpoints: blocked on
  provider registrations and an API host (Plan 03 runtime remainder).
- DNS-resolution pinning for SSRF defense-in-depth: deferred with the
  hosted runtime; see decision 5.
- Token refresh scheduling against live providers: the sealed-reference
  model supports it; activation waits on the live adapter.

## Addendum (Task 7, panel bridge)

The studio panel's Connect flow needs the mock provider's redirect
result (code+state) without navigating to `mock.invalid`. A mock-only
endpoint (`POST /connections/:id/oauth/mock-redirect`) resolves an
authorize URL through the mock adapter's `simulateRedirect`. It refuses
non-mock providers (`503`) and adapters without the mock bridge, and is
labelled as simulation everywhere it surfaces. It never touches the
live adapter path, which remains fail-closed. `mcp_servers.connection_id`
(backing connection) was added in Task 5 so grants can resolve tools
through connections; the column is nullable and additive.

## Consequences

- Sealed rows are inert while `AGENT_STUDIO_ENABLED=false` (no
  endpoints, no panel) — rollback is the flag, no data migration needed.
- Tests can prove the full negative matrix (SSRF, replay, revocation,
  drift, tenant bleed, no-secret-leak) without any network: adapters
  are injected and the mock provider is deterministic.
