import React from 'react';
import { Check, Minus, ExternalLink, FlaskConical } from 'lucide-react';
import { getProduct, type Product } from '../../data/catalog';
import { AFFILIATE_REL, amazonLink } from '../../lib/affiliate';
import { ScoreRing } from './ScoreRing';

interface ProductBoxProps {
  productId: string;
  /** "Best Overall" | "Best Budget" | "Best Upgrade" | undefined for plain boxes */
  tag?: string;
  /** Compact layout for kit/project lists. */
  compact?: boolean;
}

/** The buy-box used on every money page: score, price, pros and the Amazon button. */
export const ProductBox: React.FC<ProductBoxProps> = ({ productId, tag, compact = false }) => {
  const product = getProduct(productId);
  const href = amazonLink(product.query);

  return (
    <article className="card card--hover p-5 flex flex-col gap-4" aria-label={`${product.name} — Catalyst Score ${product.score.toFixed(1)}`}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          {tag && <span className="chip chip--amber mb-2 inline-flex">{tag}</span>}
          <h3 className="h-3 leading-snug">{product.name}</h3>
          <p className="small mute mt-1">{product.bestFor}</p>
        </div>
        <div className="shrink-0 text-center">
          <ScoreRing score={product.score} size={compact ? 64 : 76} />
        </div>
      </div>

      {!compact && (
        <ul className="grid sm:grid-cols-2 gap-x-4 gap-y-1.5">
          {product.pros.slice(0, 4).map((pro) => (
            <li key={pro} className="flex items-start gap-1.5 text-[0.83rem] leading-snug text-[var(--color-ink-soft)]">
              <Check size={14} strokeWidth={3} className="mt-0.5 shrink-0 text-[var(--color-pass)]" aria-hidden="true" />
              <span>{pro}</span>
            </li>
          ))}
          {product.cons.slice(0, 2).map((con) => (
            <li key={con} className="flex items-start gap-1.5 text-[0.83rem] leading-snug text-[var(--color-ink-mute)]">
              <Minus size={14} strokeWidth={3} className="mt-0.5 shrink-0 text-[var(--color-fail)]" aria-hidden="true" />
              <span>{con}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 mt-auto pt-1 border-t border-[var(--color-line)]">
        <div>
          <div className="font-mono-data text-xl font-bold tracking-tight">${product.price}</div>
          <div className="small mute">typical street price · check Amazon for live</div>
        </div>
        <a className="btn btn--amber btn--sm" href={href} target="_blank" rel={AFFILIATE_REL} aria-label={`Check ${product.name} price on Amazon (opens in a new tab)`}>
          View on Amazon
          <ExternalLink size={14} aria-hidden="true" />
        </a>
      </div>
      <p className="small mute flex items-start gap-1.5 border-t border-[var(--color-line)] pt-2">
        <FlaskConical size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
        <span>{product.benchNote}</span>
      </p>
    </article>
  );
};

/** Row used inside kit tables and project shopping lists. */
export const KitItemRow: React.FC<{ product: Product; qty: number; note: string }> = ({ product, qty, note }) => (
  <tr>
    <td className="font-medium text-[var(--color-ink)]">{product.name}{qty > 1 ? ` ×${qty}` : ''}</td>
    <td className="num">${product.price}</td>
    <td className="num">{product.score.toFixed(1)}</td>
    <td className="text-[var(--color-ink-soft)]">{note}</td>
    <td>
      <a
        className="btn btn--ghost btn--sm"
        href={amazonLink(product.query)}
        target="_blank"
        rel={AFFILIATE_REL}
        aria-label={`View ${product.name} on Amazon (opens in a new tab)`}
      >
        Amazon
      </a>
    </td>
  </tr>
);
