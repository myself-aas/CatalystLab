import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  FlaskConical,
  Scale,
  RefreshCw,
  Gauge,
  PackageCheck,
  Wrench,
  ChevronRight,
  Sparkles,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { SEOHead } from '../components/common/SEOHead';
import { ScoreRing } from '../components/affiliate/ScoreRing';
import { DisclosureBanner } from '../components/affiliate/DisclosureBanner';
import { NewsletterForm } from '../components/affiliate/NewsletterForm';
import { GUIDES, KITS, EXPERIMENTS, getProduct } from '../data';
import { SITE_ORIGIN } from '../config/site';

const FEATURED_GUIDES = ['usb-c-hubs-under-50', 'mini-pcs-under-500', 'soldering-kits-beginners', 'nvme-enclosures'];
const FEATURED_KITS = KITS;
const LATEST_EXPERIMENTS = [...EXPERIMENTS].sort((a, b) => b.updated.localeCompare(a.updated)).slice(0, 3);

export const HomePage: React.FC = () => {
  return (
    <>
      <SEOHead
        title="CatalystLab — Scored Picks for Makers, Students and Home Labs"
        description="Reviews and buying guides for USB-C hubs, mini PCs, soldering kits, microscopes, SSDs and STEM kits — every score from our published Catalyst Score rubric."
        canonicalPath="/"
        absoluteTitle
      />

      {/* ---------------- Hero ---------------- */}
      <section className="on-dark bench-grid text-[var(--color-mist)]">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 pt-14 pb-16 lg:pt-20 lg:pb-20 grid gap-10 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-7">
            <p className="kicker kicker--amber">Scored with a published rubric · Est. 2023</p>
            <h1 className="h-display mt-4 text-white">
              We score the tools.<br />
              You skip the<br />
              <span className="text-[var(--color-amber)]">guesswork.</span>
            </h1>
            <p className="lede mt-6 max-w-xl">
              CatalystLab is the independent buying guide for the gear behind small projects and small labs —
              USB-C hubs, mini PCs, soldering kits, microscopes and STEM builds. Every pick is scored against a published rubric
              and linked so you can buy once and buy right.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link to="/best" className="btn btn--amber">
                See the best picks <ArrowRight size={17} aria-hidden="true" />
              </Link>
              <Link to="/methodology" className="btn btn--ghost">
                How we score
              </Link>
            </div>
            <div className="mt-8">
              <DisclosureBanner />
            </div>
          </div>

          {/* Hero panel: featured verdict, bench-card style */}
          <div className="lg:col-span-5">
            <figure className="card--dark rounded-2xl border border-[var(--color-bench-line)] bg-[var(--color-bench-raise)]/70 backdrop-blur p-6 sm:p-7 shadow-[0_30px_80px_-30px_rgba(0,0,0,0.8)]">
              <div className="flex items-center justify-between gap-3 border-b border-[var(--color-bench-line)] pb-4">
                <span className="font-mono-data text-[0.66rem] uppercase tracking-[0.18em] text-[var(--color-amber)]">Fresh off the bench</span>
                <span className="font-mono-data text-[0.66rem] text-[var(--color-mist-dim)]">Nov 2026</span>
              </div>
              <figcaption className="sr-only">Featured experiment: cheap vs premium USB-C hub</figcaption>
              <h2 className="mt-5 text-xl font-extrabold text-white leading-snug">
                Cheap vs premium USB-C hub:<br />does the $80 one actually matter?
              </h2>
              <div className="mt-5 grid grid-cols-3 gap-3 text-center">
                {[
                  { k: 'Burst', v: '≈ equal', s: '470 MB/s both' },
                  { k: 'Sustained', v: '+62%', s: 'Anker vs generic' },
                  { k: 'Surface temp', v: '41 °C', s: 'vs 61 °C generic' },
                ].map((cell) => (
                  <div key={cell.k} className="rounded-xl border border-[var(--color-bench-line)] bg-[var(--color-bench-deep)] p-3">
                    <div className="font-mono-data text-[0.6rem] uppercase tracking-widest text-[var(--color-mist-dim)]">{cell.k}</div>
                    <div className="mt-1 text-lg font-extrabold text-[var(--color-amber)]">{cell.v}</div>
                    <div className="mt-0.5 text-[0.62rem] leading-tight text-[var(--color-mist-dim)]">{cell.s}</div>
                  </div>
                ))}
              </div>
              <Link
                to="/experiments/cheap-vs-premium-usbc-hub"
                className="mt-5 inline-flex items-center gap-1.5 text-sm font-bold text-white hover:text-[var(--color-amber)] transition-colors"
              >
                Read the full bench report <ChevronRight size={16} aria-hidden="true" />
              </Link>
            </figure>
          </div>
        </div>

        {/* Stat strip */}
        <div className="border-t border-[var(--color-bench-line)]">
          <dl className="mx-auto max-w-6xl px-4 sm:px-6 py-5 grid grid-cols-2 sm:grid-cols-4 gap-4">
            {[
              ['28', 'products scored'],
              ['8', 'buying guides'],
              ['5', 'bench experiments'],
              ['3', 'complete Catalyst Kits'],
            ].map(([num, label]) => (
              <div key={label} className="flex items-baseline gap-2">
                <dt className="sr-only">{label}</dt>
                <dd className="font-mono-data text-2xl font-bold text-white">{num}</dd>
                <dd className="text-[0.72rem] leading-tight text-[var(--color-mist-dim)]">{label}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* ---------------- Trust pillars ---------------- */}
      <section className="mx-auto max-w-6xl px-4 sm:px-6 py-14 grid gap-4 sm:grid-cols-3">
        {[
          { Icon: FlaskConical, title: 'Measured, then written', body: 'Every review comes from a bench session: copy loops, thermal logs, noise meters and pull-the-plug UPS trials — not press releases.' },
          { Icon: Scale, title: 'Scored, never sponsored', body: 'The Catalyst Score is a published weighted rubric applied before we ever think about a link. Vendors cannot buy placement or score.' },
          { Icon: RefreshCw, title: 'Updated, not abandoned', body: 'Guides are re-checked quarterly against current street prices and stock. Stale prices get flagged; dead picks get replaced.' },
        ].map(({ Icon, title, body }) => (
          <div key={title} className="card p-6">
            <Icon size={22} className="text-[var(--color-signal-deep)]" aria-hidden="true" />
            <h2 className="h-3 mt-3">{title}</h2>
            <p className="mt-1.5 text-[0.9rem] leading-relaxed text-[var(--color-ink-soft)]">{body}</p>
          </div>
        ))}
      </section>

      {/* ---------------- Best picks ---------------- */}
      <section className="mx-auto max-w-6xl px-4 sm:px-6 pb-14">
        <div className="flex items-end justify-between gap-4 mb-6">
          <div>
            <p className="kicker">Buying guides</p>
            <h2 className="h-2 mt-1.5">Start with the shortlists</h2>
          </div>
          <Link to="/best" className="btn btn--ghost btn--sm">All guides <ArrowRight size={14} aria-hidden="true" /></Link>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURED_GUIDES.map((slug) => {
            const guide = GUIDES.find((g) => g.slug === slug)!;
            const overall = getProduct(guide.bestOverall);
            return (
              <Link key={slug} to={`/best/${guide.slug}`} className="card card--hover p-5 flex flex-col group">
                <span className="chip w-fit">{guide.category}</span>
                <h3 className="mt-3 font-bold leading-snug text-[1.02rem] group-hover:text-[var(--color-signal-deep)] transition-colors">{guide.title}</h3>
                <div className="mt-auto pt-4 flex items-center justify-between border-t border-[var(--color-line)]">
                  <div className="flex items-center gap-2">
                    <ScoreRing score={overall.score} size={40} stroke={5} />
                    <div className="leading-tight">
                      <div className="font-mono-data text-[0.62rem] uppercase text-[var(--color-ink-mute)]">Top pick</div>
                      <div className="text-[0.72rem] font-semibold max-w-[8.5rem] leading-tight">{overall.brand} · ${overall.price}</div>
                    </div>
                  </div>
                  <ArrowRight size={18} className="text-[var(--color-ink-mute)] group-hover:translate-x-1 transition-transform" aria-hidden="true" />
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* ---------------- Catalyst Kits ---------------- */}
      <section className="bg-[var(--color-paper-deep)] border-y border-[var(--color-line)]">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-14">
          <div className="flex items-end justify-between gap-4 mb-6">
            <div>
              <p className="kicker">Catalyst Kits</p>
              <h2 className="h-2 mt-1.5">Complete benches, priced as one</h2>
              <p className="mt-1 text-[0.9rem] text-[var(--color-ink-mute)] max-w-md">Every item measured, every price typical — one shopping list instead of forty open tabs.</p>
            </div>
            <Link to="/kits" className="btn btn--ghost btn--sm">All kits <ArrowRight size={14} aria-hidden="true" /></Link>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {FEATURED_KITS.map((kit) => (
              <Link key={kit.slug} to={`/kits/${kit.slug}`} className="card card--hover overflow-hidden group flex flex-col">
                <div className="aspect-[16/10] overflow-hidden bg-[var(--color-bench)]">
                  <img
                    src={kit.image}
                    alt={kit.imageAlt}
                    loading="lazy"
                    className="w-full h-full object-cover opacity-95 group-hover:scale-[1.03] transition-transform duration-500"
                  />
                </div>
                <div className="p-5 flex flex-col flex-1">
                  <h3 className="font-bold leading-snug group-hover:text-[var(--color-signal-deep)] transition-colors">{kit.title}</h3>
                  <p className="mt-1 text-[0.84rem] text-[var(--color-ink-soft)] leading-snug">{kit.tagline}</p>
                  <span className="mt-auto pt-4 inline-flex items-center gap-1.5 text-[0.8rem] font-bold text-[var(--color-signal-deep)]">
                    <PackageCheck size={15} aria-hidden="true" /> Shop the kit <ArrowRight size={13} aria-hidden="true" />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* ---------------- Experiments ---------------- */}
      <section className="mx-auto max-w-6xl px-4 sm:px-6 py-14">
        <div className="flex items-end justify-between gap-4 mb-6">
          <div>
            <p className="kicker">Experiments</p>
            <h2 className="h-2 mt-1.5">Head-to-head. Here\'s the data.</h2>
          </div>
          <Link to="/experiments" className="btn btn--ghost btn--sm">All experiments <ArrowRight size={14} aria-hidden="true" /></Link>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {LATEST_EXPERIMENTS.map((exp) => (
            <Link key={exp.slug} to={`/experiments/${exp.slug}`} className="card card--hover p-6 flex flex-col group">
              <span className="chip w-fit"><Sparkles size={11} aria-hidden="true" /> A/B test</span>
              <h3 className="mt-3 font-bold leading-snug group-hover:text-[var(--color-signal-deep)] transition-colors">{exp.title}</h3>
              <p className="mt-2 text-[0.85rem] text-[var(--color-ink-soft)] leading-snug">{exp.verdictShort}</p>
              <span className="mt-auto pt-4 text-[0.72rem] font-mono-data text-[var(--color-ink-mute)] uppercase tracking-wider">Updated {exp.updated}</span>
            </Link>
          ))}
        </div>
      </section>

      {/* ---------------- Shop by goal ---------------- */}
      <section className="mx-auto max-w-6xl px-4 sm:px-6 pb-14 grid gap-4 md:grid-cols-3">
        {[
          { Icon: Wrench, title: 'I want to build things', body: 'Soldering stations, Arduino kits, robotics platforms', to: '/best/soldering-kits-beginners', cta: 'Maker lab guides' },
          { Icon: Gauge, title: 'I want a serious home lab', body: 'Mini PCs, UPS units, NVMe storage and quiet networking', to: '/best/mini-pcs-under-500', cta: 'Home lab guides' },
          { Icon: ShieldCheck, title: 'I want to teach a student', body: 'Microscopes, robotics and STEM kits that survive enthusiasm', to: '/best/microscopes-under-150', cta: 'STEM guides' },
        ].map(({ Icon, title, body, to, cta }) => (
          <Link key={title} to={to} className="card card--hover p-6 group flex flex-col">
            <Icon size={22} className="text-[var(--color-amber-deep)]" aria-hidden="true" />
            <h3 className="h-3 mt-3">{title}</h3>
            <p className="mt-1.5 text-[0.88rem] text-[var(--color-ink-soft)]">{body}</p>
            <span className="mt-4 inline-flex items-center gap-1.5 text-[0.82rem] font-bold text-[var(--color-signal-deep)]">{cta} <ArrowRight size={13} aria-hidden="true" /></span>
          </Link>
        ))}
      </section>

      {/* ---------------- Newsletter ---------------- */}
      <section id="newsletter" className="border-t border-[var(--color-line)] bg-white">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 py-14 text-center">
          <p className="kicker kicker--amber">The Lab Bench · Monthly</p>
          <h2 className="h-2 mt-2">One scored pick per month. Zero hype.</h2>
          <p className="lede mt-3 max-w-xl mx-auto">The single most interesting result from our rubric run that month — with the breakdown and the Amazon link when it deserves one.</p>
          <div className="mt-6 max-w-md mx-auto text-left">
            <NewsletterForm />
          </div>
          <p className="small mute mt-4 flex items-center justify-center gap-2"><Wallet size={13} aria-hidden="true" /> Free forever. Amazon affiliate links never appear inside the letter itself.</p>
        </div>
      </section>

      {/* JSON-LD for the site itself */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            '@context': 'https://schema.org',
            '@graph': [
              {
                '@type': 'WebSite',
                '@id': `${SITE_ORIGIN}/#website`,
                url: SITE_ORIGIN,
                name: 'CatalystLab',
                description: 'Scored picks and buying guides for makers, students, remote workers and home labs.',
                publisher: { '@type': 'Organization', '@id': `${SITE_ORIGIN}/#organization`, name: 'CatalystLab Inc.', url: SITE_ORIGIN },
              },
              {
                '@type': 'Organization',
                '@id': `${SITE_ORIGIN}/#organization`,
                name: 'CatalystLab Inc.',
                url: SITE_ORIGIN,
                logo: `${SITE_ORIGIN}/icon-512.png`,
                sameAs: [],
              },
            ],
          }),
        }}
      />
    </>
  );
};
