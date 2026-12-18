# CatalystLab v0-style feature brief

## Goal

Add AI-assisted code generation, GitHub import/export, runnable additional frameworks, and a low-cost deployment path to CatalystLab, while keeping the product usable without paid subscriptions or a payment card.

## Existing product facts

- The main workspace is React + Vite, uses CodeSandbox Sandpack for editing and preview, and stores projects in Neon through the Express API.
- Firebase Authentication is the current user identity provider; server routes verify Firebase ID tokens and scope project access by owner.
- Next.js and Angular appear as planned adapters, not runnable runtimes.
- `apps/cloudflare-ai-chat` is a separate Cloudflare Worker with a public, unauthenticated `/api/chat` endpoint; it streams from a Workers AI binding and is not wired into the main workspace.
- The root GitHub Actions deploy workflow only builds, smoke-tests, and uploads artifacts. It does not deploy the live product.

## Reference feature inventory from the requested platforms

The target is a coherent, exportable CatalystLab builder—not a clone of each company's proprietary managed platform. These are the capabilities the roadmap must account for:

| Capability family | Google AI Studio | Lovable | Base44 | CatalystLab target |
| --- | --- | --- | --- | --- |
| Build conversation | Prompt-to-app, context-aware multi-file agent, code verification, chat iteration, speech input | Plan/Chat/Agent modes, queued prompts, error repair | Prompt-to-full-stack app, agents/superagents | Planning and build modes; inspectable multi-file proposals; optional browser dictation; explicit apply/revert |
| Visual build loop | Live preview, annotate/highlight UI, code tab | Preview toolbar, selection, inline text/style edits, annotations/comments, design guidance | Visual editor, responsive layout | Keep the existing inspector; add click-to-edit/annotate, comments on preview, design-system tokens, phone/tablet/desktop flow testing |
| Project lifecycle | Gallery/remix, GitHub import, ZIP export, app sharing | Templates, remix, ZIP/repository/website import, files/assets, drafts, version history, folders/search | Templates, versioning, code export/eject, cloud sandbox | Starter gallery/remix, ZIP and GitHub import/export, user-owned website/design references, assets, autosaved checkpoints, drafts/compare/restore, project organization |
| Code/runtime | React web with Node server; native Android Kotlin/Compose; npm, server secrets, console | Code editor, browser preview, React/Vite and newer TanStack Start, mobile apps | React/TanStack Start SSR, code editor, console/network, cloud sandbox, CLI | Preserve React/Vite; add supported web runtimes; add isolated build/log/network visibility; provide portable source. Do not imply server runtime where only static preview exists |
| Backend/data | Firestore, Firebase Auth, server runtime, Google integrations | Supabase DB/Auth/Storage/Realtime/Edge Functions and secrets | Managed NoSQL/Auth/storage/email/functions/realtime | Integrate the user's owned Supabase project: migrations, typed data, RLS, auth, storage, realtime, Edge Functions, secret management; keep services optional and cost/limit-aware |
| Git/collaboration | Two-way GitHub sync and collaboration | GitHub/GitLab/Bitbucket/Azure DevOps sync, branch switching, PRs, roles, sharing | GitHub sync, branches/PRs; project sharing and teams | GitHub App-based selected-repo sync first; branch/diff/PR flow, project roles/comments and optional realtime collaboration |
| Integrations/agents | Google Workspace connectors and Google AI chips | Supabase, Stripe, Resend, Clerk, Make, Replicate, MCP/chat clients | OAuth connectors, custom OpenAPI integrations, app MCP, automations, in-app agents | Provider-neutral connector boundary, consent/scope UI, user-owned secrets, app-action registry/MCP, scheduled automation only where free quota allows |
| AI provider choice | Gemini API / account-based Google services | Managed AI and integrations | Managed AI capabilities | Optional BYOK inference: users connect their own supported AI provider API keys; CatalystLab's free default remains available and never silently switches providers |
| Test/security/deploy | Verified execution, secrets, Cloud Run publish, share links | responsive flow preview, automatic DB/RLS checks, drafts, publish and hosting | security scans, test dashboard, hosting/domains, managed APIs | deterministic tests, dependency/RLS/security checks, preview-vs-published separation, approvals, free static Cloudflare deploy, rollback, no paid default |
| Mobile | Native Android preview/export and Play testing | Expo/React Native iOS/Android builds and device preview | responsive web apps and code export | PWA installability first; Android/iOS source-generation prototype only after a no-cost runtime feasibility gate. App-store distribution is not part of the no-card target |

