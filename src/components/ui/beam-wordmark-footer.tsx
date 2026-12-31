import type { MouseEvent, ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface BeamWordmarkFooterColumn {
  label: string;
  /** Link elements supplied by the caller (React Router NavLink/Link, anchors, etc.). */
  links: ReactNode;
}

export interface BeamWordmarkFooterSocial {
  label: string;
  href: string;
  icon: ReactNode;
  external?: boolean;
}

export interface BeamWordmarkFooterProps {
  /** Brand lockup rendered above the description. Pass a router Link to keep SPA navigation. */
  brand?: ReactNode;
  description?: ReactNode;
  columns?: BeamWordmarkFooterColumn[];
  socials?: BeamWordmarkFooterSocial[];
  copyright?: ReactNode;
  footnote?: ReactNode;
  wordmark?: string;
  navLabel?: string;
  className?: string;
}

/**
 * Light Beam Footer with Giant Wordmark (21st.dev: kedhareswer/beam-wordmark-footer),
 * refitted to the CatalystLab bench/amber/mist tokens defined in src/index.css and
 * src/pages/workspace.css. The beam/glow layers are decorative and pointer-transparent; link
 * columns are caller-supplied so React Router state (for example NavLink aria-current)
 * is preserved. The giant wordmark is aria-hidden because the brand lockup above it
 * already names the site.
 */
export function BeamWordmarkFooter({
  brand,
  description = 'Private React projects with revisioned autosave and sandboxed live previews.',
  columns = [],
  socials = [],
  copyright,
  footnote,
  wordmark = 'catalystlab',
  navLabel = 'Footer navigation',
  className,
}: BeamWordmarkFooterProps) {
  const handlePointerMove = (event: MouseEvent<HTMLElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = ((event.clientX - rect.left) / rect.width) * 100;
    const y = ((event.clientY - rect.top) / rect.height) * 100;
    event.currentTarget.style.setProperty('--beam-x', `${x.toFixed(2)}%`);
    event.currentTarget.style.setProperty('--beam-y', `${y.toFixed(2)}%`);
  };

  return (
    <footer className={cn('beam-wordmark-footer', className)} onMouseMove={handlePointerMove}>
      <div className="beam-wordmark-footer__glow" aria-hidden="true" />
      <div className="beam-wordmark-footer__beam" aria-hidden="true" />
      <div className="beam-wordmark-footer__inner">
        <div className="beam-wordmark-footer__top">
          <div className="beam-wordmark-footer__intro">
            {brand}
            {description ? <p className="beam-wordmark-footer__description">{description}</p> : null}
            {socials.length > 0 ? (
              <div className="beam-wordmark-footer__socials">
                {socials.map((social) => (
                  <a
                    key={social.label}
                    href={social.href}
                    aria-label={social.label}
                    className="beam-wordmark-footer__social"
                    {...(social.external ? { target: '_blank', rel: 'noreferrer' } : {})}
                  >
                    {social.icon}
                  </a>
                ))}
              </div>
            ) : null}
          </div>

          {columns.length > 0 ? (
            <nav aria-label={navLabel} className="beam-wordmark-footer__nav">
              {columns.map((column) => (
                <div key={column.label} className="beam-wordmark-footer__column">
                  <p className="beam-wordmark-footer__column-title">{column.label}</p>
                  <div className="beam-wordmark-footer__links">{column.links}</div>
                </div>
              ))}
            </nav>
          ) : null}
        </div>

        <div className="beam-wordmark-footer__meta">
          <p>{copyright ?? `© ${new Date().getFullYear()} CatalystLab`}</p>
          {footnote ? <p>{footnote}</p> : null}
        </div>
      </div>
      <div className="beam-wordmark-footer__wordmark" aria-hidden="true">{wordmark}</div>
    </footer>
  );
}

export default BeamWordmarkFooter;
