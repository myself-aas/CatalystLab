# DESIGN — CatalystLab design system v3

Light, paper-first editorial with a dark "lab bench" hero/footer. One accent (amber `#F5B301`), one secondary (signal blue), everything measured — literally: the UI leans on tabular numerals and a mono data font.

**Palette (semantic, in `src/index.css` `@theme`):** `--color-paper` (page ground) · `--color-card` · `--color-ink`/`--color-ink-soft`/`--color-ink-mute` (text tiers) · `--color-bench`/`--color-bench-raise`/`--color-mist` (dark sections) · `--color-amber` (accent) · `--color-signal` (data blue) · `--color-pass`/`--color-warn`/`--color-fail` (verdicts) · `--color-on-amber` (text on amber) · `--color-signal-soft`/`--color-pass-soft` (tints) · `--color-line`/`--color-line-strong`. **Never write raw hex in components** — `npm run check:colors` ratchets that at zero.

**Typography:** system sans stack for prose; `ui-monospace` data font (`.font-mono-data`) for numerals, chips, kickers and score displays (`font-feature-settings: "tnum"`). Display headings are extrabold with negative tracking (`.h-display`/`.h-1`/`.h-2`).

**Components:** `ProductBox` (score ring, pros/cons, tagged Amazon button, street-price caption), `ScoreRing`, `ComparisonTable` (numbered columns, amber winner column), `DisclosureBanner` (top of every affiliate page), `NewsletterForm` (honeypot + `/api/newsletter`), `Crumbs`, `SEOHead` (title/description/canonical/robots/OG), `.card`, `.chip`, `.btn` (amber/ink/ghost), `.spec-table`, `.prose-lab`, `.disclosure`.

**Motion:** one easing curve (`cubic-bezier(0.16,1,0.3,1)`), 160–200ms transitions; disabled under `prefers-reduced-motion`.

**Accessibility:** skip-link to `#main-content`, visible focus rings, semantic headings, `aria-label`s on icon-only links, 44px-ish hit targets on buttons, alt text on meaningful images (none are decorative-only except icons marked `aria-hidden`).
