# Agent Platform 04: Connections and MCP Gateway — Mock Core (master WS-08) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans with superpowers:test-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the executable core of roadmap Plan 04 / master WS-08 without live provider registrations: a workspace-scoped connection registry (OAuth/OIDC + API-key + MCP kinds) storing **sealed credential references only**, a PKCE (S256) OAuth flow against a mock provider adapter with single-use state/nonce and replay rejection, an SSRF-hardened URL validator for every outbound endpoint, a mock MCP gateway (discovery, canonical tool-schema hashes, drift quarantine), per-agent connection grants (deny by default), and real MCP pin content flowing into Plan 03b profile snapshots (`config.mcpPins`). All live-provider paths fail closed with explicit "not configured" errors — nothing is simulated-as-live.

**Architecture:** New server domain `server/agents/connections.ts` beside profiles, over migration `010_connections.sql` (additive/idempotent): `connections` (workspace-scoped identities, status, scopes, `secret_sealed jsonb` envelope, never returned by the API), `oauth_states` (hashed state/verifier, single-use, expiring), `mcp_servers` (endpoint, transport, trust status), `mcp_tools` (schema jsonb + `schema_hash`, status incl. `quarantined`), `agent_connection_grants` (agent + connection + optional tool allowlist; deny by default). Secrets seal/open via the existing `src/crypto` AES-GCM envelope with a server keyring from env (`DATA_KEY_*`); missing keys fail closed — there is no plaintext fallback and no secret material in responses, logs, audits, or exports (asserted by tests). Outbound calls go through provider adapters: a deterministic **mock** adapter (in-repo) implements authorize/token/revoke/discover; a `live` adapter factory throws `ProviderNotConfigured` unless env credentials exist (they do not in this environment). Every endpoint URL passes `validateOutboundUrl` (https-only, no credentials in URL, no literal private/loopback/link-local IPs, no `localhost` names except an explicit test-only mock allowance injected by tests, redirect refusal). MCP discovery stores canonical-JSON SHA-256 `schema_hash` per tool; re-discovery with a changed hash quarantines the tool (status `quarantined`, grants to it suspended at resolve time) until a human re-accepts. Profile snapshots gain `mcpPins: [{serverId, toolId, schemaHash}]` from the agent's active grants — non-empty exactly when grants exist; agents without grants keep the Plan 03b empty-pin digests.

**Tech Stack:** TypeScript 6, Express (existing agents router), drizzle-orm over PGlite/Postgres, WebCrypto (`src/crypto`), Vitest 5 (`// @vitest-environment node`). No new dependencies; no real network in tests (adapters injected).

**Spec:** `docs/CatalystLab Technical Specification.md` WS-08, A2 authority (connections/grants → Supabase Postgres vault references), A4 (PKCE S256, exact redirects, state/nonce, refresh/revoke), A10 contracts (MCPServer/MCPTool/AgentCapabilityGrant), A13 MCP-01…04 / AUTH-01…04. Roadmap Plan 04 exit gate (SSRF, replay, revocation tests; no secret in browser/logs/exports) — met for the mock core; live-provider evidence stays blocked on registrations.

**Depends on:** Plans 01–03b + WS-04 merged (tenancy, profiles with typed-but-empty MCP pins, mock tool catalog). Flag: everything behind `AGENT_STUDIO_ENABLED` + auth; cross-workspace 404.

**Exit gate:** SSRF validator tests (scheme/IP/credential/redirect cases); replay test (second callback with same code/state rejected, state single-use); revocation test (disconnect seales-out, grants suspended, tokens unusable); no-secret-leak tests (response bodies + audit rows contain no secret material); drift quarantine test; PROFILE pin content test (grant → snapshot carries `mcpPins` with schema hashes; no grant → empty, digest unchanged from 03b behavior); connections panel browser leg in CI. Live OAuth/MCP against real providers explicitly **not** claimed.

## Global Constraints

- Secret material never leaves the server: API responses expose only `secretRef` presence (`hasSecret: boolean`), never ciphertext or plaintext; audit details carry ids/status only.
- Sealing fails closed: without a configured keyring the connections domain returns a server error on write paths (never stores plaintext, never silently succeeds).
- OAuth: PKCE S256 only (no plain), state ≥128-bit random stored hashed, nonce echoed+verified at callback, `redirect_uri` exact-match against the registered value, states single-use + ≤10 min expiry, token exchange only via adapter.
- SSRF: https only (except injected mock allowance in tests), no URL credentials, no private/loopback/link-local/reserved literal IPs, no trailing-dot/localhost hostnames, ≥1 redirect refused. DNS-resolution pinning is out of scope and ledgered (no API host); literal/name checks are the tested contract.
- Drift: changed `schema_hash` ⇒ tool `quarantined`; quarantined tools cannot be granted or pinned; re-accept requires an explicit editor action (new CAS endpoint) — never automatic.
- Grants deny by default: no grant row ⇒ no connection usable by an agent; viewer role cannot mutate; cross-workspace ids 404.
- Disconnect cascade: status `disconnected`, sealed secret wiped (row nulled), grants to it resolve as suspended, profile pins referencing its tools remain as historical records (immutable versions are never rewritten).
- UI: tokens only, labelled controls, honest "Mock provider — no live connection" labelling; nothing in the browser renders secret material.

