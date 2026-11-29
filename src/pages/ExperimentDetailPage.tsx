import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarDays, Clock3, FlaskConical, ChevronRight, Scale } from 'lucide-react';
import { SEOHead } from '../components/common/SEOHead';
import { Crumbs } from '../components/common/Crumbs';
import { DisclosureBanner } from '../components/affiliate/DisclosureBanner';
import { ComparisonTable } from '../components/affiliate/ComparisonTable';
import { EXPERIMENT_BY_SLUG } from '../data';
import { NotFoundPage } from './NotFoundPage';

/** Horizontal metric bar: larger value = longer bar; lowerIsBetter flips the verdict colour, not the scale. */
const MetricBar: React.FC<{ label: string; aName: string; bName: string; aValue: number; bValue: number; unit: string; lowerIsBetter?: boolean }> = ({ label, aName, bName, aValue, bValue, unit, lowerIsBetter }) => {
  const max = Math.max(aValue, bValue, 0.001);
  const aWins = lowerIsBetter ? aValue < bValue : aValue > bValue;
  const bWins = lowerIsBetter ? bValue < aValue : bValue > aValue;
  const tie = aValue === bValue;

  const row = (name: string, value: number, isWinner: boolean) => (
    <div className="grid grid-cols-[8.5rem_1fr_4.5rem] sm:grid-cols-[11rem_1fr_5rem] gap-2 items-center">
      <span className={`small leading-tight truncate ${isWinner && !tie ? 'font-bold text-[var(--color-ink)]' : 'text-[var(--color-ink-mute)]'}`} title={name}>{name}</span>
      <div className="score-bar__track !h-2.5">
        <div
          className={`score-bar__fill ${isWinner && !tie ? 'score-bar__fill--hot' : ''}`}
          style={{ width: `${(value / max) * 100}%`, opacity: isWinner || tie ? 1 : 0.55 }}
        />
      </div>
      <span className="num small text-right font-semibold">{value}{unit.startsWith('°') || unit.startsWith('±') ? unit : ` ${unit}`}</span>
    </div>
  );

  return (
    <div className="card p-4 sm:p-5">
      <h3 className="font-bold text-[0.92rem]">{label}</h3>
      <div className="mt-3 space-y-2.5">
        {row(aName, aValue, aWins)}
        {row(bName, bValue, bWins)}
      </div>
    </div>
  );
};

export const ExperimentDetailPage: React.FC = () => {
  const { slug = '' } = useParams<{ slug: string }>();
  const experiment = EXPERIMENT_BY_SLUG.get(slug);

  if (!experiment) return <NotFoundPage />;

  return (
    <div className="mx-auto max-w-4xl px-4 sm:px-6 py-10">
      <SEOHead
        title={`${experiment.title} | CatalystLab`}
        description={experiment.dek}
        canonicalPath={`/experiments/${experiment.slug}`}
        ogType="article"
      />
      <Crumbs trail={[['Experiments', '/experiments'], [experiment.title, `/experiments/${experiment.slug}`]]} />

      <div className="disclosure mt-4" role="note">
        <FlaskConical size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
        <p>
          <strong>How to read these figures:</strong> the protocol and the analysis on this page are the real method —
          the readings shown are the <strong>illustrative worked example</strong> that ships with the edition, not
          instrumented data from our bench. A dated run with named instruments will replace it; see{' '}
          <Link to="/methodology" className="underline underline-offset-2">Methodology</Link>.
        </p>
      </div>

      <header className="mt-5">
        <p className="kicker kicker--amber">Bench experiment</p>
        <h1 className="h-1 mt-2">{experiment.title}</h1>
        <p className="lede mt-3">{experiment.dek}</p>
        <div className="mt-3 flex flex-wrap items-center gap-4 text-[0.78rem] text-[var(--color-ink-mute)]">
          <span className="inline-flex items-center gap-1.5"><CalendarDays size={13} aria-hidden="true" /> {experiment.updated}</span>
          <span className="inline-flex items-center gap-1.5"><Clock3 size={13} aria-hidden="true" /> {experiment.readingTime}</span>
        </div>
      </header>

      <div className="mt-5"><DisclosureBanner /></div>

      {/* The question + verdict */}
      <section className="mt-6 grid gap-4 md:grid-cols-5">
        <div className="card md:col-span-2 p-6">
          <h2 className="kicker flex items-center gap-1.5"><FlaskConical size={12} aria-hidden="true" /> The question</h2>
          <p className="mt-2 font-semibold leading-snug">{experiment.question}</p>
        </div>
        <div className="card md:col-span-3 p-6 border-l-4 border-l-[var(--color-amber)]">
          <h2 className="kicker flex items-center gap-1.5"><Scale size={12} aria-hidden="true" /> The verdict</h2>
          <p className="mt-2 leading-relaxed text-[0.97rem] text-[var(--color-ink-soft)]">{experiment.verdict}</p>
        </div>
      </section>

      {/* Method */}
      <div className="prose-lab mt-8">
        {experiment.intro.map((paragraph, i) => <p key={i}>{paragraph}</p>)}
      </div>

      {/* Metrics */}
      <section className="mt-6 grid gap-4" aria-label="Measurements">
        <h2 className="h-2">The measurements</h2>
        {experiment.metrics.map((metric) => <MetricBar key={metric.label} {...metric} />)}
        <p className="small mute">Bars scale to the larger value in each row. Amber = winner. Winner for "lower is better" rows is the smaller value — the label says so, the sign does not lie to you.</p>
      </section>

      {/* Notes */}
      <section className="mt-8" aria-label="Bench notes">
        <h2 className="h-2">Bench notes</h2>
        <ul className="mt-3 space-y-2">
          {experiment.notes.map((note, i) => (
            <li key={i} className="card px-5 py-3.5 flex items-start gap-3 text-[0.9rem] leading-relaxed text-[var(--color-ink-soft)]">
              <span className="font-mono-data text-[var(--color-amber-deep)] font-bold">{String(i + 1).padStart(2, '0')}</span>
              {note}
            </li>
          ))}
        </ul>
      </section>

      {/* Shop the experiment */}
      <section className="mt-8" aria-label="Products in this test">
        <h2 className="h-2">The contenders</h2>
        <div className="mt-3">
          <ComparisonTable productIds={experiment.productIds} caption={`${experiment.title} — products compared`} />
        </div>
      </section>

      {experiment.related.length > 0 && (
        <section className="mt-8" aria-label="Related reading">
          <h2 className="kicker mb-2">Keep going</h2>
          <ul className="grid gap-2">
            {experiment.related.map((item) => (
              <li key={item.to}>
                <Link to={item.to} className="card card--hover px-4 py-3 flex items-center justify-between gap-4 font-semibold text-[0.9rem] hover:text-[var(--color-signal-deep)]">
                  {item.label}
                  <ChevronRight size={16} aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="mt-8">
        <Link to="/experiments" className="inline-flex items-center gap-1.5 text-[0.88rem] font-bold text-[var(--color-signal-deep)] hover:underline underline-offset-4">
          <ArrowLeft size={15} aria-hidden="true" /> All experiments
        </Link>
      </p>

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'TechArticle',
            headline: experiment.title,
            description: experiment.dek,
            dateModified: experiment.updated,
            author: { '@type': 'Organization', name: 'CatalystLab Inc.' },
          }),
        }}
      />
    </div>
  );
};
