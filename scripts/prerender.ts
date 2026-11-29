/**
 * Prerender the public routes at build time.
 *
 * Run by `npm run build` after `vite build`. It reads the built SPA shell
 * (`dist/index.html`), rewrites the head for each route in the table below and
 * writes `dist/<route>/index.html`. It also emits:
 *   - `dist/404.html`            — served with a real 404 status by server.ts
 *   - `dist/routes.json`         — the route inventory the server matches on
 *   - `dist/sitemap*.xml`        — one section per content family + the index
 *   - `dist/llms.txt`, `dist/llms-full.txt`, `dist/rss.xml`
 *
 * Structured data is generated from the same data modules the UI renders
 * (`src/data/content.ts`, `src/data/catalog.ts`), so the JSON-LD cannot drift
 * from the pages it describes.
 */
// Pick up APP_ORIGIN / VITE_APP_ORIGIN from .env when the build runs locally.
import dotenv from 'dotenv';
dotenv.config({ quiet: true });
import crypto from 'crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import path from 'path';
import { readBlogSeo } from '../blogs/src/lib/readPosts';
import { ROUTE_ALIASES } from '../src/config/routeAliases';
import {
  SITEMAP_INDEX_PATH,
  SITEMAP_SECTIONS,
  sitemapSectionFor,
  type SitemapSectionId
} from '../src/config/sitemapSections';
import {
  ENTITY_NAME,
  LEGAL_MAILBOX,
  SITE_ORIGIN,
  SUPPORT_MAILBOX,
  TIPS_MAILBOX,
  canonicalUrlFor,
  isAppRoute,
  robotsDirectiveFor
} from '../src/config/site';
import { GUIDES, REVIEWS, KITS, PROJECTS, EXPERIMENTS } from '../src/data/content';
import { PRODUCT_BY_ID } from '../src/data/catalog';

// Blog posts come from blogs/posts/*.mdx (filename = slug). readBlogSeo
// validates frontmatter and throws with every bad file and field named, so an
// invalid post fails the build here rather than shipping a broken page.
const { entries: BLOG_SEO, bodies: BLOG_CONTENT } = readBlogSeo();

const DIST = path.resolve(process.cwd(), 'dist');
const APP_TSX = path.resolve(process.cwd(), 'src/App.tsx');
const TEMPLATE = path.join(DIST, 'index.html');

interface RouteMeta {
  path: string;
  title: string;
  description: string;
  /** The page's H1 as delivered in the static document. */
  heading: string;
  /** One or two sentences that summarise the page for a non-JS crawler. */
  summary: string;
  /** Optional supporting points; rendered as a list under the summary. */
  points?: string[];
  /** Optional headed lists, for pages that answer more than one question. */
  sections?: { heading: string; items: string[] }[];
  /** Long-form body for article routes, as markdown. */
  article?: { markdown: string; byline?: string; updated?: string };
  /** Answer blocks rendered as question-headed sections with FAQPage JSON-LD. */
  faq?: { question: string; answer: string }[];
  /** Optional related links. */
  related?: ReadonlyArray<readonly [string, string]>;
  ogType?: 'website' | 'article';
  jsonLd?: Record<string, unknown>[];
  /** Overrides the directive derived from the path (used for the 404 shell). */
  robots?: string;
  /** Real change date for `<lastmod>`; omitted when unknown. */
  lastmod?: string;
  /** Breadcrumb trail: [label, path]. Renders as text + BreadcrumbList JSON-LD. */
  breadcrumb?: [string, string][];
}

// --- Structured data -------------------------------------------------------

const organizationLd = {
  '@type': 'Organization',
  '@id': `${SITE_ORIGIN}/#organization`,
  name: ENTITY_NAME,
  url: SITE_ORIGIN,
  logo: `${SITE_ORIGIN}/icon-512.png`,
  description:
    'CatalystLab publishes lab-scored buying guides, reviews, kits and weekend builds for makers, students, remote workers and home-lab builders.',
  contactPoint: [
    {
      '@type': 'ContactPoint',
      contactType: 'customer support',
      email: SUPPORT_MAILBOX,
      availableLanguage: 'English'
    },
    {
      '@type': 'ContactPoint',
      contactType: 'editorial tips and corrections',
      email: TIPS_MAILBOX,
      availableLanguage: 'English'
    },
    {
      '@type': 'ContactPoint',
      contactType: 'legal',
      email: LEGAL_MAILBOX,
      availableLanguage: 'English'
    }
  ]
};

const websiteLd = {
  '@type': 'WebSite',
  '@id': `${SITE_ORIGIN}/#website`,
  url: SITE_ORIGIN,
  name: 'CatalystLab',
  publisher: { '@id': `${SITE_ORIGIN}/#organization` }
};

// --- Static document --------------------------------------------------------

/**
 * The delivered document written into `#root`: one H1, a summary, the
 * supporting points and the site links, all visible to a crawler that does not
 * execute JavaScript. React replaces it on the first commit. The markup uses
 * only classes that exist in the built stylesheet, so it needs no extra CSP
 * allowance.
 */
const PRIMARY_LINKS: [string, string][] = [
  ['/best', 'Best Picks'],
  ['/reviews', 'Reviews'],
  ['/kits', 'Catalyst Kits'],
  ['/projects', 'Weekend Builds'],
  ['/experiments', 'Bench Experiments'],
  ['/deals', 'Deal Desk'],
  ['/blogs', 'Lab Notebook'],
  ['/methodology', 'Methodology']
];

const FOOTER_LINKS: [string, string][] = [
  ['/about', 'About'],
  ['/contact', 'Contact'],
  ['/disclosure', 'Affiliate disclosure'],
  ['/privacy', 'Privacy policy'],
  ['/terms', 'Terms of service'],
  ['/cookies', 'Cookie policy']
];

const LEGAL_RELATED: [string, string][] = [
  ['/disclosure', 'Affiliate disclosure'],
  ['/privacy', 'Privacy policy'],
  ['/terms', 'Terms of service'],
  ['/cookies', 'Cookie policy']
];

function linkList(links: ReadonlyArray<readonly [string, string]>): string {
  return links
    .map(([href, label]) => {
      if (typeof href !== 'string' || typeof label !== 'string') {
        throw new Error(`[prerender] malformed link pair: ${JSON.stringify([href, label])}`);
      }
      return `            <li><a href="${escapeAttr(href)}">${escapeAttr(label)}</a></li>`;
    })
    .join('\n');
}

