import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://project.supabase.co');
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_example');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
});

const sdk = vi.hoisted(() => ({
  GoTrueClient: vi.fn(), signInWithPassword: vi.fn(), signUp: vi.fn(), signInWithOAuth: vi.fn(),
  exchangeCodeForSession: vi.fn(), verifyOtp: vi.fn(), setSession: vi.fn(), getSession: vi.fn(), signInWithOtp: vi.fn(),
  resend: vi.fn(), resetPasswordForEmail: vi.fn(), updateUser: vi.fn(),
  onAuthStateChange: vi.fn(), signOut: vi.fn(), unsubscribe: vi.fn(),
}));
vi.mock('@supabase/auth-js', () => ({ GoTrueClient: sdk.GoTrueClient }));

import { authCallbackUrl, completeAuthRedirect, describeSupabaseAuthError, getSupabaseAccessToken, hasAuthCallback, redirectToGitHub, redirectToGoogle, requestPasswordReset, resendSignupConfirmation, sendEmailOtp, verifyEmailOtp, shouldRedirectGoogleSignIn, shouldRedirectOAuthSignIn, signInWithEmail, signInWithGitHub, signInWithGoogle, signOutSupabase, signUpWithEmail, subscribeSupabaseAuth, updatePassword } from '@/lib/supabase';

const user = { id: 'supabase-user', email: 'person@example.test', user_metadata: {} };
const session = { access_token: 'access-token', user };

beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState({}, '', '/login');
  sdk.GoTrueClient.mockImplementation(function () { return sdk; });
  sdk.signInWithPassword.mockResolvedValue({ data: { user, session }, error: null });
  sdk.signUp.mockResolvedValue({ data: { user, session }, error: null });
  sdk.signInWithOAuth.mockResolvedValue({ data: { url: 'https://project.supabase.co/auth/v1/authorize?provider=google' }, error: null });
  sdk.exchangeCodeForSession.mockResolvedValue({ data: { user, session }, error: null });
  sdk.verifyOtp.mockResolvedValue({ data: { user, session }, error: null });
  sdk.setSession.mockResolvedValue({ data: { user, session }, error: null });
  sdk.getSession.mockResolvedValue({ data: { session }, error: null });
  sdk.signInWithOtp.mockResolvedValue({ data: { user, session }, error: null });
  sdk.resend.mockResolvedValue({ data: {}, error: null });
  sdk.resetPasswordForEmail.mockResolvedValue({ data: {}, error: null });
  sdk.updateUser.mockResolvedValue({ data: { user }, error: null });
  sdk.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: sdk.unsubscribe } } });
  sdk.signOut.mockResolvedValue({ error: null });
});

