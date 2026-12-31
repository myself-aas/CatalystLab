# PRODUCT — CatalystLab

**What:** An AI agent builder and live deployment platform (behind the `AGENT_STUDIO_ENABLED` flag): create agents from templates, edit them visually or in an accessible outline, run durable simulations that stop for human approval before any consequential action, publish immutable versions and deploy them — alongside the private coding workspace for creating and refining web projects through source editing, live preview and autosave. Unrelated commerce and editorial-publishing modules remain out of scope.

**Core loop:** sign in → create/open a project → edit source or select a supported element → see the isolated preview update → autosave a revision → return to the project later.

**Live framework:** React through CodeSandbox Sandpack’s Create React App-style preview runtime; Vite builds the CatalystLab host. The stored `react-vite` identifier is retained for compatibility. Next.js and Angular are planned adapters only; they are not runnable yet.

**Identity and persistence:** Supabase Authentication handles email/password, Google, and GitHub sign-in; Neon Postgres stores workspace project data. Project data is private to the signed-in user. Every read and mutation is authorized on the server, and project saves use revision checks.

**Execution boundary:** Project source is sent to Sandpack when a live preview is opened. It never runs in the CatalystLab origin or Express process. Users must not add secrets to project files.

**Acceptance criteria:**

- `/` and `/workspace` open the workspace (legacy `/lab` URLs permanently redirect there); unknown routes show a platform 404.
- Guests can sign in or create an account but cannot access projects before authentication.
- Users can create, list, open, update and delete their own projects only.
- React source edits and supported inspector controls update the project source and preview.
- Autosave is server-confirmed, revisioned and reports conflicts rather than overwriting concurrent edits.
- File paths and payload sizes are validated; source storage and preview execution remain separate.
- Only agent-building, deployment and coding-workspace workflows are in scope; the studio is simulation-only (mock tools, stub model, no live integrations) until the production-runtime plan lands, and no unrelated commerce or editorial-publishing surfaces are added.
