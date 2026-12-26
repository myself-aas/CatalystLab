# Navigation audit

- **Date:** 2026-12-24
- **Branch:** `arena/fdd6f17e-catalystlab` (`pr_open`)
- **Audited HEAD:** `4d348c15` (base `655d0243172e5d92a9cb250ad0131ddba62e0b73` of `main`)
- **Scope:** Root web app, Express route mapping, and the standalone Cloudflare chat. This is an audit report; no application code was changed and nothing was pushed.

## Skill and applicability

Ran exactly:

```bash
npx skills use "https://github.com/callstackincubator/agent-skills" --skill "react-navigation"
```

The command exited 0. The full 77-line output and all eight references were read: `stacks`, `form-sheet`, `bottom-tabs`, `native-bottom-tabs`, `material-top-tabs`, `drawers`, `header`, and `safe-areas`. Relative reference paths were resolved from `/tmp/skills-use-Rj6rm9/react-navigation/`. The CLI reported that it skipped the repository security assessment because GitHub did not confirm public status; it still supplied the skill. No token or credential was requested or supplied.

The skill explicitly applies only to **React Navigation 7**. The root app instead declares `react-router-dom@^7.18.8` and uses `BrowserRouter`/`Routes`/`Route`; standalone declares `react-router@^8.5.4` and uses the same web-router model. The skill's existing-app guidance is to retain the current API style. I therefore retained that architecture and used stack/back behavior, headers, navigation state and focus as conceptual audit criteria. Native stacks, bottom sheets, drawers and safe-area APIs were not applied to this web app. The mobile workspace tabs are custom ARIA tabs, not React Navigation tabs.

## Findings

| ID | Priority | Finding | Browser evidence |
| --- | --- | --- | --- |
| N1 | P1 | A failed lazy route traps navigation in the error boundary; “Back to Build Space” changes the URL but does not render home. | Simulated a throwing `/blog` lazy import; clicking the recovery link changed to `/` but `This page hit a snag` remained. Explicit `Try again` at `/` then rendered home. |
| N2 | P2 | Fresh or reloaded fragment links to landing sections remain at the top. | `/#workflow` and `/#starting-points` stayed at `scrollY=0` in all 12 fresh loads and all 12 reloads (three iterations per fragment at 1440 and 390 px). Clicking `#workflow` in the already-rendered page worked (`targetTop≈88px`); Back/Forward after that click also worked. |
| N3 | P2 | Client-side route changes do not move focus to the destination. | `/` → `/blog` left focus on `BODY`; `/blog` → `/about` left focus on the persistent `About` link; `/about` → `/privacy` left focus on the footer `Privacy` link, including after Back to `/about`. Dashboard → project also left focus on `BODY`. |
| N4 | P2 | Server and client disagree about path casing; `/SIGNUP` is a 404 that nevertheless renders sign-in. The unknown nested lab fallback also hides the public chrome. | `/SIGNUP` returned 404 but showed `Welcome back.`; `/LOGIN` and `/BLOG` also returned 404 while rendering their matching pages. `/lab/id/extra` returned 404 and rendered Not Found without public header/footer; `/blog/missing` returned 404 and retained them. |
| N5 | P2 | The workspace “Projects” action pushes a duplicate dashboard entry; browser Back immediately reopens the project it just closed. | Dashboard → project → **Projects** → `/lab`; browser Back → `/lab/audit-project`; a second Back → `/lab`. The project card is a button, not a native link. |
| N6 | P2 | Public navigation does not identify the current page. | No `aria-current` on public header/footer links on `/blog`, `/about` or `/privacy`; the separate blog breadcrumb does mark the current item. |
| N7 | P2 | The landing “Start a project” action drops an existing project return destination when it opens sign-up. | A guest at `/lab/audit-project` clicking **Start a project** reached `/signup` with no router state; mocked sign-in ended at `/lab`. The explicit **Sign in** link, auth-mode switch and close action did preserve `/lab/audit-project`. |
| N8 | P3 | Landing/dashboard brand anchors reload the document. On landing, clicking the brand while already at `/` clears an unsent brief. | Typed an unsent brief; clicking the landing brand yielded `navigation.type=navigate` and an empty field. Dashboard brand also uses a native `href="/lab"`. |

