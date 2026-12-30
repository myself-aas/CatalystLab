# Signup and sign-in flow audit

Date: 2026-12-24. Scope: [`/signup`](https://www.catalystlab.tech/signup) and [`/login`](https://www.catalystlab.tech/login), including mobile and post-submit states. The requested `signup-flow-cro` CLI ID was unavailable; the repository’s `signup` alias returned **Signup Flow CRO v2.0.4** and its full instructions were applied. No product-marketing context file was present; `PRODUCT.md` and the existing privacy/terms pages were used for factual product claims.

## Live observations and limits

- Both live URLs were fetched successfully. Both rendered the marketing page plus an auth dialog; their visible copy included: “Google sign-in needs Supabase project configuration and an enabled Google provider.” The extraction did not expose the custom Material field internals, so the fields and interactions were verified separately in Chromium against this checkout.
- The connected Supabase project is `ACTIVE_HEALTHY`; email authentication, signup and Google are enabled. Email confirmation is required (`mailer_autoconfirm=false`). The production warning therefore does **not** establish that Google is disabled in Supabase. It indicates that the served browser build lacks a valid public project URL/key, or is stale; the actual production build variables were not changed or verified. The repository already documents that `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (or the legacy public anon key) must be supplied in the Cloudflare Workers **build** environment, followed by a rebuild. Never use a secret/service-role key in Vite.
- Direct Chromium navigation to the public host from this sandbox returned `net::ERR_CONNECTION_CLOSED`; local Chromium checks used the checkout and mocked Supabase responses. No real account, email or OAuth flow was initiated. No conversion analytics or field-level data were available; the issues below are observations, and their conversion effects are hypotheses, not measured results.

## Findings and changes

| Priority | Finding / likely friction | Implemented change |
| --- | --- | --- |
| High | Live account UI exposed technical configuration language and offered an unusable action. | One plain-language availability message, a support link and disabled account actions when the browser build is unconfigured. Google remains visible as an option but is not presented as working. The actual deployment still needs the public build configuration described above. |
| High | Signup required a name although the product falls back to email for account display and does not need a name to create a project. | Removed the name field. Signup now requires only email and password; optional name metadata remains supported in the Supabase wrapper for other callers. |
| High | Google was below the email form and visually secondary. | Moved Google above email with a clear “or use email” divider; it is enabled when public configuration is present. The same option supports new and existing accounts. |
| High | Password requirements were hidden; there was no visibility toggle, and sign-in imposed the signup-only 8-character minimum. | Added an accessible show/hide toggle, upfront signup/reset requirements, and a passphrase hint. Sign-in now allows shorter existing passwords; signup and password updates enforce 8 characters. |
| Medium | No inline email validation or typo recovery; field/service errors could leave users unsure what to do. | Added field-level validation, known-domain typo suggestions without silent correction, actionable service messages and focus on the relevant field. Values are retained on errors; switching from a duplicate signup to sign-in preserves email but not password. |
| Medium | Email confirmation had generic copy and no resend/change-email path. | Added an explicit post-submit screen with the address, next step, spam/junk reminder, resend, a 60-second cooldown and a “Use a different email” action that preserves the typed password. Unconfirmed sign-ins can resend immediately. |
| Medium | Sign-in had no visible password recovery path. | Added email-only reset request, a privacy-safe sent state, resend, and a verified recovery callback that prompts for a new password before entering the workspace. Recovery links preserve safe project destinations. |
| Medium | Trust copy led with technical implementation details and did not explain commitment. | Added truthful “No credit card required” copy beside the CTA and private-project copy in the adjacent privacy note; retained the CodeSandbox/Sandpack warning and Privacy/Terms links. No unsupported trial, security badge or testimonial claims were added. |
| Medium | Small screens could hide the CTA or account switch below the dialog viewport. | Added a sticky mobile submit area, 44px touch targets, compact short-screen spacing and a 320px/568px layout check. The account switch remains visible at 320px; lower trust/legal content remains scrollable. |

## Measurement and hypotheses

- The app emits `catalystlab:auth-flow` DOM events and mirrors them to an existing `window.dataLayer` if present. No analytics provider, network request or persistent collection was introduced. Event details contain only mode, method, field name, stable error code and optional elapsed milliseconds; no email, password or project destination is included.
- Instrumented events: `auth_view`, `auth_form_start`, `auth_field_focus`, `auth_field_blur`, `auth_field_error`, `auth_submit`, `auth_complete`, `auth_error`, `auth_confirmation_required`, `auth_confirmation_resent`, `auth_recovery_opened`, `auth_recovery_requested`, `auth_password_updated`, `auth_google_start`, `auth_google_complete`.
- Hypothesis H1: removing name and placing Google first should improve started-to-submitted completion; compare email and Google separately. H2: typo suggestions and field-specific recovery should reduce validation abandonment. H3: resend/change-email and password recovery should improve completion after errors or stalled verification. H4: a sticky mobile CTA and visible account switch should improve mobile completion. These are test proposals, not observed lift; connect analytics before reporting conversion rates.

## Verification

- `npm run ci`: 270 tests in 36 files; lint, typecheck, build, bundle, Cloudflare and runtime dependency checks passed.
- `npm run audit:frontend:ci`: 36 states, zero failures, including login/signup focus wrapping and close/Escape behavior.
- `npm run audit:auth`: 8 Chromium flows, zero failures; 1440px, 390px and 320px, including 320×568; axe reported zero violations in the checked states. The script covers field validation, typo correction, password reveal, preservation on error, confirmation/resend/change-email, reset request/update, focus, touch targets and privacy-safe events. It uses mocked Supabase responses; it does not prove delivery by a live email provider.

## Resolution update (2026-12-30)

The production warning persisted because the Cloudflare Workers Builds environment had no `VITE_SUPABASE_*` build variables, so the deployed bundle contained no browser configuration. Fixed by serving the public configuration at runtime instead of depending only on build-time values:

- The Cloudflare Worker (`server/cloudflare-worker.ts`) and the Express server (`server.ts`) answer `/__clab/config.js` from the `SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY` runtime variables; `index.html` (and therefore every prerendered route shell, including `/login` and `/signup`) loads that script before the app boots.
- `wrangler.jsonc` now carries those public values in `vars` for both the default and `production` environments. They are public by design (the publishable key ships in every browser bundle); secret/service-role keys are refused by the same validators and produce an inert script.
- The browser client (`src/lib/supabaseConfig.ts`) prefers valid build-time values and falls back to `window.__CLAB_PUBLIC_CONFIG__`, validating the URL and key exactly as before.

The change takes effect on the next production deploy (Workers Builds from `main`, or `wrangler deploy --env production`). Supabase itself was verified healthy on 2026-12-30: project `kkmexaevkpwdobxbzbff` is `ACTIVE_HEALTHY`, email/Google/GitHub providers enabled, production site URL and `/login` redirect allow-list correct — the fault was only in the deployed bundle's missing build configuration.

## GitHub OAuth and design-system alignment (2026-12-30)

- Supabase already had the GitHub provider enabled with client credentials and the production `/login` redirect allow-list; the missing piece was the frontend. `/login` and `/signup` now offer **Continue with GitHub** beside Google, using the same PKCE popup-or-redirect flow, sanitized `/lab` destinations, and provider-aware error copy. GitHub requests only the `read:user` and `user:email` identity scopes — no repository access.
- The standalone auth pages were aligned to `DESIGN.md` and `src/index.css`: semantic `--color-*` tokens instead of raw literals in auth CSS, the shared `.btn` base and `--radius-chip` for provider actions, `--radius-card` surfaces, semantic heading classes, 44px+ controls, and a centered paper shell for the switch panel. OAuth redirect markers were generalized from Google-only to provider-aware storage, with legacy Google markers still honored.
