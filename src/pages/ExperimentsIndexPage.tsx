import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Sparkles } from 'lucide-react';
import { SEOHead } from '../components/common/SEOHead';
import { Crumbs } from '../components/common/Crumbs';
import { DisclosureBanner } from '../components/affiliate/DisclosureBanner';
import { EXPERIMENTS } from '../data';

export const ExperimentsIndexPage: React.FC = () => (
  <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10">
    <SEOHead
      title="Experiments — Head-to-Head Gear Comparisons"
      description="Cheap vs premium, budget vs flagship, SD card vs NVMe: head-to-head comparisons — throughput, temperature, watts and noise — with figures labelled illustrative until dated runs are published."
      canonicalPath="/experiments"
    />
    <Crumbs trail={[['Experiments', '/experiments']]} />
    <header className="mt-5 max-w-3xl">
      <p className="kicker kicker--amber">Bench experiments</p>
      <h1 className="h-1 mt-2">Head-to-head, worst case first.</h1>
      <p className="lede mt-4">
        Every experiment asks one buyer-intent question and answers it with the comparison protocol —
        throughput, temperature, watts, decibels. Figures ship as illustrative worked examples from published specs until a dated instrumented run is published; see /methodology.
      </p>
    </header>
    <div className="mt-6"><DisclosureBanner /></div>

    <div className="mt-8 grid gap-5 md:grid-cols-2">
      {EXPERIMENTS.map((exp) => (
        <Link key={exp.slug} to={`/experiments/${exp.slug}`} className="card card--hover p-6 flex flex-col group">
          <div className="flex items-center justify-between gap-3">
            <span className="chip"><Sparkles size={11} aria-hidden="true" /> A/B test</span>
            <span className="small mute font-mono-data">Updated {exp.updated}</span>
          </div>
          <h2 className="mt-3 text-xl font-extrabold tracking-tight leading-snug group-hover:text-[var(--color-signal-deep)] transition-colors">{exp.title}</h2>
          <p className="mt-2 text-[0.9rem] text-[var(--color-ink-soft)] leading-snug"><strong>Verdict:</strong> {exp.verdictShort}</p>
          <span className="mt-auto pt-5 inline-flex items-center gap-1.5 text-[0.85rem] font-bold text-[var(--color-signal-deep)]">Read the data <ArrowRight size={14} aria-hidden="true" /></span>
        </Link>
      ))}
    </div>
  </div>
);
