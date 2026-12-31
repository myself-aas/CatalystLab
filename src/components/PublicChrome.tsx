import { Link, NavLink } from 'react-router-dom';
import { PROJECT_REPOSITORY, SUPPORT_MAILBOX } from '../config/site';
import { AppIcon } from './AppIcon';
import { MobileMenuButton, useMobileMenu } from './MobileMenu';
import { BeamWordmarkFooter } from './ui/beam-wordmark-footer';

export function BrandLockup() {
  return (
    <>
      <span className="workspace-brand-mark"><img src="/brand/clab-mark.svg" alt="" width={20} height={20} /></span>
      <span><strong>clab</strong>{' '}<small>AGENT PLATFORM</small></span>
    </>
  );
}

export function PublicHeader() {
  const menu = useMobileMenu();
  return (
    <header className="workspace-legal-header">
      <Link to="/" className="workspace-brand">
        <BrandLockup />
      </Link>
      <nav ref={menu.navRef} id="workspace-public-navigation" className="workspace-public-nav" aria-label="Public navigation" data-open={menu.open} onClick={menu.closeOnLink} inert={menu.mobile && !menu.open ? true : undefined}>
        <NavLink to="/blog">Guides</NavLink>
        <NavLink to="/about" end>About</NavLink>
        <NavLink to="/contact" end>Contact</NavLink>
      </nav>
      <Link to="/" className="workspace-legal-back">Back to workspace</Link>
      <MobileMenuButton controls="workspace-public-navigation" open={menu.open} buttonRef={menu.buttonRef} onClick={menu.toggle} />
    </header>
  );
}

export function PublicFooter() {
  return (
    <BeamWordmarkFooter
      brand={<Link to="/" className="workspace-brand"><BrandLockup /></Link>}
      description="clab Agent Platform · CatalystLab — private React projects with revisioned autosave and sandboxed live previews."
      columns={[
        {
          label: 'Explore',
          links: (
            <>
              <NavLink to="/blog">Guides</NavLink>
              <NavLink to="/about" end>About</NavLink>
              <NavLink to="/contact" end>Contact</NavLink>
            </>
          ),
        },
        {
          label: 'Legal',
          links: (
            <>
              <NavLink to="/privacy" end>Privacy</NavLink>
              <NavLink to="/terms" end>Terms</NavLink>
            </>
          ),
        },
      ]}
      socials={[
        { label: 'CatalystLab repository on GitHub', href: PROJECT_REPOSITORY, icon: <AppIcon name="github" size={18} />, external: true },
        { label: 'Email CatalystLab support', href: `mailto:${SUPPORT_MAILBOX}`, icon: <AppIcon name="mail" size={18} /> },
      ]}
      copyright={<>© {new Date().getFullYear()} CatalystLab · clab Agent Platform</>}
      footnote="Private projects · Revisioned autosave · Sandboxed live preview"
    />
  );
}
