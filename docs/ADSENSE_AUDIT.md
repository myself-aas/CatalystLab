# AdSense site audit — CatalystLab

**Target:** `https://www.catalystlab.tech` and the current repository branch `arena/fdd6f17e-catalystlab`.

**Audit date:** 2026-12-24 (UTC). **Mode:** pre-application readiness audit for a self-hosted, public marketing/guides site with a private coding workspace. No ads were installed, and no live deployment was performed.

**Scope:** public homepage, guides, trust pages, routes, source, static headers, Express/Cloudflare routing, sitemap/robots and privacy disclosures. The live observations below are pre-deployment; local production-build observations are explicitly labeled. Google account, applicant age, domain administration, traffic sources and live uptime are not accessible. Google alone decides approval; this audit cannot guarantee it.

## Findings (ordered by severity)

### Blockers

1. **`ADS-CRAWL-02` — Public content is blocked on the live site.** The live `/robots.txt` contained `User-agent: *` / `Disallow: /`; repository `public/robots.txt`, `index.html`, `public/_headers` and Express also globally noindexed or disallowed content. Google’s [crawler guidance](https://support.google.com/adsense/answer/2381908?hl=en) and [robots guidance](https://support.google.com/adsense/answer/10532?hl=en) require access to public content. **Fix implemented:** explicit public allow rules for `Mediapartners-Google`, a public index directive and route-specific noindex/no-store only for `/lab`, auth, chat and unknown pages. **Still required:** deploy and verify the live robots/header response; do not apply while the live site remains blocked.
2. **`ADS-CRAWL-01` — Public URLs are missing on the live target.** Live `/blog`, `/about`, `/contact` and `/sitemap.xml` rendered the application’s Not Found component; `/ads.txt` also rendered that component. The fetch tool did not expose raw HTTP status, and a direct sandbox curl failed TLS, so the raw live status is not claimed. **Fix implemented:** public routes, prerendered HTML and a generated sitemap; unknown routes now return an explicit 404 locally. **Still required:** deploy and verify raw HTTP from a trusted environment. The absence of ads.txt is optional, not a blocker; it is tracked separately.
3. **`ADS-PRIV-01` / `ADS-PRIV-02` — The live privacy policy lacks an explicit advertising-data disclosure.** Live `/privacy` described Firebase sign-in cookies and service IPs but did not disclose third-party ad cookies, web beacons, IPs or Google advertising use. The [Google Publisher Policies](https://support.google.com/adsense/answer/10502938?hl=en&visit_id=639336871717581535-2205563511&rd=1) and [Google partner privacy page](https://www.google.com/policies/privacy/partners/) describe these disclosures. **Fix implemented:** the policy now distinguishes that no ad scripts are currently loaded and explains future Google/third-party cookies, web beacons, IPs and page URLs, with Google partner and ad-settings links. **Still required:** deploy; update again before enabling ads and add required consent if applicable.
4. **`ADS-ELIG-03` — Overall live compliance is not established.** The known live crawl/privacy issues and missing public URLs prevent a readiness decision; fixes exist only in the branch. **Fix:** deploy, recheck the live public routes and policy, and then review Google’s [eligibility](https://support.google.com/adsense/answer/9724?hl=en) and [Program policies](https://support.google.com/adsense/answer/48182?hl=en).
5. **`ADS-ELIG-01`, `ADS-ELIG-02`, `ADS-OWN-02`, `ADS-SITE-01` — Owner/account evidence is unavailable.** Applicant age, existing AdSense account, domain-control proof and dashboard site status were not supplied. Repository access does not prove domain ownership or Google readiness. **Fix:** the owner must confirm age/guardian arrangement if needed, reuse an existing publisher account where required, prove domain control, add the site and complete Google’s [ownership](https://support.google.com/adsense/answer/91205?hl=en) and [site-management](https://support.google.com/adsense/answer/12131223?hl=en) flow. Do not create a duplicate account or serve ads before “Ready.”

### High risks

1. **`ADS-CONTENT-03` — The live site has little public reading content.** The live homepage had a short lede, workflow and starter cards; `/blog` was Not Found. Google’s [readiness guidance](https://support.google.com/adsense/answer/7299563?hl=en) calls for original, useful content and clear navigation. **Fix implemented:** three distinct, original product guides (first React project, visual inspector, autosave/privacy), with practical steps, limitations and related links; the homepage links to them. **Still required:** deploy, then assess real reader engagement and keep content accurate.
2. **`ADS-UX-01` / `ADS-UX-02` — The live public navigation does not expose guides or trust paths clearly.** The baseline header hid its navigation on mobile and the live `/blog`, `/about` and `/contact` paths were unavailable. **Fix implemented:** visible mobile navigation, a guide teaser and footer links; public header/footer and breadcrumbs; real About and Contact pages. **Still required:** deploy and verify mobile navigation in production.
3. **`ADS-PRIV-04` / `ADS-PROG-04` / `ADS-CRAWL-06` — Operational evidence is unknown.** No ad requests or CMP are currently present, and traffic geography, traffic sources and live uptime were not verifiable. Google’s [EEA/UK/Switzerland consent guidance](https://support.google.com/adsense/answer/13554116?hl=en) requires a Google-certified CMP for personalized ads where applicable. **Fix:** if serving personalized ads to those regions, implement a certified CMP before enabling ads; confirm legitimate traffic sources and hosting reliability from owner-side telemetry. Do not infer that a CMP is currently active.

### Medium risks

1. **`ADS-UX-05` — Live About/Contact pages were missing.** The live URLs rendered Not Found; privacy and terms existed. **Fix implemented:** About identifies the project author from `package.json` and links to the repository; Contact publishes the existing support and legal mailboxes without claiming a response SLA or inventing an address/phone.
2. **`ADS-CRAWL-07` — No live sitemap was available.** `/sitemap.xml` rendered Not Found. **Fix implemented:** build-generated sitemap with public routes only, linked in robots.txt; private routes excluded. **Still required:** deploy and verify that the live sitemap is XML, not an HTML shell.
3. **`ADS-TXT-02` — Recommended seller authorization is absent.** Live `/ads.txt` rendered Not Found and no publisher ID was supplied. Google says ads.txt is recommended, not mandatory ([Ads.txt guide](https://support.google.com/adsense/answer/12171612?hl=en)). **Fix implemented:** optional build-time `ADSENSE_PUBLISHER_ID` generation with strict format validation; no placeholder is published. **Still required:** owner supplies the real ID from their account; publish and verify the file if using AdSense.

## Executive decision

**Not ready** for the current live target. The live crawler block and missing public routes must be deployed/fixed and rechecked; owner/account evidence is still unknown. The branch is **ready for a post-deployment re-audit**, not for an approval guarantee. Do not apply until blockers are resolved and high risks are fixed or explicitly accepted. The private workspace and `/chat` are not monetization surfaces; no ad script, ad slot, tracking pixel or CMP was added.

## Implemented and verified locally

- Public `/blog` plus three original guides; `/about`, `/contact`, public privacy/terms, mobile navigation, breadcrumbs and internal links. The existing product boundary is preserved; no CMS or unrelated publishing module was added.
- Build-time prerendering for nine public routes and four private shells; generated sitemap and robots; explicit 404 and 308 canonical redirects; public HTML is indexable, private routes are noindex/no-store, and public routes are available as GET without POST or login.
- Route-specific title, description, canonical and robots in both raw HTML and React; optional validated ads.txt generation without inventing a seller ID.
- Full CI: 93 tests passed, lint/typecheck/build, bundle budgets, Wrangler dry-run and runtime dependency gates. Secrets scan: clean. Local Express production smoke: 30 checks passed, including raw public HTML, 404/308, robots, sitemap and private headers. The optional ID generator is tested without publishing a placeholder; no ID was supplied.

## Official sources

- [Google Publisher Policies — supplied URL](https://support.google.com/adsense/answer/10502938?hl=en&visit_id=639336871717581535-2205563511&rd=1)
- [Make sure your site’s pages are ready](https://support.google.com/adsense/answer/7299563?hl=en), [Eligibility](https://support.google.com/adsense/answer/9724?hl=en), [Ownership](https://support.google.com/adsense/answer/91205?hl=en), [Site management](https://support.google.com/adsense/answer/12131223?hl=en)
- [Crawler issues](https://support.google.com/adsense/answer/2381908?hl=en), [Give crawler access](https://support.google.com/adsense/answer/10532?hl=en), [Program policies](https://support.google.com/adsense/answer/48182?hl=en), [Publisher restrictions](https://support.google.com/adsense/answer/10437795?hl=en)
- [Ads.txt guide](https://support.google.com/adsense/answer/12171612?hl=en), [EU/UK/Switzerland consent](https://support.google.com/adsense/answer/13554116?hl=en), [Supported languages](https://support.google.com/adsense/answer/9727?hl=en), [Google partner privacy](https://www.google.com/policies/privacy/partners/)

## Exhaustive checklist

Status convention: `Pass` = verified for the inspected scope; `Fail` = a known issue on the current live target or an explicit missing recommendation; `Unknown` = owner/account/telemetry or raw live evidence is unavailable; `N/A` = not applicable to this site or current monetization mode. Local fixes do not change a live `Fail` until deployed. The checklist below contains each reference ID exactly once.

| ID | Status | Evidence | Next action |
| --- | --- | --- | --- |
| ADS-ELIG-01 | Unknown | Applicant age/guardian arrangement not provided. | Owner confirms age or guardian account. |
| ADS-ELIG-02 | Unknown | Existing AdSense account not disclosed. | Owner confirms and reuses an existing eligible account. |
| ADS-ELIG-03 | Fail | Live crawl/privacy issues and missing public routes; branch fixes not deployed. | Deploy and recheck overall policy compliance. |
| ADS-ELIG-04 | N/A | Self-hosted website, not Blogger/YouTube or another host partner. | None for this site type. |
| ADS-OWN-01 | Pass | Repository and HTML head access are available; static and client metadata are editable. | Keep head access available for verification. |
| ADS-OWN-02 | Unknown | Live hostname is reachable through fetch, but domain-control proof is unavailable. | Owner confirms domain control. |
| ADS-OWN-03 | Pass | Live homepage rendered; local React tests and raw prerender pass. | Recheck browser rendering after deployment. |
| ADS-SITE-01 | Unknown | No AdSense dashboard/site status access. | Add site, verify ownership, request review and confirm Ready. |
| ADS-SITE-02 | Pass | HTML head and root static file paths are deployable; optional ads.txt generator exists. | Use one Google-provided verification method. |
| ADS-TXT-01 | N/A | No ads.txt is published; no seller ID supplied. | If publishing, use the exact Google account seller line. |
| ADS-TXT-02 | Fail | Live `/ads.txt` rendered Not Found; recommended, not mandatory. | Supply the real publisher ID; generator is ready. |
| ADS-CONTENT-01 | Pass | Original product copy and distinct guides; no scraped material observed. | Keep guides accurate and publish them live. |
| ADS-CONTENT-02 | Pass | Public copy is original; no copied/embedded-only articles or affiliate feeds. | Maintain attribution for third-party references. |
| ADS-CONTENT-03 | Fail | Live homepage is short and `/blog` was Not Found; three local guides are substantive. | Deploy the guides and reassess depth live. |
| ADS-CONTENT-04 | Pass | Root is a functional product landing; planned frameworks are labeled, not a public coming-soon page. | Keep roadmap claims explicit. |
| ADS-CONTENT-05 | Pass | No ads, affiliate blocks or paid promotion observed. | Keep content dominant if ads are added. |
| ADS-CONTENT-06 | Pass | Public content is English; English is on Google’s supported list. | Keep primary language clear. |
| ADS-CONTENT-07 | N/A | No public comments/reviews/UGC; project source is private. | Add moderation if public UGC is introduced. |
| ADS-CONTENT-08 | Pass | Three distinct topics; no excessive keyword repetition or doorway patterns. | Keep titles and articles distinct. |
| ADS-UX-01 | Fail | Live mobile navigation hid links; guides were not discoverable. Local mobile links are fixed. | Deploy and verify on mobile. |
| ADS-UX-02 | Fail | Live `/blog`/trust paths were unavailable; local index, breadcrumbs and links exist. | Deploy and test homepage-to-guide flow. |
| ADS-UX-03 | Pass | No fake downloads, irrelevant redirects or misleading ad/navigation CTAs observed. | Keep CTAs truthful. |
| ADS-UX-04 | Pass | No forced downloads/popups/redirects; sign-in overlay is user-triggered. | Recheck after changes. |
| ADS-UX-05 | Fail | Live About/Contact rendered Not Found; privacy/terms existed. Local pages are implemented. | Deploy About/Contact and verify mailboxes. |
| ADS-UX-06 | Pass | No ad-like placeholders or confusing ad/content separation. | Keep ads clearly separated if introduced. |
| ADS-CRAWL-01 | Fail | Live blog, trust and sitemap paths rendered Not Found; raw HTTP status not available. | Deploy and verify raw 200/404 responses. |
| ADS-CRAWL-02 | Fail | Live robots globally disallowed; repo had global noindex. Local public allow/private deny is verified. | Deploy and recheck robots and headers live. |
| ADS-CRAWL-03 | Pass | Public routes are GET-served; prerendered HTML requires no POST/login. | Keep public content GET-accessible. |
| ADS-CRAWL-04 | Pass | Canonical root observed; local duplicate paths use one 308 and preserve query. | Check production redirect chain after deploy. |
| ADS-CRAWL-05 | Pass | Stable `/blog/<slug>` paths and route-specific canonicals; private IDs excluded from sitemap. | Keep public URLs stable. |
| ADS-CRAWL-06 | Unknown | Live fetch reached homepage; raw DNS/TLS/uptime not independently verified. | Owner checks DNS/TLS and uptime telemetry. |
| ADS-CRAWL-07 | Fail | Live sitemap rendered Not Found; local XML and robots reference exist. | Deploy sitemap and submit/verify if desired. |
| ADS-PROG-01 | Unknown | No ad code observed; owner click/impression behavior is not verifiable. | Owner confirms no self-clicks or artificial traffic. |
| ADS-PROG-02 | Pass | No requests or rewards to click/view ads. | Keep ad encouragement absent. |
| ADS-PROG-03 | N/A | No ad slots or labels currently exist. | Use neutral labels if ads are added. |
| ADS-PROG-04 | Unknown | Traffic sources/campaigns were not supplied. | Owner confirms legitimate traffic and landing quality. |
| ADS-PROG-05 | N/A | No AdSense code or wrappers are installed. | Do not modify ad code to inflate performance. |
| ADS-PROG-06 | Pass | No ads in private workspace, chat, tool screens or third-party frames. | Keep ads out of those surfaces. |
| ADS-PROG-07 | N/A | Normal website; no app WebView monetization. | Reassess if a WebView is introduced. |
| ADS-PUB-01 | Pass | Reviewed public coding content has no illegal activity or rights-violating offers. | Monitor future content. |
| ADS-PUB-02 | Pass | No copied public articles or fake brand claims observed; third-party references are named. | Keep media and brand usage licensed/accurate. |
| ADS-PUB-03 | Pass | No hate, harassment, threats, violence praise or harmful instructions observed. | Monitor future public content. |
| ADS-PUB-04 | Pass | No animal-cruelty or endangered-species content observed. | Monitor future content. |
| ADS-PUB-05 | Pass | No false affiliation/endorsement claims; About identifies the maintainer in the branch. | Deploy About and keep claims accurate. |
| ADS-PUB-06 | Pass | No phishing, theft or deceptive earnings/service claims observed. | Keep sign-up and product claims accurate. |
| ADS-PUB-07 | Pass | No fake documents, cheating, hacking or spyware instructions observed. | Monitor future guides and public content. |
| ADS-PUB-08 | Pass | No sexual or child-exploitation content observed in public material. | Keep public content appropriate. |
| ADS-PUB-09 | Unknown | Public identity is consistent; account/site mapping and seller ID are unverified. | Owner confirms accurate AdSense site/account data. |
| ADS-PUB-10 | N/A | No ads to obstruct content or interaction. | Test placements if ads are introduced. |
| ADS-PUB-11 | Pass | No ads on empty, private or low-value screens; public guides are substantive locally. | Deploy guides; never monetize empty/private screens. |
| ADS-PUB-12 | N/A | No ad placements, background/off-screen slots or ad-bearing frames. | Avoid out-of-context placements if added. |
| ADS-PUB-13 | Pass | No election, health or climate misinformation observed. | Monitor future public content. |
| ADS-PUB-14 | Pass | No deceptive manipulated media observed. | Disclose or avoid deceptive media if introduced. |
| ADS-PUB-15 | Pass | No child endangerment, grooming or exploitation signals observed. | Monitor future public content. |
| ADS-PUB-16 | Pass | No sensitive-event exploitation or crisis monetization observed. | Keep any future crisis content restrained. |
| ADS-REST-01 | Pass | No sexual content, products or advice observed. | Monitor future public content. |
| ADS-REST-02 | Pass | No shocking, graphic, violent or obscene content observed. | Monitor future public content. |
| ADS-REST-03 | Pass | No explosives, firearms or weapons instructions observed. | Monitor future public content. |
| ADS-REST-04 | Pass | No tobacco or recreational-drug content observed. | Monitor future public content. |
| ADS-REST-05 | Pass | No alcohol sales or irresponsible drinking promotion observed. | Monitor future public content. |
| ADS-REST-06 | Pass | No gambling or paid games of chance observed. | Monitor future public content. |
| ADS-REST-07 | Pass | No prescription-drug sales, unapproved products or removed Google Play app observed. | Monitor future content. |
| ADS-REST-08 | N/A | No ad/video inventory or obstruction controls to inspect. | Reassess if video/ad inventory is added. |
| ADS-PRIV-01 | Fail | Live privacy lacks explicit Google advertising data disclosure; branch adds it. | Deploy the updated policy. |
| ADS-PRIV-02 | Fail | Live privacy lacks third-party ad cookie/web beacon/IP disclosure; branch adds it. | Deploy and update before advertising. |
| ADS-PRIV-03 | Pass | No ad/analytics requests; Firebase token goes to the private API, not Google ad requests. | Keep PII out of ad requests if added. |
| ADS-PRIV-04 | Unknown | No CMP/ad requests; traffic geography and future personalization plan unknown. | Use a certified CMP where required before personalized ads. |
| ADS-PRIV-05 | N/A | No precise location collection; geolocation is disabled by Permissions-Policy. | Reassess if location features are added. |
| ADS-PRIV-06 | Pass | Privacy says not directed at children under 13; no child-directed ads observed. | Keep audience settings accurate if ads are added. |
| ADS-PRIV-07 | N/A | No custom ad code or Google-domain cookie manipulation. | Reassess if custom ad integration is added. |
| ADS-PRIV-08 | N/A | No personalized ads, audience lists or sensitive-data targeting. | Keep sensitive targeting absent. |
| ADS-PRIV-09 | N/A | No housing, employment or credit ad targeting. | Reassess if those ads are introduced. |
| ADS-PRIV-10 | N/A | No personalized ads or audience-data use currently. | Add required disclosures/controls if enabled. |

## Completeness check

- Requirement IDs in reference: **73**
- Requirement IDs in the checklist: **73**
- Missing IDs: **none**
- Duplicate checklist IDs: **none**
- Status totals: **Pass 39**, **Fail 11**, **Unknown 9**, **N/A 14** (73 total).