describe('Supabase email/password', () => {
  it('signs in with a trimmed email and never changes the password', async () => {
    await signInWithEmail('  person@example.test  ', 'password123');
    expect(sdk.signInWithPassword).toHaveBeenCalledWith({ email: 'person@example.test', password: 'password123' });
  });

  it('signs up with display metadata and a safe email confirmation callback', async () => {
    await expect(signUpWithEmail('  person@example.test ', 'password123', '  Ada  ', '/workspace/project-one')).resolves.toBe('signed-in');
    expect(sdk.signUp).toHaveBeenCalledWith({ email: 'person@example.test', password: 'password123', options: { emailRedirectTo: `${window.location.origin}/login?returnTo=%2Fworkspace%2Fproject-one&authAction=signup`, data: { full_name: 'Ada', name: 'Ada' } } });
  });

  it('reports when Supabase requires email confirmation without pretending to be signed in', async () => {
    sdk.signUp.mockResolvedValue({ data: { user, session: null }, error: null });
    await expect(signUpWithEmail('person@example.test', 'password123', '   ')).resolves.toBe('confirmation-required');
    expect(sdk.signUp).toHaveBeenCalledWith(expect.objectContaining({ options: expect.objectContaining({ data: {}, emailRedirectTo: `${window.location.origin}/login?authAction=signup` }) }));
  });

  it('does not report sign-in success when Supabase returns no session', async () => {
    sdk.signInWithPassword.mockResolvedValue({ data: { user, session: null }, error: null });
    await expect(signInWithEmail('person@example.test', 'password123')).rejects.toMatchObject({ code: 'session_missing' });
  });

  it('does not treat an anonymous sign-up session as signed in', async () => {
    sdk.signUp.mockResolvedValue({ data: { user: { ...user, is_anonymous: true }, session: { ...session, user: { ...user, is_anonymous: true } } }, error: null });
    await expect(signUpWithEmail('person@example.test', 'password123', 'Ada')).resolves.toBe('confirmation-required');
  });

  it('propagates Supabase errors for the panel to map', async () => {
    const failure = Object.assign(new Error('bad credentials'), { code: 'invalid_credentials' });
    sdk.signInWithPassword.mockResolvedValue({ data: { user: null, session: null }, error: failure });
    await expect(signInWithEmail('person@example.test', 'wrong')).rejects.toBe(failure);
  });

  it('resends signup confirmation with a safe, attributable callback', async () => {
    await resendSignupConfirmation('  person@example.test ', '/workspace/project-one');
    expect(sdk.resend).toHaveBeenCalledWith({ type: 'signup', email: 'person@example.test', options: { emailRedirectTo: `${window.location.origin}/login?returnTo=%2Fworkspace%2Fproject-one&authAction=signup` } });
  });

  it('sends a passwordless email code with a safe magic-link callback', async () => {
    await sendEmailOtp('  person@example.test ', '/workspace/project-one');
    expect(sdk.signInWithOtp).toHaveBeenCalledWith({ email: 'person@example.test', options: { emailRedirectTo: `${window.location.origin}/login?returnTo=%2Fworkspace%2Fproject-one`, shouldCreateUser: true } });
  });

  it('verifies an email code as type email and requires a real session', async () => {
    await verifyEmailOtp('  person@example.test ', ' 123456 ');
    expect(sdk.verifyOtp).toHaveBeenCalledWith({ email: 'person@example.test', token: '123456', type: 'email' });
    sdk.verifyOtp.mockResolvedValue({ data: { user, session: null }, error: null });
    await expect(verifyEmailOtp('person@example.test', '123456')).rejects.toMatchObject({ code: 'session_missing' });
  });

  it('sends password recovery to a same-origin callback marked for recovery', async () => {
    await requestPasswordReset('  person@example.test ', '/workspace/project-one');
    expect(sdk.resetPasswordForEmail).toHaveBeenCalledWith('person@example.test', { redirectTo: `${window.location.origin}/login?returnTo=%2Fworkspace%2Fproject-one&authAction=recovery` });
  });

  it('updates the recovered user password and rejects anonymous sessions', async () => {
    await updatePassword('password123');
    expect(sdk.updateUser).toHaveBeenCalledWith({ password: 'password123' });
    sdk.updateUser.mockResolvedValue({ data: { user: { ...user, is_anonymous: true } }, error: null });
    await expect(updatePassword('password123')).rejects.toMatchObject({ code: 'session_missing' });
  });

  it('propagates resend and recovery errors', async () => {
    const failure = { code: 'over_email_send_rate_limit' };
    sdk.resend.mockResolvedValue({ data: {}, error: failure });
    sdk.resetPasswordForEmail.mockResolvedValue({ data: {}, error: failure });
    await expect(resendSignupConfirmation('person@example.test')).rejects.toBe(failure);
    await expect(requestPasswordReset('person@example.test')).rejects.toBe(failure);
  });
});

describe('Supabase Google OAuth', () => {
  it('uses a same-origin callback and never allows an external project destination', () => {
    expect(authCallbackUrl('https://evil.test')).toBe(`${window.location.origin}/login`);
    expect(authCallbackUrl('//evil.test/lab')).toBe(`${window.location.origin}/login`);
    expect(authCallbackUrl('\\evil.test')).toBe(`${window.location.origin}/login`);
    expect(authCallbackUrl('/workspace/project-one', 'flow12345')).toBe(`${window.location.origin}/login?returnTo=%2Fworkspace%2Fproject-one&authPopup=flow12345`);
  });

  it('requests a Google OAuth URL without letting the SDK redirect before popup setup', async () => {
    const failure = Object.assign(new Error('disabled'), { code: 'provider_disabled' });
    sdk.signInWithOAuth.mockResolvedValue({ data: { url: null }, error: failure });
    await expect(redirectToGoogle('/workspace/project-one')).rejects.toBe(failure);
    expect(sdk.signInWithOAuth).toHaveBeenCalledWith({ provider: 'google', options: { redirectTo: `${window.location.origin}/login?returnTo=%2Fworkspace%2Fproject-one`, skipBrowserRedirect: true } });
  });

  it('waits for a same-origin popup message and checks the flow ID', async () => {
    const popup = { location: { href: 'about:blank' }, closed: false, close: vi.fn() } as unknown as Window;
    const operation = signInWithGoogle('/workspace/project-one', popup);
    await vi.waitFor(() => expect(popup.location.href).toContain('https://project.supabase.co/auth/v1/authorize'));
    const redirect = new URL(sdk.signInWithOAuth.mock.calls[0][0].options.redirectTo);
    const flow = redirect.searchParams.get('authPopup');
    expect(flow).toBeTruthy();
    window.dispatchEvent(new MessageEvent('message', { origin: 'https://evil.test', source: popup, data: { type: 'catalystlab:auth', flow, ok: true } }));
    window.dispatchEvent(new MessageEvent('message', { origin: window.location.origin, source: popup, data: { type: 'catalystlab:auth', flow: 'wrong-flow', ok: true } }));
    window.dispatchEvent(new MessageEvent('message', { origin: window.location.origin, source: popup, data: { type: 'catalystlab:auth', flow, ok: true } }));
    await expect(operation).resolves.toBeUndefined();
  });

  it('reports a blocked popup without starting OAuth twice', async () => {
    await expect(signInWithGoogle('/lab', null)).rejects.toMatchObject({ code: 'popup_blocked' });
    expect(sdk.signInWithOAuth).not.toHaveBeenCalled();
  });

  it.each(['popup_blocked', 'operation_not_supported', 'web_storage_unsupported'])('falls back for %s', (code) => expect(shouldRedirectGoogleSignIn({ code })).toBe(true));
  it.each(['popup_closed_by_user', 'validation_failed', 'provider_disabled', 'unknown'])('does not redirect for %s', (code) => expect(shouldRedirectGoogleSignIn({ code })).toBe(false));
});

