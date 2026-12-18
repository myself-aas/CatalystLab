# DESIGN — CatalystLab Build Space

A developer workbench with a quiet, high-contrast dark canvas, warm amber focus accent and restrained blue status colors. The workspace puts files, code, live preview and visual inspector in one predictable frame. The sign-in and project list reuse the same dark bench surface within the CatalystLab paper-and-bench system.

**Tokens:** use the semantic variables defined in `src/index.css`: `--color-paper`, `--color-card`, `--color-ink`, `--color-ink-soft`, `--color-ink-mute`, `--color-bench`, `--color-bench-deep`, `--color-bench-raise`, `--color-mist`, `--color-mist-dim`, `--color-amber`, `--color-signal`, `--color-line` and `--color-bench-line`. Avoid new raw color literals in TypeScript/TSX.

**Workspace layout:** app header and tool strip → file rail → split editor/preview → inspector. On narrow screens, stack the editor, preview and inspector; keep the file rail horizontally scrollable and preserve comfortable touch targets.

**Components:** Material Web buttons and text fields provide interaction controls; Lucide SVGs provide local icons; Sandpack unstyled components provide the isolated preview/editor runtime; CatalystLab CSS composes the panels and responsive layout. Use existing `.btn`, `.card`, `.chip`, `.kicker`, `.h-*`, and semantic `--color-*` tokens instead of inventing per-feature styles.

**Product capability surfaces:** Keep the builder organized as Create → Connect → Preview → Ship. Use compact stage labels and status badges (`available`, `planned`, `optional`, `needs attention`) and never visually imply a planned integration is active. BYOK surfaces use an optional/provider-owned treatment, state that provider charges may apply, and clearly distinguish it from the no-card default. Permission, secret, quota, and production approval states use consistent notice components and plain-language copy; do not use color alone to communicate state. Preview and production use separate, persistent environment labels.

**Motion and accessibility:** use short transitions, honor `prefers-reduced-motion`, use semantic landmarks, visible focus rings, labeled icon-only controls, status announcements for saves and accessible error states. Visual selection must also be operable through controls and source editing. Feature cards remain informational unless a real action is wired; planned status labels are visible text and not color-only signals.
