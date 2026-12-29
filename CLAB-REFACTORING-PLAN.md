# CLAB — MASTER REFACTORING PLAN

> **Historical snapshot.** This plan records what was decided, and it is not edited to match the code. The schema has evolved since (for example, `artifacts.r2_prefix` is now `asset_prefix`, migration 0012). The live source of truth is `migrations/`, read in order.

## Multi-tenant webapp publishing platform on `catalystlab.tech`

### Target: zero-cost stack · template-first generation · retrieval-driven token economy

---

## Document control

| Field | Value |
|---|---|
| Project | CLab (Catalyst Lab) |
| Zone | `catalystlab.tech` |
| Plan type | Refactoring plan (assumes an existing codebase) |
| Stack constraint | Zero cost — no funding, no credit card |
| Audience | AI coding agent + human reviewer |
| Version | 1.0 |

---

# PART 0 — HOW TO USE THIS DOCUMENT

This is a **refactoring plan**, not a greenfield spec. Each phase assumes an existing codebase and states:

- **Verify first** — what to inspect before changing anything
- **Target state** — what "done" looks like
- **Steps** — ordered, concrete, executable
- **Files** — what is created or modified
- **Acceptance** — the test that proves it
- **Rollback** — how to undo
- **Budget** — which free-tier ceiling it consumes

**Execution rules for the agent:**

1. Do not start a phase until the previous phase's acceptance criteria pass.
2. Do not skip Phase 0. It can invalidate the entire architecture.
3. Do not write application code before Phase 8. Phases 1–7 are infrastructure and security; building the generation engine on an unstable base guarantees a rewrite.
4. Every phase ends with a commit, a passing test, and an updated `BUDGET.md`.
5. When a phase's "Verify first" reveals the codebase differs from the assumption, **reconcile in writing before coding**.

---

# PART 1 — TARGET ARCHITECTURE

```
                        ┌─────────────────────────────────────────────┐
                        │ CONTROL-PLANE HOSTNAMES (explicit records)  │
                        │ api.catalystlab.tech    → deploy-api        │
                        │ hooks.catalystlab.tech  → webhook-in        │
                        │ auth.catalystlab.tech   → oauth-callback    │
                        │ (more-specific routes beat the wildcard)    │
                        └─────────────────────────────────────────────┘

Browser ── https://alice.catalystlab.tech
   │
   ▼  Cloudflare edge
   │  DNS:   AAAA * → 100::  (Proxied, dummy origin)
   │  Route: *.catalystlab.tech/*  →  tenant-router   [10 ms CPU budget]
   ▼
tenant-router
   ├─ parse hostname → label; reject reserved / invalid / multi-label
   ├─ caches.default.match()          ← hot path: ~0 CPU, 0 D1 rows
   │     └─ miss → D1 indexed point lookup → caches.default.put(60s)
   ├─ asset fetch: AssetStore (Supabase selected | R2 future) — one interface
   ├─ SPA fallback → index.html
   └─ headers: per-profile CSP, Cache-Control, ETag, X-Robots-Tag

deploy-api ──┬── GitHub App (installation tokens, 1h TTL)
             ├── Connector framework (OAuth2+PKCE, AES-GCM at rest)
             ├── MCP client (Streamable HTTP, ≤5 tool calls/invocation)
             └── Queue → post-deploy: purge, warm, rollup

webhook-in  ── HMAC-SHA256 (GitHub) / Ed25519 (Discord) → dedupe → enqueue → ACK
oauth-callback ── state verify → code exchange → encrypt → D1

GENERATION ENGINE (control plane, not request path)
   classify → retrieve skeletons → fetch edit targets → patch → gates → capture
        │                                                              │
        └──────────────── artifact library (D1 + Vectorize + assets) ◄─────┘

D1 (control plane)   Supabase (identity · tenant data · selected assets)
```

---

# PART 2 — FREE-TIER CEILINGS (treat as physics, not guidelines)

All figures are Workers Free plan / free tiers. Verify each in Phase 0.

| Resource | Free ceiling | Consequence for design |
|---|---|---|
| **Workers requests** | **100,000 / day** (resets 00:00 UTC; over-limit = Error 1027) | ~4 requests per page view → ~25,000 page views/day platform-wide; a later ceiling under the selected Supabase egress model. Every connector call and webhook consumes this budget. |
| **Workers CPU** | **10 ms per invocation** | **You cannot unzip, parse, or transform an archive inside a Worker.** No tarball extraction, no large JSON parsing, no image processing. |
| **Workers subrequests** | **50 external `fetch()`** + 1,000 to Cloudflare services, per invocation | Every external Supabase asset origin fetch counts. Hard cap on fan-out; a connector needing 60 API calls must be chunked across Queue messages. |
| **D1** | 5M rows read/day, 100,000 rows written/day, 5 GB total, 10 databases | **Queries FAIL when exceeded** (enforced since 2026-09-01) until midnight UTC. Router and connector layer must degrade, never 500. |
| **KV** | 100,000 reads/day, **1,000 writes/day**, 1,000 deletes/day, 1 GB | Writes are scarce. Never use KV for counters, sessions, or per-request state. |
| **R2** | 10 GB-month Standard, 1M Class A ops/month, 10M Class B ops/month, free/unmetered egress | **Highest-value operator retry** in the same dashboard session; if a card is required, stop and retain Supabase. ~5,000 apps at 2 MB/app versus ~500; egress no longer binds if activated without a card. |
| **Queues** | 10,000 operations/day, 24h retention, 10,000 queues | Available on Free. Your only async fan-out mechanism. |
| **Durable Objects** | 5 GB storage, 5M rows read/day, 100k written/day | Available on Free. Use sparingly for per-tenant serialization if needed. |
| **Cron Triggers** | Included | Cache warming, token refresh, Supabase keep-alive, budget rollups, webhook retry sweeps. |
| **GitHub Actions** | 2,000 min/month private repos, unlimited public | Free CI. Use it for all CPU-heavy work. |
| **Supabase** | ~500 MB Postgres, ~1 GB Storage, ~5 GB database egress and ~5 GB cached Storage egress/month, 2 active projects, **pauses after ~7 days inactivity**, no backups | Selected `ASSET_STORE=supabase`: Storage egress is the first modeled ceiling; ~5,000 page loads/month (~166/day) without caching, ~100,000/month (~3,333/day) at 95% asset cache hits under the 1 MB/miss model, and ~500 apps at 2 MB/app retained. HTML egress is separate; see `BUDGET.md`. |

**Explicitly unavailable — do not design around them:** Workers Paid, Workers for Platforms, Containers, Analytics Engine, Load Balancing, Argo, Cache Reserve, Advanced Certificate Manager, Total TLS, Cloudflare for SaaS, Zero Trust paid seats, GitHub Enterprise, Vercel Pro, any paid connector tier.

---

# PART 3 — INVARIANTS

Violating any of these is a defect, not a tradeoff.

1. **One wildcard DNS record, one wildcard route.** No per-tenant DNS, certs, or routes. Ever.
2. **Tenant code is untrusted.** Every uploaded byte, imported repo, and connector response is hostile input.
3. **No tenant may ever obtain a connector token, OAuth refresh token, GitHub installation token, or platform secret.** Credentials exist only in the control plane.
4. **No Worker invocation may exceed 10 ms CPU.** CPU-bound work moves to the CLI, GitHub Actions, or a bounded Queue consumer.
5. **No dual writes.** Every fact has exactly one authoritative store.
6. **Raw CSS values exist only in `tokens.css`.** Everything else references `var(--…)`.
7. **The agent never re-emits unchanged code.** Edits are patches against retrieved artifacts.
8. **Structure is shareable; content is not.** Only scrubbed structural artifacts enter the shared library.
9. **Free-tier exhaustion degrades, never 500s.** D1 quota errors serve cached content or a static page.
10. **Gates are cheaper than instructions.** Enforce quality in code, not in the prompt.

---

# PART 4 — DATA OWNERSHIP MATRIX

| Fact | Authoritative store | Rationale |
|---|---|---|
| App registry (id, subdomain, owner, status) | **D1** | Edge-local, no cold start, no pausing, 30-day Time Travel |
| Version manifest (asset prefix, entry, size, status) | **D1** | Read on deploy, not per request |
| Subdomain reservations (TTL holds) | **D1** | Needs atomic `UNIQUE` |
| Routing lookup (hostname → app) | **D1**, fronted by Cache API | 5M rows/day ample; cache absorbs hot path |
| Repo bindings (app ↔ GitHub) | **D1** | Control-plane fact |
| Connector registry, connections, scopes | **D1** | Control-plane fact |
| Encrypted connector tokens | **D1 (ciphertext only)** | Never KV (no encryption at rest, 1k writes/day) |
| OAuth state / PKCE verifiers | **D1, 10-min TTL** | Single-use, verifiable |
| Webhook deliveries (idempotency) | **D1** | Dedupe keys, 7-day retention |
| Audit log | **D1** | Append-only |
| Artifact library (templates, sections, components, CSS) | **D1 metadata + asset-store bodies (selected Supabase Storage; R2 unselected) + Vectorize embeddings** | Retrieval needs vectors; bodies are large |
| Generation records (prompt hash, patch, gates, token counts) | **D1** | Instrumentation and cache |
| Tenant asset bytes | **Supabase Storage (selected); R2 unverified and unselected** | Behind one `AssetStore` interface |
| User identity, sessions | **Supabase Auth** | Do not build auth |
| Platform backend data (app workspace, projects, revisions) | **Neon Postgres (Drizzle)** | Supabase provides auth and storage only; D1 is the control plane |
| Analytics rollups | **D1** (written by Cron) | Analytics Engine is paid |

**Anti-pattern:** mirroring the app registry into Supabase "for safety." Guaranteed drift. A Supabase copy must be a read-only projection rebuilt by Cron.

---

# PART 5 — WEBSITE CATEGORY TAXONOMY

The useful axis is not "what kind of site is it" but "what does it need at runtime."

## Tier 0 — Pure static (fully supported, zero backend)

