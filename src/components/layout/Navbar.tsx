import React, { useState, useEffect } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { FlaskConical, Menu, X, ArrowRight } from 'lucide-react';

const NAV_LINKS = [
  { to: '/best', label: 'Best Picks' },
  { to: '/reviews', label: 'Reviews' },
  { to: '/kits', label: 'Catalyst Kits' },
  { to: '/projects', label: 'Projects' },
  { to: '/experiments', label: 'Experiments' },
  { to: '/deals', label: 'Deals' },
  { to: '/lab', label: 'Build in the Lab' },
];

export const Logo: React.FC<{ onDark?: boolean }> = ({ onDark = false }) => (
  <Link to="/" className="flex items-center gap-2.5 shrink-0" aria-label="CatalystLab — home">
    <span
      className="grid place-items-center w-9 h-9 rounded-xl bg-[var(--color-amber)] shadow-[inset_0_-2px_0_rgba(0,0,0,0.18)]"
      aria-hidden="true"
    >
      <FlaskConical size={20} strokeWidth={2.25} className="text-[var(--color-on-amber)]" />
    </span>
    <span className="leading-none">
      <span className={`block text-[1.05rem] font-extrabold tracking-tight ${onDark ? 'text-white' : 'text-[var(--color-ink)]'}`}>
        CatalystLab
      </span>
      <span className={`block mt-0.5 font-mono-data text-[0.56rem] uppercase tracking-[0.18em] ${onDark ? 'text-[var(--color-mist-dim)]' : 'text-[var(--color-ink-mute)]'}`}>
        Test it. Trust it. Buy it.
      </span>
    </span>
  </Link>
);

export const Navbar: React.FC = () => {
  const [open, setOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <header className="sticky top-0 z-40">
      {/* Slim affiliate notice — visible on every page, per FTC guidance. */}
      <div className="bg-[var(--color-on-amber)] text-[var(--color-amber)] text-center">
        <p className="mx-auto max-w-6xl px-4 py-1 text-[0.68rem] leading-tight font-mono-data tracking-wide">
          Amazon Associate — we earn from qualifying purchases.{' '}
          <Link to="/disclosure" className="underline underline-offset-2 hover:text-white">
            How we make money
          </Link>
        </p>
      </div>

      <div className="bg-[var(--color-paper)]/90 backdrop-blur-md border-b border-[var(--color-line)]">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Logo />

          <nav className="hidden lg:flex items-center gap-1" aria-label="Primary">
            {NAV_LINKS.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                className={({ isActive }) =>
                  `px-3 py-2 rounded-full text-[0.86rem] font-semibold transition-colors ${
                    isActive
                      ? 'bg-[var(--color-ink)] text-white'
                      : 'text-[var(--color-ink-soft)] hover:text-[var(--color-ink)] hover:bg-[var(--color-paper-deep)]'
                  }`
                }
              >
                {link.label}
              </NavLink>
            ))}
          </nav>

          <Link
            to="/methodology"
            className="hidden md:inline-flex items-center gap-1.5 text-[0.8rem] font-bold text-[var(--color-signal-deep)] hover:gap-2.5 transition-all"
          >
            How we score <ArrowRight size={14} aria-hidden="true" />
          </Link>

          <button
            type="button"
            className="lg:hidden p-2 -mr-2 text-[var(--color-ink)]"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-controls="mobile-nav"
            aria-label={open ? 'Close menu' : 'Open menu'}
          >
            {open ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>

        {open && (
          <div id="mobile-nav" className="lg:hidden border-t border-[var(--color-line)] bg-[var(--color-paper)]">
            <nav className="mx-auto max-w-6xl px-4 py-3 grid grid-cols-2 gap-1" aria-label="Mobile">
              {NAV_LINKS.map((link) => (
                <NavLink
                  key={link.to}
                  to={link.to}
                  className={({ isActive }) =>
                    `px-4 py-3 rounded-xl font-semibold text-[0.95rem] ${
                      isActive ? 'bg-[var(--color-ink)] text-white' : 'text-[var(--color-ink-soft)] bg-[var(--color-paper-deep)]'
                    }`
                  }
                >
                  {link.label}
                </NavLink>
              ))}
              <Link to="/methodology" className="px-4 py-3 rounded-xl font-semibold text-[0.95rem] text-[var(--color-signal-deep)] bg-[var(--color-signal-soft)]">
                How we score
              </Link>
              <Link to="/about" className="px-4 py-3 rounded-xl font-semibold text-[0.95rem] text-[var(--color-ink-soft)] bg-[var(--color-paper-deep)]">
                About us
              </Link>
            </nav>
          </div>
        )}
      </div>
    </header>
  );
};
