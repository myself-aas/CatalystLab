import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, PackageCheck } from 'lucide-react';
import { SEOHead } from '../components/common/SEOHead';
import { Crumbs } from '../components/common/Crumbs';
import { DisclosureBanner } from '../components/affiliate/DisclosureBanner';
import { KITS, getProduct } from '../data';

export const KitsIndexPage: React.FC = () => (
  <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10">
    <SEOHead
      title="Catalyst Kits — Complete Benches, Priced as One"
      description="Ready-made kits for electronics, home labs and STEM students. Every line item scored and linked; one list, zero tab chaos."
      canonicalPath="/kits"
    />
    <Crumbs trail={[['Catalyst Kits', '/kits']]} />
    <header className="mt-5 max-w-3xl">
      <p className="kicker kicker--amber">Catalyst Kits</p>
      <h1 className="h-1 mt-2">Complete benches, not random carts</h1>
      <p className="lede mt-4">
        Three curated bundles. Each item is either a scored CatalystLab product or a boring essential
        with a reason to exist — safety glasses included, ego not included.
      </p>
    </header>
    <div className="mt-6"><DisclosureBanner /></div>

    <div className="mt-8 grid gap-6 lg:grid-cols-3">
      {KITS.map((kit) => {
        const total = kit.items.reduce((sum, item) => {
          const price = item.productId ? getProduct(item.productId).price * item.qty : 0;
          return sum + price;
        }, 0);
        return (
          <Link key={kit.slug} to={`/kits/${kit.slug}`} className="card card--hover overflow-hidden group flex flex-col">
            <div className="aspect-[16/10] overflow-hidden bg-[var(--color-bench)]">
              <img src={kit.image} alt={kit.imageAlt} loading="lazy" className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-500" />
            </div>
            <div className="p-6 flex flex-col flex-1">
              <h2 className="text-xl font-extrabold tracking-tight group-hover:text-[var(--color-signal-deep)] transition-colors">{kit.title}</h2>
              <p className="mt-2 text-[0.88rem] text-[var(--color-ink-soft)] leading-snug">{kit.tagline}</p>
              <div className="mt-4 flex items-center gap-2 text-[0.78rem] text-[var(--color-ink-mute)]">
                <PackageCheck size={14} aria-hidden="true" />
                <span>{kit.items.length} line items · ~${Math.round(total)} scored hardware</span>
              </div>
              <span className="mt-auto pt-5 inline-flex items-center gap-1.5 text-[0.85rem] font-bold text-[var(--color-signal-deep)]">Open the kit <ArrowRight size={14} aria-hidden="true" /></span>
            </div>
          </Link>
        );
      })}
    </div>
  </div>
);
