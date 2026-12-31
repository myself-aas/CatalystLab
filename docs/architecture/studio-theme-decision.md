# ADR: Studio themes (Plan 02, Task 1)

**Status:** Accepted for Plan 02 implementation. Release sign-off by the named
owners (spec §9/§17) is still required before any acceptance row that depends
on themes can pass; this record only settles the design question the roadmap
left open (conflict 5).

## Context

- Spec §3 asks for semantic tokens with light/dark/system themes and
  contrast-safe variants.
- The product today has one global light token set (`:root` in
  `src/index.css`: paper/card/ink/line foregrounds) plus a permanently dark
  bench surface for the workspace (`--color-bench*`, `--color-mist*`). There
  is no global theme switch, and `DESIGN.md` fixes that paper-and-bench split.
- The chatcn component tokens already ship a complete `.dark` set, so studio
  surfaces built on chatcn can switch by class, while product-token surfaces
  (studio.css) switch by remapping semantic roles.
- Studio currently renders in the light dashboard theme only.

## Decision

1. **Scope: Studio-local.** Plan 02 adds themes inside `/studio` only. The
   workspace bench and the rest of the app keep their current surfaces; a
   global app theme is out of scope for this plan.
2. **Modes and default:** `system` (default), `light`, `dark`. The effective
   theme is `light` or `dark`; `system` resolves through
   `prefers-color-scheme` and follows changes live.
3. **Persistence:** the preference (not the effective theme) is stored per
   user in `localStorage` under `clab.studioTheme:<userId>`. Signing out or
   switching users never leaks a preference. The preference is transient UI
   state: it never enters an `AgentManifest` or any API payload.
4. **Application:** the effective theme sets `data-studio-theme="light|dark"`
   on the studio root element. `studio.css` maps existing semantic token
   pairs onto studio surfaces — paper/card/ink/line roles for light,
   bench/bench-deep/bench-raise/mist/mist-dim/bench-line roles for dark —
   with no new raw color literals in feature CSS (`npm run check:colors`
   stays 0/0). When the effective theme is dark, the chatcn graph container
   also gets the `.dark` class so its tokens switch with the same choice.
5. **Unchanged by themes:** forced-colors behaviour, `prefers-reduced-motion`
   handling, focus visibility, and every non-color cue (status glyphs, labels,
   badges) behave identically in both themes.

## Rejected alternatives

- **Global app theme switch in Plan 02.** It would retheme the workspace,
  landing and auth surfaces that `DESIGN.md` deliberately fixes as
  paper/bench, multiplying the contrast-audit surface. Revisit only as its
  own plan with per-surface evidence.
- **Raw colors in studio.css per theme.** Violates the token rule in
  `DESIGN.md` and the `check:colors` ratchet; semantic remapping is the
  supported mechanism.
- **Persisting theme in the manifest.** A display preference is not agent
  data; two collaborators must not fight over it via autosave.

## Consequences

- Implementation is Plan 02 Task 8; no theme code lands before this record.
- The frontend browser audit must run the studio states in both effective
  themes (axe contrast gates) before the theme work is called done.
- FA-22 remains Blocked regardless: both-theme automation does not replace
  the outstanding human zoom pass or assistive-technology sessions.
