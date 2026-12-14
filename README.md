# CatalystLab

**CatalystLab.tech** combines its lab-scored buying guides, reviews, kits and weekend builds with a private visual coding workspace at [`/lab`](#build-space). Amazon Associates links fund the editorial publication; scores are never for sale.

The publication remains a Vite 8 + React 19 static-first SPA with an Express 5 host and prerendered shells. The Build Space adds Better Auth, Neon project storage, a React + Vite code editor, isolated live preview, in-preview selection tools and revisioned autosave. Next.js and Angular runtimes are planned adapters; they are not live yet.

## Quickstart

```bash
npm ci
npm run dev           # http://localhost:3000 (Express + Vite middleware)
```

Production:

```bash
npm ci && npm run build
NODE_ENV=production node dist/server.cjs
```

## What the site is

Three content engines around one published scoring system (**Catalyst Score v1.2**, see `/methodology`):

1. **Best Picks** (`/best`) — “best X under $Y” guides with best overall / budget / upgrade boxes.
2. **Reviews** (`/reviews`) — the full seven-axis score breakdown per product.
3. **Catalyst Kits** (`/kits`) — complete, coherent benches with full parts lists.

Plus weekend builds (`/projects`), bench experiments (`/experiments`), a seasonal deal desk (`/deals`), an MDX blog (`/blogs`) and a plain-English affiliate disclosure (`/disclosure`).

Everything outbound is a tagged `amazon.com/s?k=...&tag=catalystlab-20` search URL built by `src/lib/affiliate.ts` — never a hard-coded `/dp/` ASIN — and every retail link carries `rel="sponsored nofollow noopener"`. Disclosure banners render near the top of every affiliate page.

## Build Space

`/lab` is a private, sign-in-required workspace. It currently supports React + Vite projects with a Sandpack-isolated preview, source editor, in-preview selection for the starter canvas, and styling controls that patch the project CSS. Edits autosave to Neon with revision checks; projects are scoped to the verified Better Auth user. Project files are bounded and secret-like files are rejected.

The Next.js and Angular choices are shown as planned adapters and are not runnable yet. React preview source is sent to CodeSandbox Sandpack for isolated execution; the host never executes saved project code inside the CatalystLab origin or Express process. Never put credentials in project source.

The runtime needs the connected Neon integration (`DATABASE_URL`) and a `BETTER_AUTH_SECRET` of at least 32 characters. The custom development launcher loads those injected values from `.env.development.local`; deployments must provide them through the project environment.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Express 5 + Vite middleware dev server |
| `npm run build` | Vite build → `scripts/prerender.ts` (44 route shells, `404.html`, `routes.json`, 7 sitemaps + index, `llms.txt`, `rss.xml`) → esbuild `dist/server.cjs` |
| `npm start` | Serve `dist/` in production mode |
| `npm test` | Vitest suite (unit + server, 83 tests) |
| `npm run test:coverage` | Same with v8 coverage; thresholds are the measured baseline |
| `npm run typecheck` / `npm run lint` | `tsc --noEmit` / ESLint (0 warnings) |
| `npm run check:env` | Env template parity gate (`.env{.staging,.production}.example`) |
| `npm run check:colors` | Raw-hex-literal ratchet in `src/**/*.ts(x)` |
| `npm run check:bundle` | JS bundle-size budgets |
| `npm run check:deps` | `dist/server.cjs` runtime-dependency contract |
| `npm run sec:secrets` | Working-tree secret scan |
| `npm run verify:deploy` | Live contract checks (headers, 404, gzip, canonical, API) |
| `npm run validate:posts` | Validate MDX blog frontmatter |
| `npm run ci` | Full gate: check:env → check:colors → lint → typecheck → test → build → bundle → deps |

## Layout

- `src/pages/` — every route (React 19, `React.lazy` per page)
- `src/data/` — the catalog (`catalog.ts`, Catalyst Score weights + products), editorial content (`content.ts`), deals (`deals.ts`) — one source of truth for pages, prerenderer and sitemap
- `src/components/` — layout, affiliate (`ProductBox`, `ComparisonTable`, `ScoreRing`, `DisclosureBanner`, `NewsletterForm`) and common components
- `blogs/` — MDX posts (`blogs/posts/*.mdx`, filename = slug) compiled at build time
- `server/` — Express app (helmet CSP, gzip middleware, Better Auth routes, per-user `/api/lab/projects`, `/api/health`, `/api/newsletter`, `/api/contact`)
- `scripts/` — prerender, deploy verifier, gate scripts
- `src/tests/` — Vitest unit + server suites

## Editorial honesty policy

The rubric is final; the product scores on this edition are **editorial estimates** compiled from published specifications and category research, not instrumented readings. Any page making a claim from a real bench run will say so with a date and instruments. No invented products, ASINs, prices, testimonials or measurements — see `/methodology` and `/disclosure`.

Amazon Associates tag: `catalystlab-20` (override at build time with `VITE_AMAZON_ASSOCIATE_TAG`). Never put affiliate links in transactional email without re-checking the current Amazon Associates Operating Agreement.

## Environment

Publication variables are optional for local development. See `.env.example` for `APP_ORIGIN`, `VITE_APP_ORIGIN`, `VITE_AMAZON_ASSOCIATE_TAG`, `TRUST_PROXY`, and `LOG_LEVEL`; `scripts/check-env.mjs` enforces parity across the example files. The `/lab` workspace additionally requires the connected Neon integration (`DATABASE_URL`) and `BETTER_AUTH_SECRET`; these are supplied through the project environment and are not committed.
