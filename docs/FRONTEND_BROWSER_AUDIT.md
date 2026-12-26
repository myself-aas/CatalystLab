# Frontend browser audit

This dev-only harness records the 48-state design-system matrix in `coverage/frontend-browser-audit/` (ignored by Git). It captures responsive geometry, headings, landmarks, targets, Material shadow DOM, axe WCAG/best-practice findings, page errors and representative full-page screenshots. It uses deterministic Firebase/API fixtures for the dashboard, workspace, history and navigation regressions; it never requires real credentials or sends a model request. The standalone surface is observed without sending chat messages.

## Run

1. Use Node 24.12+ and install root and standalone dependencies: `npm ci && npm --prefix apps/cloudflare-ai-chat ci`.
2. Install Chromium once: `npx playwright install chromium` (or `npx playwright install --with-deps chromium` on Linux if OS libraries are missing).
3. Start the root dev server: `PORT=4173 npm run dev` (the Express server reads `PORT`, not a CLI port flag).
4. In another terminal start standalone Vite without the Worker: `cd apps/cloudflare-ai-chat && npm exec -- vite --host 0.0.0.0 --port 4174 --strictPort`. No model requests are sent.
5. Run `npm run audit:frontend` for the full 48-state report. It is report-only by default; navigation or capture errors exit nonzero. Run `npm run audit:frontend -- --gate` to enforce the gates on the full matrix, or `npm run audit:frontend:ci` for the 36-state CI subset (it implies `--gate`).

Optional settings:

- `BROWSER_AUDIT_URL` / `BROWSER_AUDIT_STANDALONE_URL`: override `http://127.0.0.1:4173` and `http://127.0.0.1:4174` respectively.
- `BROWSER_AUDIT_EXECUTABLE`: path to an existing Chromium binary instead of Playwright’s managed download.
- `BROWSER_AUDIT_OUTPUT`: alternate output directory (relative to the repository unless absolute).
- `BROWSER_AUDIT_STATES`: comma-separated state names (for example `login,signup,dashboard`) to run a targeted subset; unknown names exit nonzero. For just the navigation regressions: `BROWSER_AUDIT_STATES=navigation npm run audit:frontend -- --gate --no-screenshots`.
- `BROWSER_AUDIT_EXTRA_WORKSPACE=1`: add workspace checks at 320/768 to the full 48-state matrix (50 total); these are always included in the CI subset.
- `npm run audit:frontend -- --no-screenshots`: skip screenshots when only JSON is needed.

## Gates and visual QA

CI runs 36 states: `home`, `login`, `signup`, `blog`, `privacy`, `dashboard`, `workspace`, `history`, `chat`, `not-found`, `standalone-chat` and `navigation`, with workspace 320/768 included. The full 48-state baseline remains available manually; it covers public routes at 1440/390, selected public routes at 320/768, mocked dashboard/workspace/history and navigation transitions at 1440/390, and standalone chat at all four widths. The intentional 404 route is expected to return 404.

With `--gate`, capture/HTTP errors, overflow, page JavaScript errors, heading geometry/overlap, one top-level main, and one H1 where required are enforced. Serious/critical axe findings, contrast/name mismatches, target size and landmark/heading rules fail; other axe findings remain report-only. Targeted checks also cover auth focus/Escape, history focus/restore, Material shadow-DOM input/counter, preview fit, narrow panel keyboard navigation, and standalone readability. The `navigation` states additionally gate lazy-route recovery, cold/reloaded/clicked fragments and Back/Forward, public route focus/current markers, canonical paths and 404 chrome, guest project return, native project/brand links, and dashboard/editor history. CI uploads `results.json` and screenshots as `frontend-browser-audit` even when a gate fails.

For manual visual QA, review `home`, `login`, `dashboard`, `workspace`/`history` and `standalone-chat` at 1440/390; standalone also captures 320/768. Check keyboard-only navigation, visible focus, reduced-motion behavior and Material shadow DOM; use the workspace inspector/preview screenshots at 390 for the narrow panel states. The output contains `results.json`, `*-1440.png` / `*-390.png`, standalone `*-320.png` / `*-768.png`, and focused `dashboard-projects-*` / `history-focus-*` viewport screenshots plus narrow workspace screenshots when applicable. Axe and screenshots are not substitutes for assistive-technology review.