P1 = broken recovery path; P2 = user-visible navigation/accessibility or consistency issue; P3 = lower-impact polish. Findings are based on the local browser and source, not a live production incident.

### N1 — Route errors outlive the route

`src/App.tsx:55-74` places `ErrorBoundary` outside the pathname-keyed `Routes`. `src/components/ErrorBoundary.tsx:25-36` retains its error state until explicit `reset`; its “Back to Build Space” link at `:71-73` only changes the URL. A failed lazy import can therefore leave a user on an error screen after navigating to an otherwise healthy route.

**Recommendation:** scope/reset the route boundary by pathname (or add an explicit path-aware reset). Keep a separate root boundary for app-wide failures. Add a regression that simulates a failed route module, clicks recovery, and verifies home renders without clicking `Try again`.

### N2 — Fragment navigation is race-dependent

`src/App.tsx:28-33` unconditionally scrolls to `(0,0)` on initial mount and pathname changes; it never handles `location.hash`. The landing anchors are native fragment links at `src/pages/LabAuthPanel.tsx:120-122`, and `src/pages/lab.css:450` provides sticky-header scroll margins. Fresh browser loads showed:

| Fragment | Desktop target top | Mobile target top |
| --- | ---: | ---: |
| `/#workflow` | 1357.56 px | 1294.55 px |
| `/#starting-points` | 1790.36 px | 2116.75 px |

On a warm, already-rendered landing page an in-page click could work (including for `#starting-points` in one run); fresh/reloaded navigation consistently did not. The signed-in `/lab#lab-projects` probe did reach and focus its heading; do not assume the landing issue applies identically to that route.

**Recommendation:** distinguish pathname navigation from fragment navigation; defer scrolling to the fragment target after it exists, including on initial load, lazy/auth-gated routes and reload. Only scroll to top when there is no fragment and the route really changed. Add desktop/mobile cold-load, reload and click/Back/Forward tests.

### N3 — Focus is not managed on route changes

`ScrollToTop` changes scroll only; `#main-content` already has `tabIndex=-1` but is not focused on ordinary client-side navigation (`src/App.tsx:28-33,48-58`). Persistent public header/footer links remain focused across route changes (`src/components/PublicChrome.tsx:10-29`), and an unmounted project button leaves focus on `BODY` (`src/pages/LabPage.tsx:332-335`). The auth dialog does have its own focus trap and should not be overridden.

**Recommendation:** manage route focus separately from scroll: after the destination renders, focus its primary heading (or the existing main landmark), without scrolling a second time. Skip initial focus when it would interfere with fragment navigation; preserve auth-dialog focus and deliberate in-page focus (skip link, history, tabs). Include browser Back/Forward and persistent-link cases in tests. This is a keyboard/screen-reader navigation issue, not a claim that the existing axe runs detect it.

### N4 — Canonical route classification is inconsistent

React Router's routes are case-insensitive by default (`src/App.tsx:59-71`), but server route metadata compares paths exactly (`src/config/site.ts:51-65`, `server/publicRoutes.ts:9-22`). `AuthPage` also compares raw `pathname === '/signup'` (`src/pages/AuthPage.tsx:10-14,33`), and shell selection compares literal paths/prefixes (`src/App.tsx:38-44`). The browser observed HTTP 404 plus rendered pages for uppercase known paths; `/SIGNUP` additionally rendered the wrong auth mode and public chrome. Separately, `startsWith('/lab/')` classifies `/lab/id/extra` as a workspace path even though it matches only the wildcard route; it loses public recovery chrome. One-segment private project IDs intentionally get a generic 200 shell before owner checks; this is not a finding about data exposure.

**Recommendation:** choose and enforce one canonical-case policy across Express and React Router. If lowercase is canonical, redirect known uppercase static paths and use case-sensitive client routes or explicitly normalize static route matching; preserve case-sensitive project IDs. Use actual matched routes rather than a raw prefix to decide public/workspace chrome. Add uppercase, trailing-slash and unknown nested-path tests.

### N5 — Workspace parent navigation duplicates history

`src/pages/LabPage.tsx:248-255` always calls `navigate('/lab')` when closing a project; the card at `:332` also pushes the project route. The UI's **Projects** action is distinct from native browser Back and currently produces dashboard → project → dashboard, so browser Back reopens the just-closed project. This is not a claim that browser Back from a project opened from the dashboard is broken—it returned to the dashboard in the probe.

