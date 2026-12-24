# PRODUCT — CatalystLab Build Space

**What:** A private browser-based vibe-coding platform for creating and refining web projects through source editing, live preview, in-viewport selection and autosave.

**Core loop:** sign in → create/open a project → edit source or select a supported element → see the isolated preview update → autosave a revision → return to the project later.

**Live framework:** React through CodeSandbox Sandpack’s Create React App-style preview runtime; Vite builds the CatalystLab host. The stored `react-vite` identifier is retained for compatibility. Next.js and Angular are planned adapters only; they are not runnable yet.

**Identity and persistence:** Firebase Authentication handles email/password and optional Google sign-in; Neon Postgres stores workspace project data. Project data is private to the signed-in user. Every read and mutation is authorized on the server, and project saves use revision checks.

**Execution boundary:** Project source is sent to Sandpack when a live preview is opened. It never runs in the CatalystLab origin or Express process. Users must not add secrets to project files.

**Acceptance criteria:**

- `/` and `/lab` open the workspace; unknown routes show a platform 404.
- Guests can sign in or create an account but cannot access projects before authentication.
- Users can create, list, open, update and delete their own projects only.
- React source edits and supported inspector controls update the project source and preview.
- Autosave is server-confirmed, revisioned and reports conflicts rather than overwriting concurrent edits.
- File paths and payload sizes are validated; source storage and preview execution remain separate.
- Only coding-workspace workflows are in scope; no publication or commerce surfaces remain in the app.
