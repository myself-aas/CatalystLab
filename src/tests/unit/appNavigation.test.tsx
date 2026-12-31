import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App';

const flags = vi.hoisted(() => ({ failBlog: false }));
vi.mock('../../components/MaterialWebLoader', () => ({ MaterialWebLoader: () => null }));
vi.mock('../../lib/supabaseConfig', () => ({ isSupabaseConfigured: () => false, prefersGoogleRedirect: () => false }));
vi.mock('../../pages/WorkspacePage', () => ({ WorkspacePage: () => <><h1>Home destination</h1><Link to="/blog">Open guides</Link></> }));
vi.mock('../../pages/PublicPages', () => ({
  BlogPage: () => { if (flags.failBlog) throw new Error('simulated lazy route failure'); return <h1>Guides destination</h1>; },
  BlogArticlePage: () => <h1>Article destination</h1>,
  AboutPage: () => <h1>About destination</h1>,
  ContactPage: () => <h1>Contact destination</h1>,
}));
vi.mock('../../pages/studio/StudioPage', () => ({ StudioPage: () => <h1>Agent Studio shell</h1> }));

function LocationProbe() {
  const { pathname, search, hash, state } = useLocation();
  return <output data-testid="location">{JSON.stringify({ pathname, search, hash, state })}</output>;
}

function renderApp(path: string, state?: unknown) {
  return render(<MemoryRouter initialEntries={[{ pathname: path.split(/[?#]/)[0], search: path.includes('?') ? `?${path.split('?')[1].split('#')[0]}` : '', hash: path.includes('#') ? `#${path.split('#')[1]}` : '', state }]}><App /><LocationProbe /></MemoryRouter>);
}

beforeEach(() => { flags.failBlog = false; vi.stubGlobal('scrollTo', vi.fn()); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('app navigation', () => {
  it('recovers from a lazy route failure when its recovery link navigates home', async () => {
    flags.failBlog = true;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const preventExpectedError = (event: ErrorEvent) => {
      if (event.error?.cause?.message === 'simulated lazy route failure') event.preventDefault();
    };
    window.addEventListener('error', preventExpectedError);
    try {
      renderApp('/blog');
      await screen.findByRole('heading', { name: 'This page hit a snag' });
      fireEvent.click(screen.getByRole('link', { name: 'Back to Agent Platform' }));
      await screen.findByRole('heading', { name: 'Home destination' });
      expect(screen.queryByRole('heading', { name: 'This page hit a snag' })).not.toBeInTheDocument();
    } finally {
      window.removeEventListener('error', preventExpectedError);
    }
  });

  it('focuses the destination heading after a client-side route change', async () => {
    renderApp('/');
    const link = screen.getByRole('link', { name: 'Open guides' });
    link.focus();
    fireEvent.click(link);
    const heading = await screen.findByRole('heading', { name: 'Guides destination' });
    await waitFor(() => expect(heading).toHaveFocus());
  });

  it('redirects known uppercase paths while preserving search, fragment and state', async () => {
    renderApp('/SIGNUP?source=audit#main-content', { returnTo: '/workspace/project-one' });
    await waitFor(() => expect(JSON.parse(screen.getByTestId('location').textContent!)).toEqual({ pathname: '/signup', search: '?source=audit', hash: '#main-content', state: { returnTo: '/workspace/project-one' } }));
    expect(screen.getByRole('heading', { name: 'Let’s make a first version.' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Public navigation' })).not.toBeInTheDocument();
  });

  it('canonicalizes a known index alias on the client', async () => {
    renderApp('/SIGNUP/INDEX.HTML?source=audit#main-content');
    await waitFor(() => expect(JSON.parse(screen.getByTestId('location').textContent!)).toEqual({ pathname: '/signup', search: '?source=audit', hash: '#main-content', state: null }));
    expect(screen.getByRole('heading', { name: 'Let’s make a first version.' })).toBeInTheDocument();
  });

  it('shows public recovery chrome for an unknown nested lab route', () => {
    renderApp('/workspace/id/extra');
    expect(screen.getByRole('heading', { name: 'This canvas is empty.' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Public navigation' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Footer navigation' })).toBeInTheDocument();
  });

  it('resolves studio routes to the studio shell without public chrome', async () => {
    renderApp('/studio');
    await screen.findByRole('heading', { name: 'Agent Studio shell' });
    expect(screen.queryByRole('navigation', { name: 'Public navigation' })).not.toBeInTheDocument();
  });

  it('resolves a studio agent path to the studio shell', async () => {
    renderApp('/studio/agent-1');
    await screen.findByRole('heading', { name: 'Agent Studio shell' });
  });

  it('shows the not-found page for nested studio paths', () => {
    renderApp('/studio/a/b');
    expect(screen.getByRole('heading', { name: 'This canvas is empty.' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Public navigation' })).toBeInTheDocument();
  });
});
