# Protocol adoption order decision (A5/A6)

Date: 2026-12-31 · Status: accepted · Scope: external protocol surface —
MCP, A2A, skills discovery, WebMCP, and discovery/metadata endpoints
(master plan A5/A6, DISC-01…04; depends on the A2 authority ADR and the
A7 trust-boundary probe matrix).

## Decision

Protocols are adopted in this order, each behind its own flag and each
landing mock-first. No protocol joins the default manifest surface until
its pilot evidence is reviewed; experimental protocols never gain
production dependence.

1. **MCP core first (WS-08).** The connection/MCP gateway core shipped
   in Plan 04: workspace connections, MCP server registration, tool
   discovery and re-acceptance, per-agent capability grants, and the
   SSRF-hardened outbound path (`/api/agents/mcp-servers*`,
   `server/agents/connections.ts`, `mcpGateway.test.ts`). Remaining
   `[!]` for this step is only live provider registrations (hosted
   endpoints + credentials), which ride the staging/credentials legs —
   the core contract does not change when they land.
2. **A2A pilot after MCP.** Agent-to-agent delegation is piloted only
   once the MCP core is stable, behind a dedicated flag, mock-first.
   Entry criteria: MCP exit-gate evidence stays green (SSRF, replay,
   revocation — Plan 04), and the pilot's trust boundary is added to the
   A7 probe matrix (schema digest, approval gates, SSRF validator)
   before any live peer is reachable.
3. **Skills-discovery index behind a flag (draft v0.2.0 semantics).**
   The index is read-only discovery metadata: it can advertise skills,
   it cannot execute them. Draft-semantics types carry the draft version
   in their payloads so a future revision is a migration, not a silent
   break.
4. **WebMCP experimental only.** No production surface depends on
   WebMCP. It may be prototyped behind a flag; adoption is revisited
   only after A2A pilot evidence exists.

## Discovery and metadata endpoints (DISC-01…04)

- **Shipped:** `robots.txt` (with `Sitemap:` reference) and the
  prerendered `sitemap.xml` basics, plus the public `manifest.webmanifest`
  and SEO head metadata on public pages.
- **Todo, sequenced after the A2A pilot design** (they advertise the
  protocol surface, and advertising before the pilot design freezes the
  wrong surface): OpenAPI document describing the agents API; Agent
  Card endpoint for published agents; metadata endpoints for templates
  and capabilities. Each lands with the same tenant-exposure review as
  the protocols themselves (public by design = intentionally public
  fields only, secrets never).

## Guardrails (apply per protocol, from A7)

- Every outbound call goes through `validateOutboundUrl` (SSRF matrix in
  `trustBoundaryProbe.test.ts`); every tool/skill payload is
  schema-digested before grant; approval gates are never bypassed by a
  protocol shortcut.
- Live registrations, peer endpoints, and indexes are `[!]` until
  hosted environments and credentials exist; mocks remain the default
  in every environment, including staging, until a protocol's pilot
  gate passes.
- Commerce protocols are **not** in this order: ACP/UCP/AP2/x402/MPP
  stay sandbox-only under MP-4/A8 regardless of pilot state elsewhere.

## Evidence

| Protocol / surface | State | Evidence |
|---|---|---|
| MCP core (registration, discovery, grants) | shipped (mock/live-capable core) | Plan 04; `mcpGateway.test.ts`; routes `/mcp-servers*` |
| Live MCP provider registrations | `[!]` credentials/hosted endpoints | staging + provider legs |
| A2A | pilot after MCP (this decision) | entry criteria above |
| Skills-discovery index | behind flag, draft v0.2.0 | this decision; lands with A2A pilot design |
| WebMCP | experimental only | this decision |
| robots/sitemap/metadata basics | shipped | `public/robots.txt`, prerender output |
| OpenAPI / Agent Card / metadata endpoints (DISC-01…04) | todo after A2A pilot design | this decision |
