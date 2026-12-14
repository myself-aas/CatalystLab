# clab — brand identity & visual marks

`clab` is the product brand for CatalystLab Build Space: a private visual
coding workspace for React projects. These marks were designed against the
app's existing design tokens so headers, favicon and marketing surfaces
stay in one visual system.

## Palette

| Token | Hex | Role |
| --- | --- | --- |
| Amber | `#F5B301` | Primary accent — reagent, cursor, energy |
| Bench | `#0C1222` | Dark surface — tiles, workspace chrome |
| Ink | `#101828` | Primary glyph / text on light |
| Paper | `#FAFAF8` | Light surface, reversed glyph |
| Mist | `#E8ECF5` | Glyph on dark surfaces |
| Ink mute | `#667085` | Descriptor text (`BUILD SPACE`) |

## Concepts

1. **Vessel** — a bold lowercase `c` drawn as an open vessel with an amber
   reagent drop inside. Continues the lab heritage of the previous flask
   mark; friendly, round, reads at 16 px.
2. **Tag** — `<c>` angle brackets around an amber `c`: a component tag,
   straight from the JSX vocabulary of the workspace it builds.
3. **Prompt** — a bold `c` followed by an amber terminal cursor (`c_`):
   the workbench mid-thought, boldest of the three.
   **Adopted 2026-12-14** — live as `/favicon.svg`, the PWA icon PNGs and
   the header brand mark.

## Files

```
clab-logo-concept-N-horizontal.svg   icon + "clab" wordmark + BUILD SPACE (light backgrounds)
clab-logo-concept-N-icon.svg         full-color glyph, transparent background
clab-logo-concept-N-icon-tile.svg    glyph on bench tile — favicon / app icon / dark surfaces
clab-logo-concept-N-icon-mono.svg    single-color ink glyph — print, overlays, etching
preview/concept-N-{icon,tile,horizontal}.png   raster previews (192 px / 600 px)
```

## Animation

`clab-logo-animation.html` is the reveal for the adopted mark — open it
directly in a browser (fully self-contained, no CDN):

- **Technique:** one CSS driver — stroke draw-on of the `c`
  (`stroke-dashoffset`, 0.9s easeInOutCubic), the amber cursor pops in as
  the keystroke settle (0.3s overshoot), then a 1.04→1.00 micro-settle on
  the whole mark. Total **1.4s**, then it holds on the static logo.
- **Freeze any frame:** append `?t=<seconds>` (e.g. `?t=0.5`) to pin the
  reveal for screenshots.
- **Reduced motion:** `prefers-reduced-motion` shows the final mark with
  no animation (base CSS state *is* the end frame — the static fallback
  is `clab-logo-concept-3-icon-tile.svg` / the PNG icons).
- Verified frames: `preview/animation-{start,mid,cursor,end}.png`
  (headless Chromium, zero console errors).

## Usage

- **Clear space:** keep at least ¼ of the mark's height free on all sides.
- **Minimum sizes:** icon 16 px digital / 12 mm print; horizontal lockup
  96 px wide / 25 mm.
- **Light backgrounds:** horizontal or icon (ink + amber).
- **Dark backgrounds:** icon-tile, or mist/amber glyph; never ink glyphs
  on dark.
- **Favicon / app icon:** `icon-tile.svg` (bench tile, amber glyph) —
  matches the existing amber-on-dark favicon family.
- **Do not:** stretch, recolor outside the palette, add shadows or
  gradients, rotate, or reconstruct the letterforms.

## Exporting PNG

```bash
npx sharp-cli -i clab-logo-concept-1-icon-tile.svg -o icon-512.png resize 512 512
# or: inkscape clab-logo-concept-1-icon-tile.svg --export-filename=icon.png -w 512
```

## Notes

- Lockup typography uses a system sans stack at weight 800 with a mono
  descriptor, mirroring the live header lockup (`.lab-brand`). Convert
  `<text>` to paths before using the lockup in print-only workflows.
- Adoption (swapping `public/favicon.svg` and the header mark) happens
  once a concept is chosen.
