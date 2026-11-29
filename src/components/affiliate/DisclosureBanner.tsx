import React from 'react';
import { Info, ExternalLink } from 'lucide-react';
import { Link } from 'react-router-dom';

/** Affiliate disclosure required near the top of every monetized page (FTC + Associates). */
export const DisclosureBanner: React.FC = () => (
  <aside className="disclosure" role="note" aria-label="Affiliate disclosure">
    <Info size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
    <span>
      <strong>As an Amazon Associate, CatalystLab.tech earns from qualifying purchases.</strong>{' '}
      This helps support our testing at no extra cost to you. Links marked “View on Amazon” are paid
      affiliate links; every score is an editorial estimate from published specs and third-party research,
      never pay-to-play.{' '}
      <Link to="/disclosure" className="underline underline-offset-2 font-semibold inline-flex items-center gap-0.5">
        Full disclosure <ExternalLink size={11} aria-hidden="true" />
      </Link>
    </span>
  </aside>
);
