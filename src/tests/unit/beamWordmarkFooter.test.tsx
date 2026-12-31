import { fireEvent, render, screen } from '@testing-library/react';
import { Link, MemoryRouter, NavLink } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { PublicFooter } from '../../components/PublicChrome';
import { BeamWordmarkFooter } from '../../components/ui/beam-wordmark-footer';

describe('BeamWordmarkFooter', () => {
  it('renders caller-supplied router links with current-page state preserved', () => {
    render(
      <MemoryRouter initialEntries={['/privacy']}>
        <BeamWordmarkFooter
          brand={<Link to="/" className="workspace-brand">clab</Link>}
          columns={[{
            label: 'Legal',
            links: (
              <>
                <NavLink to="/privacy" end>Privacy</NavLink>
                <NavLink to="/terms" end>Terms</NavLink>
              </>
            ),
          }]}
          socials={[{ label: 'Example on GitHub', href: 'https://example.com/repo', icon: <span>G</span>, external: true }]}
          copyright="© 2026 Example"
        />
      </MemoryRouter>,
    );

    expect(screen.getByRole('navigation', { name: 'Footer navigation' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Privacy' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy');
    expect(screen.getByRole('link', { name: 'Example on GitHub' })).toHaveAttribute('target', '_blank');
    expect(screen.getByRole('link', { name: 'Example on GitHub' })).toHaveAttribute('rel', 'noreferrer');
    expect(screen.getByText('Legal')).toBeInTheDocument();
    // Column labels are styled paragraphs, not headings: an <h3> here breaks axe heading-order on pages without an <h2> (e.g. 404).
    expect(screen.queryByRole('heading', { name: 'Legal' })).not.toBeInTheDocument();
  });

  it('keeps the giant wordmark decorative and updates pointer glow variables', () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/']}>
        <BeamWordmarkFooter wordmark="catalystlab" />
      </MemoryRouter>,
    );
    const footer = container.querySelector('footer.beam-wordmark-footer') as HTMLElement;
    const wordmark = container.querySelector('.beam-wordmark-footer__wordmark');
    expect(wordmark).toHaveAttribute('aria-hidden', 'true');
    expect(wordmark).toHaveTextContent('catalystlab');

    vi.spyOn(footer, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, top: 0, left: 0, bottom: 100, right: 200, width: 200, height: 100, toJSON: () => ({}),
    } as DOMRect);
    fireEvent.mouseMove(footer, { clientX: 50, clientY: 25 });
    expect(footer.style.getPropertyValue('--beam-x')).toBe('25.00%');
    expect(footer.style.getPropertyValue('--beam-y')).toBe('25.00%');
  });

  it('powers the public footer with CatalystLab links and contact destinations', () => {
    render(<MemoryRouter initialEntries={['/about']}><PublicFooter /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'About' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'CatalystLab repository on GitHub' })).toHaveAttribute('href', 'https://github.com/myself-aas/CatalystLab');
    expect(screen.getByRole('link', { name: 'Email CatalystLab support' })).toHaveAttribute('href', 'mailto:support@catalystlab.tech');
    expect(screen.getByText(/© \d{4} CatalystLab · clab Agent Platform/)).toBeInTheDocument();
  });
});
