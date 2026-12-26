# Frontend browser audit

This dev-only harness records the 46-state design-system matrix in `coverage/frontend-browser-audit/` (ignored by Git). It captures responsive geometry, headings, landmarks, targets, Material shadow DOM, axe WCAG/best-practice findings, page errors and representative full-page screenshots. It uses deterministic Firebase/API fixtures only for the dashboard, workspace and history; it never requires real credentials or sends a model request. The standalone surface is observed without sending chat messages.

## Run

1. Use Node 24.12+ and install root dependencies with `npm ci`.
2. Install Chromium once: `npx playwright install chromium` (or use `npx playwright install --with-deps chromium` on Linux if OS libraries are missing).
3. Start the root dev server: `npm run dev -- --port 4173`.
4. In another terminal start standalone: `npm --prefix apps/cloudflare-ai-chat run dev -- --host 0.0.0.0 --port 4174`.
5. Run `npm run audit:frontend`. The command is report-only by default: known accessibility findings are printed and saved, not failed. Navigation or capture errors exit nonzero.

Optional settings:

- `BROWSER_AUDIT_URL` / `BROWSER_AUDIT_STANDALONE_URL`: override `http://127.0.0.1:4173` and `http://127.0.0.1:4174` respectively.
- `BROWSER_AUDIT_EXECUTABLE`: path to an existing Chromium binary instead of Playwright’s managed download.
- `BROWSER_AUDIT_OUTPUT`: alternate output directory (relative to the repository unless absolute).
- `BROWSER_AUDIT_STATES`: comma-separated state names (for example `login,signup,dashboard`) to run a targeted subset.
- `BROWSER_AUDIT_EXTRA_WORKSPACE=1`: add workspace checks at 320/768 to the default 46-state matrix for narrow-panel QA.
- `npm run audit:frontend -- --no-screenshots`: skip screenshots when only JSON is needed.
- `npm run audit:frontend -- --gate`: fail on repaired heading geometry and targeted public text contrast regressions; other axe findings remain report-only.

The 46 states comprise public routes at 1440/390, selected public routes at 320/768, mocked dashboard/workspace/history at 1440/390, and standalone chat at all four widths. The intentional 404 route is expected to return 404. The output contains `results.json` and `*-1440.png` / `*-390.png` screenshots, plus standalone `*-320.png` / `*-768.png`. It is not a substitute for manual keyboard, visual or assistive-technology review.
