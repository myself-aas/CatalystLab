# CatalystLab Build Space

CatalystLab is a private vibe-coding workspace for creating and refining web projects with source editing, an isolated live preview, in-viewport selection and autosave. The root route is the public introduction for signed-out visitors; `/lab` is the account workspace. Public product guides live at `/blog`, with About, Contact, Privacy and Terms pages.

## Framework support

- **React:** live via CodeSandbox Sandpack’s React (Create React App-style) preview runtime. The `react-vite` project identifier is retained for compatibility; Vite builds the CatalystLab host, not the preview sandbox.
- **Next.js and Angular:** adapter slots are visible in the UI but are not runnable yet.

An optional, separately deployed Cloudflare Workers AI chat app is maintained in [`apps/cloudflare-ai-chat`](apps/cloudflare-ai-chat/README.md). It has its own React Router 8 runtime, Worker entrypoint, dependency lockfile, and CI workflow; it does not change the CatalystLab workspace runtime.

The CatalystLab Worker serves the static client and proxies `/api/*` to the Express API. It maps public and private HTML routes explicitly, returns a real 404 for unknown pages, and leaves static assets to Workers Assets. Public HTML, `/sitemap.xml` and `/robots.txt` are generated from the route registry during build; private workspace routes remain noindex and no-store. Configure apex-to-`www` redirects with a Cloudflare Redirect Rule instead of a catch-all rewrite. No ad scripts are installed. If AdSense is enabled later, set the real public `ADSENSE_PUBLISHER_ID` (`pub-` plus 16 digits) in the Cloudflare Workers build environment, GitHub production environment variable, Docker build argument or `.env.production.local`. The build generates `/ads.txt` from that ID and the deployment smoke verifies the seller line when configured; no placeholder is published when it is absent. Configure applicable consent before serving ads.

The visual inspector targets marked starter elements. Supported style edits patch CSS source and save as a new project revision. Projects are private to the signed-in owner.

## DevOps assessment implementation

An isolated, local-first DevOps assessment deliverable is documented in [`docs/DEVOPS_ASSESSMENT_RUNBOOK.md`](docs/DEVOPS_ASSESSMENT_RUNBOOK.md), with source and deployment examples under [`devops-assessment/`](devops-assessment/). It does not alter the CatalystLab product runtime. Cloud provisioning and image publication are opt-in; no cloud resources or public packages are created by default.

## Development

Use Node 24 (the repository’s `.nvmrc`). Copy `.env.example` to `.env.development.local`, then set `DATABASE_URL` and the Firebase values described below. The Express launcher loads that file automatically; never commit it or expose server secrets to Vite.

```bash
npm ci
npm run db:migrate    # applies numbered server/db migrations; safe to rerun
npm run dev           # http://localhost:3000
```

For a local Postgres instance, run `docker compose --profile workspace up -d workspace-db` and set `DATABASE_URL=postgresql://catalystlab:catalystlab@localhost:5432/catalystlab` in `.env.development.local`. The port is bound to localhost; set `WORKSPACE_DB_PORT` if 5432 is occupied. Alternatively, use a Neon connection string with SSL. The migrations create the project and revision tables and indexes; legacy auth tables in the first migration are not used by the Firebase-only API.

To run the root app in Docker as well: `docker compose --profile workspace up --build -d workspace`, then `docker compose --profile workspace exec workspace npm run db:migrate`. The assessment service remains separate and is not started by the `workspace` profile.

## Firebase Auth (optional Google sign-in)

Firebase Authentication is the workspace's only identity provider. Email/password sign-in and account creation are available when Firebase web configuration is present; Google sign-in is optional. There is no Better Auth session-cookie path. Configuration splits into public browser values and a server credential:

- `VITE_FIREBASE_*` (see `.env.example`) — Firebase web app configuration. When present at build time, email/password authentication is enabled, Google can sign in or create an account, and API requests carry the Firebase ID token as a Bearer header. Without configuration, the sign-in form and Google button remain visible but report that authentication is unavailable; Firebase auth code is not loaded.
- `FIREBASE_SERVICE_ACCOUNT_JSON` or `FIREBASE_SERVICE_ACCOUNT_PATH` — the service account the server uses to verify ID tokens (Firebase console → Project settings → Service accounts). Verification fails closed with 401 when it is missing. CI sets the path to `.github/fixtures/ci-service-account.json`, a deliberate non-credential stand-in.

In the Firebase console, enable Email/Password and Google under Authentication → Sign-in method, then add every exact deployment hostname (localhost, staging, www and any preview hostname) under Authentication → Settings → Authorized domains. `VITE_FIREBASE_AUTH_DOMAIN` should be the Firebase auth domain from the web app configuration (for example, `your-project.firebaseapp.com`), not the CatalystLab site origin unless a custom auth domain is configured. Verified Firebase users own projects under the `firebase:<uid>` owner key, keeping Firebase identities namespaced in the project store. Set all four required public values (`VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID`) together; production builds reject partial configuration.

For Cloudflare Workers, set those public values in the Workers **build environment** and rebuild the client. They are embedded by Vite; adding them only as Worker runtime variables or Express secrets does not enable browser authentication. Mobile browsers use a same-tab Google redirect; desktop popup failures caused by browser restrictions fall back to it. The return destination is preserved in session storage.

## Deployment