## Review Focus

1. Secret leak: any response/log/audit/export containing plaintext token, verifier, or ciphertext — grep-level + assertion tests on serialized bodies.
2. Replay: callback twice with same code/state; expired state (>10 min); state from another workspace/user; nonce mismatch — all rejected, tokens never stored.
3. SSRF bypasses: `http://`, `https://169.254.169.254/`, `https://user:pass@host`, `https://localhost@evil`, decimal/octal IP forms if parseable, redirect-to-private — validator unit tests.
4. Drift laundering: re-discovery silently updating a pinned tool's hash (must quarantine; pinned profile versions keep the old hash as history).
5. Tenant bleed: connection/MCP/grant ids from workspace A resolved under workspace B or another agent — 404 everywhere (MCP-01).

## File Structure

| File | Change |
| --- | --- |
| `docs/architecture/connections-decision.md` | New ADR: mock-core scope, sealing, SSRF posture, drift policy, live deferrals. |
| `server/db/010_connections.sql` | New. `connections`, `oauth_states`, `mcp_servers`, `mcp_tools`, `agent_connection_grants`. |
| `server/db/agentSchema.ts` | Drizzle mirror for the five tables. |
| `server/agents/secrets.ts` | New. Keyring from env (fail-closed), seal/open wrappers with row-bound context. |
| `server/agents/outboundUrl.ts` | New. `validateOutboundUrl` + tests. |
| `server/agents/connections.ts` | New. Connection/MCP/grant repositories + outcomes (tenancy via workspace membership through parent agent where agent-scoped). |
| `server/agents/providerAdapters.ts` | New. `ProviderAdapter` interface, deterministic mock adapter, live factory that fails closed unconfigured. |
| `server/agents/profiles.ts` | Snapshot gains real `mcpPins` from active grants (injectable resolver; default empty for back-compat). |
| `server/agents/routes.ts` | Connection/MCP/grant endpoints under existing flag+auth; profile-accurate outcome copy reuse. |
| `src/agents/apiTypes.ts` | Connection/MCP/grant summaries + request shapes (no secret fields). |
| `src/pages/studio/ConnectionsPanel.tsx` | New. Studio-home panel: add mock connection, connect/disconnect, MCP servers + tool hashes/quarantine badge, grant toggle per agent (compact). |
| `src/pages/studio/StudioPage.tsx` / `AgentList.tsx` | Mount panel on studio home. |
| `src/tests/server/agentConnections.test.ts` | New. Schema, sealing fail-closed, lifecycle, grants, tenant isolation. |
| `src/tests/server/agentConnectionRoutes.test.ts` | New. HTTP surface, AUTH negative matrix, no-secret-in-body assertions. |
| `src/tests/server/mcpGateway.test.ts` | New. Discovery hashes, drift quarantine, SSRF validator, replay. |
| `src/tests/unit/connectionsPanel.test.tsx` | New. Panel interactions with fake server. |
| `scripts/studio-browser-checks.ts` | Leg: create mock connection → connect → disconnect in studio home. |
| checklist / current-state | WS-08 statuses (mock core done, live blocked), §9 MCP/AUTH updates. |

### Task 1: ADR + schema

**Files:** ADR, `server/db/010_connections.sql`, `server/db/agentSchema.ts`, schema tests in `agentConnections.test.ts`

- [ ] Write failing schema tests first: tables exist after double-apply; FK restrict behaviors; `connections.secret_sealed` accepts envelope jsonb, rejects non-object; MCP tool unique (server, tool name); grant unique (agent, connection).
- [ ] Write ADR (mock-core scope, sealing context binding `connection:<id>`, SSRF posture + DNS deferral, drift policy, disconnect cascade, live deferrals) and migration mirroring 004/009 conventions; extend drizzle schema.
- Acceptance: schema tests green; existing suites still pass on double-applied schema.

### Task 2: Sealed secrets + connection lifecycle

**Files:** `server/agents/secrets.ts`, `server/agents/connections.ts`, tests

- [ ] Write failing tests first: seal/open round-trip with test keyring; tampered envelope and wrong context both fail closed (`SecretOpenError`); missing keyring → write path errors (no plaintext stored — assert row absent/secret null); create/list/get/disconnect lifecycle (disconnect wipes `secret_sealed`, status flips); duplicate active label per workspace → conflict; cross-workspace → missing; viewer mutate → forbidden.
- [ ] Implement keyring-from-env (fail-closed), repository with `Outcome`, audit inserts (ids/status only).
- Acceptance: repository tests green; serialized summaries contain no secret fields (assert keys).