| Category | Examples | Needs | Verdict |
|---|---|---|---|
| Marketing / landing | Product page, SaaS homepage | Supabase Storage assets only (selected) | Ideal |
| Personal / portfolio | Dev portfolio, photographer gallery | Supabase Storage assets | Ideal |
| Blog (SSG) | Astro/Hugo/Eleventy output | Supabase Storage assets | Ideal |
| Documentation | API docs, handbook | Supabase Storage + client-side search index | Ideal |
| Link-in-bio / one-pager | Creator links, event page | Supabase Storage assets | Ideal |
| Resume / CV | Static PDF + HTML | Supabase Storage assets | Ideal |
| Menu / catalog (read-only) | Restaurant menu, price list | Supabase Storage assets | Ideal |
| Coming-soon / waitlist page | Pre-launch | Supabase Storage + one form endpoint | Ideal |

Zero CPU risk, zero D1 rows on the hot path, cacheable forever. This is the platform's sweet spot.

## Tier 1 — Static + a form endpoint (fully supported)

| Category | Needs | Verdict |
|---|---|---|
| Contact form | One control-plane endpoint → D1 or connector | Supported |
| Waitlist / email capture | Endpoint + Supabase table | Supported |
| Survey / quiz / poll | Endpoint + D1 | Supported |
| Feedback / bug report | Endpoint + D1 | Supported |
| RSVP / registration | Endpoint + D1 | Supported |
| Newsletter signup | Endpoint + external ESP connector | Supported (sending is the constraint, not capture) |

One POST per submission, no CPU risk. Cap submissions per tenant per day.

## Tier 2 — Client-side SPA (fully supported)

| Category | Examples | Verdict |
|---|---|---|
| Productivity tools | Todo, notes, kanban, pomodoro | Supported (localStorage) |
| Calculators / converters | Loan, unit, tax | Supported |
| Editors | Markdown, JSON, regex tester | Supported |
| Dev utilities | Base64, JWT decoder, diff viewer | Supported |
| Games | Canvas/WebGL, puzzle, arcade | Supported |
| Data viz | Charts over static JSON | Supported |
| Study tools | Flashcards, spaced repetition | Supported |
| Generators | Color palette, QR, CSS | Supported |

Needs SPA fallback routing and a safe CSP. CPU stays on the client.

## Tier 3 — Data-backed app (supported via Supabase Postgres)

| Category | Examples | Verdict |
|---|---|---|
| CRM / contacts | Lead tracker, client list | Supported |
| Inventory / stock | Small-business stock tracker | Supported |
| Booking / appointments | Salon, clinic, tutor slots | Supported |
| Finance tracking | Expenses, invoices, budgets | Supported |
| Habit / fitness tracking | Streaks, workouts | Supported |
| Project management | Tasks, boards, sprints | Supported |
| Job board / directory | Listings + filters | Supported |
| LMS / course platform | Lessons, progress | Caveat: 500 MB DB cap |
| Community forum | Threads, posts | Caveat: DB cap + moderation burden |
| Marketplace | Listings, messaging | Caveat: needs payments → Tier 7 |

Requires Supabase Auth. Platform backend data goes in Neon (Drizzle), never D1. Supabase holds auth and tenant asset bytes only.

## Tier 4 — Auth-gated / multi-user (supported, higher risk)

| Category | Examples | Verdict |
|---|---|---|
| Membership site | Gated content | Supported (gating only) |
| Customer portal | Ticket status, account view | Supported |
| Admin panel | Internal CRUD | Supported |
| Internal tool | Ops dashboard | Supported |
| Multi-tenant SaaS | The platform itself | Caveat: needs real isolation |

Gate behind review. Vibe-coded auth is the most common source of broken access control.

## Tier 5 — Integration-backed (supported, rate-limited)

| Category | Connector | Verdict |
|---|---|---|
| Notion-as-CMS blog | Notion API | Supported (cache aggressively) |
| Google Sheets as CMS | Sheets API | Supported (cache 5–15 min) |
| Airtable-backed directory | Airtable API | Supported |
| Docs generated from a repo | GitHub Contents API | Supported |
| Deploy status dashboard | Vercel / Cloudflare API | Supported |
| Notification app | Slack / Discord webhook | Supported |
| Supabase-backed dashboard | Supabase REST | Supported |

Every one is an external subrequest against the 50-per-invocation cap. Cache is mandatory.

## Tier 6 — AI-powered (partially supported — verify quotas first)

| Category | Verdict |
|---|---|
| Chatbot / RAG over own docs | Caveat: needs Workers AI + Vectorize; confirm free allocation |
| Summarizer / rewriter | Caveat: same |
| Semantic search | Caveat: Vectorize free tier is small |
| Image generation | Caveat: per-request cost; not viable at scale on free |
| AI agent with tool calls | Caveat: bounded to ~5 tool calls per invocation |

Do not advertise this tier until actual free-tier consumption is measured.

## Tier 7 — Not hostable on this stack

| Category | Why it fails |
|---|---|
| Video streaming / transcoding | Stream is paid; 10 ms CPU forbids transcoding |
| Large media / file hosting | R2 free tier is 10 GB total; Supabase 1 GB |
| E-commerce with payments | Needs Stripe/Paddle KYC + webhook infra |
| Outbound email at scale | Email Routing is inbound; outbound needs a paid or third-party ESP |
| Real-time collaboration | Needs Durable Objects + WebSockets; free DO limits make this fragile |
| Server-side rendering of large pages | 10 ms CPU ceiling |
| PDF / image / CSV processing server-side | 10 ms CPU ceiling |
| Arbitrary server processes / containers | Containers are paid |
| Search over large corpora | Vectorize free tier is too small |
| Anything needing `*.sub.catalystlab.tech` | Universal SSL covers first level only |

## Category enum and capability flags

```ts
type Category =
  | "static"        // Tier 0 — no backend
  | "static_form"   // Tier 1 — one endpoint
  | "spa"           // Tier 2 — client-side only
  | "data_app"      // Tier 3 — Supabase Postgres + Auth
  | "gated"         // Tier 4 — auth required, review gate
  | "integration"   // Tier 5 — connectors, cache mandatory
  | "ai";           // Tier 6 — quota-gated, opt-in

interface CapabilityFlags {
  spa: boolean;              // enable index.html fallback
  needsApi: boolean;         // route /api/* to control plane
  needsDb: boolean;          // provision/attach Supabase
  needsAuth: boolean;        // require Supabase Auth
  connectors: string[];      // allowlisted connector slugs
  cacheTtl: number;          // seconds — mandatory for "integration"
  cpuRisk: "low" | "medium" | "high";
  requiresReview: boolean;   // true for "gated" and "ai"
  cspProfile: "web" | "discord";
}
```

---

# WORKSTREAM A — EDGE & SERVING

## PHASE 0 — Baseline audit and feasibility gates

**Goal:** Establish what is actually true before designing around it.

**Steps:**

1. **Attempt R2 activation.** Record the exact outcome. If a billing profile with a payment method is required, set `ASSET_STORE=supabase` and stop designing around R2.
2. **Create a Supabase free project.** Record actual limits: DB size, storage, egress, project cap, inactivity-pause window. Record whether a card was required.
3. **Create a D1 database.** Confirm the account is on Workers Free. Record the plan explicitly.
4. **Enumerate all DNS records** on `catalystlab.tech`. Export to `docs/dns-baseline.json`. Every existing label becomes reserved.
5. **Confirm Universal SSL status.** It must cover apex + first-level subdomains only.
6. **Register a GitHub App** (not an OAuth App). Record App ID, client ID, client secret, webhook secret, private key.
7. **Register OAuth clients** for Google, Notion, Vercel, Supabase. Record each provider's verification requirement and unverified-app user cap.
8. **Create a Discord application.** Record application ID, public key, bot token.
9. **Write `BUDGET.md`** containing the Part 2 ceiling table, each row annotated `verified` or `assumed` with a fallback.
10. **Write `docs/current-state.md`**: what exists today, what this plan replaces, what is kept.

**Files:** `BUDGET.md`, `docs/dns-baseline.json`, `docs/current-state.md`, `docs/feasibility.md`

**Acceptance:** Every row in `BUDGET.md` is `verified` or has a named fallback. `ASSET_STORE` is decided and recorded.

**Current execution gate:** Phase 0 is closed except R2, per the user’s acceptance. R2 activation remains unverified and is the highest-value operator retry in the same dashboard session as the credential swap; `ASSET_STORE=supabase` remains selected until account activation and access are proven without a card. This does not block the local Phase 3 contract or implementation.

**Rollback:** None needed — read-only plus one D1 database.

**Budget:** 0 requests.

---

## PHASE 1 — Hostname and routing foundation

**Goal:** Separate control-plane traffic from tenant traffic so the wildcard never swallows the API.

**Verify first:** Does any Worker currently own `*.catalystlab.tech/*`? Are `api`, `hooks`, `auth` already in DNS?

**Steps:**

1. Add wildcard record: type `AAAA`, name `*`, content `100::`, **Proxied**.
2. Add route `*.catalystlab.tech/*` → `tenant-router`.
3. Add **explicit** proxied records + more-specific routes:
   - `api.catalystlab.tech/*` → `deploy-api`
   - `hooks.catalystlab.tech/*` → `webhook-in`
   - `auth.catalystlab.tech/*` → `oauth-callback`
4. Document route precedence: more-specific routes win over the wildcard.
5. Implement `GET /__health` on each Worker: build SHA, route pattern, binding status, estimated remaining daily request budget.
6. Disable `workers.dev` subdomains for all production Workers.
7. Add `www.catalystlab.tech` handling — the wildcard does not cover it; it must keep serving the marketing site.

**Files:** `wrangler.jsonc` (per Worker), `src/health.ts`, `docs/routing.md`

**Acceptance:**

- `curl -I https://anything.catalystlab.tech/__health` → 200, valid cert, no warning
- `curl -I https://hooks.catalystlab.tech/__health` → reaches `webhook-in`, not the router
- `curl -I https://www.catalystlab.tech` → unaffected marketing site
- `curl -I https://a.b.catalystlab.tech` → ordinary curl `000`, no HTTP response (TLS alert 40; deeper names need paid ACM)

