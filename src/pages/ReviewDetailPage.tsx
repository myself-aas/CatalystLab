import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarDays, Clock3, Check, X, ChevronRight, ExternalLink } from 'lucide-react';
import { SEOHead } from '../components/common/SEOHead';
import { Crumbs } from '../components/common/Crumbs';
import { DisclosureBanner } from '../components/affiliate/DisclosureBanner';
import { ScoreRing, ScoreBreakdownBars } from '../components/affiliate/ScoreRing';
import { REVIEW_BY_SLUG, getProduct, SCORE_WEIGHTS } from '../data';
import { AFFILIATE_REL, amazonLink } from '../lib/affiliate';
import { NotFoundPage } from './NotFoundPage';

export const ReviewDetailPage: React.FC = () => {
  const { slug = '' } = useParams<{ slug: string }>();
  const review = REVIEW_BY_SLUG.get(slug);

  if (!review) return <NotFoundPage />;

  const product = getProduct(review.productId);
  const breakdownRows = SCORE_WEIGHTS.map(({ key, label, weight }) => ({
    label,
    weight,
    value: product.breakdown[key],
  }));

  const reviewLd = {
    '@context': 'https://schema.org',
    '@type': 'Review',
    itemReviewed: { '@type': 'Product', name: product.name, brand: { '@type': 'Brand', name: product.brand } },
    author: { '@type': 'Organization', name: 'CatalystLab Inc.' },
    dateModified: review.updated,
    reviewRating: { '@type': 'Rating', ratingValue: product.score, bestRating: 10, worstRating: 0 },
    reviewBody: review.verdict,
  };

  return (
    <div className="mx-auto max-w-4xl px-4 sm:px-6 py-10">
      <SEOHead
        title={review.seoTitle}
        description={review.dek}
        canonicalPath={`/reviews/${review.slug}`}
        ogType="article"
        absoluteTitle
      />
      <Crumbs trail={[['Reviews', '/reviews'], [product.name, `/reviews/${review.slug}`]]} />

      <header className="mt-5">
        <p className="kicker kicker--amber">{product.category} · Review</p>
        <h1 className="h-1 mt-2">{review.title}</h1>
        <p className="lede mt-3">{review.dek}</p>
        <div className="mt-3 flex flex-wrap items-center gap-4 text-[0.78rem] text-[var(--color-ink-mute)]">
          <span className="inline-flex items-center gap-1.5"><CalendarDays size={13} aria-hidden="true" /> Updated {review.updated}</span>
          <span className="inline-flex items-center gap-1.5"><Clock3 size={13} aria-hidden="true" /> {review.readingTime}</span>
        </div>
      </header>

      <div className="mt-5"><DisclosureBanner /></div>

      {/* Score hero */}
      <section className="mt-6 card p-6 sm:p-8 grid gap-6 sm:grid-cols-[auto_1fr] sm:items-center" aria-label="Catalyst Score breakdown">
        <div className="text-center">
          <ScoreRing score={product.score} size={132} stroke={12} />
          <p className="mt-2 font-mono-data text-[0.62rem] uppercase tracking-[0.18em] text-[var(--color-ink-mute)]">Catalyst Score<br />v1.2 · /10</p>
        </div>
        <div>
          <ScoreBreakdownBars breakdown={breakdownRows} />
        </div>
      </section>

      {/* Verdict + verdict box */}
      <div className="prose-lab mt-6">
        <h2>The verdict</h2>
        <p className="!text-lg font-semibold text-[var(--color-ink)]">{review.verdict}</p>
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <div className="card p-5">
          <h2 className="h-3 flex items-center gap-2 text-[var(--color-pass)]"><Check size={16} strokeWidth={3} aria-hidden="true" /> Who it\'s for</h2>
          <ul className="mt-2 space-y-1.5 text-[0.88rem] text-[var(--color-ink-soft)]">
            {review.whoItsFor.map((item) => <li key={item} className="flex gap-2"><span aria-hidden="true">→</span>{item}</li>)}
          </ul>
        </div>
        <div className="card p-5">
          <h2 className="h-3 flex items-center gap-2 text-[var(--color-fail)]"><X size={16} strokeWidth={3} aria-hidden="true" /> Who should skip it</h2>
          <ul className="mt-2 space-y-1.5 text-[0.88rem] text-[var(--color-ink-soft)]">
            {review.notFor.map((item) => <li key={item} className="flex gap-2"><span aria-hidden="true">→</span>{item}</li>)}
          </ul>
        </div>
      </div>

      {/* Deep dive sections */}
      <div className="prose-lab mt-6">
        {review.sections.map((section) => (
          <React.Fragment key={section.heading}>
            <h2>{section.heading}</h2>
            <p>{section.body}</p>
          </React.Fragment>
        ))}
      </div>

      {/* Buy box */}
      <section className="mt-8 card p-6 flex flex-wrap items-center justify-between gap-4 border-[var(--color-amber)]" aria-label="Where to buy">
        <div className="min-w-0">
          <p className="kicker kicker--amber">Where to buy</p>
          <p className="mt-1 font-bold text-[1.02rem] leading-snug">{product.name}</p>
          <p className="small mute mt-0.5">${product.price} typical street · {product.brand} · ships via Amazon, prices vary</p>
        </div>
        <a className="btn btn--amber" href={amazonLink(product.query)} target="_blank" rel={AFFILIATE_REL}>
          View on Amazon <ExternalLink size={15} aria-hidden="true" />
        </a>
      </section>

      {/* FAQs */}
      <section className="mt-8" aria-label="Frequently asked questions">
        <h2 className="h-2">Questions we get</h2>
        <dl className="mt-3 divide-y divide-[var(--color-line)] card">
          {review.faqs.map((faq) => (
            <div key={faq.question} className="p-5">
              <dt className="font-bold text-[0.95rem]">{faq.question}</dt>
              <dd className="mt-1.5 text-[0.9rem] leading-relaxed text-[var(--color-ink-soft)]">{faq.answer}</dd>
            </div>
          ))}
        </dl>
      </section>

      <p className="mt-8">
        <Link to="/reviews" className="inline-flex items-center gap-1.5 text-[0.88rem] font-bold text-[var(--color-signal-deep)] hover:underline underline-offset-4">
          <ArrowLeft size={15} aria-hidden="true" /> All reviews
        </Link>
      </p>

      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(reviewLd) }} />
    </div>
  );
};
