import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { User } from '@supabase/auth-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthPage } from '../../pages/AuthPage';
import { WorkspaceAuthPanel } from '../../pages/WorkspaceAuthPanel';
import { googleRedirectDestination, oauthRedirectDestination, oauthRedirectProvider, rememberGoogleRedirectDestination, rememberOAuthRedirectDestination } from '../../pages/workspaceNavigation';
import { prefersGoogleRedirect } from '../../lib/supabaseConfig';
import { completeAuthRedirect, notifyAuthPopup, redirectToOAuthProvider, requestPasswordReset, resendSignupConfirmation, sendEmailOtp, signInWithEmail, signInWithOAuthProvider, signOutSupabase, signUpWithEmail, subscribeSupabaseAuth, updatePassword, verifyEmailOtp } from '../../lib/supabase';

vi.mock('../../lib/supabaseConfig', () => ({ isSupabaseConfigured: () => true, prefersGoogleRedirect: vi.fn() }));
vi.mock('../../lib/supabase', () => ({
  subscribeSupabaseAuth: vi.fn(), signInWithEmail: vi.fn(), signUpWithEmail: vi.fn(), signInWithOAuthProvider: vi.fn(),
  redirectToOAuthProvider: vi.fn(), completeAuthRedirect: vi.fn(), notifyAuthPopup: vi.fn(),
  requestPasswordReset: vi.fn(), resendSignupConfirmation: vi.fn(), updatePassword: vi.fn(), signOutSupabase: vi.fn(),
  sendEmailOtp: vi.fn(), verifyEmailOtp: vi.fn(),
  shouldRedirectOAuthSignIn: (error: unknown) => typeof error === 'object' && error !== null && 'code' in error && ['popup_blocked', 'operation_not_supported', 'web_storage_unsupported'].includes(String(error.code)),
  describeSupabaseAuthError: () => 'Sign-in failed',
}));

const subscribe = vi.mocked(subscribeSupabaseAuth);
const email = vi.mocked(signInWithEmail);
const signup = vi.mocked(signUpWithEmail);
const oauth = vi.mocked(signInWithOAuthProvider);
const redirect = vi.mocked(redirectToOAuthProvider);
const redirectResult = vi.mocked(completeAuthRedirect);
const prefersRedirect = vi.mocked(prefersGoogleRedirect);
const popup = { close: vi.fn() } as unknown as Window;

function renderAuth(path = '/login') {
  return render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/" element={<p>Home destination</p>} /><Route path="/login" element={<AuthPage />} /><Route path="/signup" element={<AuthPage />} /><Route path="/workspace" element={<p>Workspace destination</p>} /></Routes></MemoryRouter>);
}

function input(name: string, value: string) {
  const field = document.querySelector(`[name="${name}"]`)!;
  Object.defineProperty(field, 'value', { configurable: true, writable: true, value });
  fireEvent.input(field);
}

function advanceToPassword() {
  fireEvent.submit(document.querySelector('form.workspace-auth-form')!);
}

function LocationProbe() {
  const { pathname, state } = useLocation();
  return <output data-testid="location">{JSON.stringify({ pathname, state })}</output>;
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  subscribe.mockImplementation((listener) => { listener(null); return () => undefined; });
  email.mockResolvedValue(undefined);
  signup.mockResolvedValue('signed-in');
  oauth.mockResolvedValue(undefined);
  redirect.mockResolvedValue(undefined);
  redirectResult.mockResolvedValue(null);
  vi.mocked(requestPasswordReset).mockResolvedValue(undefined);
  vi.mocked(resendSignupConfirmation).mockResolvedValue(undefined);
  vi.mocked(updatePassword).mockResolvedValue(undefined);
  vi.mocked(signOutSupabase).mockResolvedValue(undefined);
  vi.mocked(sendEmailOtp).mockResolvedValue(undefined);
  vi.mocked(verifyEmailOtp).mockResolvedValue(undefined);
  prefersRedirect.mockReturnValue(false);
  vi.spyOn(window, 'open').mockReturnValue(popup);
  vi.stubGlobal('scrollTo', vi.fn());
});

