import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

/**
 * Slim authenticated status footer: environment/mode status plus the
 * standard legal links. Used on the workspace home and studio surfaces.
 */
export function StatusFooter({ status, children }: { status: string; children?: ReactNode }) {
  return (
    <footer className="workspace-status-footer">
      <span className="workspace-status-footer-status">{status}</span>
      {children}
      <nav className="workspace-status-footer-links" aria-label="Footer">
        <Link to="/privacy">Privacy</Link>
        <Link to="/terms">Terms</Link>
      </nav>
    </footer>
  );
}