**Current credential gate:** An authorized operator must API-create `clab-ops-ci-v2` with two policies, five grants, exact account/zone resources and explicit `expires_on: "2027-03-27T00:00:00Z"` in the API request body; dashboard expiry selection failed on both prior tokens. Verify exact detail before GitHub `Production` installation. The read-only credential workflow must pass, then Phase 1 must pass 7/7 with that verified ID before revoking both old tokens. See `docs/routing.md` for the 404-grant vs five-grant diagnostic and operator handoff.

**Rollback:** Delete the wildcard record and route; control-plane routes are independent.

**Budget:** 0.

---

## PHASE 2 — Control-plane schema

**Goal:** A D1 schema where the router's only hot query is a single indexed point lookup.

**Steps:**

1. Create migrations under `migrations/0001_init.sql` … `0004_library.sql`.
2. Apply the full schema (Part 8).
3. **Prove index coverage:** run `EXPLAIN QUERY PLAN` on the routing lookup and paste the output into `docs/query-plans.md`. A table scan on `apps` is a defect — at 1,000 apps it burns 1,000 rows per cache miss.
4. Write a seed script creating one demo tenant end-to-end.
5. Add a `db:reset` script that drops and rebuilds from migrations.

**Files:** `migrations/*.sql`, `scripts/seed.ts`, `docs/query-plans.md`

**Acceptance:** Local Phase 2 is complete and accepted. Migrations run clean from empty; the exact query `EXPLAIN QUERY PLAN SELECT id, current_version FROM apps WHERE subdomain='x' AND status='live'` showed `USING INDEX idx_apps_subdomain`, never `SCAN apps`. **Rows read per routing lookup = 1** for a live match (at most one logical app row per routing-cache miss; 0 for absent/non-live), documented in `docs/query-plans.md`. D1 routing reads are not the binding constraint; remote billed rows and live D1 provisioning were not verified here.

**Rollback:** `wrangler d1 delete` + recreate.

**Budget:** ~10 rows written per seed run.

---

## PHASE 3 — Asset store abstraction

**Goal:** One interface, two backends, so the R2 decision never blocks progress. `ASSET_STORE=supabase` is selected; R2 remains unverified and unselected, with an operator retry in the same dashboard session as the credential swap. Phase 3 implementation is local; no cloud activation is implied. The cache is a viability gate, not an optimization.

**Steps:**

1. Define the interface with the shared obligations below (not only in `SupabaseAssetStore`):

```ts
/**
 * Shared read contract: CachedAssetStore MUST check caches.default.match()
 * before every get()/head() origin read (including ranges); only a miss may call the backend.
 * Hashed assets: public, max-age=31536000, immutable; HTML: no-cache.
 * Operational target: >=95% cache hits for eligible hashed asset reads (Phase 19 Cron).
 * On an origin cache miss, increment per-app D1 miss/egress counters so no
 * noisy tenant can exhaust the shared allowance. R2 may no-op egress metering
 * (free egress); it must still honor the shared cache and header contract.
 */
export interface AssetStore {
  put(key: string, body: ReadableStream | ArrayBuffer, opts: { contentType: string; cacheControl: string }): Promise<void>;
  get(key: string, range?: { offset: number; length?: number }): Promise<{ body: ReadableStream; etag: string; size: number } | null>;
  head(key: string): Promise<{ etag: string; size: number; contentType: string } | null>;
  deletePrefix(prefix: string): Promise<void>;
}
```

2. Implement `MemoryAssetStore` first, then binding-based `R2AssetStore`, fetch-based `SupabaseAssetStore`, and the `CachedAssetStore` decorator. Supabase is selected now. R2 can no-op applicable Supabase-origin obligations (including egress metering and external-`fetch()` accounting for its native binding), not the common cache/header/build-gate rules. Backend choice must not require callers to know about metering. Local tests use the memory fake, stubbed Supabase `fetch()` and Miniflare R2; no live service is needed.
3. Select via `ASSET_STORE` env var. **No call site may import a concrete implementation.**
4. Layout: `apps/<app_id>/<version_id>/<relative-path>`.
5. **Cache-first is mandatory on every `get()` and `head()`**, including ranges/conditional reads: `CachedAssetStore` calls `caches.default.match(cacheKey(key))` before any origin read, with **no exceptions**. URL keys retain hostname/port/path/query; relative published keys retain `apps/<app>/<version>`. Ranges never change the cache key: a cold range probes size, then fetches the whole object once only when it is at most **2 MiB** (`DRAIN_CACHE_MAX`, or a lower configured cache limit); larger cold ranges request only the range and never populate a body-cache entry. The 5 MiB publish/cache ceiling is unchanged for explicit full GETs and is not a reason to drain a large cold range. Partial responses are never stored. Backends do not own cache or egress logic; the factory always wraps the selected backend. A hit must not call Supabase or R2, must not increment egress counters, and must preserve metadata/range semantics. Cacheable hashed assets use `public, max-age=31536000, immutable`; HTML uses `no-cache`, is never served from cache, remains a small shell (no bundled JS/CSS/image payloads inline), and its origin bytes are tracked separately.
6. **Egress accounting:** every Supabase origin cache miss, including `head()` and conditional reads, atomically increments a per-app D1 `origin_misses` counter by 1 and `egress_bytes` by transferred response bytes (0 for HEAD/304), not on an edge hit. Enforce a per-app cap before further origin reads so one popular tenant cannot exhaust the shared allowance; at the cap, use cached content or a static/429 response, not a platform-wide failure. A miss for tenant A cannot affect tenant B. Use D1, not KV; the 100k/day D1 write ceiling remains separate from routing reads. R2 may no-op egress metering because egress is free, but must retain the same interface and cache behavior.
7. **Hard build gates:** reject **any non-HTML published asset without a content hash**, including unreferenced manifest assets; an unhashed asset is an egress leak. Hashes must be derived from bytes (e.g. `main.a3f9c2.js`; identical bytes keep the same hash and changed bytes change it). HTML is the only naming exception because routes use `index.html`; it is not immutable. Separately, reject entry HTML referencing **more than 40 distinct same-origin asset URLs** (40 passes; 41 fails). Count asset references, not navigation links; deduplicate repeated references. Every external Supabase asset `fetch()` consumes the **50 external subrequests per invocation** ceiling; reserve 10 for HTML/control-plane/other calls if fan-out is coalesced. The gates apply to both backends; R2’s native binding does not consume external-`fetch()` quota.
8. **Operational cache-hit target: ≥95%** for eligible hashed asset reads. Define `hit_rate = cache_hits / (cache_hits + origin_misses)` at the `AssetStore` boundary; include `get()`/`head()` and range/conditional reads, report HTML separately because it is `no-cache`, and do not exclude cold misses from the denominator. CI tests the cache-first mechanism, hashing, asset count and egress accounting; it does not fake or gate a production rate. Phase 19 Cron reports representative traffic and alerts below 95%, with no missing counters. The 95% floor supports ~100,000 page loads/month only in the 1 MB-per-miss asset model; HTML and other origin bytes still consume the shared allowance.
9. **Supabase deletion is queued and resumable:** list recursively, then enqueue deletion messages of at most 40 object keys; each consumer performs one Supabase request per object (404 is idempotent). Listing continuations are separate messages and each invocation is bounded to 40 external deletion/list requests, reserving 10. The classic Supabase list API is capped at **1,500 objects per call** (live-verified); the adapter requests 100 and paginates by offset. The manifest independently enforces the **1,000-file deploy policy** and hard-rejects `file_count >= 1500`, even if that policy is raised, until deletion pagination is explicitly revisited. Without an injected Queue, stop explicitly at the bound and return resumable work; never silently leave a partial deletion. The queue binding is not activated by Phase 3.

**Files:** `src/storage/types.ts`, `src/storage/index.ts`, `src/storage/memory.ts`, `src/storage/r2.ts`, `src/storage/supabase.ts`, `src/storage/cache.ts`, `src/storage/egress.ts`, `src/storage/manifest.ts`, `migrations/0005_asset_usage.sql`

**Acceptance — hard, testable gates:**

| ID | Test / evidence | Pass condition |
|---|---|---|
| P3-CACHE | Stub `caches.default.match()` and Supabase `fetch()`/R2 binding; exercise `get()` and `head()` on hit, miss, repeat, range and conditional reads | Cache lookup happens before origin on every read; hit = 0 origin calls and 0 counter writes; a cold range may probe HEAD then GET under one origin-miss lease; ≤2 MiB drains/caches, >2 MiB streams only the range and does not populate a body entry; repeat hit = no second origin call; partial responses never poison full entries |
| P3-HASH | Build a manifest with `main.a3f9c2.js`, an unhashed asset, changed bytes, and HTML | Every non-HTML asset must carry a content-derived hash; identical bytes retain it, changed bytes change it; an unhashed emitted asset fails even if unreferenced; HTML remains `index.html`/other HTML routes with `no-cache` and no inline bundled asset payloads |
| P3-FILECOUNT | Validate 1,000, 1,001, 1,500 and 2,000 manifest entries and a declared count | 1,000 passes; 1,001 exceeds the default deploy limit; `file_count >= 1500` always fails with the Supabase list-cap assertion, even if the deploy limit is raised; declared and actual counts must match |
| P3-HEADERS | Inspect headers for hashed and HTML responses | Hashed: exactly `public, max-age=31536000, immutable`; HTML: `no-cache` |
| P3-EGRESS | Stub D1 and two app IDs; repeat hits and force origin misses/cap for app A | Each A origin miss increments A’s miss count once and bytes by transferred bytes; hits do not write; B is unchanged and remains usable when A reaches its cap; R2 no-op is explicit and tested |
| P3-ASSETS | Entry HTML with 40 and 41 distinct same-origin asset references; include a duplicate and a navigation link | 40 passes; 41 fails; duplicate asset URLs count once; navigation links do not count; external URLs are not same-origin asset references but still count as external `fetch()` if fetched by a Worker |
| P3-HITRATE | Phase 19 Cron rollup of representative production traffic | Alert below 95% for eligible hashed asset reads; separately report HTML egress and do not claim a production rate from CI/stubs. CI only verifies hit/miss mechanism and counter behavior. |
| P3-PARITY | Run the same interface suite against stubbed Supabase and R2; switch `ASSET_STORE` | Both pass with no call-site changes; R2’s egress/no-external-fetch no-ops do not bypass shared cache, hash, header or asset-count obligations |
| P3-DELETE | Stub 200 Supabase objects and a Queue; fail one deletion mid-batch | Five deletion messages of 40; each message makes ≤40 external requests; partial failure exposes completed/failed/pending keys and retries only remaining work; no queue means an explicit continuation, never silent partial success |

