# AGENTS.md — CatalystLab

CatalystLab is an AI agent builder and live deployment platform — with a private coding workspace — built with React 19, Vite 8, Express 5, Supabase Auth (email/password and Google) and Neon Postgres. React + Vite is the only runnable framework adapter. Next.js and Angular are planned and must not be represented as supported until their isolated runtimes are implemented.

## Product and security rules

1. Keep this repository focused on the coding workspace and the agent studio. Do not add unrelated commerce or editorial-publishing modules.
2. Authorize every project read and mutation on the server. Derive ownership from a verified Supabase access token (`src/lib/serverAuth.ts`, owner key `supabase:<uid>` unless an operator explicitly linked a legacy owner) and filter every project query by the verified user ID. Never trust client-supplied ownership; an unverifiable token must fail closed with 401.
3. Treat project files as untrusted. Execute them only through the isolated Sandpack preview; never evaluate them in the CatalystLab origin or Express process. Validate file paths, file counts, project size and revisions. Do not put secrets in project source.
4. Autosaves must compare revisions and surface conflicts rather than silently overwrite concurrent changes.
5. Add new framework support only through a dedicated adapter with its own starter, isolated runtime and tests.
6. TypeScript is strict; ESLint must be clean. Run `npm run ci` before handing off.

## Architecture

- `src/pages/LabPage.tsx` — auth gate, project list/create/open flow
- `src/pages/LabWorkspace.tsx` — code editor, preview, visual inspector and save status
- `src/pages/workspaceFrameworks.ts` — adapter registry and support status
- `src/lib/supabase.ts` — browser email/password and Google OAuth flows
- `server/core/workspaceRoutes.ts` — validated, owner-scoped project API
- `src/lib/serverAuth.ts` — Supabase access-token verification (fail-closed)
- `server/db/` — Neon pool, Drizzle project model and SQL schema
- `src/agents/` — browser-safe agent manifest contract, tool catalog, operations and templates shared by client and server
- `server/agents/` — agent tenancy repository, `/api/agents` routes, simulated runtime and tool gateway (behind `AGENT_STUDIO_ENABLED`)
- `src/pages/studio/` — agent studio pages: agent list, outline editor, inspector, graph view and run panel
- `server.ts` — Express/Vite development host and production SPA server

## Verification

`npm run ci` runs environment checks, lint, typecheck, tests, build, bundle and runtime dependency gates. `npm run verify:deploy http://127.0.0.1:3000` checks the running platform and security headers. Run `npm run sec:secrets` before committing.