describe('Supabase GitHub OAuth', () => {
  it('requests a GitHub OAuth URL with identity-only scopes and a safe callback', async () => {
    const failure = Object.assign(new Error('disabled'), { code: 'provider_disabled' });
    sdk.signInWithOAuth.mockResolvedValue({ data: { url: null }, error: failure });
    await expect(redirectToGitHub('/workspace/project-one')).rejects.toBe(failure);
    expect(sdk.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'github',
      options: {
        redirectTo: `${window.location.origin}/login?returnTo=%2Fworkspace%2Fproject-one`,
        skipBrowserRedirect: true,
        scopes: 'read:user user:email',
      },
    });
  });

  it('waits for a same-origin GitHub popup message and checks the flow ID', async () => {
    sdk.signInWithOAuth.mockResolvedValue({ data: { url: 'https://project.supabase.co/auth/v1/authorize?provider=github' }, error: null });
    const popup = { location: { href: 'about:blank' }, closed: false, close: vi.fn() } as unknown as Window;
    const operation = signInWithGitHub('/workspace/project-one', popup);
    await vi.waitFor(() => expect(popup.location.href).toContain('https://project.supabase.co/auth/v1/authorize'));
    const redirect = new URL(sdk.signInWithOAuth.mock.calls[0][0].options.redirectTo);
    const flow = redirect.searchParams.get('authPopup');
    expect(flow).toBeTruthy();
    window.dispatchEvent(new MessageEvent('message', { origin: window.location.origin, source: popup, data: { type: 'catalystlab:auth', flow, ok: true } }));
    await expect(operation).resolves.toBeUndefined();
  });

  it('rejects a provider URL returned from an unexpected origin', async () => {
    sdk.signInWithOAuth.mockResolvedValue({ data: { url: 'https://evil.test/auth/v1/authorize?provider=github' }, error: null });
    await expect(redirectToGitHub('/lab')).rejects.toMatchObject({ code: 'invalid_callback' });
  });

  it.each(['popup_blocked', 'operation_not_supported', 'web_storage_unsupported'])('falls back to a redirect for %s', (code) => expect(shouldRedirectOAuthSignIn({ code })).toBe(true));
  it('describes GitHub failures with GitHub copy', () => {
    expect(describeSupabaseAuthError({ code: 'popup_closed_by_user' }, 'GitHub')).toContain('GitHub sign-in was cancelled');
    expect(describeSupabaseAuthError({ code: 'provider_disabled' }, 'GitHub')).toContain('GitHub sign-in is unavailable');
    expect(describeSupabaseAuthError(new Error('boom'), 'GitHub')).toBe('GitHub sign-in failed. Please try again.');
  });
});