The local tests exercise the mechanism; they do not claim production cache-hit telemetry or cloud activation. The opt-in [Supabase integration run 52232841320](https://github.com/myself-aas/CatalystLab/actions/runs/52232841320) separately verified a populated 1,500-object list cap, idempotent missing deletes and cleanup.

**Rollback:** Revert the env var.

**Budget:** Selected Supabase: ~1 GB Storage, ~5 GB/month metered Storage egress; 50 external `fetch()` per invocation; ≥95% asset cache hit rate is mandatory. R2’s 10 GB Standard and free/unmetered egress are the highest-value operator retry; if activated without a card, they remove the Supabase egress constraint, while Class A/B operation quotas remain.

---

## PHASE 4 — Publish pipeline (CPU-safe)

**Goal:** Publish without ever unzipping inside a Worker.

**Steps:**

1. `POST /api/apps` → validate subdomain → reserve → `apps` row `pending`. The local D1 implementation and concurrent reservation test are documented in [Phase 4 local publishing](docs/phase4-publish.md); production D1 remains unbound until the operator supplies the real ID.
2. **Move all extraction to the client.** `npm run deploy:cli -- <directory|archive>` supports directories, ZIP and tar/tar.gz, rejects traversal, symlinks/hardlinks and files > 5 MiB, computes SHA-256, emits a manifest and optionally writes gzip/brotli sidecars. The CLI runs the full HTML gate; the Worker runs a bounded lightweight entry gate.
3. CLI registers manifest chunks of at most 40 and uploads **file-by-file** to `POST /api/apps/:id/files`. One small write per invocation; 200 files use 207 API requests including app creation, manifest registration and explicit idempotent activation (208 including the Queue warm).
4. Worker revalidates declared/actual counts, aggregate and per-file sizes, safe paths and SHA-derived filename tokens; it verifies actual SHA-256 before `AssetStore.put`. Uploads only record verified files and never write `apps`. Only explicit activation checks the origin object count/paths and atomically flips `versions.status='active'` and `apps.current_version/status='live'` in one D1 batch. A failed upload #47 leaves the version uploaded, never active.
5. A durable D1 outbox enqueues `postdeploy`; the consumer idempotently purges hostname-scoped `caches.default` keys and warms the root route. The tenant router’s minimal Phase 4 serving seam reads the indexed active version without a route cache that could delay visibility; Phase 5 owns broader routing/cache behavior.
6. **Chosen quota: 5 accepted deploy versions per verified user per UTC day**, across apps; same-version retries are free. The earlier “2% per deploy” wording conflicts with 200/100,000 = **0.2%**; 2% would be 2,000 requests (about ten 200-file deploys). Five deploys are ~1,035 API requests (~1.035%) per user/day. Selected Supabase has no R2 Class A ops, but retained Storage and origin egress still apply; 200 Class A ops are a future R2-only alternative.

**Files:** `src/api/apps.ts`, `src/api/files.ts`, `src/api/html.ts`, `src/router/published.ts`, `packages/cli/src/deploy.ts`, `src/queue/postdeploy.ts`, `migrations/0006_publish.sql`.

**Acceptance:** Local real-Miniflare D1/R2 E2E verifies 200 files, 207 API requests, tenant `404` after all uploads and `200` only after explicit activation; it also verifies upload #47 failure, quota races and duplicate Queue delivery. The 5-second measurement from final local upload through explicit activation is **local-only**, not edge propagation evidence. **Live CPU remains open:** `wrangler tail` must show no invocation above 10 ms; total requests <250 and live visibility within 5 s must be recorded in the batched operator session.

**Release checklist:** Before any Phase 4+ release, run the Supabase integration and record its evidence; see [the release checklist](docs/release/checklist.md). The local R2 suite is not a substitute.

**Rollback:** `versions.status = superseded`; repoint `apps.current_version`.

**Budget:** ~207 API requests per 200-file deploy (208 including Queue warm); selected Supabase also consumes retained Storage and, on later origin reads, metered egress. The 5-deploy per-user UTC cap is ~1,035 API requests/day at that size; global traffic remains separately budgeted. R2’s 200 Class A ops are unselected.

---

## PHASE 5 — Runtime serving

**Goal:** Survive 100,000 requests/day by making the cache the primary path.

**Steps:**

1. Router order of operations:
   1. Normalize hostname; strip `.catalystlab.tech`; reject 0 or >1 labels; reject reserved.
   2. `caches.default.match(request)` → serve on hit.
   3. On miss: single indexed D1 lookup → build response → `caches.default.put()` with `s-maxage=10` (10 s bounds activation and suspension lag per data center; see docs/routing.md).
   4. **On D1 quota error: serve cache if present, else a static "temporarily unavailable" page. Never surface a raw D1 error.**
   5. Asset resolution: exact → `<path>/index.html` → `<path>.html` → SPA fallback (only if flagged).
   6. Headers: `Content-Type`, `ETag`, `If-None-Match` → 304, `Accept-Ranges` + range support, `X-Robots-Tag: noindex` on non-production.
   7. `HEAD` and `OPTIONS` handled.
2. Per-profile CSP (see Phase 7).
3. Per-subdomain rate limiting; 429 with `Retry-After`.

**Files:** `src/router/index.ts`, `src/router/resolve.ts`, `src/router/headers.ts`

**Acceptance:** 304s work. Range requests work. A simulated D1 quota error degrades to cached content. One noisy tenant cannot exhaust the daily budget.

**Rollback:** Route back to previous Worker version.

**Budget:** This phase *is* the budget. Instrument it.

---

# WORKSTREAM B — SECURITY & IDENTITY

## PHASE 6 — Crypto, secrets, sessions

**Goal:** The foundation every integration depends on. Build before GitHub or connectors.

**Steps:**

1. **AES-256-GCM** via WebCrypto. Data key in Wrangler secrets, versioned (`key_version`) for rotation. Store ciphertext + IV + tag in D1.
2. Never log plaintext. Never return plaintext to any client.
3. Platform session: Supabase Auth issues identity; the platform issues a short-lived control-plane JWT scoped to `api.catalystlab.tech` only.
4. Cookies: `Host-` prefixed, `SameSite=Strict`, `Secure`, **no `Domain` attribute, ever**.
5. Key rotation procedure documented and tested: rotate → old ciphertext still decrypts via `key_version`.

**Files:** `src/crypto/aead.ts`, `src/crypto/keys.ts`, `src/auth/session.ts`, `docs/key-rotation.md`

**Acceptance:** Round-trip encrypt/decrypt passes. A rotated key still decrypts v1 ciphertext. No plaintext token appears in any log.

**Rollback:** Keep `key_version`; revert the writer, not the reader.

**Budget:** Negligible.

---

## PHASE 7 — Isolation and security hardening

**Goal:** Prove tenants cannot reach each other or the control plane.

**Steps:**

1. **Registrable-domain decision.** Document and implement: serve tenant content from a separate registrable domain (e.g. `catalystlab-apps.dev`) rather than `*.catalystlab.tech`, because all subdomains of one registrable domain share cookie scope and `document.domain` relaxation creates cross-tenant risk. If the product requires `*.catalystlab.tech`, then: no `Domain=` cookies anywhere; platform cookies exact-host scoped; never trust a cookie because it arrived on a tenant subdomain.
2. **Per-profile CSP.** `cspProfile: "web"` → `frame-ancestors 'none'`. `cspProfile: "discord"` → `frame-ancestors https://discord.com https://*.discordsays.com`. Profiles are template properties, not per-app strings.
3. **Untrusted JS containment.** No platform cookies on tenant origins. Control-plane endpoints require the platform JWT and enforce `owner_id` on every query.
4. **Header hygiene.** Strip `Server` / `X-Powered-By`. Set `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, minimal `Permissions-Policy`.
5. **Abuse controls.** Per-owner app cap, per-app deploy rate cap, `suspended` status → 451, documented takedown flow.
6. **Write `THREAT-MODEL.md`.**

**Files:** `src/security/csp.ts`, `src/security/headers.ts`, `THREAT-MODEL.md`

**Acceptance:** Automated tests prove (a) tenant A cannot resolve tenant B's route, (b) a cookie on `alice.` is not sent to `bob.`, (c) no tenant can read a connector token, (d) one tenant cannot exhaust the shared request budget, (e) `frame-ancestors` differs correctly per profile.

**Rollback:** CSP profiles are additive; revert the profile map.

**Budget:** 0.

---

# WORKSTREAM C — GENERATION ENGINE

> This is the core of the token-economy refactor. Phases 8–13 replace any existing from-scratch generation path.

## PHASE 8 — Artifact library and skeleton index

**Goal:** Make retrieval possible. Without this, nothing downstream saves tokens.

**Steps:**

1. Create the `artifacts` table (Part 8).
2. **Skeleton indexer.** For every template, section, component, and CSS module, emit a ~120-token signature:

```jsonc
{
  "id": "section.hero.split",
  "kind": "section",
  "tags": ["hero", "split", "image-right", "cta"],
  "tree": "stack > [eyebrow, h1, p, button] | media",
  "classes": ["hero", "hero--split", "hero__media"],
  "tokensUsed": ["--color-brand", "--radius-md", "--space-section"],
  "props": { "align": "left|center", "media": "image|video|none" },
  "loc": 84, "weightKb": 3.1,
  "variantOf": null
}
```

3. Store embeddings (Vectorize if the free allocation permits; otherwise a local vector column + cosine search in D1). **Verify the Vectorize free allocation before committing to it.**
4. **Two-phase retrieval:**
   - Phase A: top-8 skeletons (~1,000 tokens).
   - Phase B: full bodies only for the 2–4 named edit targets (~2,500 tokens).
5. **Hard retrieval budget enforced in the harness:** 1,000 tokens skeletons + 2,500 tokens bodies. Over budget → the agent edits what it has.
6. Rank by `similarity × log(1 + usage_count) × lighthouse_factor` — a proven artifact beats a merely similar one.

**Files:** `src/library/indexer.ts`, `src/library/retrieve.ts`, `scripts/index-artifacts.ts`

**Acceptance:** Retrieval for "portfolio for a photographer" returns the correct section skeletons in the top 3. Retrieval cost measured and under 3,500 tokens.

**Rollback:** Index is derived; drop and rebuild.

**Budget:** Embedding calls only.

---

## Build order (revised, decided 2026-12-28)

Phase 13's gates are built before Phases 11 and 12, because Phase 11's acceptance depends on them and Phase 12 must not produce output that nothing can judge. Revised order: **9 (patches) → 10 (tokens) → 13 (gates) → 11 (templates validated by gates) → 12 (pipeline)**. Phase 8 closed on structural criteria; its selection eval is tracked in `evals/results/selection.jsonl`.

---

## PHASE 9 — Patch protocol and edit harness

**Goal:** The agent emits diffs, not files. This is ~80% of the savings.

**Steps:**

1. Define the edit-op schema:

```jsonc
[
  { "op": "patch", "file": "sections/hero.css",
    "hunks": [{ "find": "--radius-md: 8px;", "replace": "--radius-md: 20px;" }] },
  { "op": "patch", "file": "sections/hero.tsx",
    "hunks": [{ "find": "<div className=\"hero__media\">",
                "replace": "<div className=\"hero__media hero__media--bleed\">" }] },
  { "op": "add", "file": "sections/hero.css",
    "content": ".hero__media--bleed { margin-inline: calc(var(--gutter) * -1); }" },
  { "op": "variant", "component": "button", "name": "ghost", "extends": "base",
    "css": ".btn--ghost { background: transparent; border: 1px solid var(--color-border); }" },
  { "op": "rewrite", "file": "sections/pricing.tsx", "content": "…" }
]
```

2. **`find` must match exactly once.** Zero or multiple matches → reject the patch, force a re-read of that file.
3. **Atomic application.** Any failure rolls back the entire generation. No half-edited trees.
4. **`op: "rewrite"` is allowed** — the agent has full authoring freedom — but it is counted.
5. Compute `rewrite_ratio = rewritten_files / touched_files`. Persist per generation.
6. **Never re-emit unchanged code.** The harness already holds it.

**Files:** `src/edit/apply.ts`, `src/edit/validate.ts`, `src/edit/ops.schema.json`

**Acceptance:** Ambiguous `find` is rejected. A failed hunk leaves the tree byte-identical. `rewrite_ratio` is recorded. A 6-file edit costs < 1,000 output tokens.

**Rollback:** Generations are forked; discard the fork.

**Budget:** 0.

**Open items (tracked, not closed):**
- **`rewrite_ratio` persistence.** Computed and returned per generation (`src/edit/apply.ts`); not stored. This is the product metric, and "if it trends up, the index is stale" needs history. `depends: Phase 12` (generations table). If Phase 12 closes without it, the metric is decorative and Phase 12 is not done.
- **`variant` op semantics.** Validated, rejected at apply time (`src/edit/apply.ts`). Required semantics: a variant verifies its base exists, inherits from it (no copy), and registers in the artifact index. `depends: Phase 10` (token layer and variant naming). Until defined, any generation with a variant op is rejected, not silently dropped.

---

## PHASE 10 — Design tokens and CSS discipline

**Goal:** Make a 10-token patch propagate across an entire app.

**Steps:**

1. Audit 3 templates. **Eliminate every raw value** outside `tokens.css` (`#3b82f6`, `13px`, `1.7`, `8px`). This is mechanical and non-negotiable.
2. Define the token layers: `primitive` → `semantic` → `component`.
3. Define `TokenPatch`:

```ts
interface TokenPatch {
  preset: "minimal" | "editorial" | "playful" | "brutalist" | "luxury" | "technical";
  color: { brand?: string; accent?: string; surface?: "light" | "dark" | "tinted" };
  type:  { display?: string; body?: string; scale?: "compact" | "default" | "generous" };
  radius?: "none" | "sm" | "md" | "lg" | "full";
  motion?: "none" | "subtle" | "expressive";
  density?: "tight" | "default" | "airy";
}
```

4. **Sentiment → preset map** (deterministic table, not model judgment):

| Signal | Preset | Radius | Motion | Type |
|---|---|---|---|---|
| clean, minimal, professional, corporate | `minimal` | `sm` | `subtle` | Inter/Geist, compact |
| bold, playful, fun, colorful | `playful` | `lg` | `expressive` | rounded sans, generous |
| elegant, luxury, premium, editorial | `luxury` | `none` | `subtle` | serif display, airy |
| brutalist, raw, experimental | `brutalist` | `none` | `expressive` | mono/grotesk, tight |
| developer, technical, api, docs | `technical` | `sm` | `none` | mono accents, compact |

5. **Contrast is enforced in code.** After patching, compute WCAG contrast for every fg/bg pair; programmatically adjust until ≥ 4.5:1. Never ship a model-chosen color unvalidated.
6. **Iconography is a preset choice, not generation:** one icon set per template (`lucide` default, `phosphor` playful, `heroicons` minimal). Never mix sets.
7. Build the token→CSS compiler. The agent emits `TokenPatch`; the compiler emits CSS.

**Files:** `design-system/tokens.css`, `src/design/patch.ts`, `src/design/contrast.ts`, `src/design/compile.ts`

**Acceptance:** `grep -rE '#[0-9a-f]{3,6}|[0-9]+px' templates/ --exclude=tokens.css` returns zero hits. A `TokenPatch` restyles an entire app. Every generated palette passes 4.5:1.

**Rollback:** Tokens are additive; revert the compiler.

**Open items (tracked, not closed):**
- **Iconography (step 6)** not built.
- **Token files** are `templates/*/tokens.json`, not `tokens.css` as the file list names. Decide whether to convert or amend the plan. The plan's grep also matches Handlebars `{{#each}}`, so it can't return zero as written; the corrected check is in `src/tests/unit/templates.test.ts`.
- **`variant` op** semantics are tracked under Phase 9 (`depends: Phase 10`).
- **Density** scales only the primitive spacing scale. Template section spacing (`--space-section`, `--space-gutter`, `--space-gap`) is not yet scaled by density.
- **`--motion-duration`** is emitted but no template reads it yet.

**Budget:** 0.

---

## PHASE 11 — Template library for the category taxonomy

**Goal:** Enough depth to cover real prompts, without breadth that destroys retrieval accuracy.

**Steps:**

1. Implement the category enum and capability flags (Part 5).
2. Build **3 templates only** for the highest-volume category (`static` → `landing`, `portfolio`, `blog`). Three proves the pipeline.
3. Each template = `manifest.json` + `wireframe.json` + `tokens.json` + `sections/` + `opsProfile`.
4. Wireframe is a **section tree**, not markup — the agent edits ~40 nodes instead of 2,000 lines of JSX.
5. **Cap at ~12 templates per category.** Beyond that, selection accuracy drops and maintenance explodes. Depth (variants) beats breadth.
6. Add `discord_activity` as a category with `requiresReview: true`, `cspProfile: "discord"`.

**Template manifest:**

```jsonc
{
  "id": "static.portfolio.v2",
  "category": "static",
  "subcategory": "portfolio",
  "variants": ["minimal", "editorial", "brutalist"],
  "capabilities": { "spa": false, "needsApi": false, "needsDb": false, "needsAuth": false },
  "sections": ["hero", "about", "projects", "contact", "footer"],
  "optionalSections": ["testimonials", "timeline", "skills", "writing"],
  "components": ["nav", "card", "button", "grid", "form", "footer"],
  "motion": { "runtime": "css", "preset": "fade-up", "reducedMotion": "respect" },
  "budgets": { "jsKb": 40, "cssKb": 25, "lighthouse": 95, "lcpMs": 1800 },
  "a11y": { "wcag": "AA", "focusVisible": true, "contrastMin": 4.5 },
  "opsProfile": "static-basic",
  "cspProfile": "web"
}
```

**Wireframe:**

```jsonc
{
  "root": { "layout": "stack", "gap": "section" },
  "children": [
    { "id": "hero", "component": "hero.split", "slots": { "eyebrow": "text", "headline": "text", "sub": "text", "cta": "button" } },
    { "id": "projects", "component": "grid.cards", "repeat": { "source": "content.projects", "min": 3, "max": 12 } },
    { "id": "contact", "component": "form.contact", "capability": "needsApi" }
  ]
}
```

**Files:** `templates/static.landing.v1/`, `templates/static.portfolio.v1/`, `templates/static.blog.v1/`

**Acceptance:** All 3 templates pass every gate in Phase 13. Each has ≥ 3 variants. Skeleton index covers 100% of sections.

**Rollback:** Templates are data; delete the directory.

**Budget:** 0.

---

## PHASE 12 — Generation pipeline wiring

**Goal:** The 7-stage pipeline, with token cost measured at every stage.

**Steps:**

1. **Stage 1 — Classify (no LLM).** Two-tier: keyword rules covering ~80% of prompts, then embedding kNN over template descriptions. Output exactly one `(category, subcategory)`. Below confidence threshold → **ask one clarifying question**; guessing costs more than asking.
2. **Stage 2 — Select template.** Registry lookup. Zero tokens.
3. **Stage 3 — Extract design intent.** One small LLM pass → validated `TokenPatch`. Reject anything outside the enum; clamp to nearest preset.
4. **Stage 4 — Compose.** Deterministic: apply patch, enable/disable optional sections, reorder.
5. **Stage 5 — Fill content.** One LLM pass scoped to slot schemas only.
6. **Stage 6 — Wire capabilities.** Deterministic: capability flags → prebuilt wiring modules.
7. **Stage 7 — Polish.** One LLM pass over the **diff**, never the whole tree.
8. **Prompt-hash cache.** `idx_generations_prompt` — near-identical prompts reuse the prior generation. Cheapest possible optimization.
9. Record `tokens_in`, `tokens_out`, `rewrite_ratio`, `retrieved_ids`, `gates` per generation.

**Classifier rules:**

```ts
const RULES: Array<[RegExp, Category, Subcategory]> = [
  [/\b(portfolio|resume|cv|about me)\b/i,          "static",      "portfolio"],
  [/\b(landing|waitlist|coming soon|launch)\b/i,   "static_form", "landing"],
  [/\b(blog|articles|posts|docs|documentation)\b/i,"static",      "blog"],
  [/\b(dashboard|admin|analytics|charts)\b/i,      "spa",         "dashboard"],
  [/\b(crm|contacts|leads|clients)\b/i,            "data_app",    "crm"],
  [/\b(booking|appointment|schedule|slots)\b/i,    "data_app",    "booking"],
  [/\b(login|members|gated|subscription)\b/i,      "gated",       "membership"],
  [/\b(notion|sheets|airtable|sync)\b/i,           "integration", "connector_app"],
  [/\b(chatbot|rag|summarize|ai)\b/i,              "ai",          "assistant"],
];
```

**Target token profile:**

| Stage | Tokens |
|---|---|
| Classify | 0 |
| Select | 0 |
| Intent | ~300 |
| Compose | 0 |
| Content | ~800 |
| Capabilities | 0 |
| Polish (diff) | ~600 |
| **Total** | **~1,700** vs ~14,000 from scratch |

**Files:** `src/generate/pipeline.ts`, `src/generate/classify.ts`, `src/generate/intent.ts`, `src/generate/compose.ts`

**Acceptance:** A "portfolio for a photographer" prompt produces a published app in ~1,700 tokens with `rewrite_ratio` < 0.3. A near-duplicate prompt hits cache at ~50 tokens.

**Rollback:** Feature-flag the pipeline; fall back to the previous path.

**Budget:** LLM calls are external; Worker requests are control-plane only.

---

## PHASE 13 — Quality gates and capture loop

**Goal:** Free authoring is safe only because gates are strict. And the library must grow without rotting.

**Steps:**

1. **Gates (all must pass or the app does not publish):**

| Gate | Threshold |
|---|---|
| Lighthouse perf (mobile) | ≥ 90 |
| LCP | ≤ 2.0 s |
| JS bundle | ≤ `budgets.jsKb` |
| CSS bundle | ≤ `budgets.cssKb` |
| Contrast | every pair ≥ 4.5:1 (computed) |
| axe-core | 0 critical, 0 serious |
| CLS | ≤ 0.05 |
| Visual regression | diff vs parent ≤ threshold, or explicitly approved |
| `prefers-reduced-motion` | all non-essential motion disabled |

2. **Capture on pass** — automatic, not manual review (manual review kills the loop at volume).
3. **Capture granularity:**

| Artifact | Rule |
|---|---|
| Whole template | ≥ 3 sections changed, or a new layout emerged |
| Section | Added or materially restructured |
| Component variant | New props or new visual mode |
| CSS module | New classes that aren't one-offs |
| Ops profile | CI/OIDC/connector wiring changed |

4. **Scrubber — mandatory before staging.** Strip all text content, URLs, emails, phone numbers, names, addresses, tenant brand colors, logos, images, connector IDs, project refs, env values. **Structure is shareable; content is not.** Without this, user A's "Acme Corp — Book a demo with Sarah" becomes user B's homepage. That is a data-leak incident.
5. **Similarity gate.** > 0.9 similar → merge as a variant, do not insert a sibling.
6. **Usage decay.** Unused 90 days below threshold → `dormant`, excluded from retrieval, restorable.
7. **Regression demotion.** An artifact causing gate failure in ≥ 2 generations is auto-demoted with the failing gate recorded.
8. **Provenance** on every artifact: `generation_id`, `author_model`, `created_at`.

**Files:** `src/gates/*.ts`, `src/library/scrub.ts`, `src/library/promote.ts`, `src/library/similarity.ts`

**Acceptance:** A generation failing contrast never publishes. A promoted artifact contains zero tenant strings (assert with a PII regex suite). A 0.95-similar artifact merges instead of inserting.

**Rollback:** `status = 'demoted'`; retrieval excludes it immediately.

**Budget:** Gate runs are CI, not Workers.

**Status (2026-12-28):** the five static gates are built (`src/gates/static.ts`, runner and `assertPublishable` in `src/gates/index.ts`, CLI `npm run gates:static -- <dir> <templateId>`). Contrast (computed from the page's declared colours), JS and CSS bundle budgets (gzip), asset count (40, `MAX_ENTRY_ASSETS`), and prefers-reduced-motion. The budgets come from the template's own manifest (`src/gates/templates.ts`); there are no fixed defaults. Lighthouse below 90 makes a template invalid, so it is never used. Step 1's threshold table is not complete.

**Publish wiring (done):** activation (`src/api/files.ts`) runs `assertPublishableFacts` before the atomic flip, for every version. Each file is measured once, at upload, from the verified bytes: gzip size of scripts and styles, asset references, colour declarations, and motion flags. The facts are stored with `uploaded_at` (migration `0009_gate_facts.sql`), and activation decides from them alone, so it reads nothing from asset storage. Budget and asset-count gates run on every version, because they need no design tokens and bound the weight of each page. Contrast runs only for template-built versions (`templateId`, migration `0008_version_template.sql`), because arbitrary uploads declare no tokens. Template versions use their manifest budgets. Untemplated versions use `UNTEMPLATED_BUDGETS` (200 KiB JS, 60 KiB CSS gzip). This is a sanity bound on one app's page weight, not a control on shared egress: the per-app egress counter is the control. Uploads recorded before measurement are refused with 409 and must be uploaded again. A failing gate returns 422 with the failing gate names and never flips the version live. Mutation checks: skipping budget gates for untemplated versions, enabling contrast for untemplated versions, ignoring the untemplated ceiling, storing zero facts at upload, and treating unmeasured rows as zero each fail a test. A test asserts that activation reads zero objects from storage.

Still open:
- **Browser gates** (Lighthouse, LCP, CLS, axe, visual regression): not built. They go in a separate, initially non-blocking CI job, so a flaky gate is not disabled.
- **Untemplated uploads are not gated.** The acceptance "a generation failing contrast never publishes" holds for template-built versions only.
- **Steps 2–8** (capture, scrubber, similarity, usage decay, demotion, provenance): not started. `src/library/scrub.ts`, `promote.ts`, `similarity.ts` do not exist.
- **Budget values** are per template (the shipped manifests declare `jsKb: 40, cssKb: 25, lighthouse: 95, lcpMs: 1800`). Lighthouse floor ≥ 90 is enforced for every template. Browser gates still need to read `lcpMs` and `lighthouse` from the same manifests.

---

# WORKSTREAM D — INTEGRATIONS

## PHASE 14 — GitHub integration

**Goal:** Create, import, pull, push, workflows, webhooks — using a GitHub App, never an OAuth App.

**Permissions:** `Contents: RW`, `Metadata: R`, `Workflows: RW`, `Pull requests: RW`, `Webhooks: RW`, `Administration: RW` (repo creation). Request minimum; document each.

**Steps:**

1. **Connect/install.** `/auth/github/install` → signed `state`. `/auth/github/callback` → verify state (single-use, 10-min TTL, deleted on read) → store `installation_id`. Mint installation tokens on demand; **never persist them** (1h TTL, persistence is pure risk).
2. **Repo create.** `POST /user/repos` with `auto_init: false`, private by default → write `repo_bindings` → enqueue seed commit.
3. **Import (pull).** **Never download and extract a tarball in a Worker.** Two CPU-safe paths, implement both:
   - Preferred: write a workflow into the user's repo; GitHub Actions checks out, builds, uploads artifacts file-by-file.
   - Fallback: the CLI clones, builds, uploads. The browser never extracts.
   - Handle monorepos via `root_path`; non-default branches via `branch`.
4. **Push (platform → repo).** Use the **Git Data API** (blobs → tree → commit → ref), not the Contents API. **Chunk into Queue messages of ≤ 40 blobs** — blob creation is one external subrequest per file and the free cap is 50 per invocation.
5. **Workflows.** Trigger via `workflow_dispatch`; observe `workflow_run`; map `conclusion` → app status. Ship a canonical `deploy.yml` using a per-run short-lived deploy token, never a long-lived PAT.
6. **Webhooks.** `POST https://hooks.catalystlab.tech/github`.
   - Verify `X-Hub-Signature-256` = `sha256=` + HMAC-SHA256(raw body, secret) with **constant-time comparison**.
   - **Read `await request.text()` once**, verify, then parse. Never re-serialize before verifying.
   - Idempotency on `X-GitHub-Delivery`.
   - Respond fast: verify → dedupe → `QUEUE.send()` → 202. Never work inline.
   - Events: `push`, `pull_request`, `workflow_run`, `installation`, `installation_repositories`, `repository`.

**Files:** `src/github/*.ts`, `.github/workflows/deploy.yml.tmpl`, `src/webhooks/github.ts`

**Acceptance:** Import a 500-file repo → live subdomain, no Worker over 10 ms CPU. Push 200 files → no invocation over 50 external subrequests. Tampered body → 401. Replayed delivery → exactly one build.

**Rollback:** Disconnect the App installation; bindings become inert.

**Budget:** ~1 request per file upload; webhooks ~1 request per event.

---

## PHASE 15 — Connector framework and first-party connectors

**Goal:** One framework, five providers. No bespoke integrations.

**Steps:**

1. **Auth modes:** `oauth2` (authorization code + **PKCE**), `pat` (encrypted), `mcp` (Phase 16).
2. **Flow:** `/api/connections/:slug/start` → `oauth_states` row with `code_verifier` → redirect. `/auth/:slug/callback` → verify state → exchange → encrypt → upsert → audit.
3. **Token refresh.** Cron every 15 min: select `token_expires_at < now + 10min`, refresh in bounded batches. On `invalid_grant` → `status = 'reauth_required'` + notify. Never retry forever.
4. **Circuit breaker.** Per connection, consecutive failures in D1; open at 5, half-open after 5 min. Prevents a dead connector from burning the request budget.
5. **Scoped proxy only.** `POST /api/connections/:id/invoke` with an **allowlisted operation name**. Never a generic "call any URL with my token" endpoint — that is an SSRF and exfiltration primitive.
6. **Response hygiene.** Cap at 256 KB. Redact `Authorization` in all logs. Strip token-bearing provider error bodies.
7. **First-party connectors:**

| Connector | Auth | Free-tier reality to encode |
|---|---|---|
| Supabase | OAuth or PAT | ~2 projects free. Default to *connecting existing*, not provisioning. Service-role key = encrypted secret, never exposed to tenant code. |
| Google (Drive/Sheets/Gmail/Calendar) | OAuth2 + PKCE | Sensitive scopes need app verification; unverified apps capped (~100 users) with an interstitial. Request incremental scopes. |
| Notion | OAuth2 | Public integrations need review to distribute. Support internal-integration tokens as the zero-friction path. |
| Vercel | OAuth or PAT | Hobby prohibits commercial use — document it. Use for status, not as a build backend. |
| Cloudflare | Scoped API token | Users paste a scoped token, never a global key. Validate scope on connect; reject overly broad tokens. |
| Generic webhook/HTTP | HMAC or bearer | Allowlisted hosts only. Block private IPs, `localhost`, metadata endpoints. |

8. Each connector declares: required scopes, minimum viable scopes, rate limit, retry policy, and **whether tenant apps may use it — default is control-plane only.**

**Files:** `src/connectors/framework.ts`, `src/connectors/{supabase,google,notion,vercel,cloudflare}.ts`, `src/cron/refresh.ts`

**Acceptance:** Adding a connector requires only a registry entry + operation map. Each passes connect → invoke → refresh → revoke. Revocation invalidates cached tokens and opens the breaker immediately.

**Rollback:** Disable the connector slug; connections become inert.

**Budget:** Cron + per-invocation requests.

---

## PHASE 16 — MCP client

**Goal:** Remote MCP servers as connectors, safely bounded.

**Steps:**

1. Support **remote MCP over Streamable HTTP**. Local stdio is out of scope (no containers on free tier).
2. Minimal client: `initialize` → `tools/list` → `tools/call`. Cache `tools/list` per server in D1, 24h TTL.
3. **Auth:** OAuth 2.1 + PKCE where supported; otherwise a user-supplied bearer token, encrypted like any connector.
4. **Hard bounds:** ≤ **5 tool calls per invocation**, 10 s timeout each, 256 KB response cap. Larger work → Queue, one tool call per message.
5. **Tool allowlisting.** The user explicitly enables each tool. Never auto-enable a newly discovered tool — a compromised server could silently gain capabilities.
6. **Prompt-injection defense.** Treat all tool output as untrusted data, never instructions. Tool results must never be interpolated into a system prompt and must never trigger a write without explicit user confirmation.

**Files:** `src/mcp/client.ts`, `src/mcp/bounds.ts`

**Acceptance:** Lists tools, invokes one, truncates an oversized response instead of crashing. A newly discovered tool is not auto-enabled.

**Rollback:** Disable the MCP connector kind.

**Budget:** ≤ 5 external subrequests per invocation.

---

## PHASE 17 — Discord (connector and deployment target)

**Goal:** Ship the cheap wins first; treat the Activity target as a separate, later refactor.

**Dependency recorded in Phase 5:** the Discord Activity target needs `apps.csp_profile` (a migration like `0007_app_flags.sql`, `TEXT NOT NULL DEFAULT 'web'`, set from the template). Until it exists, every tenant gets the `web` profile from `src/security/csp.ts`, which blocks Discord framing (`frame-ancestors 'none'`). Phase 17 must add the column before it deploys the Activity target.

**Steps — in this order:**

1. **Incoming webhook connector (build first, ~30 min).** The URL is a bearer credential — encrypt in D1, never expose to tenant code, never log. Use for platform lifecycle events: deploy succeeded/failed, `reauth_required`, budget thresholds, abuse suspension. Rate limit ~30/min per webhook — batch and debounce.
2. **OAuth identity via Supabase Auth.** Supabase ships a Discord provider — use it, skip building the flow. Reserve custom OAuth for bot scopes (`bot`, `applications.commands`).
3. **Bot via HTTP interactions — never the Gateway.** Gateway is a persistent WebSocket; outbound WebSockets count against the **6 simultaneous connections waiting for headers** limit and plain Workers have no hibernation. Use `https://hooks.catalystlab.tech/discord`:
   - **Verify Ed25519**, not HMAC. Headers `X-Signature-Ed25519` + `X-Signature-Timestamp`; payload is `timestamp + rawBody`. Workers WebCrypto supports Ed25519 natively. Enable the `webcrypto_ed25519_spec_verify` flag so `verify()` rejects small-order points and wrong-length signatures.
   - **Answer PING (`type: 1`) with `{ "type": 1 }` within 3 s** or Discord deactivates the endpoint. This is the #1 failure mode.
   - **Respect the 3 s deadline:** verify → dedupe → `QUEUE.send()` → return deferred ACK (`type: 5`). Fill in via `PATCH /webhooks/{app_id}/{token}/messages/@original`.
   - Idempotency on interaction ID. Bot token encrypted, minted per call, never persisted.
4. **Discord Activity as a deploy target (last).** Discord hosts nothing — an Activity is an **iframe** loading your HTTPS URL. Your subdomain stays the origin of record.
   - Add `deploy_targets` table; `kind = discord_activity`.
   - **Per-target CSP** (`frame-ancestors https://discord.com https://*.discordsays.com`) — this directly conflicts with the `web` profile's `'none'`, which is why it's a separate profile, not a string.
   - **No cookies.** Use the Embedded App SDK `authenticate` flow → in-memory token.
   - **Never reject on unexpected `Origin`** — Discord proxies via `<app-id>.discordsays.com`.
   - No popups, no top-level navigation; responsive viewport enforced in the build check.
   - **Budget warning:** every Activity open is a request stream against 100,000/day. Add a per-app request ceiling returning a static "at capacity" page rather than Error 1027 for the whole platform.

**Files:** `src/discord/{webhook,interactions,activity}.ts`, `src/targets/discord.ts`

**Acceptance:** Webhook delivers a deploy notification. PING returns within 3 s. Tampered interaction → 401. Activity loads inside Discord with the correct CSP and no cookie dependency.

**Rollback:** Remove the deploy target; the `web` target is unaffected.

**Budget:** ~30 webhook messages/min cap; interactions 1 request each.

---

# WORKSTREAM E — OPERATIONS

## PHASE 18 — Lifecycle and developer experience

**Steps:**

1. **Lifecycle:** update, rollback, delete (soft → hard, prefix purge), atomic subdomain rename (reserve new → flip → release old, zero 404 window), suspend/unsuspend. **Disconnecting a repo or connector must not take the live site down** — decouple deploy source from serving state.
2. **CLI:** `catalystlab deploy ./dist --name my-app` (extract, hash, precompress, batch upload, print URL). `catalystlab github link|import|push|workflow`. `catalystlab connect <slug>`.
3. **Dashboard:** apps, deploys, logs, rollback, delete, repo binding, connector health, token usage per generation.
4. **Local dev:** `wrangler dev` with local D1/R2/KV/Queue; `/__seed` route.
5. **CI:** typecheck, unit tests, staging deploy on every PR.
6. Document the Cloudflare for SaaS custom-hostname path as **future paid**; do not implement.

**Acceptance:** A developer with no Cloudflare knowledge goes from `npm create` to a live URL in under 5 minutes using only the CLI.

**Rollback:** N/A.

**Budget:** Control-plane only.

---

## PHASE 19 — Observability and budget enforcement

**Goal:** No Analytics Engine (paid). Roll your own.

**Steps:**

1. Workers Logs + `wrangler tail` for debugging.
2. **Cron every 15 min:** read D1 `rows_read`/`rows_written` deltas, write a rollup row, alert at 70% of any ceiling.
3. **Surface live:** requests today / 100,000 · D1 rows read / 5M · rows written / 100k · KV writes / 1,000 · selected Supabase Storage / ~1 GB and metered Storage egress / ~5 GB/month (separate from DB egress) · Queue ops / 10,000 · GitHub Actions minutes / 2,000. R2 storage / 10 GB is an unselected alternative; no usage is claimed without telemetry.
4. **Supabase keep-alive:** Cron pings daily so the free project does not pause after ~7 days of inactivity. Without this, logins break silently.
5. **Supabase backup:** free tier has no backups. Nightly Cron exports critical tables to the asset bucket or a private GitHub repo via API.
6. **Per-connector metrics:** calls, failures, p50/p95, breaker state — D1 rollups.
7. **Generation metrics:** `tokens_out`, `rewrite_ratio`, cache hit rate, gate failure reasons. **If `rewrite_ratio` trends up, the index is stale — not the model.** Separately roll up AssetStore `cache_hits / (cache_hits + origin_misses)` for eligible hashed reads (including `get`/`head`, ranges, conditionals and cold misses), report HTML egress separately, and alert below 95%; missing counters are not a pass.

**Acceptance:** One dashboard query returns per-tenant requests, per-connector health, and current free-tier consumption for 24h.

**Rollback:** N/A.

**Budget:** Cron invocations only.

---

## PHASE 20 — Scale-out path (design only, do not build)

Document, with exact diffs, the migration to **Workers for Platforms** (dispatch namespace, one user Worker per tenant, `env.DISPATCHER.get(label)`). State plainly that it requires Workers Paid and is out of scope until funded. Show which parts of the data model, API, router, connector framework, and generation engine change, and which stay identical.

**Acceptance:** A written migration document an engineer could execute in one week.

---

# PART 8 — SCHEMA

```sql
-- ============ CORE ============
CREATE TABLE apps (
  id TEXT PRIMARY KEY, subdomain TEXT NOT NULL UNIQUE, owner_id TEXT NOT NULL,
  status TEXT NOT NULL,               -- pending|building|live|failed|suspended|deleted
  category TEXT, subcategory TEXT,
  current_version TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE versions (
  id TEXT PRIMARY KEY, app_id TEXT NOT NULL REFERENCES apps(id),
  asset_prefix TEXT NOT NULL, entry TEXT NOT NULL DEFAULT 'index.html',
  file_count INTEGER NOT NULL, size_bytes INTEGER NOT NULL,
  status TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE reservations (subdomain TEXT PRIMARY KEY, owner_id TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE audit_log (id TEXT PRIMARY KEY, actor TEXT, action TEXT, target TEXT, meta TEXT, at INTEGER NOT NULL);

-- ============ GITHUB ============
CREATE TABLE repo_bindings (
  app_id TEXT PRIMARY KEY REFERENCES apps(id),
  installation_id TEXT NOT NULL, repo_full_name TEXT NOT NULL,
  branch TEXT NOT NULL DEFAULT 'main', root_path TEXT NOT NULL DEFAULT '/',
  build_command TEXT, output_dir TEXT, auto_deploy INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE TABLE webhook_deliveries (
  delivery_id TEXT PRIMARY KEY, event TEXT NOT NULL, received_at INTEGER NOT NULL, status TEXT NOT NULL
);

-- ============ CONNECTORS ============
CREATE TABLE connectors (
  id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, kind TEXT NOT NULL,  -- oauth|pat|mcp
  auth_url TEXT, token_url TEXT, scopes TEXT, min_scopes TEXT,
  tenant_usable INTEGER NOT NULL DEFAULT 0, docs_url TEXT
);
CREATE TABLE connections (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, connector_id TEXT NOT NULL REFERENCES connectors(id),
  status TEXT NOT NULL, scopes TEXT, external_account TEXT,
  access_token_ct BLOB, refresh_token_ct BLOB, token_expires_at INTEGER,
  key_version INTEGER NOT NULL DEFAULT 1,
  failure_count INTEGER NOT NULL DEFAULT 0, breaker_state TEXT NOT NULL DEFAULT 'closed',
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  UNIQUE(owner_id, connector_id, external_account)
);
CREATE TABLE oauth_states (
  state TEXT PRIMARY KEY, owner_id TEXT NOT NULL, connector_id TEXT NOT NULL,
  code_verifier TEXT, redirect_after TEXT, expires_at INTEGER NOT NULL
);

-- ============ DEPLOY TARGETS ============
CREATE TABLE deploy_targets (
  id TEXT PRIMARY KEY, app_id TEXT NOT NULL REFERENCES apps(id),
  kind TEXT NOT NULL,                 -- web|discord_activity|discord_bot
  config TEXT NOT NULL,               -- JSON: discord_app_id, url_mappings, guild_id
  status TEXT NOT NULL, created_at INTEGER NOT NULL,
  UNIQUE(app_id, kind)
);

-- ============ ARTIFACT LIBRARY ============
CREATE TABLE artifacts (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL,   -- template|section|component|css|ops
  parent_id TEXT, version INTEGER NOT NULL, semver TEXT,
  skeleton TEXT NOT NULL,                    -- ~120-token index entry
  embedding BLOB,
  r2_prefix TEXT NOT NULL,
  status TEXT NOT NULL,                      -- staging|active|dormant|demoted
  usage_count INTEGER NOT NULL DEFAULT 0,
  lighthouse INTEGER, rewrite_ratio REAL,
  provenance TEXT,                           -- JSON: generation_id, author_model
  created_at INTEGER NOT NULL
);
CREATE TABLE generations (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, prompt_hash TEXT NOT NULL,
  category TEXT, subcategory TEXT,
  base_artifact_id TEXT, retrieved_ids TEXT,
  patch TEXT, token_patch TEXT,
  tokens_in INTEGER, tokens_out INTEGER, rewrite_ratio REAL,
  gates TEXT, status TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE token_presets (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, tokens TEXT NOT NULL,
  contrast_checked INTEGER NOT NULL
);

-- ============ INDEXES (all mandatory) ============
CREATE UNIQUE INDEX idx_apps_subdomain   ON apps(subdomain);
CREATE INDEX idx_connections_owner       ON connections(owner_id);
CREATE INDEX idx_connections_expiry      ON connections(token_expires_at);
CREATE INDEX idx_artifacts_retrieve      ON artifacts(kind, status, usage_count DESC);
CREATE INDEX idx_generations_prompt      ON generations(prompt_hash);
CREATE INDEX idx_targets_app             ON deploy_targets(app_id);
```

---

# PART 9 — OPS PROFILES

Do not let the agent author a workflow per app. Ship a small set of ops profiles and reference one.

```jsonc
// ops/static-basic.json
{
  "ci": "github", "workflow": "deploy-static.yml",
  "oidc": { "provider": "github", "audience": "catalystlab-deploy", "ttl": 300 },
  "env": [
    { "key": "PUBLIC_SITE_URL", "kind": "var",  "source": "platform" },
    { "key": "SUPABASE_ANON_KEY", "kind": "var", "source": "connector" },
    { "key": "SUPABASE_SERVICE_KEY", "kind": "secret", "source": "connector", "scope": "server" }
  ],
  "hooks": ["deploy.succeeded", "deploy.failed"],
  "connectors": ["discord-webhook"],
  "secretsPolicy": "server-only"
}
```

OIDC means **no long-lived deploy tokens** — the workflow exchanges a short-lived GitHub OIDC token for a 5-minute deploy credential.

---

# PART 10 — ANIMATION SELECTION

| Need | Runtime | Cost |
|---|---|---|
| Hover, focus, color, opacity, simple transforms | **CSS transitions** | 0 KB |
| Enter/exit, layout shifts, list reorder, gestures | **Motion** (`motion` / framer-motion) | ~18 KB gz |
| Scroll-driven hero, pinned sections, timeline | **GSAP + ScrollTrigger** | ~35 KB gz |
| Smooth scroll | **Lenis** — only if `motion: expressive` | ~7 KB gz |

**Rules:** exactly one runtime per template (never Motion *and* GSAP). `prefers-reduced-motion: reduce` must disable all non-essential motion — enforce with a global CSS guard, not per-component. Animate only `transform` and `opacity`. Any animation that causes layout shift fails the build.

---

# PART 11 — ACCEPTANCE TEST SUITE

Every item must pass before the refactor is considered complete.

**Serving**

- `curl -I https://<new>.catalystlab.tech` → 200, valid cert, no `Server` header leak
- 500 tenants created → still exactly 1 wildcard DNS record and 1 wildcard route
- `https://hooks.catalystlab.tech` reaches `webhook-in`, not the router
- `https://a.b.catalystlab.tech` → clean 404
- `https://www.catalystlab.tech` → unaffected marketing site
- 304s work; range requests work
- Simulated D1 quota exhaustion → cached content or static page, never a 500

**Publishing**

- 200-file deploy → no invocation over 10 ms CPU; total requests < 250
- Import 500-file repo → live subdomain, no Worker over 10 ms CPU
- Push 200 files → no invocation over 50 external subrequests
- Rollback restores previous version in < 5 s
- Suspended tenant returns 451

**Security**

- Tenant A cannot resolve tenant B's route
- Cookie on `alice.` not sent to `bob.`
- Tenant app attempting to read a connector token → denied, logged, appears in `audit_log`
- Tampered GitHub webhook body → 401; replayed delivery → exactly one build
- Tampered Discord interaction → 401; PING answered within 3 s
- Rotated data key still decrypts v1 ciphertext
- Revoked connection fails closed immediately

**Generation**

- "Portfolio for a photographer" → published app in ~1,700 tokens, `rewrite_ratio` < 0.3
- Near-duplicate prompt → cache hit at ~50 tokens
- Ambiguous patch `find` → rejected, tree byte-identical
- Generation failing contrast → never publishes
- Promoted artifact contains zero tenant strings (PII regex suite)
- 0.95-similar artifact merges instead of inserting a sibling
- `grep -rE '#[0-9a-f]{3,6}|[0-9]+px' templates/ --exclude=tokens.css` → zero hits

**Operations**

- `BUDGET.md` shows projected consumption at 10 / 100 / 1,000 tenants with the first ceiling named
- Supabase keep-alive prevents project pause over 10 idle days
- Nightly Supabase export produces a restorable dump

---

# PART 12 — ANTI-PATTERNS

Each one silently destroys the design.

**Architecture**

- Per-tenant DNS records, routes, or certificates
- Building the router on Pages (custom domains cannot be wildcards)
- Using a Workers Custom Domain for the tenant router (no wildcard support — use a route)
- Dual-writing the app registry to D1 and Supabase
- Assuming R2 is available before verifying activation

**Serving**

- Any CPU-bound work in a Worker (unzip, parse, transform, image process)
- Letting a D1 quota error surface as a 500
- No per-tenant rate limit — one tenant exhausts the shared 100k/day

**Generation**

- Retrieving full files by default instead of skeletons first
- Letting the agent re-emit unchanged code "for safety" — that *is* the from-scratch cost
- Letting the model choose the template by reasoning (3,000 wasted tokens)
- Letting the model emit CSS instead of a `TokenPatch`
- Regenerating the whole tree on every polish pass
- Prompt-based quality instructions instead of gates
- Manual promotion review — the queue becomes the bottleneck and the loop dies
- Promoting without the scrubber or the similarity gate

**Integrations**

- Discord Gateway instead of HTTP interactions
- GitHub OAuth App instead of a GitHub App
- Persisting GitHub installation tokens
- A generic "call any URL with my token" connector endpoint
- Auto-enabling newly discovered MCP tools
- Verifying a webhook against a re-serialized body instead of the raw bytes

---

# PART 13 — BUILD ORDER AND MILESTONES

| Milestone | Phases | Proves |
|---|---|---|
| **M1 — Edge works** | 0–5 | A subdomain serves a real app, safely, within budget |
| **M2 — Trustworthy** | 6–7 | Tenants are isolated; secrets are encrypted |
| **M3 — Token economy** | 8–10 | Retrieval + patches + tokens cut generation cost ~8× |
| **M4 — Library** | 11–13 | Templates exist, gates enforce quality, capture compounds |
| **M5 — Integrations** | 14–17 | GitHub, connectors, MCP, Discord |
| **M6 — Operable** | 18–20 | CLI, dashboard, budget visibility, scale-out doc |

**Do not reorder M1–M3.** Building the generation engine before the edge and security foundations guarantees a rewrite, and building the library before retrieval works just creates a bigger haystack.

---

# PART 14 — FIRST ACTION

Begin with **Phase 0, step 1**: retry R2 activation in the authorized operator’s dashboard session and record the exact outcome. The recorded selection is `ASSET_STORE=supabase`; R2 remains unverified and unselected. Local Phase 2 is complete and accepted; live D1 remains a separate external operation. Phase 3 is ready with the hard cache, egress and asset-gate contract.
