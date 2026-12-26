# Security

CatalystLab Build Space stores user accounts and private project source. Security boundaries are enforced on the server and in the preview runtime.

## Controls

- Supabase Authentication is the sole identity provider. Email/password and Google sign-in issue Supabase access tokens; the Express API verifies each token with Supabase Auth using the project URL and public key. Verification fails closed with 401 when configuration is missing or the token is invalid. New owner keys are namespaced as `supabase:<uid>`; existing Firebase owner keys are available only through an explicit operator-managed alias.
- Every project query is owner-scoped by the verified user ID. Client-supplied ownership is ignored.
- Project file paths, file counts, file sizes, project size and save revisions are validated before database writes.
- Project code is run by CodeSandbox Sandpack in an isolated preview, never evaluated in the app origin or Express process.
- Content Security Policy denies inline scripts, limits resources and permits only the Sandpack preview frame origins needed by the workspace. Development allows Vite-injected styles only; production keeps the stricter policy.
- Unknown `/api/*` requests return JSON 404s. API errors do not expose SQL or credential details.
- `npm run sec:secrets` scans the working tree and `npm audit --audit-level=low` is part of CI.

## Handling secrets

Never commit environment files, expose database or auth secrets to the browser, or store credentials inside project source. Preview code is transmitted to Sandpack when a preview runs.

## Reporting

Report suspected vulnerabilities privately to the project maintainers. Do not open a public issue with exploit details.
