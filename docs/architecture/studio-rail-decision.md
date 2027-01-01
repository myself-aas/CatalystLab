# ADR: Studio rail deviation (WS-02, D20)

Status: **accepted 2027-01-01** (records the deviation already noted in
`master-plan-checklist.md`; closes checklist item D20).

## Context

Spec §7/A11 describes an authenticated studio chrome with a discrete
72px rail alongside a drawer. What shipped instead:

- Public landing header: 72px (`4.5rem`).
- Authenticated workspace/studio/project-editor headers: compact
  64px desktop / 56px at ≤760px.
- Studio left pane: the drawer itself (min 264px / `16.5rem`) carrying
  navigation — there is **no discrete 72px rail element**.
- Mobile: tabbed panels instead of a rail.

## Decision

Accept the deviation. The drawer *is* the studio's navigation surface;
a separate 72px icon rail would duplicate it and compete with the
canvas for width. Mobile tabbed panels cover the small-screen case the
rail would have served.

## Consequences

- No 72px rail element will be built unless a future design review
  promotes it (revisit trigger: an icon-only navigation mode is
  requested for wide screens, or the drawer is split into rail +
  panel).
- Header heights remain as shipped (72px public / 64px / 56px compact)
  — those parts of §7/A11 are implemented and unchanged.
- This ADR supersedes the "for design review" flag in
  `master-plan-checklist.md`.
