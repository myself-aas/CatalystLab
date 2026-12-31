import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, SearchX } from 'lucide-react';
import { SEOHead } from '../components/common/SEOHead';

export const NotFoundPage: React.FC = () => (
  <div className="mx-auto max-w-xl px-4 py-24 text-center sm:px-6">
    <SEOHead
      title="Not Found"
      description="This clab workspace page does not exist."
      canonicalPath="/404"
      robots="noindex, nofollow"
    />
    <SearchX size={44} className="mx-auto text-[var(--color-ink-mute)]" aria-hidden="true" />
    <p className="kicker mt-6">Route not found</p>
    <h1 className="type-heading-1 mt-2">This canvas is empty.</h1>
    <p className="lede mt-4">The page may have moved or the project link may be invalid.</p>
    <Link to="/" className="btn btn--amber btn--sm mt-8 inline-flex">
      <ArrowLeft size={15} aria-hidden="true" /> Return to Agent Platform
    </Link>
  </div>
);
