import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkspaceAuthPanel } from '@/pages/WorkspaceAuthPanel';
import { AuthPage } from '@/pages/AuthPage';
import { PrivacyPage } from '@/pages/PrivacyPage';

vi.mock('@/lib/supabaseConfig', () => ({ isSupabaseConfigured: () => false, prefersGoogleRedirect: () => false }));

const renderLanding = () => render(<MemoryRouter><WorkspaceAuthPanel /></MemoryRouter>);

beforeEach(() => {
  sessionStorage.clear();
  vi.stubGlobal('scrollTo', vi.fn());
});

describe('public workspace landing', () => {
  it('explains the real brief-to-preview workflow', () => {
    renderLanding();
    expect(screen.getByRole('heading', { name: /make the first version/i })).toBeInTheDocument();
    expect(screen.getByText('feel like yours.')).toBeInTheDocument();
    const disclosure = screen.getByText(/not automatically generated into code/i);
    expect(disclosure.closest('form')).toBe(screen.getByRole('button', { name: /start a project/i }).closest('form'));
    expect(screen.getByLabelText(/what are you building/i)).toHaveAttribute('aria-describedby', disclosure.id);
    expect(screen.getByRole('link', { name: 'Conversation demo' })).toHaveAttribute('href', '/chat');
    expect(screen.getByRole('heading', { name: /keep the making part simple/i })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /clab agent platform/i })).toHaveLength(2);
  });

  it('provides one clearly labeled header action for both account modes', () => {
    renderLanding();
    const action = screen.getByRole('link', { name: 'Try now' });
    const header = within(action.closest('header')!);
    expect(action).toHaveAttribute('href', '/login');
    expect(header.getAllByRole('link')).toHaveLength(5);
    expect(header.getByRole('navigation', { name: 'Main navigation' })).toBeInTheDocument();
    expect(header.queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument();
    expect(header.queryByRole('link', { name: 'Create account' })).not.toBeInTheDocument();
  });

  it('provides a mobile disclosure tied to the landing navigation', () => {
    renderLanding();
    const button = screen.getByRole('button', { name: 'Open menu' });
    const nav = screen.getByRole('navigation', { name: 'Main navigation' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveAttribute('aria-controls', nav.id);
    expect(nav).toHaveAttribute('data-open', 'false');
  });

  it('starts sign-up with a selected ready-to-use template', () => {
    renderLanding();
    fireEvent.click(screen.getByRole('button', { name: /calm team analytics dashboard.*use this starter/i }));
    expect(sessionStorage.getItem('clab.pendingBrief')).toBe('A calm analytics dashboard for a small team');
    expect(sessionStorage.getItem('clab.pendingTemplateId')).toBe('team-dashboard');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('retains the brief for project creation after account sign-up', () => {
    renderLanding();
    fireEvent.change(screen.getByLabelText(/what are you building/i), {
      target: { value: 'A neighborhood bakery with an online menu' },
    });
    fireEvent.click(screen.getByRole('button', { name: /start a project/i }));
    expect(sessionStorage.getItem('clab.pendingBrief')).toBe('A neighborhood bakery with an online menu');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps an unsent brief when the same-page brand is clicked', () => {
    renderLanding();
    const brief = screen.getByLabelText(/what are you building/i);
    fireEvent.change(brief, { target: { value: 'Keep this draft' } });
    fireEvent.click(screen.getAllByRole('link', { name: /clab agent platform/i })[0]);
    expect(screen.getByLabelText(/what are you building/i)).toBe(brief);
    expect(brief).toHaveValue('Keep this draft');
  });

  it('provides separate linkable login and account creation pages', () => {
    const { unmount } = render(<MemoryRouter initialEntries={['/login']}><AuthPage /></MemoryRouter>);
    expect(screen.getByRole('heading', { name: /welcome back/i })).toBeInTheDocument();
    expect(screen.getAllByRole('link').some((link) => link.getAttribute('href') === '/signup')).toBe(true);
    unmount();
    render(<MemoryRouter initialEntries={['/signup']}><AuthPage /></MemoryRouter>);
    expect(screen.getByRole('heading', { name: /let’s make a first version/i })).toBeInTheDocument();
    expect(screen.getAllByRole('link').some((link) => link.getAttribute('href') === '/login')).toBe(true);
  });

  it('documents Supabase bearer auth and local draft recovery accurately', () => {
    render(<MemoryRouter><PrivacyPage /></MemoryRouter>);
    expect(screen.getByText(/does not use a CatalystLab session cookie/i)).toBeInTheDocument();
    expect(screen.getByText(/local browser storage may retain unsaved project names/i)).toBeInTheDocument();
  });

  it('shows Google and GitHub provider options on the dedicated sign-in page', () => {
    render(<MemoryRouter initialEntries={['/login']}><AuthPage /></MemoryRouter>);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /welcome back/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /continue with google/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /continue with github/i })).toBeInTheDocument();
  });

  it.each(['/login', '/signup'])('explains unavailable account services without exposing configuration details on %s', (path) => {
    render(<MemoryRouter initialEntries={[path]}><AuthPage /></MemoryRouter>);
    const google = screen.getByRole('button', { name: 'Continue with Google' });
    const github = screen.getByRole('button', { name: 'Continue with GitHub' });
    expect(google).toBeDisabled();
    expect(google).toHaveAttribute('aria-describedby', 'workspace-auth-unavailable');
    expect(github).toBeDisabled();
    expect(github).toHaveAttribute('aria-describedby', 'workspace-auth-unavailable');
    expect(screen.getByRole('status')).toHaveTextContent('Account services are temporarily unavailable');
    expect(screen.getByRole('link', { name: 'Contact support' })).toHaveAttribute('href', '/contact');
    expect(document.querySelector('md-filled-button')).toHaveAttribute('disabled');
    const emailCode = screen.getByRole('button', { name: 'Continue with email code' });
    expect(emailCode).toBeDisabled();
    expect(emailCode).toHaveAttribute('aria-describedby', 'workspace-auth-unavailable');
    expect(screen.queryByText(/Supabase project configuration/i)).not.toBeInTheDocument();
  });
});
