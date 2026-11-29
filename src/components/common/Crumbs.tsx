import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';

/** Plain breadcrumb: Home › Section › Current. */
export const Crumbs: React.FC<{ trail: ReadonlyArray<readonly [string, string]> }> = ({ trail }) => (
  <nav aria-label="Breadcrumb" className="text-[0.78rem] font-mono-data text-[var(--color-ink-mute)]">
    <ol className="flex flex-wrap items-center gap-1.5">
      <li>
        <Link to="/" className="hover:text-[var(--color-ink)] underline-offset-2 hover:underline">Home</Link>
      </li>
      {trail.map(([label, to], index) => {
        const last = index === trail.length - 1;
        return (
          <li key={`${label}-${index}`} className="flex items-center gap-1.5">
            <ChevronRight size={12} aria-hidden="true" />
            {last ? (
              <span aria-current="page" className="text-[var(--color-ink)]">{label}</span>
            ) : (
              <Link to={to} className="hover:text-[var(--color-ink)] underline-offset-2 hover:underline">{label}</Link>
            )}
          </li>
        );
      })}
    </ol>
  </nav>
);
