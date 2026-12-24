import { Link } from 'react-router-dom';

export function PublicHeader() {
  return (
    <header className="lab-legal-header">
      <Link to="/" className="lab-brand" aria-label="clab Build Space home">
        <span className="lab-brand-mark"><img src="/brand/clab-logo-concept-3-icon-mono.svg" alt="" width={20} height={20} /></span>
        <span><strong>clab</strong><small>BUILD SPACE</small></span>
      </Link>
      <nav className="lab-public-nav" aria-label="Public navigation">
        <Link to="/blog">Guides</Link>
        <Link to="/about">About</Link>
        <Link to="/contact">Contact</Link>
      </nav>
      <Link to="/" className="lab-legal-back">Back to workspace</Link>
    </header>
  );
}

export function PublicFooter() {
  return (
    <footer className="lab-public-footer">
      <p>clab Build Space · CatalystLab</p>
      <nav aria-label="Footer navigation">
        <Link to="/blog">Guides</Link>
        <Link to="/about">About</Link>
        <Link to="/contact">Contact</Link>
        <Link to="/privacy">Privacy</Link>
        <Link to="/terms">Terms</Link>
      </nav>
    </footer>
  );
}
