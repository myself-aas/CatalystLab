import React from 'react';
import { BadgePercent, CalendarClock, ListChecks, ExternalLink } from 'lucide-react';
import { SEOHead } from '../components/common/SEOHead';
import { Crumbs } from '../components/common/Crumbs';
import { DisclosureBanner } from '../components/affiliate/DisclosureBanner';
import { ScoreRing } from '../components/affiliate/ScoreRing';
import { DEAL_EVENTS, WATCH_PICKS, BUYING_PRINCIPLES, getProduct } from '../data';
import { AFFILIATE_REL, amazonLink } from '../lib/affiliate';

export const DealsPage: React.FC = () => {
  const eventById = new Map(DEAL_EVENTS.map((e) => [e.id, e]));

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10">
      <SEOHead
        title="Deals Calendar — When to Buy the Bench Gear, Honestly"
        description="The six Amazon sale events that matter for lab gear, what historically gets discounted, and the price-check rules that keep you from fake discounts."
        canonicalPath="/deals"
      />
      <Crumbs trail={[['Deals', '/deals']]} />

      <header className="mt-5 max-w-3xl">
        <p className="kicker kicker--amber">Deals calendar</p>
        <h1 className="h-1 mt-2">Buy at the right week, not the loudest banner</h1>
        <p className="lede mt-4">
          We do not chase ephemeral “lightning deals”. We track the six events a year where lab gear genuinely
          drops — and we show you the 90-day price discipline to verify any discount you see elsewhere.
        </p>
      </header>

      <div className="mt-6"><DisclosureBanner /></div>

      {/* Principles */}
      <section className="mt-8 card p-6" aria-label="Price-check rules">
        <h2 className="h-3 flex items-center gap-2"><ListChecks size={18} aria-hidden="true" /> The five price-check rules</h2>
        <ol className="mt-3 grid gap-2">
          {BUYING_PRINCIPLES.map((rule, i) => (
            <li key={i} className="flex items-start gap-3 text-[0.9rem] leading-relaxed text-[var(--color-ink-soft)]">
              <span className="font-mono-data font-bold text-[var(--color-amber-deep)]">{i + 1}.</span>
              {rule}
            </li>
          ))}
        </ol>
      </section>

      {/* Calendar */}
      <section className="mt-10" aria-label="Amazon sale calendar">
        <p className="kicker">The calendar</p>
        <h2 className="h-2 mt-1.5">Six moments that matter</h2>
        <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {DEAL_EVENTS.map((event) => (
            <article key={event.id} className="card p-5 flex flex-col">
              <span className="chip chip--amber w-fit"><CalendarClock size={11} aria-hidden="true" /> {event.window}</span>
              <h3 className="mt-3 text-lg font-extrabold tracking-tight">{event.name}</h3>
              <p className="mt-1 small text-[var(--color-ink-mute)]"><strong className="text-[var(--color-ink-soft)]">Angle:</strong> {event.angle}</p>
              <p className="mt-2 text-[0.88rem] leading-relaxed text-[var(--color-ink-soft)]"><strong className="text-[var(--color-ink)]">What to expect:</strong> {event.expect}</p>
            </article>
          ))}
        </div>
      </section>

      {/* Watch list */}
      <section className="mt-10" aria-label="Worth watching during sales">
        <p className="kicker">The watch list</p>
        <h2 className="h-2 mt-1.5 flex items-center gap-2"><BadgePercent size={20} aria-hidden="true" /> Picks we watch every sale season</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {WATCH_PICKS.map(({ productId, eventId, note }) => {
            const product = getProduct(productId);
            const event = eventById.get(eventId);
            return (
              <a
                key={`${productId}-${eventId}`}
                href={amazonLink(product.query)}
                target="_blank"
                rel={AFFILIATE_REL}
                className="card card--hover p-5 flex items-center gap-4 group"
                aria-label={`Check ${product.name} price on Amazon (new tab)`}
              >
                <ScoreRing score={product.score} size={56} stroke={6} />
                <span className="min-w-0">
                  <span className="block font-bold leading-snug group-hover:text-[var(--color-signal-deep)] transition-colors">{product.name}</span>
                  <span className="block small text-[var(--color-ink-mute)] mt-0.5">{note}</span>
                  <span className="block small font-mono-data text-[var(--color-amber-deep)] mt-1 uppercase tracking-wide">Best hook: {event?.name}</span>
                </span>
                <ExternalLink size={15} className="ml-auto shrink-0 text-[var(--color-ink-mute)]" aria-hidden="true" />
              </a>
            );
          })}
        </div>
        <p className="small mute mt-4">Watch-list membership is editorial, never paid. A product leaves the list when the discount stops being real — not when sellers ask nicely.</p>
      </section>
    </div>
  );
};
