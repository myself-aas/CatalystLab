# WebMCP decision (D19)

Date: 2027-01-01 · Status: accepted · Scope: WebMCP
(`navigator.modelContext`) as a browser-agent tool surface.

## Decision

**WebMCP stays experimental-only. No production surface may depend
on the Chrome early-preview API.** This restates
`protocol-order-decision.md` rule 4 as an enforceable boundary and
adds the contained spike the D19 item allows.

## Why

- The WebMCP surface is a Chrome **early preview**: API shape,
  security model, and availability can change or disappear without a
  stable-version commitment. A production dependency would be a
  silent breakage risk on every core function it touches.
- Nothing in the platform needs it: browser agents already reach the
  control plane through the authenticated agents API (and, in the
  D16 pilot, A2A). WebMCP would duplicate that surface for one
  browser family.
- Protocol-order rule 4 sequences WebMCP adoption after A2A pilot
  evidence. The D16 pilot evidence now exists, but it evidences the
  *server-side* delegation path; it says nothing about a browser EP
  API's stability. The binding constraint is preview status, and it
  still binds.

## The spike (what is allowed)

`src/lib/webmcpSpike.ts` is the only permitted WebMCP code:

- Structural feature detection of `navigator.modelContext.registerTool`.
- Registration requires **all three**: build flag
  `VITE_WEBMCP_SPIKE=1`, the preview API present, and an explicit
  `enableWebmcpSpike()` call (the consent gesture belongs to the
  caller; nothing calls it in production).
- The single registered tool is read-only and static
  (`catalystlab.capabilities`): no network, no mutation.
- The module is imported by **nothing** in production code, so it
  does not ship in the bundle. A ratchet test
  (`webmcpSpike.test.ts`) fails if `modelContext` or an import of the
  spike appears anywhere else under `src/`.

## Revisit triggers

Reopen adoption only when **all** hold: (1) WebMCP ships in a stable
Chrome release channel with a committed API; (2) a second browser
engine implements it or the surface is explicitly single-engine by
design; (3) a consent/permission model exists that survives review
against the A7 trust-boundary matrix; (4) the D16 A2A patterns
(delegated budget, audit) have a browser-side equivalent. Until
then, any WebMCP work happens inside the spike module only.

## Tooling note

The installed `agent-browser` skill's `webmcp-gen` guide was not used:
the skill audit remains skipped (`[SKILLS_AUDIT_SKIPPED]`, gate G0),
the agent-browser binary is absent, and Playwright CI remains the
authoritative browser gate (see checklist §G). If a future spike
iteration needs the guide, it goes through the find-skills
verification loop first (G5).