### Task 3: SSRF validator + PKCE mock OAuth (begin/callback/replay/revoke)

**Files:** `server/agents/outboundUrl.ts`, `server/agents/providerAdapters.ts`, `connections.ts` (oauth fns), tests

- [ ] Write failing tests first: URL validator rejects http, private/loopback/link-local literals, credentials-in-URL, localhost names, fragment-bearing endpoints; accepts public https (mock allowance only via injected predicate in tests). OAuth: begin returns authorize URL with S256 challenge + state; callback with wrong/expired/replayed state rejected and stores nothing; callback with mismatched nonce rejected; happy path stores sealed tokens and marks connection `connected`; second callback with same code+state rejected (replay); revoke/disconnect calls adapter once and wipes secrets.
- [ ] Implement adapter interface + deterministic mock (fixed authorize/token endpoints on `https://mock.invalid`, code→token mapping), live factory throwing `ProviderNotConfiguredError`, oauth state rows (hash-stored, single-use via consumed_at CAS, expiry), PKCE helpers (`node:crypto`).
- Acceptance: MCP/AUTH test files green for these cases; no real network attempted in tests.

### Task 4: MCP gateway — discovery, schema hashes, drift quarantine

**Files:** `connections.ts` (mcp fns), `providerAdapters.ts` (discover), tests

- [ ] Write failing tests first: register MCP server (endpoint validated); discovery stores tools with canonical sha256 hashes (stable across key order); re-discovery with identical schemas = no-op; changed schema ⇒ that tool `quarantined`, others untouched, grant resolution excludes it; re-accept endpoint (editor-only) restores `active` with new hash recorded in audit; cross-workspace server id → missing (MCP-01).
- [ ] Implement discovery via adapter (mock returns declared tool set), canonical stringify reuse from `profiles.ts`, quarantine transitions, audit rows.
- Acceptance: drift + tenant tests green.

### Task 5: Agent grants + profile MCP pin content

**Files:** `connections.ts` (grants), `profiles.ts`, tests in both suites

- [ ] Write failing tests first: no grant ⇒ agent resolves zero usable connections/tools (deny by default); grant create/list/revoke scoped by agent+workspace; snapshot with an active grant pins `mcpPins:[{serverId,toolId,schemaHash}]` and its `config_sha256` reflects them; snapshot without grants keeps empty pins and the same digest as a pre-grant snapshot of identical config; quarantined tool excluded from new pins; disconnect after grant ⇒ resolve suspended, historical pinned version unchanged.
- [ ] Implement grant repository + snapshot pin resolution (profile repo gains an injected/async pin resolver defaulting to empty; routes wire the real one).
- Acceptance: PROFILE pin-content tests green; all 03b profile suites still pass unchanged.

### Task 6: API routes + AUTH negative matrix

**Files:** `server/agents/routes.ts`, `src/agents/apiTypes.ts`, `agentConnectionRoutes.test.ts`, `connectionsPanel` types groundwork

- [ ] Write failing route tests first: flag-off 404 (before auth); unauthenticated 401; viewer mutations 403; cross-tenant 404 (AUTH-01…04 formalized: no-token, wrong-workspace, viewer-write, unknown-id); create connection (mock) 201 with no secret fields in body; begin-connect returns mock authorize URL; callback happy path; disconnect 204; MCP register/discover/quarantine-badge payloads; grant CRUD; strict zod bodies (unknown keys 400, secret-looking keys in requests rejected).
- [ ] Implement routes delegating to Tasks 2–5, shared types without secret fields.
- Acceptance: route suite green; existing agents suites unaffected.

### Task 7: Studio Connections panel + browser leg

**Files:** `src/pages/studio/ConnectionsPanel.tsx`, mount in studio home, CSS, unit tests, `scripts/studio-browser-checks.ts`

- [ ] Write failing UI tests first (fake server): panel lists connections with honest mock labelling; Add mock connection → appears; Connect → status connected; Disconnect → disconnected; MCP server row shows tool count + quarantine badge when flagged; no secret text anywhere in the DOM.
- [ ] Implement panel (SWR + workspaceMutation patterns), mount on studio home below templates.
- [ ] Browser leg: add mock connection, connect, disconnect on studio home in pointer + keyboard variants.
- Acceptance: UI tests green; `check:colors` 0/0; leg green in CI (or recorded honestly).

### Task 8: Registers and ship

**Files:** checklist + current-state

- [ ] Update WS-08: mock core done with evidence pointers; live OAuth/MCP/DNS-pinning remain `[!]` blocked on provider registrations/host; §9 AUTH/MCP rows updated; current-state Plan 04 section (rollback = flag off hides endpoints/panel, sealed rows inert).
- [ ] Full gate `npm run ci` + `verify:deploy`; PR, CI green, merge.
- Acceptance: gates green locally and in CI; no live capability claimed anywhere.