describe('authentication routing', () => {
  it('redirects successful email sign-in to the workspace', async () => {
    renderAuth();
    input('email', 'person@example.com');
    advanceToPassword();
    input('password', 'password123');
    fireEvent.submit(document.querySelector('form.workspace-auth-form')!);
    await waitFor(() => expect(screen.getByText('Workspace destination')).toBeInTheDocument());
    expect(email).toHaveBeenCalledWith('person@example.com', 'password123');
  });

  it('keeps signup open when Supabase requires email confirmation', async () => {
    signup.mockResolvedValue('confirmation-required');
    renderAuth('/signup');
    expect(document.querySelector('[name="name"]')).not.toBeInTheDocument();
    input('email', 'person@example.com');
    advanceToPassword();
    input('password', 'password123');
    fireEvent.submit(document.querySelector('form.workspace-auth-form')!);
    const confirmationHeading = await screen.findByRole('heading', { name: 'Check your email.' });
    // Focus lands in a post-mount effect; findByRole alone races it.
    await waitFor(() => expect(confirmationHeading).toHaveFocus());
    expect(screen.getByText('person@example.com')).toBeInTheDocument();
    expect(screen.getByText(/spam or junk folder/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Resend confirmation email' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Use a different email' })).toBeEnabled();
    expect(screen.queryByText('Workspace destination')).not.toBeInTheDocument();
  });

  it('validates only essential fields, focuses the first error and keeps typed values', async () => {
    renderAuth('/signup');
    const emailField = document.querySelector<HTMLElement>('[name="email"]')!;
    const emailFocus = vi.spyOn(emailField, 'focus');
    // Contact step: only the email field is shown until it validates.
    expect(document.querySelectorAll('.workspace-auth-form md-outlined-text-field')).toHaveLength(1);
    expect(document.querySelector('[name="password"]')).not.toBeInTheDocument();
    expect(emailField).toHaveAttribute('autocomplete', 'email');
    expect(emailField).toHaveAttribute('inputmode', 'email');
    advanceToPassword();
    expect(emailFocus).toHaveBeenCalled();
    expect(emailField).toHaveAttribute('error-text', 'Enter your email address.');
    expect(signup).not.toHaveBeenCalled();
    input('email', 'wrong');
    advanceToPassword();
    expect(emailField).toHaveAttribute('error-text', 'Enter a valid email address, like name@example.com.');
    expect(document.querySelector('[name="password"]')).not.toBeInTheDocument();
    input('email', 'person@example.com');
    advanceToPassword();
    const passwordField = document.querySelector<HTMLElement>('[name="password"]')!;
    const passwordFocus = vi.spyOn(passwordField, 'focus');
    expect(passwordField).toHaveAttribute('autocomplete', 'new-password');
    expect(passwordField).toHaveAttribute('minlength', '8');
    expect(passwordField).toHaveAttribute('supporting-text', 'At least 8 characters. A passphrase works well.');
    expect(screen.getByText('At least 8 characters')).toBeInTheDocument();
    fireEvent.submit(document.querySelector('form.workspace-auth-form')!);
    expect(passwordFocus).toHaveBeenCalled();
    expect(passwordField).toHaveAttribute('error-text', 'Enter your password.');
    expect(signup).not.toHaveBeenCalled();
    input('password', 'short');
    fireEvent.submit(document.querySelector('form.workspace-auth-form')!);
    expect(passwordField).toHaveAttribute('error-text', 'Use at least 8 characters for your password.');
    expect((passwordField as HTMLElement & { value: string }).value).toBe('short');
  });

  it('suggests a common email typo without silently changing it', () => {
    renderAuth('/signup');
    const field = document.querySelector<HTMLElement>('[name="email"]')!;
    input('email', 'person@gmial.com');
    fireEvent.focusOut(field);
    const suggestion = screen.getByRole('button', { name: 'Use person@gmail.com' });
    expect((field as HTMLElement & { value: string }).value).toBe('person@gmial.com');
    fireEvent.click(suggestion);
    expect((field as HTMLElement & { value: string }).value).toBe('person@gmail.com');
    expect(screen.queryByRole('button', { name: 'Use person@gmail.com' })).not.toBeInTheDocument();
  });

  it('sends an email code and signs in from the code step without a password', async () => {
    const authEvents: string[] = [];
    const collect = (event: Event) => { authEvents.push(JSON.stringify((event as CustomEvent).detail)); };
    window.addEventListener('catalystlab:auth-flow', collect);
    renderAuth('/login');
    input('email', 'person@example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Continue with email code' }));
    await waitFor(() => expect(sendEmailOtp).toHaveBeenCalledWith('person@example.com', '/workspace'));
    expect(await screen.findByRole('heading', { name: 'Enter your code' })).toBeInTheDocument();
    expect(screen.getByText(/if that email can sign in/i)).toBeInTheDocument();
    expect(document.querySelector('[name="password"]')).not.toBeInTheDocument();
    fireEvent.paste(screen.getByLabelText('Code digit 1 of 8'), { clipboardData: { getData: () => '12345678' } });
    await waitFor(() => expect(screen.getByText('Workspace destination')).toBeInTheDocument());
    expect(verifyEmailOtp).toHaveBeenCalledWith('person@example.com', '12345678');
    expect(email).not.toHaveBeenCalled();
    window.removeEventListener('catalystlab:auth-flow', collect);
    expect(authEvents.join(' ')).not.toContain('12345678');
    expect(authEvents.join(' ')).not.toContain('person@example.com');
  });

  it('shows a described error when the email code cannot be sent', async () => {
    vi.mocked(sendEmailOtp).mockRejectedValue({ code: 'over_email_send_rate_limit' });
    renderAuth('/signup');
    input('email', 'person@example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Continue with email code' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Sign-in failed');
    expect(screen.getByRole('heading', { name: 'Let’s make a first version.' })).toBeInTheDocument();
    expect(verifyEmailOtp).not.toHaveBeenCalled();
  });

  it('shows a recoverable error for an expired magic link and offers a fresh code', async () => {
    redirectResult.mockRejectedValue({ code: 'otp_expired' });
    renderAuth('/login?token_hash=expired-magic-hash&type=email');
    expect(await screen.findByRole('alert')).toHaveTextContent('Sign-in failed');
    expect(screen.getByRole('heading', { name: 'Welcome back.' })).toBeInTheDocument();
    expect(screen.queryByText('Workspace destination')).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain('expired-magic-hash');
    expect(screen.getByRole('button', { name: 'Continue with email code' })).toBeEnabled();
  });

  it('ignores repeated email-code submissions while a send is in flight', async () => {
    vi.mocked(sendEmailOtp).mockImplementation(() => new Promise<void>(() => undefined));
    renderAuth('/login');
    input('email', 'person@example.com');
    const button = screen.getByRole('button', { name: 'Continue with email code' });
    fireEvent.click(button);
    expect(button).toBeDisabled();
    await waitFor(() => expect(sendEmailOtp).toHaveBeenCalledTimes(1));
    fireEvent.click(button);
    expect(sendEmailOtp).toHaveBeenCalledTimes(1);
  });

  it('never sends a passwordless code to an external return destination', async () => {
    render(<MemoryRouter initialEntries={[{ pathname: '/login', state: { returnTo: 'https://evil.test/phish' } }]}><Routes><Route path="/login" element={<AuthPage />} /><Route path="/signup" element={<AuthPage />} /></Routes></MemoryRouter>);
    input('email', 'person@example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Continue with email code' }));
    await waitFor(() => expect(sendEmailOtp).toHaveBeenCalledWith('person@example.com', '/workspace'));
  });

  it('reveals and hides the password without changing its value', () => {
    renderAuth('/login');
    input('email', 'person@example.com');
    advanceToPassword();
    const field = document.querySelector<HTMLElement>('[name="password"]')!;
    expect(field).toHaveAttribute('autocomplete', 'current-password');
    expect(field).not.toHaveAttribute('minlength');
    input('password', 'short');
    fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
    expect(field).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: 'Hide password' })).toHaveAttribute('aria-pressed', 'true');
    expect((field as HTMLElement & { value: string }).value).toBe('short');
    fireEvent.click(screen.getByRole('button', { name: 'Hide password' }));
    expect(field).toHaveAttribute('type', 'password');
  });

  it('shows Google before email and keeps email when switching to sign in after a duplicate', async () => {
    signup.mockRejectedValue({ code: 'user_already_exists' });
    renderAuth('/signup');
    const google = screen.getByRole('button', { name: 'Continue with Google' });
    const form = document.querySelector('form.workspace-auth-form')!;
    expect(google.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    input('email', 'person@example.com');
    advanceToPassword();
    input('password', 'password123');
    fireEvent.submit(form);
    const link = await screen.findByRole('link', { name: 'Sign in instead' });
    expect(screen.getByRole('alert')).toHaveTextContent('Sign-in failed');
    expect((document.querySelector('[name="password"]') as HTMLElement & { value: string }).value).toBe('password123');
    fireEvent.click(link);
    expect(await screen.findByRole('heading', { name: 'Welcome back.' })).toBeInTheDocument();
    expect(document.querySelector('[name="email"]')).toHaveAttribute('value', 'person@example.com');
    advanceToPassword();
    // Freshly mounted field after the route switch: cleared means the old password was not carried over.
    expect(document.querySelector('[name="password"]')).not.toHaveAttribute('value', 'password123');
    expect((document.querySelector('[name="password"]') as HTMLElement & { value?: string }).value ?? '').toBe('');
  });

  it('offers resend and preserves the email and password when an address needs correcting', async () => {
    signup.mockResolvedValue('confirmation-required');
    renderAuth('/signup');
    input('email', 'person@example.com');
    advanceToPassword();
    input('password', 'password123');
    fireEvent.submit(document.querySelector('form.workspace-auth-form')!);
    await screen.findByRole('heading', { name: 'Check your email.' });
    fireEvent.click(screen.getByRole('button', { name: 'Use a different email' }));
    expect(screen.getByRole('heading', { name: 'Let’s make a first version.' })).toBeInTheDocument();
    expect(document.querySelector('[name="email"]')).toHaveAttribute('value', 'person@example.com');
    advanceToPassword();
    expect(document.querySelector('[name="password"]')).toHaveAttribute('value', 'password123');
  });

  it('takes a signup confirmation back to sign-in without losing the email', async () => {
    signup.mockResolvedValue('confirmation-required');
    renderAuth('/signup');
    input('email', 'person@example.com');
    advanceToPassword();
    input('password', 'password123');
    fireEvent.submit(document.querySelector('form.workspace-auth-form')!);
    await screen.findByRole('heading', { name: 'Check your email.' });
    fireEvent.click(screen.getByRole('button', { name: 'Back to sign in' }));
    expect(await screen.findByRole('heading', { name: 'Welcome back.' })).toBeInTheDocument();
    expect(document.querySelector('[name="email"]')).toHaveAttribute('value', 'person@example.com');
    advanceToPassword();
    expect(document.querySelector('[name="password"]')).toHaveAttribute('value', '');
  });

  it('lets an unconfirmed existing account resend immediately', async () => {
    email.mockRejectedValue({ code: 'email_not_confirmed' });
    renderAuth('/login');
    input('email', 'person@example.com');
    advanceToPassword();
    input('password', 'password123');
    fireEvent.submit(document.querySelector('form.workspace-auth-form')!);
    await screen.findByRole('heading', { name: 'Check your email.' });
    const resend = screen.getByRole('button', { name: 'Resend confirmation email' });
    expect(resend).toBeEnabled();
    fireEvent.click(resend);
    expect(await screen.findByRole('status')).toHaveTextContent('A new confirmation email has been sent');
    expect(resendSignupConfirmation).toHaveBeenCalledWith('person@example.com', '/workspace');
  });

  it('offers an email-only password reset and a clear sent state', async () => {
    renderAuth('/login');
    input('email', 'person@example.com');
    advanceToPassword();
    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));
    expect(screen.getByRole('heading', { name: 'Reset your password.' })).toBeInTheDocument();
    expect(document.querySelector('[name="password"]')).not.toBeInTheDocument();
    expect(document.querySelector('[name="email"]')).toHaveAttribute('value', 'person@example.com');
    fireEvent.submit(document.querySelector('form.workspace-auth-form')!);
    expect(await screen.findByRole('heading', { name: 'Check your email.' })).toBeInTheDocument();
    expect(screen.getByText(/if an account exists/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Resend reset email' })).toBeDisabled();
    expect(requestPasswordReset).toHaveBeenCalledWith('person@example.com', '/workspace');
    fireEvent.click(screen.getByRole('button', { name: 'Use a different email' }));
    expect(screen.getByRole('heading', { name: 'Reset your password.' })).toBeInTheDocument();
  });

  it('keeps a recovery callback on the password form until an update succeeds', async () => {
    redirectResult.mockResolvedValue({ id: 'recovery-user' } as User);
    render(<MemoryRouter initialEntries={['/login?code=recovery&authAction=recovery&returnTo=%2Fworkspace%2Fproject-one']}><Routes><Route path="/login" element={<AuthPage />} /><Route path="/workspace/:id" element={<p>Recovered project</p>} /></Routes></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Choose a new password.' })).toBeInTheDocument();
    expect(screen.queryByText('Recovered project')).not.toBeInTheDocument();
    input('password', 'password123');
    fireEvent.submit(document.querySelector('form.workspace-auth-form')!);
    expect(await screen.findByText('Recovered project')).toBeInTheDocument();
    expect(updatePassword).toHaveBeenCalledWith('password123');
  });

  it('does not expose password update for an invalid recovery link even when a user is observed', async () => {
    subscribe.mockImplementation((listener) => { listener({ id: 'existing-user' } as User); return () => undefined; });
    redirectResult.mockRejectedValue({ code: 'otp_expired' });
    renderAuth('/login?code=invalid&authAction=recovery');
    expect(await screen.findByRole('alert')).toHaveTextContent('This reset link expired');
    expect(screen.queryByRole('heading', { name: 'Choose a new password.' })).not.toBeInTheDocument();
    input('email', 'person@example.com');
    advanceToPassword();
    expect(screen.getByRole('button', { name: 'Forgot password?' })).toBeInTheDocument();
  });

  it('signs out a recovery session when the user closes without updating', async () => {
    redirectResult.mockResolvedValue({ id: 'recovery-user' } as User);
    renderAuth('/login?code=recovery&authAction=recovery');
    await screen.findByRole('heading', { name: 'Choose a new password.' });
    fireEvent.click(screen.getByRole('button', { name: 'Close sign in' }));
    await waitFor(() => expect(signOutSupabase).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.getByText('Home destination')).toBeInTheDocument());
  });

  it('does not navigate if email sign-in did not create a session', async () => {
    email.mockRejectedValue({ code: 'session_missing' });
    renderAuth();
    input('email', 'person@example.com');
    advanceToPassword();
    input('password', 'password123');
    fireEvent.submit(document.querySelector('form.workspace-auth-form')!);
    expect(await screen.findByRole('alert')).toHaveTextContent('Sign-in failed');
    expect(screen.queryByText('Workspace destination')).not.toBeInTheDocument();
  });

  it('redirects successful account creation and Google sign-in', async () => {
    const first = renderAuth('/signup');
    input('email', 'person@example.com');
    advanceToPassword();
    input('password', 'password123');
    fireEvent.submit(document.querySelector('form.workspace-auth-form')!);
    await waitFor(() => expect(screen.getByText('Workspace destination')).toBeInTheDocument());
    expect(signup).toHaveBeenCalledWith('person@example.com', 'password123', '', '/workspace');
    first.unmount();

    renderAuth();
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
    await waitFor(() => expect(screen.getByText('Workspace destination')).toBeInTheDocument());
    expect(oauth).toHaveBeenCalledWith('google', '/workspace', popup);
  });

  it.each(['/login', '/signup'])('uses Google for both existing and new accounts on %s', async (path) => {
    renderAuth(path);
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
    await waitFor(() => expect(screen.getByText('Workspace destination')).toBeInTheDocument());
    expect(oauth).toHaveBeenCalledWith('google', '/workspace', popup);
    expect(redirect).not.toHaveBeenCalled();
  });

  it.each(['/login', '/signup'])('uses a direct Google redirect on mobile for %s', async (path) => {
    prefersRedirect.mockReturnValue(true);
    render(<MemoryRouter initialEntries={[{ pathname: path, state: { returnTo: '/workspace/project-one' } }]}><Routes><Route path="/login" element={<AuthPage />} /><Route path="/signup" element={<AuthPage />} /></Routes></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
    await waitFor(() => expect(redirect).toHaveBeenCalledWith('google', '/workspace/project-one'));
    expect(oauth).not.toHaveBeenCalled();
    expect(googleRedirectDestination()).toBe('/workspace/project-one');
  });

  it.each(['/login', '/signup'])('falls back to a Google redirect on %s when popups are blocked', async (path) => {
    oauth.mockRejectedValue({ code: 'popup_blocked' });
    render(<MemoryRouter initialEntries={[{ pathname: path, state: { returnTo: '/workspace/project-one' } }]}><LocationProbe /><Routes><Route path="/login" element={<AuthPage />} /><Route path="/signup" element={<AuthPage />} /></Routes></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
    await waitFor(() => expect(redirect).toHaveBeenCalledOnce());
    expect(googleRedirectDestination()).toBe('/workspace/project-one');
    expect(JSON.parse(screen.getByTestId('location').textContent!)).toEqual({ pathname: path, state: { returnTo: '/workspace/project-one' } });
  });

  it.each(['/login', '/signup'])('uses GitHub for both existing and new accounts on %s', async (path) => {
    renderAuth(path);
    fireEvent.click(screen.getByRole('button', { name: 'Continue with GitHub' }));
    await waitFor(() => expect(screen.getByText('Workspace destination')).toBeInTheDocument());
    expect(oauth).toHaveBeenCalledWith('github', '/workspace', popup);
    expect(redirect).not.toHaveBeenCalled();
  });

  it.each(['/login', '/signup'])('uses a direct GitHub redirect on mobile for %s', async (path) => {
    prefersRedirect.mockReturnValue(true);
    render(<MemoryRouter initialEntries={[{ pathname: path, state: { returnTo: '/workspace/project-one' } }]}><Routes><Route path="/login" element={<AuthPage />} /><Route path="/signup" element={<AuthPage />} /></Routes></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Continue with GitHub' }));
    await waitFor(() => expect(redirect).toHaveBeenCalledWith('github', '/workspace/project-one'));
    expect(oauth).not.toHaveBeenCalled();
    expect(oauthRedirectDestination()).toBe('/workspace/project-one');
    expect(oauthRedirectProvider()).toBe('github');
  });

  it('falls back to a GitHub redirect when popups are blocked', async () => {
    oauth.mockRejectedValue({ code: 'popup_blocked' });
    render(<MemoryRouter initialEntries={[{ pathname: '/signup', state: { returnTo: '/workspace/project-one' } }]}><LocationProbe /><Routes><Route path="/signup" element={<AuthPage />} /></Routes></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Continue with GitHub' }));
    await waitFor(() => expect(redirect).toHaveBeenCalledWith('github', '/workspace/project-one'));
    expect(oauthRedirectDestination()).toBe('/workspace/project-one');
    expect(oauthRedirectProvider()).toBe('github');
  });

  it('does not redirect when the user cancels the GitHub popup', async () => {
    oauth.mockRejectedValue({ code: 'popup_closed_by_user' });
    renderAuth('/login');
    fireEvent.click(screen.getByRole('button', { name: 'Continue with GitHub' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Sign-in failed'));
    expect(redirect).not.toHaveBeenCalled();
    expect(oauthRedirectDestination()).toBeNull();
  });

  it('completes a GitHub redirect and restores its safe project destination', async () => {
    rememberOAuthRedirectDestination('/workspace/project-one', 'sign-up', 'github');
    redirectResult.mockResolvedValue({ id: 'github-user' } as User);
    render(<MemoryRouter initialEntries={['/login']}><LocationProbe /><Routes><Route path="/login" element={<AuthPage />} /><Route path="/workspace/:id" element={<p>Project destination</p>} /></Routes></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('Project destination')).toBeInTheDocument());
    expect(redirectResult).toHaveBeenCalledOnce();
    expect(oauthRedirectDestination()).toBeNull();
    expect(oauthRedirectProvider()).toBeNull();
    expect(JSON.parse(screen.getByTestId('location').textContent!)).toEqual({ pathname: '/workspace/project-one', state: null });
  });

  it('reports an unfinished GitHub redirect with GitHub copy and no stale state', async () => {
    rememberOAuthRedirectDestination('/workspace/project-one', 'sign-in', 'github');
    renderAuth('/login');
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('GitHub sign-in did not finish'));
    expect(oauthRedirectDestination()).toBeNull();
    expect(oauthRedirectProvider()).toBeNull();
  });

  it('completes a Google redirect and restores its safe project destination', async () => {
    rememberGoogleRedirectDestination('/workspace/project-one');
    redirectResult.mockResolvedValue({ id: 'google-user' } as User);
    render(<MemoryRouter initialEntries={['/login']}><LocationProbe /><Routes><Route path="/login" element={<AuthPage />} /><Route path="/workspace/:id" element={<p>Project destination</p>} /></Routes></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('Project destination')).toBeInTheDocument());
    expect(redirectResult).toHaveBeenCalledOnce();
    expect(googleRedirectDestination()).toBeNull();
    expect(JSON.parse(screen.getByTestId('location').textContent!)).toEqual({ pathname: '/workspace/project-one', state: null });
  });

  it('checks Google redirect results even when the destination marker is missing', async () => {
    redirectResult.mockResolvedValue({ id: 'google-user' } as User);
    renderAuth('/signup');
    await waitFor(() => expect(screen.getByText('Workspace destination')).toBeInTheDocument());
    expect(redirectResult).toHaveBeenCalledOnce();
  });

  it('waits for the Google redirect result before navigating an observed user', async () => {
    rememberGoogleRedirectDestination('/workspace/project-one');
    subscribe.mockImplementation((listener) => { listener({ id: 'google-user' } as User); return () => undefined; });
    redirectResult.mockRejectedValue({ code: 'validation_failed' });
    renderAuth('/login');
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Sign-in failed'));
    expect(screen.queryByText('Workspace destination')).not.toBeInTheDocument();
  });

  it('navigates an observed user if Supabase already consumed the redirect result', async () => {
    rememberGoogleRedirectDestination('/workspace/project-one');
    subscribe.mockImplementation((listener) => { listener({ id: 'google-user' } as User); return () => undefined; });
    render(<MemoryRouter initialEntries={['/signup']}><Routes><Route path="/signup" element={<AuthPage />} /><Route path="/workspace/:id" element={<p>Project destination</p>} /></Routes></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('Project destination')).toBeInTheDocument());
    expect(googleRedirectDestination()).toBeNull();
  });

  it('surfaces a Google redirect failure and clears the pending destination', async () => {
    rememberGoogleRedirectDestination('/workspace/project-one');
    redirectResult.mockRejectedValue({ code: 'validation_failed' });
    renderAuth('/signup');
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Sign-in failed'));
    expect(redirectResult).toHaveBeenCalledOnce();
    expect(googleRedirectDestination()).toBeNull();
  });

  it('reports an unfinished Google redirect without leaving stale state', async () => {
    rememberGoogleRedirectDestination('/workspace/project-one');
    renderAuth('/login');
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Google sign-in did not finish'));
    expect(googleRedirectDestination()).toBeNull();
  });

  it('does not redirect when the user cancels the Google popup', async () => {
    oauth.mockRejectedValue({ code: 'popup_closed_by_user' });
    renderAuth('/login');
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Sign-in failed'));
    expect(redirect).not.toHaveBeenCalled();
    expect(googleRedirectDestination()).toBeNull();
  });

  it('clears the pending destination when the Google redirect cannot start', async () => {
    oauth.mockRejectedValue({ code: 'popup_blocked' });
    redirect.mockRejectedValue({ code: 'provider_disabled' });
    renderAuth('/signup');
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Sign-in failed'));
    expect(redirect).toHaveBeenCalledOnce();
    expect(googleRedirectDestination()).toBeNull();
  });

  it('falls back when window.open itself is blocked', async () => {
    vi.mocked(window.open).mockReturnValue(null);
    renderAuth('/login');
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
    await waitFor(() => expect(redirect).toHaveBeenCalledWith('google', '/workspace'));
    expect(oauth).not.toHaveBeenCalled();
  });

  it('restores a deep link from the safe callback query when email confirmation completes', async () => {
    redirectResult.mockResolvedValue({ id: 'confirmed-user' } as User);
    render(<MemoryRouter initialEntries={['/login?code=confirmation&returnTo=%2Fworkspace%2Fproject-one']}><Routes><Route path="/login" element={<AuthPage />} /><Route path="/workspace/:id" element={<p>Project destination</p>} /></Routes></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('Project destination')).toBeInTheDocument());
  });

  it('sanitizes persisted Google redirect destinations', () => {
    rememberGoogleRedirectDestination('https://example.test');
    expect(googleRedirectDestination()).toBe('/workspace');
  });

  it('preserves a safe project deep link after authentication', async () => {
    subscribe.mockImplementation((listener) => { listener({ id: 'owner' } as User); return () => undefined; });
    render(<MemoryRouter initialEntries={[{ pathname: '/login', state: { returnTo: '/workspace/project-one' } }]}><Routes><Route path="/login" element={<AuthPage />} /><Route path="/workspace/:id" element={<p>Project destination</p>} /></Routes></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('Project destination')).toBeInTheDocument());
  });

  it('redirects already-authenticated visitors away from the sign-in page', async () => {
    subscribe.mockImplementation((listener) => { listener({ id: 'owner' } as User); return () => undefined; });
    renderAuth();
    await waitFor(() => expect(screen.getByText('Workspace destination')).toBeInTheDocument());
  });

  it.each([['/login', 'Close sign in'], ['/signup', 'Close sign up']])('closes %s to home without leaving a blank page', async (path, closeLabel) => {
    renderAuth(path);
    fireEvent.click(screen.getByRole('button', { name: closeLabel }));
    await waitFor(() => expect(screen.getByText('Home destination')).toBeInTheDocument());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it.each(['/login', '/signup'])('Escape on %s returns to home', async (path) => {
    renderAuth(path);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.getByText('Home destination')).toBeInTheDocument());
  });

  it('uses a safe explicit return destination and rejects external close destinations', async () => {
    const first = render(<MemoryRouter initialEntries={[{ pathname: '/login', state: { returnTo: '/workspace/project-one' } }]}><Routes><Route path="/login" element={<AuthPage />} /><Route path="/workspace/:id" element={<p>Project destination</p>} /></Routes></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Close sign in' }));
    await waitFor(() => expect(screen.getByText('Project destination')).toBeInTheDocument());
    first.unmount();
    render(<MemoryRouter initialEntries={[{ pathname: '/signup', state: { returnTo: 'https://example.test' } }]}><Routes><Route path="/" element={<p>Home destination</p>} /><Route path="/signup" element={<AuthPage />} /></Routes></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Close sign up' }));
    await waitFor(() => expect(screen.getByText('Home destination')).toBeInTheDocument());
  });

  it.each([
    ['/workspace/project-one', '/workspace/project-one'],
    [undefined, '/workspace'],
    ['https://example.test', '/workspace'],
  ])('opens the header account action and preserves a safe destination through both modes (%s)', async (returnTo, expected) => {
    render(<MemoryRouter initialEntries={['/workspace/project-one']}><LocationProbe /><Routes><Route path="/workspace/:id" element={<WorkspaceAuthPanel returnTo={returnTo} />} /><Route path="/login" element={<AuthPage />} /><Route path="/signup" element={<AuthPage />} /></Routes></MemoryRouter>);
    fireEvent.click(screen.getByRole('link', { name: 'Try now' }));
    await waitFor(() => expect(JSON.parse(screen.getByTestId('location').textContent!)).toEqual({ pathname: '/login', state: { returnTo: expected } }));
    expect(screen.getByRole('heading', { name: 'Welcome back.' })).toBeInTheDocument();

    fireEvent.click(within(screen.getByRole('dialog')).getByRole('link', { name: 'Create an account' }));
    await waitFor(() => expect(JSON.parse(screen.getByTestId('location').textContent!)).toEqual({ pathname: '/signup', state: { returnTo: expected } }));
    expect(screen.getByRole('heading', { name: 'Let’s make a first version.' })).toBeInTheDocument();

    fireEvent.click(within(screen.getByRole('dialog')).getByRole('link', { name: 'Sign in' }));
    await waitFor(() => expect(JSON.parse(screen.getByTestId('location').textContent!)).toEqual({ pathname: '/login', state: { returnTo: expected } }));
    expect(screen.getByRole('heading', { name: 'Welcome back.' })).toBeInTheDocument();
  });

  it('preserves a project return destination for an empty landing CTA and close', async () => {
    render(<MemoryRouter initialEntries={['/workspace/project-one']}><LocationProbe /><Routes><Route path="/workspace/:id" element={<WorkspaceAuthPanel returnTo="/workspace/project-one" />} /><Route path="/signup" element={<AuthPage />} /></Routes></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: /start a project/i }));
    await waitFor(() => expect(JSON.parse(screen.getByTestId('location').textContent!)).toEqual({ pathname: '/signup', state: { returnTo: '/workspace/project-one' } }));
    fireEvent.click(screen.getByRole('button', { name: 'Close sign up' }));
    await waitFor(() => expect(JSON.parse(screen.getByTestId('location').textContent!)).toEqual({ pathname: '/workspace/project-one', state: null }));
  });

  it('keeps an explicit brief or starter as a new-project action', async () => {
    render(<MemoryRouter initialEntries={['/workspace/project-one']}><LocationProbe /><Routes><Route path="/workspace/:id" element={<WorkspaceAuthPanel returnTo="/workspace/project-one" />} /><Route path="/signup" element={<AuthPage />} /></Routes></MemoryRouter>);
    fireEvent.change(screen.getByLabelText(/what are you building/i), { target: { value: 'A new project' } });
    fireEvent.click(screen.getByRole('button', { name: /start a project/i }));
    await waitFor(() => expect(JSON.parse(screen.getByTestId('location').textContent!)).toEqual({ pathname: '/signup', state: null }));
    expect(sessionStorage.getItem('clab.pendingBrief')).toBe('A new project');
  });

  it('notifies a popup opener without navigating it on a failed callback', async () => {
    vi.stubGlobal('opener', { postMessage: vi.fn() });
    redirectResult.mockRejectedValue({ code: 'access_denied' });
    render(<MemoryRouter initialEntries={['/login?code=popup-code&authPopup=popup-flow']}><Routes><Route path="/login" element={<AuthPage />} /></Routes></MemoryRouter>);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Sign-in failed'));
    expect(notifyAuthPopup).toHaveBeenCalledWith('popup-flow', { code: 'access_denied' });
    vi.stubGlobal('opener', null);
  });

  it('renders the signup mode and canonical metadata for a mixed-case path', () => {
    renderAuth('/SIGNUP');
    expect(screen.getByRole('heading', { name: 'Let’s make a first version.' })).toBeInTheDocument();
    expect(document.querySelector('link[rel="canonical"]')).toHaveAttribute('href', 'https://www.catalystlab.tech/signup');
  });
});
