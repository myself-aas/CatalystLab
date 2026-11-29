import React from 'react';
import { Link } from 'react-router-dom';
import { SearchX, ArrowLeft } from 'lucide-react';
import { SEOHead } from '../components/common/SEOHead';

export const NotFoundPage: React.FC = () => (
  <div className="mx-auto max-w-2xl px-4 sm:px-6 py-24 text-center">
    <SEOHead
      title="404 — We Couldn't Find That Page"
      description="The page you wanted does not exist. Try the bench index instead."
      canonicalPath="/404"
      robots="noindex, nofollow"
    />
    <SearchX size={44} className="mx-auto text-[var(--color-ink-mute)]" aria-hidden="true" />
    <p className="kicker mt-6">Error 404</p>
    <h1 className="h-1 mt-2">Not on the bench.</h1>
    <p className="lede mt-4">The page moved, retired, or never made it past our fume hood. The shortlists below always work.</p>
    <nav className="mt-8 grid grid-cols-2 sm:grid-cols-4 gap-2" aria-label="Helpful links">
      {[
        ['/best', 'Best Picks'],
        ['/reviews', 'Reviews'],
        ['/kits', 'Catalyst Kits'],
        ['/experiments', 'Experiments'],
      ].map(([to, label]) => (
        <Link key={to} to={to} className="card card--hover px-4 py-4 font-bold text-[0.9rem]">{label}</Link>
      ))}
    </nav>
    <p className="mt-8">
      <Link to="/" className="inline-flex items-center gap-1.5 font-bold text-[var(--color-signal-deep)] hover:underline underline-offset-4">
        <ArrowLeft size={15} aria-hidden="true" /> Back to the front page
      </Link>
    </p>
  </div>
);
