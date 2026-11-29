import React from 'react';
import { Link } from 'react-router-dom';
import { FlaskConical } from 'lucide-react';

const COLUMNS: Array<{ heading: string; links: Array<{ to: string; label: string }> }> = [
  {
    heading: 'Explore',
    links: [
      { to: '/best', label: 'Best Picks (buying guides)' },
      { to: '/reviews', label: 'In-depth reviews' },
      { to: '/kits', label: 'Catalyst Kits' },
      { to: '/projects', label: 'Build-this-weekend projects' },
      { to: '/experiments', label: 'A/B lab experiments' },
      { to: '/deals', label: 'Deals calendar' },
    ],
  },
  {
    heading: 'Learn',
    links: [
      { to: '/methodology', label: 'The Catalyst Score' },
      { to: '/blogs', label: 'The Lab Notebook (blog)' },
      { to: '/about', label: 'About CatalystLab' },
      { to: '/contact', label: 'Contact the bench' },
    ],
  },
  {
    heading: 'Trust',
    links: [
      { to: '/disclosure', label: 'Affiliate disclosure' },
      { to: '/privacy', label: 'Privacy policy' },
      { to: '/terms', label: 'Terms of use' },
      { to: '/cookies', label: 'Cookie policy' },
    ],
  },
];

export const Footer: React.FC = () => {
  const year = new Date().getFullYear();
  return (
    <footer className="on-dark bg-[var(--color-bench)] text-[var(--color-mist)]" aria-labelledby="footer-heading">
      <h2 id="footer-heading" className="sr-only">Site footer</h2>
      <div className="mx-auto max-w-6xl px-4 sm:px-6 pt-14 pb-8">
        <div className="grid gap-10 md:grid-cols-12">
          <div className="md:col-span-4">
            <Link to="/" className="flex items-center gap-2.5" aria-label="CatalystLab — home">
              <span className="grid place-items-center w-9 h-9 rounded-xl bg-[var(--color-amber)]" aria-hidden="true">
                <FlaskConical size={20} strokeWidth={2.25} className="text-[var(--color-on-amber)]" />
              </span>
              <span className="text-lg font-extrabold tracking-tight text-white">CatalystLab</span>
            </Link>
            <p className="mt-4 text-[0.9rem] leading-relaxed text-[var(--color-mist-dim)]">
              Buying guides and scored picks for tools, gadgets and kits for makers, students, remote workers and small labs.
              We measure every product on the bench before we link to it — then we tell you exactly what we found.
            </p>
            <p className="mt-4 font-mono-data text-[0.66rem] uppercase tracking-[0.18em] text-[var(--color-amber)]">
              Test it. Trust it. Buy it.
            </p>
          </div>

          {COLUMNS.map((column) => (
            <nav key={column.heading} className="md:col-span-2" aria-label={column.heading}>
              <h3 className="font-mono-data text-[0.66rem] uppercase tracking-[0.18em] text-[var(--color-mist-dim)]">{column.heading}</h3>
              <ul className="mt-3 space-y-2">
                {column.links.map((link) => (
                  <li key={link.to}>
                    <Link to={link.to} className="text-[0.88rem] text-[var(--color-mist)] hover:text-white hover:underline underline-offset-4 decoration-[var(--color-amber)]">
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <div className="mt-12 border-t border-[var(--color-bench-line)] pt-6 grid gap-4 md:grid-cols-2 md:items-center">
          <p className="text-[0.78rem] leading-relaxed text-[var(--color-mist-dim)]">
            <strong className="text-[var(--color-mist)]">Affiliate disclosure:</strong> As an Amazon Associate,
            CatalystLab earns from qualifying purchases. Amazon prices and availability change constantly — always
            check the live listing. Catalyst Score v1.2 is published and computed in code; until a page carries a
            dated instrumented bench run, scores are editorial estimates from published specifications and category
            research, not readings off our instruments. See /methodology.
          </p>
          <p className="text-[0.78rem] text-[var(--color-mist-dim)] md:text-right">
            © {year} CatalystLab Inc. All rights reserved.<br />
            <a href="mailto:support@catalystlab.tech" className="hover:text-white underline underline-offset-2">support@catalystlab.tech</a>
          </p>
        </div>
      </div>
    </footer>
  );
};
