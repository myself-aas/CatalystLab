import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { SEOHead } from '../components/common/SEOHead';
import { Crumbs } from '../components/common/Crumbs';
import { DisclosureBanner } from '../components/affiliate/DisclosureBanner';
import { ScoreRing } from '../components/affiliate/ScoreRing';
import { REVIEWS, getProduct } from '../data';

export const ReviewsIndexPage: React.FC = () => (
  <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10">
    <SEOHead
      title="In-Depth Reviews — Every Score Comes From the Bench"
      description="Long-form reviews: performance, build, value, noise and more, scored with the Catalyst Score rubric. No sponsored scores, ever."
      canonicalPath="/reviews"
    />
    <Crumbs trail={[['Reviews', '/reviews']]} />
    <header className="mt-5 max-w-3xl">
      <p className="kicker kicker--amber">Reviews</p>
      <h1 className="h-1 mt-2">Long-form verdicts, numbers first</h1>
      <p className="lede mt-4">
        Each review breaks the product into the same seven Catalyst Score axes, names who it is for, and says
        plainly who should walk away. If a product is not worth your money, the review will say exactly that.
      </p>
    </header>
    <div className="mt-6"><DisclosureBanner /></div>

    <div className="mt-6 grid gap-4 md:grid-cols-2">
      {REVIEWS.map((review) => {
        const product = getProduct(review.productId);
        return (
          <Link key={review.slug} to={`/reviews/${review.slug}`} className="card card--hover p-6 flex flex-col group">
            <div className="flex items-center justify-between gap-3">
              <span className="chip">{product.category}</span>
              <span className="small mute font-mono-data">Updated {review.updated}</span>
            </div>
            <div className="mt-4 flex items-start gap-4">
              <ScoreRing score={product.score} size={72} />
              <h2 className="font-bold leading-snug group-hover:text-[var(--color-signal-deep)] transition-colors">{review.title}</h2>
            </div>
            <p className="mt-3 text-[0.88rem] text-[var(--color-ink-soft)] leading-snug">{review.verdict}</p>
            <span className="mt-auto pt-4 inline-flex items-center gap-1.5 text-[0.82rem] font-bold text-[var(--color-signal-deep)]">Read the review <ArrowRight size={14} aria-hidden="true" /></span>
          </Link>
        );
      })}
    </div>
  </div>
);
