# DESIGN — CatalystLab Build Space

A developer workbench with a quiet, high-contrast dark canvas, warm amber focus accent and restrained blue status colors. The workspace puts files, code, live preview and visual inspector in one predictable frame. Sign-in and the workspace use the dark bench; the signed-in dashboard pairs a paper shell with dark intro/cards within the same paper-and-bench system.

**Tokens:** root semantic variables live in `src/index.css`. Prefer roles to values, and pair foregrounds with their intended surfaces:

| Surface | Foreground and action roles |
| --- | --- |
| `--color-paper` / `--color-card` | `--color-ink`, `--color-ink-soft`, `--color-ink-mute`; `--color-signal-deep` for links; `--color-amber-paper` for small amber text; `--color-warn` / `--color-fail` for warnings/errors |
| `--color-bench` / `--color-bench-deep` / `--color-bench-raise` | `--color-mist` / `--color-mist-dim`; `--color-amber` for actions and focus, with `--color-on-amber` on amber fills; `--color-warn-bench` / `--color-fail-bench` for warnings/errors |
| Public landing | Local `--landing-ink`, `--landing-muted`, `--landing-line` and `--landing-accent` preserve the paper/serif/terracotta identity; the accent is for large display text, not small copy |

Use `--color-line` on paper and `--color-bench-line` on bench. Material fields use their `--md-*` foreground/supporting/outline tokens, mapped to semantic roles; never assume the component’s default text is readable on dark surfaces. New color decisions belong in semantic definitions, not feature CSS. The `npm run check:colors` ratchet freezes authored CSS per file (including standalone) and keeps TypeScript/TSX at zero. `npm run check:colors -- --report` lists counts; tighten affected file budgets when migrating existing literals. Token definitions, email inline CSS and generated starter source are exempt; `transparent` and `currentColor` are not raw color decisions.

**Typography:** use system sans for product UI, mono for code/status and Georgia for public landing display. Use `.h-display` for the large display and `.type-heading-1`, `.type-heading-2`, `.type-heading-3` for semantic headings; do not use Tailwind’s `.h-1` / `.h-2` / `.h-3` height utilities as typography. Keep body/UI text at 14–16px, metadata at least 12px, and mobile inputs at 16px; use 1.5–1.65 line height for reading copy. Keep article columns near 50rem and public/dashboard content near 68–72rem.

**Workspace layout:** app header and tool strip → file rail → split editor/preview → inspector. At 900px and below, use the keyboard-operable Editor/Preview/Inspector tabs; keep the file rail horizontally scrollable and preserve source editing. Keep 44×44px touch targets where practical (24px minimum for compact controls with spacing), 0.75–1rem card radii where already established, and a 4/8/12/16/24/32/48 spacing rhythm. Do not add a new zoom control; distinguish fitted preview rendering from actual device size.

**Components:** Material Web buttons and text fields provide interaction controls; Lucide SVGs provide local icons; Sandpack unstyled components provide the isolated preview/editor runtime; CatalystLab CSS composes the panels and responsive layout. Use existing `.btn`, `.card`, `.chip`, `.kicker`, semantic heading classes and `--color-*` tokens instead of inventing per-feature styles.

**Standalone boundary:** `apps/cloudflare-ai-chat` keeps its own mint/navy values under shared semantic surface/foreground names (`--color-bench`, `--color-bench-raise`, `--color-bench-line`, `--color-mist`, `--color-mist-dim`) and its own accent (`--color-accent`, `--color-on-accent`). It does not import root CSS or chatcn runtime; the root `/chat` is a separate local echo demo. See the [browser audit guide](docs/FRONTEND_BROWSER_AUDIT.md) for the regression harness.

**Product capability surfaces:** Keep the builder organized as Create → Connect → Preview → Ship. Use compact stage labels and status badges (`available`, `planned`, `optional`, `needs attention`) and never visually imply a planned integration is active. BYOK surfaces use an optional/provider-owned treatment, state that provider charges may apply, and clearly distinguish it from the no-card default. Permission, secret, quota, and production approval states use consistent notice components and plain-language copy; do not use color alone to communicate state. Preview and production use separate, persistent environment labels.

**Motion and accessibility:** use short transitions, honor `prefers-reduced-motion`, use semantic landmarks, visible focus rings, labeled icon-only controls, status announcements for saves and accessible error states. Visual selection must also be operable through controls and source editing. Feature cards remain informational unless a real action is wired; planned status labels are visible text and not color-only signals.
