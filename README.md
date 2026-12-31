# CatalystLab Build Space

CatalystLab is a private vibe-coding workspace for creating and refining web projects with source editing, an isolated live preview, in-viewport selection and autosave. The root route is the public introduction for signed-out visitors; `/workspace` is the account workspace (legacy `/lab` URLs redirect there). Public product guides live at `/blog`, with About, Contact, Privacy and Terms pages.

## Framework support

- **React:** live via CodeSandbox Sandpack’s React (Create React App-style) preview runtime. The `react-vite` project identifier is retained for compatibility; Vite builds the CatalystLab host, not the preview sandbox.
- **Next.js and Angular:** adapter slots are visible in the UI but are not runnable yet.

An optional, separately deployed Cloudflare Workers AI chat app is maintained in [`apps/cloudflare-ai-chat`](apps/cloudflare-ai-chat/README.md). It has its own React Router 8 runtime, Worker entrypoint, dependency lockfile, and CI workflow; it does not change the CatalystLab workspace runtime.

The CatalystLab Worker serves the static client and proxies `/api/*` to the Express API. It maps public and private HTML routes explicitly, returns a real 404 for unknown pages, and leaves static assets to Workers Assets. Public HTML, `/sitemap.xml` and `/robots.txt` are generated from the route registry during build; private workspace routes remain noindex and no-store. Configure apex-to-`www` redirects with a Cloudflare Redirect Rule instead of a catch-all rewrite. No ad scripts are installed. If AdSense is enabled later, set the real public `ADSENSE_PUBLISHER_ID` (`pub-` plus 16 digits) in the Cloudflare Workers build environment, GitHub production environment variable, Docker build argument or `.env.production.local`. The build generates `/ads.txt` from that ID and the deployment smoke verifies the seller line when configured; no placeholder is published when it is absent. Configure applicable consent before serving ads.

The visual inspector targets marked starter elements. Supported style edits patch CSS source and save as a new project revision. Projects are private to the signed-in owner.

## DevOps assessment implementation

An isolated, local-first DevOps assessment deliverable is documented in [`docs/DEVOPS_ASSESSMENT_RUNBOOK.md`](docs/DEVOPS_ASSESSMENT_RUNBOOK.md), with source and deployment examples under [`devops-assessment/`](devops-assessment/). It does not alter the CatalystLab product runtime. Cloud provisioning and image publication are opt-in; no cloud resources or public packages are created by default.

## Development

Use Node 24 (the repository’s `.nvmrc`). Copy `.env.example` to `.env.development.local`, then set `DATABASE_URL` and the Supabase values described below. The Express launcher loads that file automatically; never commit it or expose server secrets to Vite.

```bash
npm ci
npm run db:migrate    # applies numbered server/db migrations; safe to rerun
npm run dev           # http://localhost:3000
```

For a local Postgres instance, run `docker compose --profile workspace up -d workspace-db` and set `DATABASE_URL=postgresql://catalystlab:catalystlab@localhost:5432/catalystlab` in `.env.development.local`. The port is bound to localhost; set `WORKSPACE_DB_PORT` if 5432 is occupied. Alternatively, use a Neon connection string with SSL. The migrations create the project, revision and optional legacy-owner mapping tables and indexes; legacy auth tables in the first migration are not used by the Supabase API.

To run the root app in Docker as well: `docker compose --profile workspace up --build -d workspace`, then `docker compose --profile workspace exec workspace npm run db:migrate`. The assessment service remains separate and is not started by the `workspace` profile.

## Supabase Auth (email/password, Google, and GitHub)

Supabase Authentication is the workspace’s only identity provider. Email/password sign-up and sign-in, Google sign-in, and GitHub sign-in are available when public project configuration is present. There is no application session-cookie path or Firebase dependency.

- `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (see `.env.example`) — public browser settings embedded at build time. `VITE_SUPABASE_ANON_KEY` is accepted as the legacy alternative. The project URL is the HTTPS origin, for example `https://<project-ref>.supabase.co`. Without configuration, the UI reports that sign-in is unavailable and does not load the auth SDK.
- `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (or `SUPABASE_ANON_KEY`) — Express runtime settings for verifying each bearer token through Supabase Auth. The corresponding `VITE_` values are accepted as a fallback when explicitly available at runtime. No service-role key or service account is needed; never put a secret key in a `VITE_` variable.
- Supabase Auth uses PKCE. The browser returns to `/login` for Google/GitHub OAuth and email confirmation, including when signup started on `/signup`. Deep-link destinations are sanitized and preserved. Desktop OAuth sign-in uses a popup when permitted; mobile and blocked popups use a same-tab redirect. GitHub requests only `read:user`/`user:email` identity scopes, not repository access. Email confirmation is shown when Supabase requires it.
- The Supabase project’s Auth URL configuration must allow the exact application callback for each origin (for example `https://www.catalystlab.tech/login**`, `https://staging.catalystlab.tech/login**`, and `http://localhost:3000/login**`). Set the Site URL to the canonical application origin. For a custom Supabase domain, add that exact origin to `public/_headers` and to the Express CSP configuration; the default static policy already allows `https://*.supabase.co`.

For Cloudflare Workers, set the public values in the Workers **build environment** and rebuild the client. They are embedded by Vite; adding them only as Worker runtime variables or Express secrets does not enable browser authentication.

### Existing project ownership

New Supabase owners are stored as `supabase:<user UUID>`. Existing `firebase:<uid>` projects and revisions are not changed or auto-linked by email. An operator can explicitly link a verified Supabase UUID to a known legacy owner in the Neon project database after applying migrations:

```sql
INSERT INTO public.lab_auth_owner_aliases (supabase_user_id, legacy_owner_id)
VALUES ('<verified-supabase-user-uuid>', 'firebase:<verified-legacy-firebase-uid>')
ON CONFLICT DO NOTHING;
```

Both IDs must be independently verified; never accept a mapping from an untrusted user. An alias is unique in both directions and the linked account continues to use its legacy project and revision owner key. No application endpoint exposes or creates aliases.

## Deployment

- **Express/Docker:** deploy the root `Dockerfile` with runtime `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (or `SUPABASE_ANON_KEY`), and `APP_ORIGIN` set to the browser-facing origin. Apply `npm run db:migrate` before serving traffic. Public `VITE_SUPABASE_*` values and `VITE_APP_ORIGIN` are Docker build arguments; they must be supplied at build time, not at runtime.
- **Cloudflare Workers:** run `npm run build`, then `npx wrangler deploy --env=""` for the existing default configuration only when ready. The Worker publishes `dist/client` and forwards `/api/*` to the Express host. Set the Worker secret `API_ORIGIN` to the HTTPS Express origin (for example, `npx wrangler secret put API_ORIGIN`); do not include a path. Keep `APP_ORIGIN` on Express aligned with the public Cloudflare origin so browser mutations pass the origin check. Without `API_ORIGIN`, API requests return JSON 503 rather than the SPA shell. The separate AI chat Worker is independent. Phase 1 edge Worker configurations and live routing gates are documented in [`docs/routing.md`](docs/routing.md); production routing is opt-in and was not published here.
- **GitHub Actions:** the manual Deploy workflow builds, verifies and uploads an artifact; it does not deploy. Configure public `VITE_SUPABASE_*` and origin values as repository or `staging`/`production` environment Actions secrets or variables; secrets take precedence. The workflow also accepts `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (or anon-key equivalents) as build fallbacks and fails rather than publishing an unconfigured artifact. Set the runtime Supabase values and `DATABASE_URL` on the Express host itself; GitHub Actions secrets do not configure that host.
- The production server bundle and source map live outside `dist/client` and are never published as static assets.

## 21st.dev CLI

For local workstations, install `@21st-dev/cli` globally and run `21st login` once; the CLI saves its session under `~/.config/21st`. In CI, do not run interactive login. Set the `API_KEY_21ST` secret and run `npm run check:21st`; the script uses that environment variable and skips cleanly when it is absent. Never commit the API key or local CLI session.

## Security boundary

Verified Supabase access tokens protect the workspace API. Every project query derives ownership from the verified token, namespaced as `supabase:<uid>` unless explicitly linked to an existing owner, and scopes reads and writes by that server-derived owner key. The API validates file paths, file counts, content size and save revisions. Project source is sent to CodeSandbox Sandpack when a preview runs; it is never evaluated in the CatalystLab origin or Express process. Do not put credentials in project files.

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
| `npm run ci` | Environment, Phase 1 routing audit, lint, typecheck, tests, build, bundle, Cloudflare dry-runs and runtime dependency gates |
| `npm run audit:phase1` | Audit local Wrangler routes, production flags, bindings and DNS snapshot; no network calls |
| `npm run check:cloudflare:edge` | Dry-run the production marketing route and all four Phase 1 edge Worker configurations without deploying |
| `npm run verify:deploy` | Smoke-check the running platform and security headers |
| `npm run sec:secrets` | Scan the working tree for secrets |

## Chat UI (chatcn)

`/chat` renders the [chatcn](https://chatcn.dev/docs/components/chatbot) chatbot block — conversation thread, composer with attachments, model picker, suggestions, streaming and stop affordances, stick-to-bottom scroll — driven by local structural state in `src/pages/ConversationPage.tsx`. No model runtime is wired: replies are streamed echoes generated in that file, so the whole surface runs offline.

chatcn.dev is not reachable from every environment, so `npx shadcn@latest add https://chatcn.dev/r/chatbot.json` was materialized by syncing the live registry. Components that nothing imports have been removed, except a few kept for the planned agent studio (graph, trace, approvals, evaluations and similar); restore any other from the registry or git history. The files live in `src/components/ui/chatcn/` (button, conversation, message and parts, prompt-input, markdown, model-picker, reasoning, sources, suggestions, tool cards, …), `src/components/chatcn/` (the chatbot block), `src/hooks/use-chatcn-*.ts`, `src/lib/chatcn-*.ts(x)` and the `--chatcn-*` theme tokens in `src/index.css`. The lab surfaces share chatcn's motion language (`--chatcn-ease-*`, press scale, focus rings) via the microinteraction section in `src/pages/lab.css`. These chatcn files are under the chatcn License, not this repository's license.

Bundle budgets stay enforced: unsupported `math` and `mermaid` fences render their source as code, and Shiki loads three grammars only — TypeScript (which also tokenizes JavaScript and TSX), JSON and Bash; every other language falls back to plain text. The unused Mermaid and KaTeX renderers and their dependencies have been removed. Add a grammar by extending `GRAMMAR_LOADERS` in `src/lib/chatcn-highlighter.ts` and rebalancing the budget.

## Layout

- `src/pages/LabPage.tsx` — authentication gate, project list and create/open flow
- `src/pages/ConversationPage.tsx` — chatcn Conversation demo thread at `/chat`
- `src/pages/LabWorkspace.tsx` — source editor, preview, visual inspector and autosave state
- `src/pages/labFrameworks.ts` — framework adapter registry and support status
- `server/core/labRoutes.ts` — validated, Supabase-authenticated, owner-scoped project API
- `src/lib/serverAuth.ts` — Supabase access-token verification (fail-closed)
- `server/db/` — Neon pool, Drizzle model and SQL schema
- `src/tests/` — workspace, API validation and server tests