- **Express/Docker:** deploy the root `Dockerfile` with runtime `DATABASE_URL`, `FIREBASE_SERVICE_ACCOUNT_JSON` (or `FIREBASE_SERVICE_ACCOUNT_PATH`), and `APP_ORIGIN` set to the browser-facing origin. Apply `npm run db:migrate` before serving traffic. Public `VITE_FIREBASE_*` values and `VITE_APP_ORIGIN` are Docker build arguments; they must be supplied at build time, not at runtime.
- **Cloudflare Workers:** run `npm run build`, then `npx wrangler deploy` only when ready. The Worker publishes `dist/client` and forwards `/api/*` to the Express host. Set the Worker secret `API_ORIGIN` to the HTTPS Express origin (for example, `npx wrangler secret put API_ORIGIN`); do not include a path. Keep `APP_ORIGIN` on Express aligned with the public Cloudflare origin so browser mutations pass the origin check. Without `API_ORIGIN`, API requests return JSON 503 rather than the SPA shell. The separate AI chat Worker is independent.
- **GitHub Actions:** the manual Deploy workflow builds, verifies and uploads an artifact; it does not deploy. Configure public `VITE_FIREBASE_*` and origin values as GitHub environment variables for `staging`/`production`. Runtime database and service-account credentials belong in the Express host’s secret store, not in the workflow or client bundle.
- The production server bundle and source map live outside `dist/client` and are never published as static assets.

## 21st.dev CLI

For local workstations, install `@21st-dev/cli` globally and run `21st login` once; the CLI saves its session under `~/.config/21st`. In CI, do not run interactive login. Set the `API_KEY_21ST` secret and run `npm run check:21st`; the script uses that environment variable and skips cleanly when it is absent. Never commit the API key or local CLI session.

## Security boundary

Verified Firebase ID tokens protect the workspace API. Every project query derives ownership from the verified token, namespaced as `firebase:<uid>`, and scopes reads and writes by that server-derived owner key. The API validates file paths, file counts, content size and save revisions. Project source is sent to CodeSandbox Sandpack when a preview runs; it is never evaluated in the CatalystLab origin or Express process. Do not put credentials in project files.

## Workspace agent profiles

- [Codebase Maintainer](.github/agents/codebase-maintainer.agent.md) — scoped implementation, evidence-based dead-code cleanup, product boundaries and validation.
- [CI Security Reviewer](.github/agents/ci-security-reviewer.agent.md) — GitHub Actions threat review, least privilege, immutable action pins and CI trust boundaries.

Both profiles complement the repository-wide rules in [`AGENTS.md`](AGENTS.md); they do not replace them.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Express 5 + Vite development server |
| `npm run db:migrate` | Apply the idempotent workspace schema to `DATABASE_URL` |
| `npm run build` | Vite assets, prerendered public HTML/sitemap and Express server bundle |
| `npm start` | Start the production server from `dist/server.cjs` |
| `npm test` | Vitest unit and server suites |
| `npm run typecheck` | TypeScript strict check |
| `npm run lint` | ESLint |
| `npm run ci` | Environment, lint, typecheck, tests, build, bundle, Cloudflare dry-run and runtime dependency gates |
| `npm run verify:deploy` | Smoke-check the running platform and security headers |
| `npm run sec:secrets` | Scan the working tree for secrets |

## Chat UI (chatcn)

`/chat` renders the [chatcn](https://chatcn.dev/docs/components/chatbot) chatbot block — conversation thread, composer with attachments, model picker, suggestions, streaming and stop affordances, stick-to-bottom scroll — driven by local structural state in `src/pages/ConversationPage.tsx`. No model runtime is wired: replies are streamed echoes generated in that file, so the whole surface runs offline.

chatcn.dev is not reachable from every environment, so `npx shadcn@latest add https://chatcn.dev/r/chatbot.json` was materialized by syncing the live registry: **293 files** across `src/components/ui/chatcn/` (button, conversation, message and parts, prompt-input, markdown, model-picker, reasoning, sources, suggestions, tool cards, …), `src/components/chatcn/` (the chatbot block), `src/hooks/use-chatcn-*.ts`, `src/lib/chatcn-*.ts(x)` and the `--chatcn-*` theme tokens in `src/index.css`. The lab surfaces share chatcn's motion language (`--chatcn-ease-*`, press scale, focus rings) via the microinteraction section in `src/pages/lab.css`. These chatcn files are under the chatcn License, not this repository's license.

Bundle budgets stay enforced: unsupported `math` and `mermaid` fences render their source as code, and Shiki loads three grammars only — TypeScript (which also tokenizes JavaScript and TSX), JSON and Bash; every other language falls back to plain text. The unused Mermaid and KaTeX renderers and their dependencies have been removed. Add a grammar by extending `GRAMMAR_LOADERS` in `src/lib/chatcn-highlighter.ts` and rebalancing the budget.

## Layout

- `src/pages/LabPage.tsx` — authentication gate, project list and create/open flow
- `src/pages/ConversationPage.tsx` — chatcn Conversation demo thread at `/chat`
- `src/pages/LabWorkspace.tsx` — source editor, preview, visual inspector and autosave state
- `src/pages/labFrameworks.ts` — framework adapter registry and support status
- `server/core/labRoutes.ts` — validated, Firebase-authenticated, owner-scoped project API
- `src/lib/serverAuth.ts` — Firebase ID token verification (fail-closed)
- `server/db/` — Neon pool, Drizzle model and SQL schema
- `src/tests/` — workspace, API validation and server tests
