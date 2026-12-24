# AdSense site audit — CatalystLab

**Target:** `https://www.catalystlab.tech` and the current repository branch `arena/fdd6f17e-catalystlab`.

**Audit date:** 2026-12-24 (UTC). **Mode:** pre-application readiness audit for a self-hosted, public marketing/guides site with a private coding workspace. Follow-up live verification was performed after PR #82 merged and the site updated. No ads were installed.

**Scope:** public homepage, guides, trust pages, routes, source, static headers, Express/Cloudflare routing, sitemap/robots and privacy disclosures. The original 11 failures are recorded below with their follow-up status: 10 are resolved on the live site; the remaining item is the recommended ads.txt seller authorization, which cannot be published honestly without the real publisher ID. Google account, applicant age, domain administration, traffic sources and live uptime are not accessible. Google alone decides approval; this audit cannot guarantee it.

**Live evidence:** [homepage](https://www.catalystlab.tech/), [guide index](https://www.catalystlab.tech/blog), [first React project](https://www.catalystlab.tech/blog/first-react-project), [visual inspector](https://www.catalystlab.tech/blog/visual-inspector), [autosave/privacy guide](https://www.catalystlab.tech/blog/autosave-and-project-privacy), [About](https://www.catalystlab.tech/about), [Contact](https://www.catalystlab.tech/contact), [Privacy](https://www.catalystlab.tech/privacy), [Terms](https://www.catalystlab.tech/terms), [robots.txt](https://www.catalystlab.tech/robots.txt), [sitemap.xml](https://www.catalystlab.tech/sitemap.xml).

## Findings (ordered by severity)

### Remaining owner/account evidence (not known policy failures)

1. **`ADS-ELIG-01`, `ADS-ELIG-02`, `ADS-OWN-02`, `ADS-SITE-01` — Owner/account evidence is unavailable.** Applicant age, existing AdSense account, domain-control proof and dashboard site status were not supplied. Repository access does not prove domain ownership or Google readiness. **Next action:** the owner must confirm age/guardian arrangement if needed, reuse an existing publisher account where required, prove domain control, add the site and complete Google’s [ownership](https://support.google.com/adsense/answer/91205?hl=en) and [site-management](https://support.google.com/adsense/answer/12131223?hl=en) flow. Do not create a duplicate account or serve ads before “Ready.”
2. **`ADS-PRIV-04` / `ADS-PROG-04` / `ADS-CRAWL-06` — Operational evidence is unknown.** No ad requests or CMP are currently present; traffic geography, traffic sources and live uptime were not verifiable. Google’s [EEA/UK/Switzerland consent guidance](https://support.google.com/adsense/answer/13554116?hl=en) requires a Google-certified CMP for personalized ads where applicable. **Next action:** if serving personalized ads to those regions, implement a certified CMP before enabling ads; confirm legitimate traffic sources and hosting reliability from owner-side telemetry. Do not infer that a CMP is currently active.

### Remaining recommendation

1. **`ADS-TXT-02` — Recommended seller authorization is not verified.** No real publisher ID was supplied or found in the shell/tracked source; the GitHub variables API returned 403, so hidden configuration could not be inspected. The latest `/ads.txt` fetch returned a generic error, not a raw HTTP status; the original audit observed Not Found. Google says ads.txt is recommended, not mandatory ([Ads.txt guide](https://support.google.com/adsense/answer/12171612?hl=en)). **Implemented:** optional strict build-time `ADSENSE_PUBLISHER_ID` generation, environment/deployment wiring and smoke checks; no dummy is published. **Next action:** the owner provides the real `pub-` ID from their AdSense account; publish and verify the root file if using AdSense. No advertising code was installed.

### Resolved from the original 11 failures

1. **`ADS-CRAWL-02` — Public content is now allowed.** Live `/robots.txt` explicitly allows `Mediapartners-Google` and public content; private `/lab`, auth, chat and API paths are disallowed. Local Express/Worker tests verify route-specific indexable public headers and noindex/no-store private routes. See Google’s [crawler guidance](https://support.google.com/adsense/answer/2381908?hl=en) and [robots guidance](https://support.google.com/adsense/answer/10532?hl=en). The fetch tool did not expose raw live headers; direct sandbox curl failed TLS.
2. **`ADS-CRAWL-01` — Key public URLs are now reachable.** Live `/blog`, all three guides, `/about`, `/contact`, `/privacy`, `/terms` and `/sitemap.xml` returned readable content; `/` returned the landing page. The fetch tool does not expose raw live status; local production returned 200 for the public routes and 404 for unknown paths.
3. **`ADS-PRIV-01` / `ADS-PRIV-02` — The live advertising-data disclosure is present.** Live `/privacy` explicitly describes current no-ad behavior and future Google/third-party cookies, web beacons, IP addresses and page URLs, including the DoubleClick cookie and Google partner/ad-settings links. Update again before enabling ads and add required consent if applicable. See [Google Publisher Policies](https://support.google.com/adsense/answer/10502938?hl=en&visit_id=639336871717581535-2205563511&rd=1) and [Google partner privacy](https://www.google.com/policies/privacy/partners/).
4. **`ADS-ELIG-03` — The known live compliance blockers are resolved.** The previously missing public content, crawler block and privacy disclosure are now verified live; no other known policy failure was identified in the inspected scope. This is not a Google approval decision and does not clear owner/account evidence tracked separately.
5. **`ADS-CONTENT-03` — Three substantive product guides are live.** The homepage links to guides; `/blog` and the three article pages return original practical content, product limitations and related links. Google’s [readiness guidance](https://support.google.com/adsense/answer/7299563?hl=en) calls for original, useful content and clear navigation. Keep content accurate and assess real reader engagement separately.
6. **`ADS-UX-01` / `ADS-UX-02` — Public navigation and paths are live.** Homepage links to the guides are present; public pages expose guides and trust navigation, breadcrumbs and related links. The responsive CSS keeps navigation visible at narrow widths; no real-device/browser viewport run was available, and the live fetch does not confirm visual rendering on a phone.
7. **`ADS-UX-05` — About and Contact are live.** About identifies the project author and repository; Contact publishes existing support and legal mailboxes without an invented address, phone or SLA. The mailbox addresses are published, not delivery-verified.
8. **`ADS-CRAWL-07` — The sitemap is live and linked in robots.** Live `/sitemap.xml` exposed nine public URLs, including all three guides and trust pages; `/lab` and other private paths were excluded. The live fetch rendered the XML as text and did not expose raw response headers.

## Executive decision

**No known live policy blocker remains in the inspected scope; application approval is not verified.** Ten of the original 11 failures are resolved on the live site. The remaining item is recommended ads.txt seller authorization and is optional, not a blocker; it still needs the owner’s real publisher ID to publish honestly. Owner/account evidence and operational items remain unknown. The private workspace and `/chat` are not monetization surfaces; no ad script, ad slot, tracking pixel or CMP was added. Google alone decides approval.

## Implemented and verified locally

- Public `/blog` plus three original guides; `/about`, `/contact`, public privacy/terms, mobile navigation, breadcrumbs and internal links. The existing product boundary is preserved; no CMS or unrelated publishing module was added.
- Build-time prerendering for nine public routes and four private shells; generated sitemap and robots; explicit 404 and 308 canonical redirects; public HTML is indexable, private routes are noindex/no-store, and public routes are available as GET without POST or login.
- Route-specific title, description, canonical and robots in both raw HTML and React; optional validated ads.txt generation without inventing a seller ID.
- Follow-up configuration: optional publisher ID is documented in environment templates and wired through GitHub production environment variables, Docker/Compose and local `.env.production.local`; format is validated and stale generated ads.txt is removed when unset. Smoke checks validate the seller line when configured. No real ID was supplied and no dummy ID is deployed.
- Follow-up CI: 94 tests passed, plus lint/typecheck/build, bundle budgets, Wrangler dry-run and runtime dependency gates. Local Express production smoke: 30 checks passed without an ID; 33 passed using a clearly synthetic ID only in a local build, including plain-text seller output. The synthetic output was removed and the unconfigured artifact was rebuilt and verified again. npm audit: zero vulnerabilities; repository secrets scan: clean.
- Original PR #82 (`a1858ba`) merged; live follow-up fetches confirmed public content, robots, sitemap and privacy. Raw live HTTP headers/status were not verified: direct sandbox curl failed TLS and the fetch tool returns rendered content, not raw status. Local Express/Worker checks verify raw routing and headers separately.

## Official sources

- [Google Publisher Policies — supplied URL](https://support.google.com/adsense/answer/10502938?hl=en&visit_id=639336871717581535-2205563511&rd=1)
- [Make sure your site’s pages are ready](https://support.google.com/adsense/answer/7299563?hl=en), [Eligibility](https://support.google.com/adsense/answer/9724?hl=en), [Ownership](https://support.google.com/adsense/answer/91205?hl=en), [Site management](https://support.google.com/adsense/answer/12131223?hl=en)
- [Crawler issues](https://support.google.com/adsense/answer/2381908?hl=en), [Give crawler access](https://support.google.com/adsense/answer/10532?hl=en), [Program policies](https://support.google.com/adsense/answer/48182?hl=en), [Publisher restrictions](https://support.google.com/adsense/answer/10437795?hl=en)
- [Ads.txt guide](https://support.google.com/adsense/answer/12171612?hl=en), [EU/UK/Switzerland consent](https://support.google.com/adsense/answer/13554116?hl=en), [Supported languages](https://support.google.com/adsense/answer/9727?hl=en), [Google partner privacy](https://www.google.com/policies/privacy/partners/)

## Exhaustive checklist

Status convention: `Pass` = verified for the inspected scope (live public content via fetch, or clearly labeled local tests); `Fail` = a known issue on the current live target or an explicit missing recommendation; `Unknown` = owner/account/telemetry or raw live evidence is unavailable; `N/A` = not applicable to this site or current monetization mode. The original 11 failures are preserved by ID; 10 have been updated to Pass after live follow-up, and `ADS-TXT-02` remains a recommended, non-blocking failure. The checklist below contains each reference ID exactly once.

| ID | Status | Evidence | Next action |
| --- | --- | --- | --- |
| ADS-ELIG-01 | Unknown | Applicant age/guardian arrangement not provided. | Owner confirms age or guardian account. |
| ADS-ELIG-02 | Unknown | Existing AdSense account not disclosed. | Owner confirms and reuses an existing eligible account. |
| ADS-ELIG-03 | Pass | Known crawl/privacy/public-route blockers resolved and live content verified; owner/account evidence remains separately unknown. | Keep public policy compliance current; Google decides approval. |
| ADS-ELIG-04 | N/A | Self-hosted website, not Blogger/YouTube or another host partner. | None for this site type. |
| ADS-OWN-01 | Pass | Repository and HTML head access are available; static and client metadata are editable. | Keep head access available for verification. |
| ADS-OWN-02 | Unknown | Live hostname is reachable through fetch, but domain-control proof is unavailable. | Owner confirms domain control. |
| ADS-OWN-03 | Pass | Live homepage rendered; local React tests and raw prerender pass. | Recheck in a real browser if visual verification is needed. |
| ADS-SITE-01 | Unknown | No AdSense dashboard/site status access. | Add site, verify ownership, request review and confirm Ready. |
| ADS-SITE-02 | Pass | HTML head and root static file paths are deployable; optional ads.txt generator exists. | Use one Google-provided verification method. |
| ADS-TXT-01 | N/A | No ads.txt seller ID supplied or verified; no seller line to inspect. | If publishing, use the exact Google account seller line. |
| ADS-TXT-02 | Fail | Live `/ads.txt` previously showed Not Found; latest fetch failed generically and no real ID was supplied. Recommended, not mandatory. | Supply the real publisher ID; generator and deployment checks are ready. |
| ADS-CONTENT-01 | Pass | Original product copy and distinct guides are live; no scraped material observed. | Keep guides accurate. |
| ADS-CONTENT-02 | Pass | Public copy is original; no copied/embedded-only articles or affiliate feeds. | Maintain attribution for third-party references. |
| ADS-CONTENT-03 | Pass | Live `/blog` and all three substantive guides return original practical content; homepage links to guides. | Keep guides accurate and assess reader engagement. |
| ADS-CONTENT-04 | Pass | Root is a functional product landing; planned frameworks are labeled, not a public coming-soon page. | Keep roadmap claims explicit. |
| ADS-CONTENT-05 | Pass | No ads, affiliate blocks or paid promotion observed. | Keep content dominant if ads are added. |
| ADS-CONTENT-06 | Pass | Public content is English; English is on Google’s supported list. | Keep primary language clear. |
| ADS-CONTENT-07 | N/A | No public comments/reviews/UGC; project source is private. | Add moderation if public UGC is introduced. |
| ADS-CONTENT-08 | Pass | Three distinct topics; no excessive keyword repetition or doorway patterns. | Keep titles and articles distinct. |
| ADS-UX-01 | Pass | Live homepage exposes guide links; responsive CSS keeps public navigation visible at narrow widths and DOM tests verify links. No real-device viewport run. | Optionally verify layout on a real phone. |
| ADS-UX-02 | Pass | Live homepage-to-guide flow, guide index, breadcrumbs and trust links are present; live routes return content. | Keep internal links current. |
| ADS-UX-03 | Pass | No fake downloads, irrelevant redirects or misleading ad/navigation CTAs observed. | Keep CTAs truthful. |
| ADS-UX-04 | Pass | No forced downloads/popups/redirects; sign-in overlay is user-triggered. | Recheck after changes. |
| ADS-UX-05 | Pass | Live About identifies maintainer; Contact publishes support/legal mailboxes; privacy/terms are reachable. | Optionally test mailbox delivery from outside. |
| ADS-UX-06 | Pass | No ad-like placeholders or confusing ad/content separation. | Keep ads clearly separated if introduced. |
| ADS-CRAWL-01 | Pass | Live blog, guides and trust/sitemap paths returned readable content; local production verifies raw 200/404. Raw live status unavailable. | Optionally confirm raw live 200/404 outside the sandbox. |
| ADS-CRAWL-02 | Pass | Live robots explicitly allows `Mediapartners-Google` and public content; private paths are disallowed. Local headers are route-specific. | Keep crawler access; optionally verify raw live headers. |
| ADS-CRAWL-03 | Pass | Public routes are GET-served; prerendered HTML requires no POST/login. | Keep public content GET-accessible. |
| ADS-CRAWL-04 | Pass | Canonical root observed; local duplicate paths use one 308 and preserve query. | Optionally check live redirect chain outside the sandbox. |
| ADS-CRAWL-05 | Pass | Stable `/blog/<slug>` paths and route-specific canonicals; private IDs excluded from sitemap. | Keep public URLs stable. |
| ADS-CRAWL-06 | Unknown | Live fetch reached homepage and sandbox DNS resolved; raw TLS and uptime were not independently verified. | Owner checks TLS and uptime telemetry. |
| ADS-CRAWL-07 | Pass | Live sitemap exposed nine public URLs; live robots references it; private paths excluded. | Optionally submit to Search Console and verify indexing. |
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
| ADS-PUB-05 | Pass | No false affiliation/endorsement claims; live About identifies the maintainer. | Keep claims accurate. |
| ADS-PUB-06 | Pass | No phishing, theft or deceptive earnings/service claims observed. | Keep sign-up and product claims accurate. |
| ADS-PUB-07 | Pass | No fake documents, cheating, hacking or spyware instructions observed. | Monitor future guides and public content. |
| ADS-PUB-08 | Pass | No sexual or child-exploitation content observed in public material. | Keep public content appropriate. |
| ADS-PUB-09 | Unknown | Public identity is consistent; account/site mapping and seller ID are unverified. | Owner confirms accurate AdSense site/account data. |
| ADS-PUB-10 | N/A | No ads to obstruct content or interaction. | Test placements if ads are introduced. |
| ADS-PUB-11 | Pass | No ads on empty, private or low-value screens; live public guides are substantive. | Never monetize empty/private screens. |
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
| ADS-PRIV-01 | Pass | Live privacy explicitly discloses Google advertising data, cookies, web beacons, IPs and page URLs; current no-ad behavior is clear. | Update before enabling advertising. |
| ADS-PRIV-02 | Pass | Live privacy explicitly describes third-party cookies, web beacons and IP/page URL receipt if advertising is enabled. | Update and implement applicable consent before advertising. |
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
- Status totals: **Pass 49**, **Fail 1**, **Unknown 9**, **N/A 14** (73 total).
