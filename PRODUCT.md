# PRODUCT — CatalystLab

## Build Space (`/lab`)

**What:** A private, in-browser visual coding workspace for creating and editing framework projects. The first live adapter is React + Vite; Next.js and Angular are planned, not yet runnable.

**Core loop:** create a project → edit source → select supported starter elements in the isolated preview → adjust CSS-backed properties → autosave revisions to Neon → reopen the project later.

**Trust boundary:** Better Auth sessions protect all project reads/writes; project ownership is enforced server-side. User code runs in a separate Sandpack preview context, never on the CatalystLab origin or Express server. File paths and payload sizes are validated.

## Editorial publication

**What:** CatalystLab.tech, an independent buying-guides publication for tools for makers, students, remote workers and home labs.

**Audience:** hobbyist electronics students, parents shopping STEM gifts, remote workers buying desk gear, home-lab builders, and repair-cafe volunteers.

**Job to be done:** "Tell me which specific product to buy at my price ceiling, from evidence, without making me read 4,000 words of filler."

**Business model:** Amazon Associates commission (`catalystlab-20`). No paid placement, no sponsored reviews, no display ads. Email capture is via a free checklist ("10 Tools for a Beginner Home Lab"); affiliate links are never embedded in transactional email without re-checking the current Amazon Associates Operating Agreement.

**The Catalyst Score v1.2** (published at `/methodology`): Performance 20 · Value 20 · Build 15 · Ease 15 · Noise/heat/power 10 · Upgrade potential 10 · Beginner friendliness 10, weighted, computed in code (`src/data/catalog.ts`), one decimal, never hand-typed.

**Content inventory (this edition):**

- 8 buying guides (`/best/...`), 6 reviews (`/reviews/...`), 3 Catalyst Kits, 4 weekend builds, 5 bench experiments
- 7 deals events / watch-list (`/deals`)
- 3 MDX posts (`/blogs/...`)
- Disclosure, methodology, about, contact, privacy, terms, cookies

**Editorial honesty (non-negotiable):** no invented products/ASINs/prices/ratings/benchmarks/testimonials. Scores on this edition are editorial estimates compiled from published specs and category research; instrumented bench runs will be published with dates and instruments and will say so explicitly. An unmeasured field is reported as unmeasured. Disclosure banners render near the top of every affiliate page.

**Roadmap anchors from the strategy brief:** 30 guides, 5 kits, compatibility quizzes, gift guides under `/gifts`, and a standing quarterly refresh cadence. These are not yet built — do not describe them as live features.
