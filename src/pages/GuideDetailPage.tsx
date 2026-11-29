import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarDays, Clock3, ChevronRight } from 'lucide-react';
import { SEOHead } from '../components/common/SEOHead';
import { Crumbs } from '../components/common/Crumbs';
import { DisclosureBanner } from '../components/affiliate/DisclosureBanner';
import { ProductBox } from '../components/affiliate/ProductBox';
import { ComparisonTable } from '../components/affiliate/ComparisonTable';
import { GUIDE_BY_SLUG } from '../data';
import { NotFoundPage } from './NotFoundPage';

export const GuideDetailPage: React.FC = () => {
  const { slug = '' } = useParams<{ slug: string }>();
  const guide = GUIDE_BY_SLUG.get(slug);

  if (!guide) return <NotFoundPage />;

  const faqLd = {
    '@type': 'FAQPage',
    mainEntity: guide.faqs.map((entry) => ({
      '@type': 'Question',
      name: entry.question,
      acceptedAnswer: { '@type': 'Answer', text: entry.answer },
    })),
  };

  return (
    <div className="mx-auto max-w-4xl px-4 sm:px-6 py-10">
      <SEOHead
        title={guide.seoTitle}
        description={guide.dek}
        canonicalPath={`/best/${guide.slug}`}
        ogType="article"
        absoluteTitle
      />
      <Crumbs trail={[['Best Picks', '/best'], [guide.title.length > 60 ? guide.title.slice(0, 57) + '…' : guide.title, `/best/${guide.slug}`]]} />

      <header className="mt-5">
        <p className="kicker kicker--amber">{guide.category} · Buying guide</p>
        <h1 className="h-1 mt-2">{guide.title}</h1>
        <p className="lede mt-3">{guide.dek}</p>
        <div className="mt-3 flex flex-wrap items-center gap-4 text-[0.78rem] text-[var(--color-ink-mute)]">
          <span className="inline-flex items-center gap-1.5"><CalendarDays size={13} aria-hidden="true" /> Updated {guide.updated}</span>
          <span className="inline-flex items-center gap-1.5"><Clock3 size={13} aria-hidden="true" /> {guide.readingTime}</span>
        </div>
      </header>

      <div className="mt-5"><DisclosureBanner /></div>

      <div className="prose-lab mt-6">
        {guide.intro.map((paragraph, i) => <p key={i}>{paragraph}</p>)}
      </div>

      {/* Best Overall / Budget / Upgrade */}
      <section className="mt-8 grid gap-4" aria-label="Our top picks">
        <ProductBox productId={guide.bestOverall} tag="Best Overall" />
        <div className="grid gap-4 sm:grid-cols-2">
          <ProductBox productId={guide.bestBudget} tag="Best Budget" compact />
          <ProductBox productId={guide.bestUpgrade} tag="Best Upgrade" compact />
        </div>
      </section>

      {/* Comparison table */}
      <section className="mt-8" aria-label="Comparison table">
        <h2 className="h-2 mb-3">The head-to-head</h2>
        <ComparisonTable productIds={guide.productIds} caption={`${guide.title} — comparison table`} />
      </section>

      {/* Sections */}
      <div className="prose-lab mt-8">
        {guide.sections.map((section) => (
          <React.Fragment key={section.heading}>
            <h2>{section.heading}</h2>
            <p>{section.body}</p>
          </React.Fragment>
        ))}
      </div>

      {/* FAQs */}
      <section className="mt-8" aria-label="Frequently asked questions">
        <h2 className="h-2">Questions we get</h2>
        <dl className="mt-3 divide-y divide-[var(--color-line)] card">
          {guide.faqs.map((faq) => (
            <div key={faq.question} className="p-5">
              <dt className="font-bold text-[0.95rem]">{faq.question}</dt>
              <dd className="mt-1.5 text-[0.9rem] leading-relaxed text-[var(--color-ink-soft)]">{faq.answer}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* Related */}
      {guide.related.length > 0 && (
        <section className="mt-8" aria-label="Related reading">
          <h2 className="kicker mb-2">Keep going down the rabbit hole</h2>
          <ul className="grid gap-2">
            {guide.related.map((item) => (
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
        <Link to="/best" className="inline-flex items-center gap-1.5 text-[0.88rem] font-bold text-[var(--color-signal-deep)] hover:underline underline-offset-4">
          <ArrowLeft size={15} aria-hidden="true" /> All buying guides
        </Link>
      </p>

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            '@context': 'https://schema.org',
            '@graph': [{ '@type': 'Article', headline: guide.title, description: guide.dek, dateModified: guide.updated, author: { '@type': 'Organization', name: 'CatalystLab Inc.' }, publisher: { '@type': 'Organization', name: 'CatalystLab Inc.' } }, faqLd],
          }),
        }}
      />
    </div>
  );
};