function renderBreadcrumb(trail: [string, string][] | undefined): string {
  if (!trail || trail.length < 2) return '';
  const items = trail
    .map(([label, href], index) =>
      index === trail.length - 1
        ? `            <li aria-current="page">${escapeAttr(label)}</li>`
        : `            <li><a href="${escapeAttr(href)}">${escapeAttr(label)}</a></li>`
    )
    .join('\n');
  return `\n          <nav class="seo-shell__crumbs" aria-label="Breadcrumb">\n            <ol>\n${items}\n            </ol>\n          </nav>`;
}

/**
 * Minimal markdown renderer for article bodies.
 *
 * Deliberately not a full CommonMark implementation: the corpus is authored in
 * the post modules, so the supported subset is headings, paragraphs, ordered
 * and unordered lists, fenced code, blockquotes, and inline bold, italic,
 * code and links. Anything else is escaped and printed as text.
 */
function renderInline(raw: string): string {
  let text = escapeAttr(raw);
  text = text.replace(/`([^`]+)`/g, '<code>$1</code>');
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  text = text.replace(
    /\[([^\]]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]*)\)/g,
    (_match, label: string, href: string) =>
      `<a href="${escapeAttr(href)}"${href.startsWith('http') ? ' rel="noopener noreferrer"' : ''}>${label}</a>`
  );
  return text;
}

function renderMarkdown(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  let code: { lang: string; lines: string[] } | null = null;

  const flushParagraph = () => {
    if (!paragraph.length) return;
    out.push(`            <p>${renderInline(paragraph.join(' '))}</p>`);
    paragraph = [];
  };
  const flushList = () => {
    if (!list) return;
    const tag = list.ordered ? 'ol' : 'ul';
    out.push(
      `            <${tag}>${list.items
        .map((item) => `\n              <li>${renderInline(item)}</li>`)
        .join('')}\n            </${tag}>`
    );
    list = null;
  };
  const flushCode = () => {
    if (!code) return;
    const langAttr = code.lang ? ` data-lang="${escapeAttr(code.lang)}"` : '';
    out.push(
      `            <pre${langAttr}><code>${escapeAttr(code.lines.join('\n'))}</code></pre>`
    );
    code = null;
  };

  for (const line of lines) {
    const fence = line.match(/^```(\w*)\s*$/);
    if (code) {
      if (fence) flushCode();
      else code.lines.push(line);
      continue;
    }
    if (fence) {
      flushParagraph();
      flushList();
      code = { lang: fence[1], lines: [] };
      continue;
    }
    if (!line.trim()) {
      flushParagraph();
      flushList();
      continue;
    }
    const heading = line.match(/^(#{2,4})\s+(.*)$/);
    if (heading) {
      flushParagraph();
      flushList();
      const level = heading[1].length;
      out.push(`            <h${level}>${renderInline(heading[2])}</h${level}>`);
      continue;
    }
    const bullet = line.match(/^\s*[-*]\s+(.*)$/);
    const ordered = line.match(/^\s*\d+\.\s+(.*)$/);
    if (bullet || ordered) {
      flushParagraph();
      const isOrdered = Boolean(ordered);
      if (!list || list.ordered !== isOrdered) {
        flushList();
        list = { ordered: isOrdered, items: [] };
      }
      list.items.push((bullet ?? ordered)![1]);
      continue;
    }
    if (line.startsWith('> ')) {
      flushParagraph();
      flushList();
      out.push(`            <blockquote><p>${renderInline(line.slice(2))}</p></blockquote>`);
      continue;
    }
    paragraph.push(line.trim());
  }
  flushParagraph();
  flushList();
  flushCode();
  return out.join('\n');
}

function faqLd(faq: { question: string; answer: string }[]): Record<string, unknown> {
  return {
    '@type': 'FAQPage',
    mainEntity: faq.map((entry) => ({
      '@type': 'Question',
      name: entry.question,
      acceptedAnswer: { '@type': 'Answer', text: entry.answer }
    }))
  };
}

function renderStaticDocument(meta: RouteMeta): string {
  const points = meta.points?.length
    ? `\n          <ul class="seo-shell__points">\n${meta.points
        .map((point) => `            <li>${escapeAttr(point)}</li>`)
        .join('\n')}\n          </ul>`
    : '';
  const sections = meta.sections?.length
    ? meta.sections
        .map(
          (section) =>
            `\n          <section class="seo-shell__section">\n            <h2>${escapeAttr(section.heading)}</h2>\n            <ul class="seo-shell__points">\n${section.items
              .map((item) => `              <li>${escapeAttr(item)}</li>`)
              .join('\n')}\n            </ul>\n          </section>`
        )
        .join('')
    : '';

  const article = meta.article
    ? `\n          <article class="seo-shell__article">${
        meta.article.byline
          ? `\n            <p class="seo-shell__byline">${escapeAttr(meta.article.byline)}${
              meta.article.updated ? ` · Last reviewed ${escapeAttr(meta.article.updated)}` : ''
            }</p>`
          : ''
      }\n${renderMarkdown(meta.article.markdown)}\n          </article>`
    : '';

  const faq = meta.faq?.length
    ? `\n          <section class="seo-shell__faq" aria-labelledby="seo-faq">\n            <h2 id="seo-faq">Questions and answers</h2>${meta.faq
        .map(
          (entry) =>
            `\n            <h3>${escapeAttr(entry.question)}</h3>\n            <p>${escapeAttr(entry.answer)}</p>`
        )
        .join('')}\n          </section>`
    : '';

  const related = meta.related?.length
    ? `\n        <section class="seo-shell__links" aria-labelledby="seo-related">\n          <h2 id="seo-related">Related</h2>\n          <ul>\n${linkList(meta.related as ReadonlyArray<readonly [string, string]>)}\n          </ul>\n        </section>`
    : '';

  return `      <div class="seo-shell">
        <header class="seo-shell__masthead">
          <a class="seo-shell__brand" href="/">CatalystLab</a>
        </header>
        <nav class="seo-shell__nav" aria-label="Primary">
          <ul>
${linkList(PRIMARY_LINKS)}
          </ul>
        </nav>
        <main class="seo-shell__main">${renderBreadcrumb(meta.breadcrumb)}
          <h1>${escapeAttr(meta.heading)}</h1>
          <p class="seo-shell__lede">${escapeAttr(meta.summary)}</p>${points}${sections}${article}${faq}${related}
        </main>
        <footer class="seo-shell__footer">
          <nav aria-label="Site trust and legal">
            <ul>
${linkList(FOOTER_LINKS)}
            </ul>
          </nav>
          <p>CatalystLab Inc. Lab-scored buying guides for makers, students, remote workers and home labs. Every outbound product link is an Amazon Associates link; see /disclosure.</p>
        </footer>
      </div>`;
}

