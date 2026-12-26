import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { User } from 'firebase/auth';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthPage } from '../../pages/AuthPage';
import { LabAuthPanel } from '../../pages/LabAuthPanel';
import { googleRedirectDestination, rememberGoogleRedirectDestination } from '../../pages/labNavigation';
import { completeGoogleRedirect, prefersGoogleRedirect, redirectToGoogle, signInWithEmail, signInWithGoogle, signUpWithEmail, subscribeFirebaseAuth } from '../../lib/firebase';

vi.mock('../../lib/firebaseConfig', () => ({ isFirebaseConfigured: () => true }));
vi.mock('../../lib/firebase', () => ({
  subscribeFirebaseAuth: vi.fn(), signInWithEmail: vi.fn(), signUpWithEmail: vi.fn(), signInWithGoogle: vi.fn(),
  redirectToGoogle: vi.fn(), completeGoogleRedirect: vi.fn(), prefersGoogleRedirect: vi.fn(),
  shouldRedirectGoogleSignIn: (error: unknown) => typeof error === 'object' && error !== null && 'code' in error && ['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/web-storage-unsupported'].includes(String(error.code)),
  describeFirebaseAuthError: () => 'Sign-in failed',
}));

const subscribe = vi.mocked(subscribeFirebaseAuth);
const email = vi.mocked(signInWithEmail);
const signup = vi.mocked(signUpWithEmail);
const google = vi.mocked(signInWithGoogle);
const redirect = vi.mocked(redirectToGoogle);
const redirectResult = vi.mocked(completeGoogleRedirect);
const prefersRedirect = vi.mocked(prefersGoogleRedirect);

function renderAuth(path = '/login') {
  return render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/" element={<p>Home destination</p>} /><Route path="/login" element={<AuthPage />} /><Route path="/signup" element={<AuthPage />} /><Route path="/lab" element={<p>Workspace destination</p>} /></Routes></MemoryRouter>);
}

function input(name: string, value: string) {
  const field = document.querySelector(`[name="${name}"]`)!;
  Object.defineProperty(field, 'value', { configurable: true, writable: true, value });
  fireEvent.input(field);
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
  signup.mockResolvedValue(undefined);
  google.mockResolvedValue(undefined);
  redirect.mockResolvedValue(undefined);
  redirectResult.mockResolvedValue(null);
  prefersRedirect.mockReturnValue(false);
  vi.stubGlobal('scrollTo', vi.fn());
});

