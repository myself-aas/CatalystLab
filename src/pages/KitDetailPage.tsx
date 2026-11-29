import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ExternalLink, ShoppingCart, ChevronRight } from 'lucide-react';
import { SEOHead } from '../components/common/SEOHead';
import { Crumbs } from '../components/common/Crumbs';
import { DisclosureBanner } from '../components/affiliate/DisclosureBanner';
import { KitItemRow } from '../components/affiliate/ProductBox';
import { KIT_BY_SLUG, getProduct } from '../data';
import { AFFILIATE_REL, amazonLink } from '../lib/affiliate';
import { NotFoundPage } from './NotFoundPage';

export const KitDetailPage: React.FC = () => {
  const { slug = '' } = useParams<{ slug: string }>();
  const kit = KIT_BY_SLUG.get(slug);

  if (!kit) return <NotFoundPage />;

  const scoredTotal = kit.items.reduce((sum, item) => {
    const price = item.productId ? getProduct(item.productId).price * item.qty : 0;
    return sum + price;
  }, 0);

  return (
    <div className="mx-auto max-w-4xl px-4 sm:px-6 py-10">
      <SEOHead
        title={`${kit.title} — Shop the Kit | CatalystLab`}
        description={kit.dek}
        canonicalPath={`/kits/${kit.slug}`}
        ogType="article"
      />
      <Crumbs trail={[['Catalyst Kits', '/kits'], [kit.title, `/kits/${kit.slug}`]]} />

      <header className="mt-5">
        <p className="kicker kicker--amber">Catalyst Kit</p>
        <h1 className="h-1 mt-2">{kit.title}</h1>
        <p className="lede mt-3">{kit.dek}</p>
        <ul className="mt-3 flex flex-wrap gap-2" aria-label="Who this kit is for">
          {kit.audience.map((a) => <li key={a} className="chip">{a}</li>)}
        </ul>
      </header>

      <div className="mt-5 rounded-2xl overflow-hidden border border-[var(--color-line)]">
        <img src={kit.image} alt={kit.imageAlt} className="w-full aspect-[21/9] object-cover" />
      </div>

      <div className="mt-5"><DisclosureBanner /></div>

      {/* Shopping list */}
      <section className="mt-8" aria-label="Shop the kit">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="h-2 flex items-center gap-2"><ShoppingCart size={20} aria-hidden="true" /> Shop the full kit</h2>
          <p className="font-mono-data text-sm text-[var(--color-ink-mute)]">Scored hardware subtotal: <strong className="text-[var(--color-ink)]">~${Math.round(scoredTotal)}</strong></p>
        </div>
        <div className="card overflow-hidden mt-3">
          <div className="overflow-x-auto">
            <table className="spec-table">
              <caption className="sr-only">{kit.title} — line items</caption>
              <thead>
                <tr><th scope="col">Item</th><th scope="col">Price</th><th scope="col">Score</th><th scope="col">Why it\'s here</th><th scope="col"><span className="sr-only">Link</span></th></tr>
              </thead>
              <tbody>
                {kit.items.map((item) =>
                  item.productId ? (
                    <KitItemRow key={item.productId} product={getProduct(item.productId)} qty={item.qty} note={item.note} />
                  ) : (
                    <tr key={item.name}>
                      <th scope="row" className="font-medium">{item.name}{item.qty > 1 ? ` ×${item.qty}` : ''}</th>
                      <td className="num text-[var(--color-ink-mute)]">—</td>
                      <td className="num text-[var(--color-ink-mute)]">n/a</td>
                      <td className="text-[var(--color-ink-soft)]">{item.note}</td>
                      <td>
                        <a
                          className="btn btn--ghost btn--sm"
                          href={amazonLink(item.query ?? item.name!)}
                          target="_blank"
                          rel={AFFILIATE_REL}
                          aria-label={`View ${item.name} on Amazon (new tab)`}
                        >
                          Amazon <ExternalLink size={11} aria-hidden="true" />
                        </a>
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
          <p className="small mute px-4 py-2 border-t border-[var(--color-line)] bg-[var(--color-paper)]">
            Prices move constantly — buttons open live Amazon searches. Items without a score are unscored essentials we include for completeness, not profit.
          </p>
        </div>
      </section>

      {/* First steps */}
      <section className="mt-8" aria-label="Where to start">
        <h2 className="h-2">Your first four weekends</h2>
        <ol className="mt-4 grid gap-3">
          {kit.firstSteps.map((step, i) => (
            <li key={i} className="card px-5 py-4 flex items-start gap-4">
              <span className="font-mono-data text-lg font-bold text-[var(--color-amber-deep)]">0{i + 1}</span>
              <span className="text-[0.92rem] leading-relaxed text-[var(--color-ink-soft)]">{step}</span>
            </li>
          ))}
        </ol>
      </section>

      {kit.related.length > 0 && (
        <section className="mt-8" aria-label="Related reading">
          <h2 className="kicker mb-2">Go deeper</h2>
          <ul className="grid gap-2">
            {kit.related.map((item) => (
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
        <Link to="/kits" className="inline-flex items-center gap-1.5 text-[0.88rem] font-bold text-[var(--color-signal-deep)] hover:underline underline-offset-4">
          <ArrowLeft size={15} aria-hidden="true" /> All kits
        </Link>
      </p>

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'ItemList',
            name: kit.title,
            description: kit.dek,
            numberOfItems: kit.items.length,
            itemListElement: kit.items.filter((i) => i.productId).map((item, index) => ({
              '@type': 'ListItem',
              position: index + 1,
              name: getProduct(item.productId!).name,
            })),
          }),
        }}
      />
    </div>
  );
};
