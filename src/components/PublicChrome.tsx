import { Link, NavLink } from 'react-router-dom';
import { MobileMenuButton, useMobileMenu } from './MobileMenu';

export function PublicHeader() {
  const menu = useMobileMenu();
  return (
    <header className="lab-legal-header">
      <Link to="/" className="lab-brand">
        <span className="lab-brand-mark"><img src="/brand/clab-logo-concept-3-icon-mono.svg" alt="" width={20} height={20} /></span>
        <span><strong>clab</strong>{' '}<small>BUILD SPACE</small></span>
      </Link>
      <nav ref={menu.navRef} id="lab-public-navigation" className="lab-public-nav" aria-label="Public navigation" data-open={menu.open} onClick={menu.closeOnLink} inert={menu.mobile && !menu.open ? true : undefined}>
        <NavLink to="/blog">Guides</NavLink>
        <NavLink to="/about" end>About</NavLink>
        <NavLink to="/contact" end>Contact</NavLink>
      </nav>
      <Link to="/" className="lab-legal-back">Back to workspace</Link>
      <MobileMenuButton controls="lab-public-navigation" open={menu.open} buttonRef={menu.buttonRef} onClick={menu.toggle} />
    </header>
  );
}

export function PublicFooter() {
  return (
    <footer className="lab-public-footer">
      <p>clab Build Space · CatalystLab</p>
      <nav aria-label="Footer navigation">
        <NavLink to="/blog">Guides</NavLink>
        <NavLink to="/about" end>About</NavLink>
        <NavLink to="/contact" end>Contact</NavLink>
        <NavLink to="/privacy" end>Privacy</NavLink>
        <NavLink to="/terms" end>Terms</NavLink>
      </nav>
    </footer>
  );
}
