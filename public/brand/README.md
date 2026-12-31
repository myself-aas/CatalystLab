# clab — brand identity & visual marks

`clab` is the product brand for CatalystLab: an AI agent builder and live
deployment platform (with its private coding workspace). One mark is in use
everywhere — headers, splash, favicon and PWA icons.

## The mark

Four coloured tiles fly in from the corners, overshoot, and lock in around a
golden cross with inverted rounded inner corners (`clab-mark.svg`, animated;
`clab-mark-static.svg` and `/favicon.svg` are the settled artwork). The
animation is declarative CSS inside the SVG and honours
`prefers-reduced-motion`. The React splash (`BrandSplashMark`) replays the
same keyframes once and settles.

## Palette

| Token | Hex | Role |
| --- | --- | --- |
| Charcoal Blue | `#264653` | Top-left tile |
| Verdigris | `#2a9d8f` | Top-right tile |
| Sandy Brown | `#f4a261` | Bottom-left tile |
| Burnt Peach | `#e76f51` | Bottom-right tile |
| Tuscan Sun | `#e9c46a` | Centre cross |
| White | `#ffffff` | Mark background |

`src/index.css` carries these as `--color-brand-*` tokens (the single
source of truth; core theme tokens alias them).

## Files

- `clab-mark.svg` — animated master (header/brand `<img>` usage).
- `clab-mark-static.svg` — settled artwork (raster source).
- `/favicon.svg` — static favicon; `/icon-192.png`, `/icon-512.png`,
  `/apple-touch-icon.png` — rasterized from the static artwork.
