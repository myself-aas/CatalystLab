# CLab — Phase 0 integrations and registration gates

Evidence date: **2026-12-24 UTC**. No client secret, private key, bot token, PAT, or OAuth token was created, requested, stored in Git, or echoed in chat. Public IDs below are explicitly **not issued** where registration did not occur. The owner for all provider registrations is **Ashif Ahmed Shuvo / `myself-aas`** (repository and account owner); the Cloudflare account owner is the same named owner unless delegated.

## GitHub App — P0-07

- Register a **GitHub App**, not an OAuth App, under `myself-aas`: [registration UI](https://github.com/settings/apps/new). The authenticated CLI is not a registration mechanism; the owner must complete the UI/manifest flow and installation.
- Proposed webhook: `https://hooks.catalystlab.tech/github` (future; not registered). Proposed callback: `https://auth.catalystlab.tech/github/callback` (future; not registered). The current `webhook-in` and `oauth-callback` Workers only implement health in Phase 1.
- Permissions from the plan, with rationale:

| Permission | Access | Why |
|---|---|---|
| Repository: Contents | Read & write | Import files; push via Git Data API; seed commits |
| Repository: Metadata | Read | Mandatory GitHub App metadata access |
| Repository: Workflows | Read & write | Create/update workflow and dispatch builds |
| Repository: Pull requests | Read & write | PR integration and status updates |
| Repository: Webhooks | Read & write | Manage repository delivery configuration if used |
| Repository: Administration | Read & write | Repository creation/administration; only enable when that feature is activated |

- Events: `push`, `pull_request`, `workflow_run`, `installation`, `installation_repositories`, `repository`.
- Public IDs: App ID **not issued**; client ID **not issued**; installation ID **not issued**. Secrets: client secret, webhook secret and private key **not issued**; store in the platform secret manager only. Installation tokens are short-lived and must never be persisted.
- Observed: `gh repo view` reports `myself-aas/CatalystLab` public; `gh api /user/installations` listed only `arena-ai-coding-agent` ID `157244654`, not a CLab publishing App. An earlier `/repos/myself-aas/CatalystLab/installation` call returned HTTP 401 `A JSON web token could not be decoded`; that endpoint requires an App JWT and does not establish registration. The Arena GitHub connector is `unsupported`; CLI remains available for repository operations, not App registration.
- Sources: [GitHub registration](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/registering-a-github-app), [App permissions](https://docs.github.com/en/rest/reference/permissions-required-for-github-apps).

## OAuth, PAT and connector capability table — P0-08

| Provider | Auth / minimum capability | Verification or free-tier constraint | Rate/retry policy | Tenant usable | Evidence / blocker |
|---|---|---|---|---|---|
| Google (Drive/Sheets/Gmail/Calendar) | OAuth2 + PKCE; start with `openid email profile` for identity; request product scopes incrementally (for example `drive.file` only when needed) | External Testing: up to 100 listed test users; unverified sensitive/restricted scopes: 100-new-user cap and interstitial; basic identity scopes are exempt from the testing allowlist/expiry | Drive quotas are project/user-specific; respect 403 quota and 429 with bounded exponential backoff; do not assume a fixed quota for all Google APIs | No by default; control-plane only | Arena connector `unsupported`; no CLab client ID/secret or verification status. [Google audience](https://support.google.com/cloud/answer/15549945?hl=en), [unverified apps](https://support.google.com/cloud/answer/7454865?hl=en), [Drive quotas](https://developers.google.com/workspace/drive/api/guides/quotas) |
| Notion | OAuth2 for public integration; internal integration token is the zero-friction fallback | Public OAuth can be used without Marketplace listing; listing requires Notion security review. Select **Any workspace** only for public distribution; users choose page access | 180 requests/minute for non-Business/Enterprise workspaces; 600 for Business/Enterprise; honor `Retry-After` on 429/529, bounded backoff | No by default; control-plane only | Arena connector `disconnected`; no CLab client ID/secret. [Public integrations](https://developers.notion.com/guides/connections-and-tokens/public-integrations/overview), [rate limits](https://developers.notion.com/reference/request-limits) |
| Supabase | Management API OAuth2 + PKCE; minimum `projects:read` for discovery, add `database:read`/`storage:read` only when needed; PAT fallback only for operator use | Organization dashboard publishes OAuth apps; scopes are read/write and role-dependent. The connected project is not a CLab OAuth registration | 120/minute per user/project or organization/endpoint; OAuth app quota is shared across its users; honor `X-RateLimit-Reset` | No by default; service-role key never reaches tenant code | Arena connector enabled; existing project `kkmexaevkpwdobxbzbff`, `ACTIVE_HEALTHY`; no OAuth-app creation/list tool, so no CLab client ID/secret. [OAuth guide](https://supabase.com/docs/guides/integrations/build-a-supabase-oauth-integration), [scopes](https://supabase.com/docs/guides/integrations/build-a-supabase-oauth-integration/oauth-scopes), [rate limits](https://supabase.com/docs/reference/api/introduction) |
| Vercel | PAT; prefer a project-scoped token, otherwise team-scoped; never use full account if a narrower scope suffices | Hobby is personal/non-commercial only; use for status, not as a build backend. PAT value is shown once | Honor provider rate headers; do not assume a fixed quota or retry destructive requests blindly | No by default; control-plane only | Arena connector enabled; `validate_credential` succeeded; `list_projects` with search `catalystlab` returned zero accessible projects. No token-creation tool; no PAT was minted or stored. [PAT scopes](https://vercel.com/docs/accounts/access-tokens), [Hobby terms](https://vercel.com/legal/terms) |
| Cloudflare | Scoped API token; exact P1-04 scope set is in `docs/routing.md` | Never use a global key; D1/R2 provisioning may require separate account permissions | Honor 429 and bounded retries; never retry destructive operations blindly | No by default; control-plane only | Arena connector `unsupported`; no token in environment; `wrangler whoami` unauthenticated |
| Discord | HTTP interactions public key + application ID; bot token only for REST calls | HTTP endpoint must verify Ed25519 signatures and answer PING with PONG; no Gateway required | Respect 429 `retry_after`; bounded retries | No by default; control-plane only | Arena connector `unsupported`; no application ID/public key/bot token; target `https://hooks.catalystlab.tech/discord` not registered. [Discord interactions](https://docs.discord.com/developers/interactions/overview) |

Public IDs for Google, Notion and Supabase OAuth clients: **not issued**. Vercel PAT: **not issued**. No verification review was submitted. The connector table is a capability/constraint record, not a claim that provider integrations are implemented or tenant-usable.

## Discord — P0-09

- Application ID: **not issued**. Public key: **not issued**. Bot token: **not issued**; if generated, store only in the platform secret manager and never commit it.
- Target interactions URL: `https://hooks.catalystlab.tech/discord` — **not registered**. Do not register until the endpoint is deployed and can verify `X-Signature-Ed25519` / `X-Signature-Timestamp` and respond to Discord PING with HTTP 200/PONG.
- No Gateway connection or privileged intents are requested in Phase 0. Sources: [Discord application setup](https://docs.discord.com/developers/quick-start/getting-started), [HTTP interactions](https://docs.discord.com/developers/interactions/overview).