describe('authentication routing', () => {
  it('redirects successful email sign-in to the workspace', async () => {
    renderAuth();
    input('email', 'person@example.com');
    input('password', 'password123');
    fireEvent.submit(document.querySelector('form.lab-auth-form')!);
    await waitFor(() => expect(screen.getByText('Workspace destination')).toBeInTheDocument());
    expect(email).toHaveBeenCalledWith('person@example.com', 'password123');
  });

  it('redirects successful account creation and Google sign-in', async () => {
    const first = renderAuth('/signup');
    input('name', 'Person');
    input('email', 'person@example.com');
    input('password', 'password123');
    fireEvent.submit(document.querySelector('form.lab-auth-form')!);
    await waitFor(() => expect(screen.getByText('Workspace destination')).toBeInTheDocument());
    expect(signup).toHaveBeenCalledWith('person@example.com', 'password123', 'Person');
    first.unmount();

    renderAuth();
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
    await waitFor(() => expect(screen.getByText('Workspace destination')).toBeInTheDocument());
    expect(google).toHaveBeenCalledOnce();
  });

  it.each(['/login', '/signup'])('uses Google for both existing and new accounts on %s', async (path) => {
    renderAuth(path);
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
    await waitFor(() => expect(screen.getByText('Workspace destination')).toBeInTheDocument());
    expect(google).toHaveBeenCalledOnce();
    expect(redirect).not.toHaveBeenCalled();
  });

  it.each(['/login', '/signup'])('uses a direct Google redirect on mobile for %s', async (path) => {
    prefersRedirect.mockReturnValue(true);
    render(<MemoryRouter initialEntries={[{ pathname: path, state: { returnTo: '/lab/project-one' } }]}><Routes><Route path="/login" element={<AuthPage />} /><Route path="/signup" element={<AuthPage />} /></Routes></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
    await waitFor(() => expect(redirect).toHaveBeenCalledOnce());
    expect(google).not.toHaveBeenCalled();
    expect(googleRedirectDestination()).toBe('/lab/project-one');
  });

  it.each(['/login', '/signup'])('falls back to a Google redirect on %s when popups are blocked', async (path) => {
    google.mockRejectedValue({ code: 'auth/popup-blocked' });
    render(<MemoryRouter initialEntries={[{ pathname: path, state: { returnTo: '/lab/project-one' } }]}><LocationProbe /><Routes><Route path="/login" element={<AuthPage />} /><Route path="/signup" element={<AuthPage />} /></Routes></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
    await waitFor(() => expect(redirect).toHaveBeenCalledOnce());
    expect(googleRedirectDestination()).toBe('/lab/project-one');
    expect(JSON.parse(screen.getByTestId('location').textContent!)).toEqual({ pathname: path, state: { returnTo: '/lab/project-one' } });
  });

  it('completes a Google redirect and restores its safe project destination', async () => {
    rememberGoogleRedirectDestination('/lab/project-one');
    redirectResult.mockResolvedValue({ uid: 'google-user' } as User);
    render(<MemoryRouter initialEntries={['/login']}><LocationProbe /><Routes><Route path="/login" element={<AuthPage />} /><Route path="/lab/:id" element={<p>Project destination</p>} /></Routes></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('Project destination')).toBeInTheDocument());
    expect(redirectResult).toHaveBeenCalledOnce();
    expect(googleRedirectDestination()).toBeNull();
    expect(JSON.parse(screen.getByTestId('location').textContent!)).toEqual({ pathname: '/lab/project-one', state: null });
  });

  it('checks Google redirect results even when the destination marker is missing', async () => {
    redirectResult.mockResolvedValue({ uid: 'google-user' } as User);
    renderAuth('/signup');
    await waitFor(() => expect(screen.getByText('Workspace destination')).toBeInTheDocument());
    expect(redirectResult).toHaveBeenCalledOnce();
  });

  it('waits for the Google redirect result before navigating an observed user', async () => {
    rememberGoogleRedirectDestination('/lab/project-one');
    subscribe.mockImplementation((listener) => { listener({ uid: 'google-user' } as User); return () => undefined; });
    redirectResult.mockRejectedValue({ code: 'auth/unauthorized-continue-uri' });
    renderAuth('/login');
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Sign-in failed'));
    expect(screen.queryByText('Workspace destination')).not.toBeInTheDocument();
  });

  it('navigates an observed user if Firebase already consumed the redirect result', async () => {
    rememberGoogleRedirectDestination('/lab/project-one');
    subscribe.mockImplementation((listener) => { listener({ uid: 'google-user' } as User); return () => undefined; });
    render(<MemoryRouter initialEntries={['/signup']}><Routes><Route path="/signup" element={<AuthPage />} /><Route path="/lab/:id" element={<p>Project destination</p>} /></Routes></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('Project destination')).toBeInTheDocument());
    expect(googleRedirectDestination()).toBeNull();
  });

  it('surfaces a Google redirect failure and clears the pending destination', async () => {
    rememberGoogleRedirectDestination('/lab/project-one');
    redirectResult.mockRejectedValue({ code: 'auth/unauthorized-continue-uri' });
    renderAuth('/signup');
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Sign-in failed'));
    expect(redirectResult).toHaveBeenCalledOnce();
    expect(googleRedirectDestination()).toBeNull();
  });

  it('reports an unfinished Google redirect without leaving stale state', async () => {
    rememberGoogleRedirectDestination('/lab/project-one');
    renderAuth('/login');
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Google sign-in did not finish'));
    expect(googleRedirectDestination()).toBeNull();
  });

  it('does not redirect when the user cancels the Google popup', async () => {
    google.mockRejectedValue({ code: 'auth/popup-closed-by-user' });
    renderAuth('/login');
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Sign-in failed'));
    expect(redirect).not.toHaveBeenCalled();
    expect(googleRedirectDestination()).toBeNull();
  });

  it('clears the pending destination when the Google redirect cannot start', async () => {
    google.mockRejectedValue({ code: 'auth/popup-blocked' });
    redirect.mockRejectedValue({ code: 'auth/operation-not-allowed' });
    renderAuth('/signup');
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Sign-in failed'));
    expect(redirect).toHaveBeenCalledOnce();
    expect(googleRedirectDestination()).toBeNull();
  });

  it('sanitizes persisted Google redirect destinations', () => {
    rememberGoogleRedirectDestination('https://example.test');
    expect(googleRedirectDestination()).toBe('/lab');
  });

  it('preserves a safe project deep link after authentication', async () => {
    subscribe.mockImplementation((listener) => { listener({ uid: 'owner' } as User); return () => undefined; });
    render(<MemoryRouter initialEntries={[{ pathname: '/login', state: { returnTo: '/lab/project-one' } }]}><Routes><Route path="/login" element={<AuthPage />} /><Route path="/lab/:id" element={<p>Project destination</p>} /></Routes></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('Project destination')).toBeInTheDocument());
  });

  it('redirects already-authenticated visitors away from the sign-in page', async () => {
    subscribe.mockImplementation((listener) => { listener({ uid: 'owner' } as User); return () => undefined; });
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
    const first = render(<MemoryRouter initialEntries={[{ pathname: '/login', state: { returnTo: '/lab/project-one' } }]}><Routes><Route path="/login" element={<AuthPage />} /><Route path="/lab/:id" element={<p>Project destination</p>} /></Routes></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Close sign in' }));
    await waitFor(() => expect(screen.getByText('Project destination')).toBeInTheDocument());
    first.unmount();
    render(<MemoryRouter initialEntries={[{ pathname: '/signup', state: { returnTo: 'https://example.test' } }]}><Routes><Route path="/" element={<p>Home destination</p>} /><Route path="/signup" element={<AuthPage />} /></Routes></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Close sign up' }));
    await waitFor(() => expect(screen.getByText('Home destination')).toBeInTheDocument());
  });

  it.each([
    ['/lab/project-one', '/lab/project-one'],
    [undefined, '/lab'],
    ['https://example.test', '/lab'],
  ])('opens the header account action and preserves a safe destination through both modes (%s)', async (returnTo, expected) => {
    render(<MemoryRouter initialEntries={['/lab/project-one']}><LocationProbe /><Routes><Route path="/lab/:id" element={<LabAuthPanel returnTo={returnTo} />} /><Route path="/login" element={<AuthPage />} /><Route path="/signup" element={<AuthPage />} /></Routes></MemoryRouter>);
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
    render(<MemoryRouter initialEntries={['/lab/project-one']}><LocationProbe /><Routes><Route path="/lab/:id" element={<LabAuthPanel returnTo="/lab/project-one" />} /><Route path="/signup" element={<AuthPage />} /></Routes></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: /start a project/i }));
    await waitFor(() => expect(JSON.parse(screen.getByTestId('location').textContent!)).toEqual({ pathname: '/signup', state: { returnTo: '/lab/project-one' } }));
    fireEvent.click(screen.getByRole('button', { name: 'Close sign up' }));
    await waitFor(() => expect(JSON.parse(screen.getByTestId('location').textContent!)).toEqual({ pathname: '/lab/project-one', state: null }));
  });

  it('keeps an explicit brief or starter as a new-project action', async () => {
    render(<MemoryRouter initialEntries={['/lab/project-one']}><LocationProbe /><Routes><Route path="/lab/:id" element={<LabAuthPanel returnTo="/lab/project-one" />} /><Route path="/signup" element={<AuthPage />} /></Routes></MemoryRouter>);
    fireEvent.change(screen.getByLabelText(/what are you building/i), { target: { value: 'A new project' } });
    fireEvent.click(screen.getByRole('button', { name: /start a project/i }));
    await waitFor(() => expect(JSON.parse(screen.getByTestId('location').textContent!)).toEqual({ pathname: '/signup', state: null }));
    expect(sessionStorage.getItem('clab.pendingBrief')).toBe('A new project');
  });

  it('renders the signup mode and canonical metadata for a mixed-case path', () => {
    renderAuth('/SIGNUP');
    expect(screen.getByRole('heading', { name: 'Let’s make a first version.' })).toBeInTheDocument();
    expect(document.querySelector('link[rel="canonical"]')).toHaveAttribute('href', 'https://www.catalystlab.tech/signup');
  });
});