/** The mismatch guard: a shell without a heading or links is not shippable. */
function assertReadableDocument(routePath: string, html: string): void {
  const body = html.slice(html.indexOf('<body'));
  const headings = body.match(/<h1[^>]*>/g)?.length ?? 0;
  const links = body.match(/<a\s+href="/g)?.length ?? 0;
  if (headings !== 1) {
    throw new Error(`[prerender] ${routePath} has ${headings} <h1> elements in the delivered document; expected exactly 1.`);
  }
  if (links < 8) {
    throw new Error(`[prerender] ${routePath} has ${links} links in the delivered document; expected at least 8.`);
  }
}

// --- Route table -------------------------------------------------------------

const DEALS_LINK: [string, string] = ['/deals', 'Deal Desk'];
const DISCLOSURE_LINK: [string, string] = ['/disclosure', 'Affiliate disclosure'];

const staticRoutes: RouteMeta[] = [
  {
    path: '/',
    title: 'Lab-Tested Tools for Makers & Home Labs | CatalystLab',
    description: 'Buying guides, bench experiments and ready-made kits for makers, students and home-lab builders, scored with the published Catalyst Score rubric.',
    heading: 'Lab-tested tools for makers, students and home labs',
    summary: 'CatalystLab scores the gear you actually buy — USB-C hubs, mini PCs, soldering benches, microscopes, UPS units and STEM kits — with a published rubric, then links you straight to Amazon when the score earns it.',
    points: [
      'Best Picks: buying guides under real price ceilings, with best overall, best budget and best upgrade boxes.',
      'Bench Experiments: head-to-head measurements published in full, method included.',
      'Catalyst Kits: complete, coherent benches you can cart in one go — every line item scored.',
      'Every outbound product link is an Amazon Associates link and is labelled as such.'
    ],
    related: [
      ['/best', 'Best Picks — buying guides'],
      ['/kits', 'Catalyst Kits'],
      ['/experiments', 'Bench experiments'],
      ['/methodology', 'How the Catalyst Score works'],
      ['/blogs', 'The Lab Notebook']
    ],
    jsonLd: [organizationLd, websiteLd]
  },
  {
    path: '/best',
    title: 'Best Picks — Lab-Tested Buying Guides | CatalystLab',
    description: 'Buying guides under real price ceilings: best overall, best budget and best upgrade, each scored with the published Catalyst Score rubric.',
    heading: 'The Best Picks buying guides',
    summary: 'Every guide names a best overall, a best budget and a best upgrade pick, scores them with the Catalyst Score rubric, and tells you what to skip.',
    related: GUIDES.map((guide) => [`/best/${guide.slug}`, guide.title] as [string, string]),
    jsonLd: [
      organizationLd,
      {
        '@type': 'CollectionPage',
        url: canonicalUrlFor('/best'),
        hasPart: GUIDES.map((guide) => ({
          '@type': 'Article',
          headline: guide.title,
          url: canonicalUrlFor(`/best/${guide.slug}`),
          dateModified: guide.updated
        }))
      }
    ]
  },
  {
    path: '/reviews',
    title: 'In-Depth Reviews — Catalyst Score Lab Notes',
    description: 'Six deep dives with the full Catalyst Score breakdown, the pros and cons that matter, and the exact alternatives we would buy instead.',
    heading: 'In-depth reviews, not first impressions',
    summary: 'Each review publishes the seven-axis Catalyst Score breakdown, who the product is for, who it is not for, and the pick we would buy at the next price point.',
    related: REVIEWS.map((review) => [`/reviews/${review.slug}`, review.title] as [string, string]),
    jsonLd: [
      organizationLd,
      {
        '@type': 'CollectionPage',
        url: canonicalUrlFor('/reviews'),
        hasPart: REVIEWS.map((review) => ({
          '@type': 'Review',
          itemReviewed: { '@type': 'Product', name: PRODUCT_BY_ID.get(review.productId)?.name ?? review.title },
          url: canonicalUrlFor(`/reviews/${review.slug}`),
          reviewRating: {
            '@type': 'Rating',
            ratingValue: String(PRODUCT_BY_ID.get(review.productId)?.score ?? ''),
            bestRating: '10'
          }
        }))
      }
    ]
  },
  {
    path: '/kits',
    title: 'Catalyst Kits — Complete Benches, One Cart',
    description: 'Coherent, complete benches: the Beginner Electronics Kit, the Home Lab Starter Kit and the STEM Student Lab Kit. Every line item is scored.',
    heading: 'Catalyst Kits: the whole bench, one cart',
    summary: 'Three ready-made benches — beginner electronics, home lab and STEM student — assembled from scored parts, with the order to buy them in.',
    related: KITS.map((kit) => [`/kits/${kit.slug}`, kit.title] as [string, string]),
    jsonLd: [
      organizationLd,
      {
        '@type': 'CollectionPage',
        url: canonicalUrlFor('/kits'),
        hasPart: KITS.map((kit) => ({
          '@type': 'ItemList',
          name: kit.title,
          description: kit.tagline,
          url: canonicalUrlFor(`/kits/${kit.slug}`)
        }))
      }
    ]
  },
  {
    path: '/projects',
    title: 'Weekend Builds — Projects With Amazon Parts',
    description: 'A $150 Raspberry Pi weather station, a quiet coding desk, a Pi home server, a beginner robotics lab — real builds with full parts lists.',
    heading: 'Weekend builds, parts list included',
    summary: 'Each project is a tested sequence of steps with a complete, scored parts list — click through and the whole build is on one Amazon cart.',
    related: PROJECTS.map((project) => [`/projects/${project.slug}`, project.title] as [string, string]),
    jsonLd: [
      organizationLd,
      {
        '@type': 'CollectionPage',
        url: canonicalUrlFor('/projects'),
        hasPart: PROJECTS.map((project) => ({
          '@type': 'HowTo',
          name: project.title,
          url: canonicalUrlFor(`/projects/${project.slug}`),
          totalTime: 'P1D'
        }))
      }
    ]
  },
  {
    path: '/experiments',
    title: 'Bench Experiments — X vs Y, Measured',
    description: 'Head-to-head experiments with the full method published: throughput loops, thermal soaks, outage simulations and noise floors.',
    heading: 'Bench experiments: X vs Y, measured',
    summary: 'Each experiment publishes the question, the method, the readings and the verdict — so you can argue with the number, not just nod at it.',
    related: EXPERIMENTS.map((experiment) => [`/experiments/${experiment.slug}`, experiment.title] as [string, string]),
    jsonLd: [
      organizationLd,
      {
        '@type': 'CollectionPage',
        url: canonicalUrlFor('/experiments'),
        hasPart: EXPERIMENTS.map((experiment) => ({
          '@type': 'TechArticle',
          headline: experiment.title,
          url: canonicalUrlFor(`/experiments/${experiment.slug}`),
          dateModified: experiment.updated
        }))
      }
    ]
  },
  {
    path: '/deals',
    title: 'Deal Desk — Prime Day, Black Friday & More',
    description: 'When each big sale actually saves money on lab gear — and the standing list of picks we watch all year, with live Amazon prices.',
    heading: 'The Deal Desk: when to buy, what to watch',
    summary: 'A seasonal calendar for maker-gear discounts — Prime Day, Black Friday, back to school — plus the standing watch list of picks worth tracking all year.',
    related: [
      DEALS_LINK,
      ['/best', 'Best Picks'],
      ['/kits', 'Catalyst Kits'],
      DISCLOSURE_LINK
    ],
    jsonLd: [organizationLd, { '@type': 'WebPage', url: canonicalUrlFor('/deals') }]
  },
  {
    path: '/methodology',
    title: 'Methodology — The Catalyst Score Rubric',
    description: 'The seven weighted axes of the Catalyst Score v1.2, the anchor table behind every number, and the bench protocol we follow.',
    heading: 'How the Catalyst Score is computed',
    summary: 'Every score on this site comes from one published rubric — weights, anchors, instruments and protocol — so a result can be checked against the method that produced it.',
    sections: [
      {
        heading: 'The seven axes',
        items: [
          'Performance 20% — sustained capability under the category workload, not launch-day peak numbers.',
          'Value for money 20% — street price against measured capability, scored after the bench locks.',
          'Build quality 15% — materials, fit, fasteners and serviceability.',
          'Ease of use 15% — setup friction, documentation truthfulness and daily ergonomics.',
          'Noise / heat / power 10% — dBA at desk distance, surface temperatures, watts at idle and load.',
          'Upgrade potential 10% — user-replaceable parts, standard connectors, maintained firmware.',
          'Beginner friendliness 10% — forgiveness, clear defaults and a living community.'
        ]
      },
      {
        heading: 'What we refuse to do',
        items: [
          'No paid placement, ever — score first, shop links assembled after scoring locks.',
          'No synthetic “up to” numbers presented as measurements.',
          'No invented benchmarks, ASINs, prices or testimonials — an unmeasured field is reported as unmeasured.',
          'No countdown timers or artificial scarcity; prices are labelled as typical street prices.'
        ]
      }
    ],
    related: [
      ['/best', 'Best Picks'],
      ['/reviews', 'Reviews'],
      ['/about', 'About CatalystLab'],
      ['/contact', 'Send a correction']
    ],
    jsonLd: [organizationLd, { '@type': 'TechArticle', headline: 'Catalyst Score methodology', url: canonicalUrlFor('/methodology') }]
  },
  {
    path: '/about',
    title: 'About — Who Runs the Bench | CatalystLab',
    description: 'Who CatalystLab is, who we write for, how the site is funded, and the things we will never do — including selling a score.',
    heading: 'About CatalystLab',
    summary: 'An independent, bench-first publication for makers, students, remote workers and small labs — funded by Amazon Associates commissions, never by placement fees.',
    related: [
      ['/methodology', 'Methodology'],
      ['/disclosure', 'Affiliate disclosure'],
      ['/contact', 'Contact']
    ],
    jsonLd: [organizationLd, { '@type': 'AboutPage', url: canonicalUrlFor('/about') }]
  },
  {
    path: '/contact',
    title: 'Contact — Tips, Support and Corrections',
    description: 'Product tips and corrections go to tips@catalystlab.tech; support and legal go to their own mailboxes. The bench reads everything.',
    heading: 'Contact the bench',
    summary: 'Corrections and product tips go to the tips mailbox, support questions to support, legal to legal. Every mailbox is read by a human, most days within two.',
    related: [
      ['/about', 'About CatalystLab'],
      ['/methodology', 'Methodology'],
      DISCLOSURE_LINK
    ],
    jsonLd: [organizationLd, { '@type': 'ContactPage', url: canonicalUrlFor('/contact') }]
  },
  {
    path: '/disclosure',
    title: 'Affiliate Disclosure | CatalystLab',
    description: 'How CatalystLab earns from Amazon Associates links, what that does and does not buy, and where the money goes — in plain English.',
    heading: 'Affiliate disclosure',
    summary: 'As an Amazon Associate, CatalystLab earns from qualifying purchases at no extra cost to you. This discloses what that funds, and what it never buys.',
    related: LEGAL_RELATED,
    jsonLd: [organizationLd, { '@type': 'WebPage', url: canonicalUrlFor('/disclosure') }]
  },
  {
    path: '/privacy',
    title: 'Privacy Policy — What We Collect and Why',
    description: 'What CatalystLab collects (almost nothing), why, how long it is kept, and how to ask for a copy or deletion of your data.',
    heading: 'Privacy policy',
    summary: 'No accounts, no ad trackers, no data sale — the privacy policy in plain language, including your access and deletion rights.',
    related: LEGAL_RELATED,
    jsonLd: [organizationLd, { '@type': 'WebPage', url: canonicalUrlFor('/privacy') }]
  },
  {
    path: '/terms',
    title: 'Terms of Service — Use and Liability',
    description: 'The terms for using CatalystLab: affiliate links, pricing accuracy, no professional advice, and where liability sits — plain English.',
    heading: 'Terms of service',
    summary: 'The short, plain-English agreement: what the site is (information, not advice), what affiliate links mean, and how disputes work.',
    related: LEGAL_RELATED,
    jsonLd: [organizationLd, { '@type': 'WebPage', url: canonicalUrlFor('/terms') }]
  },
  {
    path: '/cookies',
    title: 'Cookie Policy — What Is Stored',
    description: 'CatalystLab sets no advertising or cross-site cookies. This page lists the few first-party storage entries we use and why.',
    heading: 'Cookie policy',
    summary: 'What the site stores on your device (very little), why, and how to clear it — no advertising identifiers, no cross-site tracking.',
    related: LEGAL_RELATED,
    jsonLd: [organizationLd, { '@type': 'WebPage', url: canonicalUrlFor('/cookies') }]
  },
  {
    path: '/blogs',
    title: 'The Lab Notebook | CatalystLab Blog',
    description: 'Bench notes, mistakes to avoid, methodology deep-dives and seasonal buying strategy — written by the team that builds the kits.',
    heading: 'The Lab Notebook',
    summary: 'Field notes from the bench: methodology deep-dives, buying mistakes to avoid, and the strategy behind the guides.',
    related: BLOG_SEO.map((post) => [`/blogs/${post.slug}`, post.title] as [string, string]),
    jsonLd: [
      organizationLd,
      {
        '@type': 'Blog',
        url: canonicalUrlFor('/blogs'),
        blogPost: BLOG_SEO.map((post) => ({
          '@type': 'BlogPosting',
          headline: post.title,
          url: canonicalUrlFor(`/blogs/${post.slug}`),
          datePublished: post.publishedAt,
          author: { '@type': 'Person', name: post.author }
        }))
      }
    ]
  }
];

// Dynamic families, generated from the same data the pages render.
const guideRoutes: RouteMeta[] = GUIDES.map((guide) => {
  const faqs = guide.faqs.map((entry) => ({ question: entry.question, answer: entry.answer }));
  return {
    path: `/best/${guide.slug}`,
    title: guide.seoTitle,
    description: guide.dek,
    heading: guide.title,
    summary: guide.dek,
    sections: guide.sections.slice(0, 4).map((section) => ({ heading: section.heading, items: [section.body] })),
    faq: faqs,
    related: [
      ...guide.related.map((link) => [link.to, link.label] as [string, string]),
      ['/best', 'All buying guides'] as [string, string],
      DISCLOSURE_LINK
    ],
    lastmod: guide.updated,
    breadcrumb: [
      ['Home', '/'],
      ['Best Picks', '/best'],
      [guide.title, `/best/${guide.slug}`]
    ],
    jsonLd: [
      organizationLd,
      {
        '@type': 'Article',
        headline: guide.title,
        description: guide.dek,
        url: canonicalUrlFor(`/best/${guide.slug}`),
        dateModified: guide.updated,
        publisher: { '@id': `${SITE_ORIGIN}/#organization` }
      }
    ]
  };
});

const reviewRoutes: RouteMeta[] = REVIEWS.map((review) => {
  const product = PRODUCT_BY_ID.get(review.productId);
  return {
    path: `/reviews/${review.slug}`,
    title: review.seoTitle,
    description: review.dek,
    heading: review.title,
    summary: review.dek,
    sections: review.sections.slice(0, 4).map((section) => ({ heading: section.heading, items: [section.body] })),
    faq: review.faqs.map((entry) => ({ question: entry.question, answer: entry.answer })),
    related: [
      ['/reviews', 'All reviews'] as [string, string],
      ['/methodology', 'How the score is computed'] as [string, string],
      DISCLOSURE_LINK
    ],
    lastmod: review.updated,
    breadcrumb: [
      ['Home', '/'],
      ['Reviews', '/reviews'],
      [product?.name ?? review.title, `/reviews/${review.slug}`]
    ],
    jsonLd: [
      organizationLd,
      {
        '@type': 'Review',
        itemReviewed: {
          '@type': 'Product',
          name: product?.name ?? review.title,
          brand: product ? { '@type': 'Brand', name: product.brand } : undefined
        },
        reviewRating: {
          '@type': 'Rating',
          ratingValue: product ? String(product.score) : undefined,
          bestRating: '10'
        },
        author: { '@type': 'Organization', name: ENTITY_NAME },
        dateModified: review.updated,
        publisher: { '@id': `${SITE_ORIGIN}/#organization` }
      }
    ]
  };
});

const kitRoutes: RouteMeta[] = KITS.map((kit) => ({
  path: `/kits/${kit.slug}`,
  title: `${kit.title} — Full Parts List`,
  description: kit.dek,
  heading: kit.title,
  summary: kit.tagline,
  sections: [
    { heading: 'Who this kit is for', items: kit.audience },
    { heading: 'Getting started', items: kit.firstSteps }
  ],
  related: [
    ...kit.related.map((link) => [link.to, link.label] as [string, string]),
    ['/kits', 'All Catalyst Kits'] as [string, string],
    DISCLOSURE_LINK
  ],
  breadcrumb: [
    ['Home', '/'],
    ['Catalyst Kits', '/kits'],
    [kit.title, `/kits/${kit.slug}`]
  ],
  jsonLd: [
    organizationLd,
    {
      '@type': 'ItemList',
      name: kit.title,
      description: kit.dek,
      url: canonicalUrlFor(`/kits/${kit.slug}`),
      publisher: { '@id': `${SITE_ORIGIN}/#organization` }
    }
  ]
}));

const projectRoutes: RouteMeta[] = PROJECTS.map((project) => ({
  path: `/projects/${project.slug}`,
  title: project.title,
  description: project.dek,
  heading: project.title,
  summary: project.dek,
  sections: [
    { heading: 'What you will build', items: [project.dek, `Cost: ${project.cost} · Time: ${project.time} · Difficulty: ${project.difficulty}`] },
    { heading: 'How it goes together', items: project.steps.slice(0, 5).map((step) => `${step.heading} — ${step.body}`) }
  ],
  faq: project.faqs.map((entry) => ({ question: entry.question, answer: entry.answer })),
  related: [
    ...project.related.map((link) => [link.to, link.label] as [string, string]),
    ['/projects', 'All weekend builds'] as [string, string],
    DISCLOSURE_LINK
  ],
  breadcrumb: [
    ['Home', '/'],
    ['Weekend Builds', '/projects'],
    [project.title, `/projects/${project.slug}`]
  ],
  jsonLd: [
    organizationLd,
    {
      '@type': 'HowTo',
      name: project.title,
      description: project.dek,
      url: canonicalUrlFor(`/projects/${project.slug}`),
      step: project.steps.map((step, index) => ({
        '@type': 'HowToStep',
        position: index + 1,
        name: step.heading,
        text: step.body
      })),
      publisher: { '@id': `${SITE_ORIGIN}/#organization` }
    }
  ]
}));

const experimentRoutes: RouteMeta[] = EXPERIMENTS.map((experiment) => ({
  path: `/experiments/${experiment.slug}`,
  title: experiment.title,
  description: experiment.dek,
  heading: experiment.title,
  summary: experiment.dek,
  points: [experiment.question, `Verdict: ${experiment.verdictShort}`],
  related: [
    ...experiment.related.map((link) => [link.to, link.label] as [string, string]),
    ['/experiments', 'All bench experiments'] as [string, string],
    DISCLOSURE_LINK
  ],
  lastmod: experiment.updated,
  breadcrumb: [
    ['Home', '/'],
    ['Bench Experiments', '/experiments'],
    [experiment.title, `/experiments/${experiment.slug}`]
  ],
  jsonLd: [
    organizationLd,
    {
      '@type': 'TechArticle',
      headline: experiment.title,
      description: experiment.dek,
      url: canonicalUrlFor(`/experiments/${experiment.slug}`),
      dateModified: experiment.updated,
      publisher: { '@id': `${SITE_ORIGIN}/#organization` }
    }
  ]
}));

const routes: RouteMeta[] = [
  ...staticRoutes,
  ...guideRoutes,
  ...reviewRoutes,
  ...kitRoutes,
  ...projectRoutes,
  ...experimentRoutes
];

// --- Escaping and <head> rewriting -------------------------------------------

function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function replaceMeta(html: string, attr: 'name' | 'property', key: string, content: string): string {
  const pattern = new RegExp(`<meta\\s+${attr}="${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"\\s+content="[^"]*"\\s*/?>`);
  const tag = `<meta ${attr}="${key}" content="${escapeAttr(content)}" />`;
  return pattern.test(html) ? html.replace(pattern, tag) : html.replace('</title>', `</title>\n    ${tag}`);
}

function breadcrumbLd(trail: [string, string][] | undefined): Record<string, unknown> | null {
  if (!trail || trail.length < 2) return null;
  return {
    '@type': 'BreadcrumbList',
    itemListElement: trail.map(([label, href], index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: label,
      item: canonicalUrlFor(href)
    }))
  };
}

