# Security

CatalystLab Build Space stores user accounts and private project source. Security boundaries are enforced on the server and in the preview runtime.

## Controls

- Firebase Authentication is the sole identity provider. Email/password and optional Google sign-in issue Firebase ID tokens; `firebase-admin` verifies tokens server-side using `FIREBASE_SERVICE_ACCOUNT_JSON` or `FIREBASE_SERVICE_ACCOUNT_PATH`. Verification fails closed with 401 when the credential is missing or the token is invalid. Firebase owner keys are namespaced as `firebase:<uid>`.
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
