# CatalystLab Build Space

CatalystLab is a private vibe-coding workspace for creating and refining web projects with source editing, an isolated live preview, in-viewport selection and autosave. The root route and `/lab` open the same workspace.

## Framework support

- **React + Vite:** live via CodeSandbox Sandpack.
- **Next.js and Angular:** adapter slots are visible in the UI but are not runnable yet.

An optional, separately deployed Cloudflare Workers AI chat app is maintained in [`apps/cloudflare-ai-chat`](apps/cloudflare-ai-chat/README.md). It has its own React Router 8 runtime, Worker entrypoint, dependency lockfile, and CI workflow; it does not change the CatalystLab workspace runtime.

For the CatalystLab Workers deployment, configure SPA fallback through Workers asset settings. Workers do not accept absolute destinations in `_redirects`, and a catch-all rewrite to `/index.html` can loop; configure apex-to-`www` redirects with a Cloudflare Redirect Rule instead.

The visual inspector targets marked starter elements. Supported style edits patch CSS source and save as a new project revision. Projects are private to the signed-in owner.

## DevOps assessment implementation

An isolated, local-first DevOps assessment deliverable is documented in [`docs/DEVOPS_ASSESSMENT_RUNBOOK.md`](docs/DEVOPS_ASSESSMENT_RUNBOOK.md), with source and deployment examples under [`devops-assessment/`](devops-assessment/). It does not alter the CatalystLab product runtime. Cloud provisioning and image publication are opt-in; no cloud resources or public packages are created by default.

## Development

```bash
npm ci
npm run dev           # http://localhost:3000
```

The Express launcher loads injected `DATABASE_URL` from `.env.development.local`. Production environments must provide these through the project environment; never commit environment files or expose secrets to the browser.

## Firebase Auth (optional Google sign-in)

The workspace accepts either a Better Auth session cookie (email/password, the default) or a Firebase ID token for Google sign-in. Configuration splits into public browser values and a server credential:

- `VITE_FIREBASE_*` (see `.env.example`) — the Firebase web app config. When present at build time, the sign-in panel shows "Continue with Google" and API requests carry the Firebase ID token as a Bearer header; when empty, the UI and code paths compile out and the Firebase chunk is never fetched.
- `FIREBASE_SERVICE_ACCOUNT_JSON` or `FIREBASE_SERVICE_ACCOUNT_PATH` — the service account the server uses to verify ID tokens (Firebase console → Project settings → Service accounts). Verification fails closed with 401 when it is missing. CI sets the path to `.github/fixtures/ci-service-account.json`, a deliberate non-credential stand-in.

In the Firebase console, enable **Google** under Authentication → Sign-in method and add every deployment origin (localhost, staging, www) under Authentication → Settings → Authorized domains. Verified Firebase users own projects under the `firebase:<uid>` owner key, which cannot collide with Better Auth user IDs.

## 21st.dev CLI

For local workstations, install `@21st-dev/cli` globally and run `21st login` once; the CLI saves its session under `~/.config/21st`. In CI, do not run interactive login. Set the `API_KEY_21ST` secret and run `npm run check:21st`; the script uses that environment variable and skips cleanly when it is absent. Never commit the API key or local CLI session.

## Security boundary

Better Auth sessions and verified Firebase ID tokens protect the workspace API. Every project query derives ownership from the verified session (or a verified Firebase token, namespaced as `firebase:<uid>`) and scopes reads and writes by the server-provided user ID. The API validates file paths, file counts, content size and save revisions. Project source is sent to CodeSandbox Sandpack when a preview runs; it is never evaluated in the CatalystLab origin or Express process. Do not put credentials in project files.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Express 5 + Vite development server |
| `npm run build` | Vite production assets and Express server bundle |
| `npm start` | Start the production server from `dist/server.cjs` |
| `npm test` | Vitest unit and server suites |
| `npm run typecheck` | TypeScript strict check |
| `npm run lint` | ESLint |
| `npm run ci` | Environment, lint, typecheck, tests, build, bundle and runtime dependency gates |
| `npm run verify:deploy` | Smoke-check the running platform and security headers |
| `npm run sec:secrets` | Scan the working tree for secrets |

## Chat UI (chatcn)

`/chat` renders the [chatcn](https://chatcn.dev/docs/components/chatbot) chatbot block — conversation thread, composer with attachments, model picker, suggestions, streaming and stop affordances, stick-to-bottom scroll — driven by local structural state in `src/pages/ConversationPage.tsx`. No model runtime is wired: replies are streamed echoes generated in that file, so the whole surface runs offline.

chatcn.dev is not reachable from every environment, so `npx shadcn@latest add https://chatcn.dev/r/chatbot.json` was materialized by syncing the live registry: **293 files** across `src/components/ui/chatcn/` (button, conversation, message and parts, prompt-input, markdown, model-picker, reasoning, sources, suggestions, tool cards, …), `src/components/chatcn/` (the chatbot block), `src/hooks/use-chatcn-*.ts`, `src/lib/chatcn-*.ts(x)` and the `--chatcn-*` theme tokens in `src/index.css`. The lab surfaces share chatcn's motion language (`--chatcn-ease-*`, press scale, focus rings) via the microinteraction section in `src/pages/lab.css`. These chatcn files are under the chatcn License, not this repository's license.

Bundle budgets stay enforced, which cost two integrations: Mermaid and KaTeX are installed but not shipped (` ```math ` and ` ```mermaid ` fences render their source as code), and Shiki loads three grammars only — TypeScript (which also tokenizes JavaScript and TSX), JSON and Bash; every other language falls back to plain text. Add a grammar by extending `GRAMMAR_LOADERS` in `src/lib/chatcn-highlighter.ts` and rebalancing the budget.

## Layout

- `src/pages/LabPage.tsx` — authentication gate, project list and create/open flow
- `src/pages/ConversationPage.tsx` — chatcn Conversation demo thread at `/chat`
- `src/pages/LabWorkspace.tsx` — source editor, preview, visual inspector and autosave state
- `src/pages/labFrameworks.ts` — framework adapter registry and support status
- `server/core/auth.ts` — Better Auth configuration
- `server/core/labRoutes.ts` — validated, owner-scoped project API
- `src/lib/serverAuth.ts` — Firebase ID token verification (fail-closed)
- `server/db/` — Neon pool, Drizzle model and SQL schema
- `src/tests/` — workspace, API validation and server tests