function renderRoute(template: string, meta: RouteMeta, options: { document?: boolean } = {}): string {
  const canonical = canonicalUrlFor(meta.path);
  const robots = meta.robots ?? robotsDirectiveFor(meta.path);
  // Idempotent: `vite build` writes the template, but this script can also be
  // run again over an already-rendered dist/, where the root is no longer
  // empty. Strip any previous document before injecting the new one.
  let html = template.replace(/<div id="root">[\s\S]*?<\/div>(\s*<\/body>)/, '<div id="root"></div>$1');

  html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeAttr(meta.title)}</title>`);
  html = replaceMeta(html, 'name', 'description', meta.description);
  html = replaceMeta(html, 'name', 'robots', robots);
  html = replaceMeta(html, 'property', 'og:title', meta.title);
  html = replaceMeta(html, 'property', 'og:description', meta.description);
  html = replaceMeta(html, 'property', 'og:url', canonical);
  html = replaceMeta(html, 'property', 'og:type', meta.ogType ?? 'website');
  html = replaceMeta(html, 'name', 'twitter:title', meta.title);
  html = replaceMeta(html, 'name', 'twitter:description', meta.description);
  html = html.replace(/<link\s+rel="canonical"\s+href="[^"]*"\s*\/>/, `<link rel="canonical" href="${escapeAttr(canonical)}" />`);

  // Structured data: generated per route, or removed entirely for noindex pages.
  const crumbs = breadcrumbLd(meta.breadcrumb);
  const extras = [...(meta.faq?.length ? [faqLd(meta.faq)] : []), ...(crumbs ? [crumbs] : [])];
  const graph = meta.jsonLd ? [...meta.jsonLd, ...extras] : extras;
  const jsonLdBlock =
    graph.length
      ? `<script type="application/ld+json">\n    ${JSON.stringify(
          { '@context': 'https://schema.org', '@graph': graph },
          null,
          2
        ).replace(/\n/g, '\n    ')}\n    </script>`
      : '';
  if (/<script type="application\/ld\+json">[\s\S]*?<\/script>/.test(html)) {
    html = html.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, jsonLdBlock);
  } else if (jsonLdBlock) {
    html = html.replace('</head>', `    ${jsonLdBlock}\n  </head>`);
  }

  // The delivered document. `document: false` keeps the bare shell for noindex routes.
  if (options.document !== false) {
    const document_ = renderStaticDocument(meta);
    html = html.replace('<div id="root"></div>', `<div id="root">\n${document_}\n    </div>`);
    assertReadableDocument(meta.path, html);
  }

  return html;
}

function writeRoute(routePath: string, html: string): string {
  if (routePath === '/') {
    writeFileSync(path.join(DIST, 'index.html'), html);
    return 'dist/index.html';
  }
  const dir = path.join(DIST, routePath.replace(/^\/+/, ''));
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'index.html'), html);
  return `dist/${routePath.replace(/^\/+/, '')}/index.html`;
}

function extractSpaRoutes(): { spaRoutes: string[]; dynamicRoutes: string[] } {
  if (!existsSync(APP_TSX)) return { spaRoutes: [], dynamicRoutes: [] };
  const source = readFileSync(APP_TSX, 'utf8');
  const staticPaths = new Set<string>();
  const dynamic = new Set<string>();
  for (const match of source.matchAll(/path="([^"]+)"/g)) {
    const value = match[1];
    if (value === '*' || value.endsWith('.html')) continue;
    const full = value.startsWith('/') ? value : `/${value}`;
    if (full.includes(':')) dynamic.add(full);
    else staticPaths.add(full);
  }
  return { spaRoutes: Array.from(staticPaths).sort(), dynamicRoutes: Array.from(dynamic).sort() };
}

/**
 * Machine-readable files, generated from the same tables the pages render.
 * Kept in step with the site exactly so an agent reading llms.txt or the RSS
 * feed never sees a route the site does not have.
 */
function writeMachineFiles(): void {
  const guideLines = GUIDES.map(
    (guide) => `- [${guide.seoTitle.split('|')[0].trim()}](${SITE_ORIGIN}/best/${guide.slug}): ${guide.dek}`
  );
  const reviewLines = REVIEWS.map(
    (review) => `- [${review.seoTitle.split('|')[0].trim()}](${SITE_ORIGIN}/reviews/${review.slug}): ${review.dek}`
  );
  const kitLines = KITS.map(
    (kit) => `- [${kit.title}](${SITE_ORIGIN}/kits/${kit.slug}): ${kit.tagline}`
  );
  const postLines = BLOG_SEO.map(
    (post) => `- [${post.title}](${SITE_ORIGIN}/blogs/${post.slug}): ${post.excerpt}`
  );

  const llms = [
    '# CatalystLab',
    '',
    '> Lab-tested buying guides, reviews, kits and weekend builds for makers, students, remote workers and home labs. Every outbound product link is an Amazon Associates link; every score follows the published Catalyst Score rubric.',
    '',
    `- Canonical origin: ${SITE_ORIGIN}`,
    `- Sitemap index: ${SITE_ORIGIN}/sitemap.xml`,
    `- Entity: ${ENTITY_NAME} (support ${SUPPORT_MAILBOX}, tips ${TIPS_MAILBOX}, legal ${LEGAL_MAILBOX}).`,
    '- Disclosure: affiliate pages earn a commission at no extra cost to the reader; see /disclosure.',
    '',
    '## Buying guides',
    ...guideLines,
    '',
    '## Reviews',
    ...reviewLines,
    '',
    '## Kits',
    ...kitLines,
    '',
    '## The Lab Notebook',
    ...postLines,
    '',
    '## Company',
    `- [About](${SITE_ORIGIN}/about): who builds CatalystLab and how the site is funded.`,
    `- [Methodology](${SITE_ORIGIN}/methodology): the Catalyst Score rubric, anchors and bench protocol.`,
    `- [Contact](${SITE_ORIGIN}/contact): which mailbox answers which question.`,
    ''
  ].join('\n');

  const full = [
    '# CatalystLab: full reference for AI agents',
    '',
    `> Generated at build time from the same tables the site renders (${GUIDES.length} guides, ${REVIEWS.length} reviews, ${KITS.length} kits, ${PROJECTS.length} projects, ${EXPERIMENTS.length} experiments, ${BLOG_SEO.length} posts). Canonical origin ${SITE_ORIGIN}.`,
    '',
    '## Buying guides',
    ...GUIDES.flatMap((guide) => [
      '',
      `### ${guide.title}`,
      `${SITE_ORIGIN}/best/${guide.slug}`,
      '',
      `${guide.dek}`,
      '',
      ...guide.sections.map((section) => `- ${section.heading}: ${section.body}`)
    ]),
    '',
    '## Reviews',
    ...REVIEWS.flatMap((review) => [
      '',
      `### ${review.title}`,
      `${SITE_ORIGIN}/reviews/${review.slug}`,
      '',
      `${review.dek}`,
      '',
      `Verdict: ${review.verdict}`
    ]),
    '',
    '## Kits',
    ...KITS.flatMap((kit) => [
      '',
      `### ${kit.title}`,
      `${SITE_ORIGIN}/kits/${kit.slug}`,
      '',
      kit.dek
    ]),
    '',
    '## Bench experiments',
    ...EXPERIMENTS.flatMap((experiment) => [
      '',
      `### ${experiment.title}`,
      `${SITE_ORIGIN}/experiments/${experiment.slug}`,
      '',
      `Question: ${experiment.question}`,
      `Verdict: ${experiment.verdict}`
    ]),
    '',
    '## Editorial notes',
    '- Prices are typical street prices observed when the catalog was written; Amazon prices are live on the product pages.',
    '- Scores follow the published rubric; an instrumented field that could not be measured is reported as illustrative rather than as a pass.',
    '- Amazon Associates tag: catalystlab-20. Disclosure at /disclosure.',
    ''
  ].join('\n');

  const items = BLOG_SEO.map((post) => {
    const url = `${SITE_ORIGIN}/blogs/${post.slug}`;
    return [
      '  <item>',
      `    <title>${escapeAttr(post.title)}</title>`,
      `    <link>${url}</link>`,
      `    <guid isPermaLink="true">${url}</guid>`,
      `    <description>${escapeAttr(post.excerpt)}</description>`,
      `    <category>${escapeAttr(post.category)}</category>`,
      `    <pubDate>${new Date(post.publishedAt).toUTCString()}</pubDate>`,
      '  </item>'
    ].join('\n');
  });
  const newest = [...BLOG_SEO].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))[0];
  const rss = [
    '<?xml version="1.0" encoding="UTF-8" ?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '<channel>',
    '  <title>The Lab Notebook — CatalystLab</title>',
    `  <link>${SITE_ORIGIN}/blogs</link>`,
    '  <description>Bench notes, mistakes to avoid and methodology deep-dives for makers, students and home-lab builders.</description>',
    '  <language>en</language>',
    ...(newest ? [`  <lastBuildDate>${new Date(newest.publishedAt).toUTCString()}</lastBuildDate>`] : []),
    `  <atom:link href="${SITE_ORIGIN}/rss.xml" rel="self" type="application/rss+xml" />`,
    ...items,
    '</channel>',
    '</rss>',
    ''
  ].join('\n');

  writeFileSync(path.join(DIST, 'llms.txt'), llms);
  writeFileSync(path.join(DIST, 'llms-full.txt'), full);
  writeFileSync(path.join(DIST, 'rss.xml'), rss);
}

