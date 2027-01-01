# A2A pilot decision (D16, A5/A7)

Date: 2027-01-01 · Status: accepted (pilot) · Scope: agent-to-agent
delegation surface — Agent Cards and `message/send` — sequenced after
MCP per `protocol-order-decision.md`.

## Entry criteria (protocol-order decision)

1. **MCP core stable** — Plan 04 shipped (connections, grants, SSRF
   validator); its exit-gate tests (`mcpGateway`, `trustBoundaryProbe`)
   are green in the full suite. Met.
2. **Trust boundary in the A7 probe matrix before any live peer** —
   added with this slice: `trustBoundaryProbe.test.ts` now asserts the
   Agent Card allowlist (exact key sets, no secret-shaped fields) and
   the message-size/part caps. Met for the pilot; live peers remain
   gated on hosted environments and credentials (A5), which do not
   exist yet.
3. **Mock-first, behind a flag** — `A2A_PILOT=1` enables the two
   endpoints; anything else 404s. Default environment (including
   staging) is pilot-off. Met.

## Pilot scope (what ships)

- **Agent Card** — `GET /api/agents/:id/agent-card.json`, authenticated
  and member-only, only for agents with a published version
  (allowlist = published + membership). Fields: name, description,
  message URL, published version, protocol `0.3.0`, capabilities
  (streaming/push both false), text input/output modes, and skills
  derived from manifest tool ids + scopes. Drafts, configs, grants,
  digests, and secrets never appear.
- **`message/send`** — `POST /api/agents/:id/a2a/messages`, JSON-RPC
  2.0. Text parts only (≤8 parts, ≤4,000 chars each, ≤16,000 total)
  are concatenated and mapped to the agent's single trigger input;
  agents with zero trigger inputs accept an empty mapping, agents
  with more than one are rejected by the pilot. The run starts through
  the existing runtime (`startedBy = a2a:<userId>`, same active-run
  limit and advisory lock as the runs route) and advances one step
  inside the request, exactly like `POST /:id/runs`.
- **Delegated budget** — at most 10 A2A-originated runs per workspace
  per hour, counted from the run ledger (`startedBy LIKE 'a2a:%'`);
  excess returns JSON-RPC error `-32029`. There is no per-caller
  delegation token in the pilot: the authenticated user is the
  delegator, recorded on every run and audit row.
- **Trace propagation** — `params.metadata.traceparent` (W3C-shaped,
  strictly charset/length-checked) and `message.messageId` are
  recorded in the `a2a.message_received` audit row beside the run id.
  Derived OTLP traces consume the run ledger; joining the parent
  traceparent into span attributes is future work, recorded here so
  the propagation seam is explicit rather than lost.

## Explicitly out of pilot scope

Live peers and remote Agent Cards; `tasks/get`/streaming/push
notifications; multi-input agents; per-peer delegated credentials;
public (unauthenticated) cards. Each needs its own gate review —
especially tenant exposure: a public `.well-known/agent-card.json`
would advertise private workspaces, so the pilot card stays on the
authenticated agents path. D18 revisits the public location question.

## Errors

Protocol errors are JSON-RPC errors on HTTP 200 (`-32601` unknown
method, `-32602` invalid params, `-32004` agent unavailable — one
indistinguishable error for missing/unpublished/non-member so tenancy
is not leaked, `-32029` budget/limit). Authorization failures stay
platform-shaped: anonymous 401, viewer 403.

## Tooling note (G5)

No new dependency or external skill is adopted by this pilot (stdlib
+ existing stack only), so the find-skills verification loop has
nothing to shortlist. The installed-skills audit remains skipped
(`[SKILLS_AUDIT_SKIPPED]`, gate G0) and unchanged by this slice.
