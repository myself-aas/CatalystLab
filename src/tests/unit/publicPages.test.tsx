import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { PUBLIC_ARTICLES } from '../../content/publicArticles';
import { BlogArticlePage, BlogPage, AboutPage, ContactPage } from '../../pages/PublicPages';
import { PrivacyPage } from '../../pages/PrivacyPage';
import { TermsPage } from '../../pages/TermsPage';
import { WorkspaceAuthPanel } from '../../pages/WorkspaceAuthPanel';
import { PublicFooter, PublicHeader } from '../../components/PublicChrome';

function page(content: ReactNode, path = '/') {
  return render(<MemoryRouter initialEntries={[path]}>{content}</MemoryRouter>);
}

describe('public product guides and trust pages', () => {
  it('links every substantive guide from the index and explains current support', () => {
    page(<BlogPage />, '/blog');
    expect(screen.getByRole('heading', { level: 1, name: /make the next version better/i })).toBeInTheDocument();
    for (const article of PUBLIC_ARTICLES) {
      expect(screen.getAllByRole('link', { name: article.title }).length).toBeGreaterThan(0);
      expect(screen.getByRole('link', { name: article.title }).getAttribute('href')).toBe(`/blog/${article.slug}`);
      expect(article.sections.length).toBeGreaterThanOrEqual(5);
      expect(article.sections.flatMap((section) => section.paragraphs).join(' ').split(/\s+/).length).toBeGreaterThan(450);
    }
    expect(screen.getByText(/Next.js and Angular are not available yet/i)).toBeInTheDocument();
  });

  it('renders the article with an actual slug, related links and product-specific instructions', () => {
    page(<Routes><Route path="/blog/:slug" element={<BlogArticlePage />} /></Routes>, '/blog/visual-inspector');
    expect(screen.getByRole('heading', { level: 1, name: /edit React styles visually/i })).toBeInTheDocument();
    expect(screen.getByText(/not a general-purpose selector/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /build your first React project/i })).toHaveAttribute('href', '/blog/first-react-project');
  });

  it('provides discoverable About, Contact, Privacy and Terms navigation', () => {
    page(<><PublicHeader /><PublicFooter /></>);
    expect(screen.getAllByRole('link', { name: 'Guides' }).length).toBe(2);
    expect(screen.getAllByRole('link', { name: 'About' }).length).toBe(2);
    expect(screen.getAllByRole('link', { name: 'Contact' }).length).toBe(2);
    expect(screen.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy');
    expect(screen.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms');
  });

  it('marks current public navigation and keeps Guides active for article routes', () => {
    const first = page(<><PublicHeader /><PublicFooter /></>, '/blog/visual-inspector');
    for (const link of screen.getAllByRole('link', { name: 'Guides' })) expect(link).toHaveAttribute('aria-current', 'page');
    for (const link of screen.getAllByRole('link', { name: 'About' })) expect(link).not.toHaveAttribute('aria-current');
    first.unmount();
    const second = page(<><PublicHeader /><PublicFooter /></>, '/privacy');
    expect(screen.getByRole('link', { name: 'Privacy' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Terms' })).not.toHaveAttribute('aria-current');
    second.unmount();
    page(<><PublicHeader /><PublicFooter /></>, '/about/extra');
    for (const link of screen.getAllByRole('link', { name: 'About' })) expect(link).not.toHaveAttribute('aria-current');
  });

  it('identifies the maintainer and provides real contact destinations', () => {
    const { unmount } = page(<AboutPage />, '/about');
    expect(screen.getByText(/Ashif Ahmed Shuvo/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /github.com\/myself-aas\/CatalystLab/i })).toHaveAttribute('href', 'https://github.com/myself-aas/CatalystLab');
    unmount();
    page(<ContactPage />, '/contact');
    expect(screen.getByRole('link', { name: 'support@catalystlab.tech' })).toHaveAttribute('href', 'mailto:support@catalystlab.tech');
    expect(screen.getByRole('link', { name: 'legal@catalystlab.tech' })).toHaveAttribute('href', 'mailto:legal@catalystlab.tech');
  });

  it('discloses future ad technology without claiming ads are active', () => {
    page(<PrivacyPage />, '/privacy');
    expect(screen.getByText(/do not currently load Google AdSense/i)).toBeInTheDocument();
    expect(screen.getByText(/web beacons or similar identifiers/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /how Google uses information/i })).toHaveAttribute('href', 'https://www.google.com/policies/privacy/partners/');
    expect(screen.getByRole('link', { name: /Google ad settings/i })).toHaveAttribute('href', 'https://adssettings.google.com/');
  });

  it('indexes public trust pages and provides public links from the landing', () => {
    const { unmount } = page(<TermsPage />, '/terms');
    expect(document.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'index, follow');
    expect(document.querySelector('link[rel="canonical"]')).toHaveAttribute('href', 'https://www.catalystlab.tech/terms');
    unmount();
    page(<WorkspaceAuthPanel />);
    expect(screen.getByRole('heading', { name: /learn the workbench/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /browse all guides/i })).toHaveAttribute('href', '/blog');
  });
});