**Recommendation:** define parent/back semantics explicitly. For a known same-app dashboard predecessor, consider returning to it without adding another dashboard entry; for a direct entry, provide a safe dashboard fallback without reopening a just-closed project on Back. Preserve autosave flushing (`src/pages/LabPage.tsx:383-410`). Convert the project card to a real `Link` where possible so open-in-new-tab and copy-link work; keep separate sibling actions (Delete/Remix/Export) as buttons.

### N6 — No current-page signal in public navigation

`src/components/PublicChrome.tsx:10-29` uses plain `Link` elements for header/footer destinations. No link exposes `aria-current` at `/blog`, `/about` or `/privacy`; styling also has no current-state selector (`src/pages/lab.css:126-133`). The blog breadcrumb independently provides `aria-current="page"` at `src/pages/PublicContent.tsx:9-14`.

**Recommendation:** use `NavLink` or an equivalent route-aware current marker; make Guides current for `/blog/*` as appropriate, keep exact matching for other destinations, and provide a visible style in addition to `aria-current`. Keep the existing breadcrumb behavior.

### N7 — Guest deep-link context is not carried through every auth entry

`LabPage` passes the project return destination to `LabAuthPanel` when the guest is on `/lab/:projectId` (`src/pages/LabPage.tsx:234`). The explicit header sign-in/sign-up links preserve it, and switching auth modes preserves it (`src/pages/LabAuthPanel.tsx:125-127,301-308`). The landing CTA's `beginBuild()` instead does `navigate('/signup')` with no state (`:42-53`). On an existing project deep link this dropped the original destination; `AuthPage` defaulted to `/lab` (`src/pages/AuthPage.tsx:13-14`). The flow that starts a new project from a nonempty brief has separate auto-create logic, so this finding does not claim a submitted brief was lost.

**Recommendation:** decide whether this CTA on a project guest page is explicitly “start new” or should carry the current destination; if it should preserve context, forward `returnTo` just like the header links and test close and successful auth. If it is deliberately a new-project action, make that distinction explicit and preserve the separate resume path.

### N8 — Native brand anchors cause unnecessary document reloads

The landing header/footer use native `href="/"` (`src/pages/LabAuthPanel.tsx:116,225`); the dashboard brand uses `href="/lab"` (`src/pages/LabPage.tsx:265`). They reload even when already at that destination. The landing brief is only persisted to `sessionStorage` when **Start a project** or a starter is submitted, so clicking the landing brand cleared an unsent brief in the browser probe.

**Recommendation:** use router links for simple brand navigation, leaving the workspace brand's intentional plain-click autosave interception intact (`src/pages/LabWorkspace.tsx:364-369`). If the brand should intentionally reset the page, make that policy explicit; otherwise preserve same-route state.

## Verified behavior and limitations

- Direct guest `/lab/audit-project` renders the guest landing without exposing project data; the explicit **Sign in** link, auth-mode switch and close action preserved the safe project return destination. The return destination is validated to a lab path by `src/pages/labNavigation.ts`.
- Direct `/login` and `/signup` close/Escape to `/` when no return destination exists; the dialog traps focus and focuses its close control. The skip link focuses `#main-content`; history disclosure focuses its heading and restores focus to its trigger. The mobile workspace has roving keyboard tabs with Home/End/arrow navigation.
- The standalone `/missing` returned HTTP 200 from its SPA fallback and then replaced the URL with `/`; the brand is a router `Link`. No cross-route standalone navigation defect was observed. The standalone `/` chat and root `/chat` demo are separate apps; no API/model response was tested here.
- Browser probes used local Chromium/Playwright, including 1440 px and 390 px for fragment loads. Firebase and project APIs were mocked for guest/signed-in flows; no real account, credentials or external data were used. The lazy-route failure was deliberately simulated to test recovery.
- Existing root CI: `npm run ci` passed (156 tests / 30 files; lint, typecheck, build, bundle, Cloudflare and dependency gates). Standalone: `npm --prefix apps/cloudflare-ai-chat run validate` passed (13 tests / 4 files, typecheck and build). The existing full frontend browser gate had passed 46 states on the same HEAD; its screenshots/axe checks do not cover all transitions identified above.

**Suggested order:** fix N1, then N2/N3, then N4, followed by N5–N8. No native-navigation dependency or migration is recommended.