describe('Supabase callback completion', () => {
  it('exchanges a PKCE code once and removes it from the address', async () => {
    window.history.replaceState({}, '', '/login?code=pkce-one&returnTo=%2Fworkspace%2Fproject-one');
    expect(hasAuthCallback()).toBe(true);
    const first = completeAuthRedirect();
    const second = completeAuthRedirect();
    expect(first).toBe(second);
    await expect(first).resolves.toEqual(user);
    expect(sdk.exchangeCodeForSession).toHaveBeenCalledWith('pkce-one');
    expect(window.location.search).toBe('?returnTo=%2Fworkspace%2Fproject-one');
  });

  it('supports direct email verification tokens and strips them from the address', async () => {
    window.history.replaceState({}, '', '/login?token_hash=email-one&type=signup');
    await expect(completeAuthRedirect()).resolves.toEqual(user);
    expect(sdk.verifyOtp).toHaveBeenCalledWith({ token_hash: 'email-one', type: 'signup' });
    expect(window.location.search).toBe('');
  });

  it('verifies a magic-link token_hash as type email and strips it from the address', async () => {
    window.history.replaceState({}, '', '/login?token_hash=magic-one&type=email&returnTo=%2Fworkspace%2Fproject-one');
    await expect(completeAuthRedirect()).resolves.toEqual(user);
    expect(sdk.verifyOtp).toHaveBeenCalledWith({ token_hash: 'magic-one', type: 'email' });
    expect(window.location.search).toBe('?returnTo=%2Fworkspace%2Fproject-one');
    expect(window.location.href).not.toContain('magic-one');
  });

  it('supports direct password recovery tokens', async () => {
    window.history.replaceState({}, '', '/login?token_hash=recovery-one&type=recovery&authAction=recovery');
    await expect(completeAuthRedirect()).resolves.toEqual(user);
    expect(sdk.verifyOtp).toHaveBeenCalledWith({ token_hash: 'recovery-one', type: 'recovery' });
    expect(window.location.search).toBe('?authAction=recovery');
  });

  it('supports implicit email tokens when Supabase returns them in a fragment', async () => {
    window.history.replaceState({}, '', '/login#access_token=fragment-one&refresh_token=refresh-one');
    await expect(completeAuthRedirect()).resolves.toEqual(user);
    expect(sdk.setSession).toHaveBeenCalledWith({ access_token: 'fragment-one', refresh_token: 'refresh-one' });
    expect(window.location.hash).toBe('');
  });

  it('does not return an anonymous callback user as a private workspace session', async () => {
    window.history.replaceState({}, '', '/login?code=anonymous');
    const anonymous = { ...user, is_anonymous: true };
    sdk.exchangeCodeForSession.mockResolvedValue({ data: { user: anonymous, session: { ...session, user: anonymous } }, error: null });
    await expect(completeAuthRedirect()).rejects.toMatchObject({ code: 'invalid_callback' });
  });

  it('reports provider errors and removes sensitive callback parameters', async () => {
    window.history.replaceState({}, '', '/login?error=access_denied&error_code=access_denied&error_description=private');
    await expect(completeAuthRedirect()).rejects.toMatchObject({ code: 'access_denied' });
    expect(window.location.search).toBe('');
  });

  it('does nothing when no callback is present', async () => {
    expect(hasAuthCallback()).toBe(false);
    await expect(completeAuthRedirect()).resolves.toBeNull();
    expect(sdk.exchangeCodeForSession).not.toHaveBeenCalled();
  });
});

describe('Supabase sessions and errors', () => {
  it('returns the current access token and rejects anonymous sessions', async () => {
    await expect(getSupabaseAccessToken()).resolves.toBe('access-token');
    sdk.getSession.mockResolvedValue({ data: { session: { ...session, user: { ...user, is_anonymous: true } } }, error: null });
    await expect(getSupabaseAccessToken()).resolves.toBeNull();
  });

  it('subscribes to Supabase auth state and signs out locally', () => {
    const listener = vi.fn();
    const stop = subscribeSupabaseAuth(listener);
    const callback = sdk.onAuthStateChange.mock.calls[0][0];
    callback('SIGNED_IN', session);
    callback('SIGNED_OUT', null);
    expect(listener.mock.calls).toEqual([[user], [null]]);
    stop();
    expect(sdk.unsubscribe).toHaveBeenCalledOnce();
    void signOutSupabase();
    expect(sdk.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it.each([
    ['invalid_credentials', 'not recognized'], ['email_not_confirmed', 'Confirm your email'], ['user_already_exists', 'already exists'],
    ['weak_password', 'stronger password'], ['over_email_send_rate_limit', 'Too many attempts'], ['provider_disabled', 'Try email instead'],
    ['pkce_code_verifier_not_found', 'different browser'], ['access_denied', 'cancelled'], ['session_missing', 'did not finish'],
  ])('maps %s to actionable copy', (code, message) => expect(describeSupabaseAuthError({ code })).toContain(message));

  it('keeps a safe fallback and provider-specific copy', () => {
    expect(describeSupabaseAuthError(new Error('boom'))).toBe('Google sign-in failed. Please try again.');
    expect(describeSupabaseAuthError(new Error('boom'), 'Email/Password')).toBe('Email sign-in failed. Please try again.');
    expect(describeSupabaseAuthError(new Error('boom'), 'Password reset')).toBe('We couldn’t send the reset email. Please try again.');
    expect(describeSupabaseAuthError(new Error('boom'), 'Email confirmation')).toBe('We couldn’t resend the confirmation email. Please try again.');
    expect(describeSupabaseAuthError(new Error('boom'), 'Password update')).toBe('We couldn’t update your password. Please try again.');
  });
});
