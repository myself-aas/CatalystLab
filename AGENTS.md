# AGENTS.md — repo guide for coding agents

CatalystLab combines its Amazon-Associates editorial publication with a private visual coding workspace at `/lab` (React 19 + Vite 8 SPA, Express 5 host, prerendered publication shells). The publication stays static-first; `/lab` uses Better Auth and Neon for private, revisioned project storage. Keep all project mutations server-authorized and preview code isolated.

## Hard rules

1. **Honesty first.** Never invent products, ASINs, prices, ratings, benchmarks, testimonials or "we tested" claims. Scores are computed by code from per-axis ratings in `src/data/catalog.ts` — never hand-type a score. If a number is not from an instrumented run, it must read as an editorial estimate.
2. **Every retail link** goes through `amazonLink()` / `AFFILIATE_REL` (`src/lib/affiliate.ts`) — tagged search URLs, `sponsored nofollow noopener`. Never a raw `/dp/` link, never hidden links. Disclosure banners stay near the top of affiliate pages.
3. **Amazon Associates** links in emails/PDFs/ads require re-checking the current Operating Agreement first — default answer is no.
4. **One source of truth:** content lives in `src/data/content.ts` + `src/data/catalog.ts` + `src/data/deals.ts`. The prerenderer and sitemap read the same modules. Add content there, or update all consumers.
5. TypeScript strict; 0 ESLint warnings tolerated; run `npm run ci` before handing off.

## Recipes

- **New guide/review/kit/project/experiment:** add the entry to `src/data/content.ts` (keep `dek` within 70–160 chars, review `seoTitle` ≤ 60, slug lowercase-hyphen). The route, prerender shell, sitemap entry and related-links are derived automatically.
- **New product:** add it to `RAW_PRODUCTS` in `src/data/catalog.ts` with a full `breakdown` — the Catalyst Score is derived, never written.
- **New page:** add `src/pages/<Name>Page.tsx`, register the route in `src/App.tsx`, add the prerender entry in `scripts/prerender.ts` (or the route stays SPA-only and 404s direct loads), and keep metadata inside the budget.
- **Blog post:** `blogs/posts/<slug>.mdx` with the schema enforced by `blogs/src/lib/postSchema.ts`; validate with `npm run validate:posts`.

## Verification

`npm run ci` (env, colors, lint, typecheck, tests, build, bundle, deps) must be green. `npm run verify:deploy http://127.0.0.1:3000` checks the running server. Never commit a failing gate; ask the owner before pushing or tagging anything.
