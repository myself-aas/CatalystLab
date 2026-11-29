import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, FlaskConical } from 'lucide-react';
import { SEOHead } from '../components/common/SEOHead';
import { Crumbs } from '../components/common/Crumbs';
import { DisclosureBanner } from '../components/affiliate/DisclosureBanner';
import { ScoreRing } from '../components/affiliate/ScoreRing';
import { GUIDES, getProduct } from '../data';

const CATEGORIES = ['All', ...Array.from(new Set(GUIDES.map((g) => g.category)))];

export const BestIndexPage: React.FC = () => {
  const [category, setCategory] = React.useState<string>('All');
  const guides = GUIDES.filter((g) => category === 'All' || g.category === category);

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10">
      <SEOHead
        title="Best Picks — Buying Guides Under Every Budget"
        description="Buying guides for home labs, maker benches, STEM corners and desks. Every shortlist is scored with the Catalyst Score rubric — never pay-to-play."
        canonicalPath="/best"
      />
      <Crumbs trail={[['Best Picks', '/best']]} />

      <header className="mt-5 max-w-3xl">
        <p className="kicker kicker--amber">Buying guides</p>
        <h1 className="h-1 mt-2">The shortlists we wished existed</h1>
        <p className="lede mt-4">
          Each guide names a Best Overall, a Best Budget and a Best Upgrade — measured, scored and priced in one place.
          No “ten products we never touched” energy here: if it is on the table, it has been on the bench.
        </p>
      </header>

      <div className="mt-6"><DisclosureBanner /></div>

      <div className="mt-6 flex flex-wrap gap-2" role="group" aria-label="Filter by category">
        {CATEGORIES.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setCategory(c)}
            aria-pressed={category === c}
            className={`chip cursor-pointer transition-colors ${category === c ? 'bg-[var(--color-ink)] text-white border-[var(--color-ink)]' : ''}`}
          >
            {c}
          </button>
        ))}
      </div>

      <div className="mt-6 grid gap-4 md:grid-cols-2">
        {guides.map((guide) => {
          const overall = getProduct(guide.bestOverall);
          return (
            <Link key={guide.slug} to={`/best/${guide.slug}`} className="card card--hover p-6 flex flex-col group">
              <div className="flex items-center justify-between gap-3">
                <span className="chip">{guide.category}</span>
                <span className="small mute font-mono-data">Updated {guide.updated}</span>
              </div>
              <h2 className="mt-3 text-xl font-extrabold leading-snug tracking-tight group-hover:text-[var(--color-signal-deep)] transition-colors">{guide.title}</h2>
              <p className="mt-2 text-[0.9rem] text-[var(--color-ink-soft)] leading-snug">{guide.dek}</p>
              <div className="mt-auto pt-5 flex items-center justify-between gap-3 border-t border-[var(--color-line)]">
                <div className="flex items-center gap-2.5">
                  <ScoreRing score={overall.score} size={44} stroke={5} />
                  <div className="leading-tight">
                    <div className="font-mono-data text-[0.6rem] uppercase text-[var(--color-ink-mute)]">Best overall</div>
                    <div className="text-[0.78rem] font-bold max-w-[10rem] leading-tight">{overall.name}</div>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 text-[0.82rem] font-bold text-[var(--color-signal-deep)]">Read the guide <ArrowRight size={14} aria-hidden="true" /></span>
              </div>
            </Link>
          );
        })}
      </div>

      <aside className="mt-10 card p-6 flex flex-col sm:flex-row sm:items-center gap-4">
        <FlaskConical size={26} className="text-[var(--color-amber-deep)] shrink-0" aria-hidden="true" />
        <div>
          <h2 className="h-3">How does “Best Overall” get picked?</h2>
          <p className="small text-[var(--color-ink-soft)] mt-1">Weighted Catalyst Score across performance, value, build and five other axes — the full rubric with every weight is public. <Link to="/methodology" className="underline underline-offset-2 font-semibold">Read the methodology</Link>.</p>
        </div>
      </aside>
    </div>
  );
};