Official references reviewed: [Google AI Studio Build mode](https://ai.google.dev/gemini-api/docs/aistudio-build-mode), [Lovable docs index](https://docs.lovable.dev/llms.txt), [Lovable projects](https://docs.lovable.dev/features/projects/overview), [Lovable Supabase integration](https://docs.lovable.dev/integrations/supabase), [Lovable Git sync](https://docs.lovable.dev/integrations/git-integration), [Base44 developer overview](https://docs.base44.com/developers/app-code/overview/introduction), [Base44 GitHub](https://docs.base44.com/Integrations/Using-GitHub), and [Base44 integrations](https://docs.base44.com/Integrations/Using-integrations).

## Requirements and hard constraints

1. Deliver all four feature areas: AI code generation, GitHub integration, more runnable frameworks, and user-project deployment.
2. Do not require a paid plan or credit card for the default path. As documented on 2026-12-17, Cloudflare Workers AI provides 10,000 free Neurons per day; stop gracefully when that allowance or another free limit is reached, and never enable paid overage. Recheck official quota and model eligibility before implementation because provider terms can change.
3. Do not depend on GitHub Models; GitHub marks the service retired as of 2026-07-30 (https://docs.github.com/billing/managing-billing-for-your-products/about-billing-for-github-models).
4. Keep project APIs authenticated with verified Firebase identity and owner-scoped. Do not put provider secrets, OAuth credentials, API keys, or deployment tokens into browser bundles or generated project source.
5. Require explicit user consent for repository access, writes, and each production deployment. Limit GitHub permissions to selected repositories and required operations.
6. Keep the current React + Vite path working. Additional framework previews must remain isolated from the CatalystLab origin and server.
7. First deployment target is a static build on the user's own Cloudflare Workers Free account using a GitHub repository and a user-added GitHub Actions secret. No new domain purchase is required; custom-domain setup is optional and may cost separately.
8. A hard quota, missing binding, missing credentials, unsupported framework mode, or provider outage must fail closed with a clear UI state rather than create a charge or silently fall back to a paid service.
9. No hosted service configuration, database migration, repository authorization, or production deployment may be performed without explaining the exact external change and getting the user's approval first.

## Zero-cost boundary

- AI Studio's eligible Cloud Run Starter Tier is account/region/terms-dependent, and paid Google Cloud can incur usage. Lovable's managed Cloud, Base44's built-in services, paid model/provider access, SMS/email delivery, custom domain registration, and payment processing are not guaranteed free. They are not dependencies for CatalystLab's default path.
- Supabase Free currently has quotas and may pause projects after inactivity. CatalystLab must show the connected project's provider-side limits, not promise uninterrupted managed infrastructure.
- Use Cloudflare Workers AI only while the documented Workers Free allocation is available; the official pricing page currently lists 10,000 Neurons/day. Do not auto-enable paid overage or silently switch to a provider requiring billing.
- Native app code generation/export may be included if local/browser preview is free. Apple App Store membership and Google Play full distribution require paid developer accounts, so store publication is explicitly excluded from the no-card acceptance path. PWA installability and local Android testing are preferred alternatives.
- External connectors may require the user's own OAuth app, account, provider quota, or paid subscription. Gate each connection behind user consent and label outside costs; no connector gets an implicit shared service credential.
- Bring-your-own-key (BYOK) inference is optional and explicitly separate from the no-card default. Users may incur provider charges; show provider/model and billing warning before storing or making a request. BYOK must never be a hidden fallback, shared credential, or reason to disable the free path.
- BYOK secrets are encrypted with a managed server-side key, scoped to the owning user/provider, never returned after save, never logged, sent to analytics, exposed to browsers/generated apps, or used for unrelated work. If secure encryption/key rotation and access controls cannot be validated, do not enable BYOK.

## Acceptance criteria

- AI: a signed-in user can request a code change for the currently open project, inspect a bounded diff, apply or discard it, and retain autosave/revision conflict behavior. The endpoint verifies Firebase identity and enforces request/output limits; free-quota exhaustion produces a recoverable message.
- GitHub: a user can connect a GitHub App, select authorized repositories, import a compatible project, and push changes to a selected repository. Tokens are short-lived or encrypted at rest; access is scoped and revocable.
- Frameworks: React + Vite remains ready. Next.js static-export and Angular static projects can be created, edited, previewed in an isolated supported runtime, and saved. Unsupported server-only features are clearly identified rather than falsely marked ready.
- Deployment: a user can prepare a selected repository for a static Cloudflare Workers deployment, see the exact generated workflow/configuration and required GitHub secret names, and explicitly confirm before the deployment action runs. No card or paid-plan setup is requested.
- Builder workflow includes planning/chat/build modes, context attachments, multi-file changes shown as diffs, visual select/annotate/edit, live responsive previews, code view, progress/logs, user-approved draft apply/revert, and version checkpoints.
- Project lifecycle includes starter gallery/remix, safe ZIP/GitHub import and export, user-owned website/design references, asset uploads, searchable/organized projects, automatic history, and independently reviewable drafts.
- Supabase-backed app features can be prompted/configured through reviewed migrations and include Auth, Postgres data with RLS, Storage, Realtime, Edge Functions, generated types, and a server-only secrets workflow. Existing Firebase/Neon data stays intact until an explicit migration is approved.
- GitHub supports selected-repository authorization, import, two-way branch sync, conflict detection, diffs, and PR creation/review without storing long-lived credentials in browser code.
- Workspace/app roles, private preview sharing, comments, and optional real-time collaboration are covered in a separate testable phase; no public project is created by default.
- Integrations have least-scope per-user OAuth/service connections, revocation, secret handling, an extensible OpenAPI/MCP tool boundary, and explicit cost notices for external APIs.
- BYOK inference is opt-in per user and provider; supports adding, testing, selecting, rotating, and revoking a key; validates provider/model compatibility; encrypts credentials at rest; redacts secrets from logs/errors; enforces request limits; and never makes a provider call until the user selects that provider and confirms provider billing responsibility. Free inference remains the default, with no silent fallback in either direction.
- Static projects can be tested, scanned, reviewed, published and rolled back through a no-card Cloudflare Free path. Preview and production remain separate; production publish always requires confirmation.
- PWA support is included. Native Android/iOS source generation is a gated exploratory phase; App Store/Google Play distribution is outside zero-card scope.
- Tests cover identity, ownership, repository permission failures, malicious project files, provider/quota failures, build failures, and cancellation paths.