function main(): void {
  if (!existsSync(TEMPLATE)) {
    throw new Error(`[prerender] ${TEMPLATE} not found — run "vite build" first.`);
  }
  const template = readFileSync(TEMPLATE, 'utf8');
  const { spaRoutes, dynamicRoutes } = extractSpaRoutes();
  // A dynamic App route such as /best/:slug authorises its concrete pages.
  const dynamicPatterns = dynamicRoutes.map(
    (route) =>
      new RegExp(
        `^${route.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/:[A-Za-z_][A-Za-z0-9_-]*/g, '[^/]+')}/?$`
      )
  );
  const matchesAppRoute = (metaPath: string): boolean =>
    spaRoutes.includes(metaPath) || dynamicPatterns.some((pattern) => pattern.test(metaPath));
  const written: string[] = [];
  const missing: string[] = [];
  const aliasPaths = new Set(Object.keys(ROUTE_ALIASES));
  const sitemapEntries: { path: string; lastmod?: string }[] = [];
  const metaForPath = new Map<string, RouteMeta>();

  for (const meta of routes) {
    // Aliases are redirected, not published.
    if (aliasPaths.has(meta.path)) continue;
    if (isAppRoute(meta.path)) continue;
    if (spaRoutes.length && !matchesAppRoute(meta.path)) {
      missing.push(meta.path);
      continue;
    }
    written.push(writeRoute(meta.path, renderRoute(template, meta)));
    metaForPath.set(meta.path, meta);
    sitemapEntries.push({ path: meta.path, lastmod: meta.lastmod });
  }

  // Blog posts. The slugs and titles come from the same frontmatter the app
  // renders, so a post cannot exist in the UI and be missing from the build.
  for (const post of BLOG_SEO) {
    const path_ = `/blogs/${post.slug}`;
    const others = BLOG_SEO.filter((entry) => entry.slug !== post.slug).slice(0, 3);
    const html = renderRoute(template, {
      path: path_,
      title: post.seoTitle,
      description: post.excerpt,
      heading: post.title,
      summary: post.excerpt,
      ogType: 'article',
      lastmod: post.publishedDate,
      article: {
        markdown: BLOG_CONTENT[post.slug] ?? '',
        byline: `${post.author} · ${post.category} · ${post.publishedDate}`,
        updated: post.publishedDate
      },
      breadcrumb: [
        ['Home', '/'],
        ['The Lab Notebook', '/blogs'],
        [post.title, path_]
      ],
      related: [
        ['/blogs', 'All posts'],
        ...others.map((entry) => [`/blogs/${entry.slug}`, entry.title] as [string, string]),
        DISCLOSURE_LINK
      ],
      jsonLd: [
        organizationLd,
        {
          '@type': 'BlogPosting',
          headline: post.title,
          description: post.excerpt,
          url: canonicalUrlFor(path_),
          mainEntityOfPage: { '@type': 'WebPage', '@id': canonicalUrlFor(path_) },
          datePublished: post.publishedAt,
          dateModified: post.publishedAt,
          author: { '@type': 'Person', name: post.author },
          publisher: { '@id': `${SITE_ORIGIN}/#organization` },
          articleSection: post.category,
          image: `${SITE_ORIGIN}/og-image.png`
        }
      ]
    });
    written.push(writeRoute(path_, html));
    metaForPath.set(path_, {
      path: path_,
      title: post.seoTitle,
      description: post.excerpt,
      heading: post.title,
      summary: post.excerpt
    });
    sitemapEntries.push({ path: path_, lastmod: post.publishedDate });
  }

  // Build-time metadata budget: unique, bounded titles and descriptions.
  const seenTitles = new Map<string, string>();
  const seenDescriptions = new Map<string, string>();
  for (const entry of sitemapEntries) {
    const meta = metaForPath.get(entry.path);
    if (!meta) continue;
    if (meta.title.length > 60) {
      throw new Error(`[prerender] ${entry.path} title is ${meta.title.length} characters; the budget is 60.`);
    }
    if (meta.description.length < 70 || meta.description.length > 160) {
      throw new Error(
        `[prerender] ${entry.path} description is ${meta.description.length} characters; the range is 70 to 160.`
      );
    }
    const titleOwner = seenTitles.get(meta.title);
    if (titleOwner) throw new Error(`[prerender] ${entry.path} and ${titleOwner} share a title: "${meta.title}"`);
    seenTitles.set(meta.title, entry.path);
    const descriptionOwner = seenDescriptions.get(meta.description);
    if (descriptionOwner) {
      throw new Error(`[prerender] ${entry.path} and ${descriptionOwner} share a description.`);
    }
    seenDescriptions.set(meta.description, entry.path);
  }

  // 404 shell: served with a real 404 status by the production static handler.
  const notFound = renderRoute(template, {
    path: '/404',
    title: 'Page not found — CatalystLab',
    description: 'That page does not exist on CatalystLab. Use the navigation or the search on the home page to find what you need.',
    heading: 'Page not found',
    summary: 'That page does not exist. Use the links below to get back to something that does.',
    related: PRIMARY_LINKS,
    robots: 'noindex, nofollow'
  });
  writeFileSync(path.join(DIST, '404.html'), notFound);

  // Sitemaps, one file per content family plus an index.
  const sitemapRoutes = sitemapEntries.filter((entry) => !isAppRoute(entry.path) && !aliasPaths.has(entry.path));

  const bySection = new Map<SitemapSectionId, typeof sitemapRoutes>();
  for (const section of SITEMAP_SECTIONS) bySection.set(section.id, []);
  for (const entry of sitemapRoutes) {
    bySection.get(sitemapSectionFor(entry.path))!.push(entry);
  }

  for (const section of SITEMAP_SECTIONS) {
    const entries = bySection.get(section.id) ?? [];
    if (entries.length > 50_000) {
      throw new Error(`[prerender] ${section.path} would list ${entries.length} URLs; the limit is 50,000.`);
    }
  }

  const writtenSitemaps: { section: SitemapSectionId; path: string; urls: number; lastmod?: string }[] = [];
  for (const section of SITEMAP_SECTIONS) {
    const entries = bySection.get(section.id) ?? [];
    const latest = entries
      .map((entry) => entry.lastmod)
      .filter((value): value is string => Boolean(value))
      .sort()
      .pop();
    const xml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...entries.flatMap((entry) => [
        '  <url>',
        `    <loc>${canonicalUrlFor(entry.path)}</loc>`,
        ...(entry.lastmod ? [`    <lastmod>${entry.lastmod}</lastmod>`] : []),
        '  </url>'
      ]),
      '</urlset>',
      ''
    ].join('\n');
    writeFileSync(path.join(DIST, section.path.replace(/^\/+/, '')), xml);
    writtenSitemaps.push({ section: section.id, path: section.path, urls: entries.length, lastmod: latest });
  }

  const sitemapIndex = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...writtenSitemaps.flatMap((entry) => [
      '  <sitemap>',
      `    <loc>${SITE_ORIGIN}${entry.path}</loc>`,
      ...(entry.lastmod ? [`    <lastmod>${entry.lastmod}</lastmod>`] : []),
      '  </sitemap>'
    ]),
    '</sitemapindex>',
    ''
  ].join('\n');
  writeFileSync(path.join(DIST, SITEMAP_INDEX_PATH.replace(/^\/+/, '')), sitemapIndex);

  writeMachineFiles();

  writeFileSync(
    path.join(DIST, 'routes.json'),
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        origin: SITE_ORIGIN,
        entity: ENTITY_NAME,
        prerendered: sitemapEntries.map((entry) => entry.path),
        sitemap: sitemapRoutes.map((entry) => entry.path),
        sitemapIndex: SITEMAP_INDEX_PATH,
        sitemaps: Object.fromEntries(
          writtenSitemaps.map((entry) => [
            entry.section,
            {
              path: entry.path,
              urls: bySection.get(entry.section)?.map((item) => item.path) ?? []
            }
          ])
        ),
        dynamicRoutes,
        /** Slugs the server accepts for `/blogs/:slug`; anything else is a 404. */
        blogSlugs: BLOG_SEO.map((post) => post.slug),
        /** 301 map mirrored in public/_redirects. */
        aliases: ROUTE_ALIASES,
        spaRoutes
      },
      null,
      2
    )
  );

  const indexable = sitemapRoutes.length;

  // Stamp exact SHA-256 hashes of all built inline <script> blocks across
  // dist/index.html into dist/_headers so the edge enforces the same
  // zero-'unsafe-inline' CSP as Express.
  const builtIndexHtml = readFileSync(path.join(DIST, 'index.html'), 'utf8');
  const scriptHashes = new Set<string>();
  for (const htmlDoc of [builtIndexHtml, notFound]) {
    const inlineScriptRegex = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
    let match: RegExpExecArray | null;
    while ((match = inlineScriptRegex.exec(htmlDoc)) !== null) {
      const content = match[1];
      if (content.trim().length > 0) {
        scriptHashes.add(`'sha256-${crypto.createHash('sha256').update(content).digest('base64')}'`);
      }
    }
  }
  const distHeadersPath = path.join(DIST, '_headers');
  if (existsSync(distHeadersPath)) {
    const rawHeaders = readFileSync(distHeadersPath, 'utf8');
    const stampedHeaders = rawHeaders.replace('__INLINE_SCRIPT_HASHES__', Array.from(scriptHashes).join(' '));
    writeFileSync(distHeadersPath, stampedHeaders);
  }

  console.log(
    `[prerender] wrote ${written.length} route shells (${indexable} indexable), dist/404.html, ${SITEMAP_INDEX_PATH} + ${writtenSitemaps.length} sitemaps (${sitemapRoutes.length} URLs), dist/routes.json, llms.txt, llms-full.txt and rss.xml`
  );
  if (missing.length) {
    console.warn(`[prerender] skipped ${missing.length} route(s) absent from src/App.tsx: ${missing.join(', ')}`);
  }
}

main();
