import React from 'react';
import { ExternalLink } from 'lucide-react';
import { getProduct } from '../../data/catalog';
import { AFFILIATE_REL, amazonLink } from '../../lib/affiliate';
import { ScoreRing } from './ScoreRing';

interface ComparisonTableProps {
  productIds: string[];
  caption: string;
}

/** Side-by-side money table: score, price and a direct Amazon path per row. */
export const ComparisonTable: React.FC<ComparisonTableProps> = ({ productIds, caption }) => (
  <div className="card overflow-hidden">
    <div className="overflow-x-auto">
      <table className="spec-table">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Product</th>
            <th scope="col">Catalyst Score</th>
            <th scope="col">Typical price</th>
            <th scope="col">Best for</th>
            <th scope="col"><span className="sr-only">Link</span></th>
          </tr>
        </thead>
        <tbody>
          {productIds.map((id) => {
            const p = getProduct(id);
            return (
              <tr key={id}>
                <th scope="row" className="font-semibold text-[var(--color-ink)] max-w-[16rem]">
                  {p.name}
                </th>
                <td>
                  <div className="flex items-center gap-2">
                    <ScoreRing score={p.score} size={40} stroke={5} />
                    <span className="num font-bold">{p.score.toFixed(1)}</span>
                  </div>
                </td>
                <td className="num">${p.price}</td>
                <td className="max-w-[20rem] text-[var(--color-ink-soft)]">{p.bestFor}</td>
                <td>
                  <a
                    className="btn btn--ghost btn--sm"
                    href={amazonLink(p.query)}
                    target="_blank"
                    rel={AFFILIATE_REL}
                    aria-label={`View ${p.name} on Amazon (new tab)`}
                  >
                    Amazon <ExternalLink size={12} aria-hidden="true" />
                  </a>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
    <p className="small mute px-4 py-2 border-t border-[var(--color-line)] bg-[var(--color-paper)]">
      Prices are typical street prices at time of writing and change constantly — every button opens a live Amazon search.
    </p>
  </div>
);
