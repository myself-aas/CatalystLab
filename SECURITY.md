# Security

**Threat model (brief):** CatalystLab is a content site with a two-endpoint JSON API. There are no accounts, no user data stores and no payment flows.

**Controls in place:**

- Helmet CSP with no `unsafe-inline` anywhere (server) and a matching static-tier policy in `public/_headers`; `script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`.
- Hand-rolled gzip middleware (`server/app.ts`) that skips streams and pre-encoded responses.
- JSON API: strict shape validation, honeypot spam traps, 24 KB body limit, in-memory rate-safe opt-in store; unknown `/api/*` returns 404 JSON, never the SPA shell.
- Real 404/soft-404 prevention: `routes.json` + `dist/404.html` (server serves 404 status; edge falls through to `404.html`).
- Secrets: none in the repo or client bundle. The Amazon tag is public by design.
- `npm run sec:secrets` scans the working tree; `npm audit --audit-level=low` gates CI.
- Supply chain: `package-lock.json` committed; `npm ci` everywhere; runtime-dep contract via `npm run check:deps`.

**Reporting:** email tips@catalystlab.tech with the reproduction. Do not open public issues for vulnerabilities.
