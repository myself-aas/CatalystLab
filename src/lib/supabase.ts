import { GoTrueClient, type User } from '@supabase/auth-js';
import { supabaseBrowserConfig } from './supabaseConfig';
import { workspaceDestination, type OAuthProvider } from '../pages/workspaceNavigation';

export type { OAuthProvider } from '../pages/workspaceNavigation';

export type SupabaseUser = User;
export type EmailSignUpResult = 'signed-in' | 'confirmation-required';

let client: GoTrueClient | null = null;
let callbackKey: string | undefined;
let callbackPromise: Promise<User | null> | undefined;

function requireClient(): GoTrueClient {
  const config = supabaseBrowserConfig();
  if (!config) throw authFailure('not_configured', 'Supabase Auth is not configured for this deployment.');
  if (!client) {
    client = new GoTrueClient({
      url: `${config.url}/auth/v1`, headers: { apikey: config.key, Authorization: `Bearer ${config.key}` },
      storageKey: `sb-${new URL(config.url).hostname.split('.')[0]}-auth-token`,
      flowType: 'pkce', detectSessionInUrl: false, persistSession: true, autoRefreshToken: true,
    });
  }
  return client;
}

function authFailure(code: string, message: string): Error & { code: string } {
  return Object.assign(new Error(message), { code });
}

function errorCode(error: unknown): string {
  return typeof error === 'object' && error !== null && 'code' in error ? String(error.code ?? '') : '';
}

/** The application owns its callback route; never use an arbitrary redirect supplied by a caller. */
export function authCallbackUrl(destination: unknown = '/workspace', popupFlow?: string): string {
  const url = new URL('/login', window.location.origin);
  const target = workspaceDestination(destination);
  if (target !== '/workspace') url.searchParams.set('returnTo', target);
  if (popupFlow) url.searchParams.set('authPopup', popupFlow);
  return url.toString();
}

function signupCallbackUrl(destination: unknown): string {
  const url = new URL(authCallbackUrl(destination));
  url.searchParams.set('authAction', 'signup');
  return url.toString();
}

function callbackParameters(): URLSearchParams {
  const url = new URL(window.location.href);
  const params = new URLSearchParams(url.hash.slice(1));
  url.searchParams.forEach((value, key) => params.set(key, value));
  return params;
}

const CALLBACK_KEYS = ['code', 'error', 'error_code', 'error_description', 'token_hash', 'type', 'access_token', 'refresh_token', 'expires_in', 'expires_at', 'token_type', 'provider_token', 'provider_refresh_token', 'sb_flow_id'];

/** Strip credentials and one-use codes without losing unrelated route parameters or anchors. */
function cleanAuthCallback(): void {
  const url = new URL(window.location.href);
  let changed = false;
  for (const key of CALLBACK_KEYS) {
    if (url.searchParams.has(key)) { url.searchParams.delete(key); changed = true; }
  }
  if (url.hash) {
    const hash = new URLSearchParams(url.hash.slice(1));
    let hashChanged = false;
    for (const key of CALLBACK_KEYS) {
      if (hash.has(key)) { hash.delete(key); hashChanged = true; }
    }
    if (hashChanged) { url.hash = hash.toString(); changed = true; }
  }
  if (changed) window.history.replaceState(window.history.state, '', url.toString());
}

function emailVerificationType(value: string | null): 'signup' | 'email' | 'invite' | 'magiclink' | 'recovery' | null {
  return value === 'signup' || value === 'email' || value === 'invite' || value === 'magiclink' || value === 'recovery' ? value : null;
}

/** Completes PKCE or email verification once, including when React remounts or a popup is used. */
export function completeAuthRedirect(): Promise<User | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  const params = callbackParameters();
  const key = params.get('code') || params.get('token_hash') || params.get('access_token') || params.get('error_code') || params.get('error') || params.get('error_description');
  if (!key) { callbackKey = undefined; callbackPromise = undefined; return Promise.resolve(null); }
  if (callbackKey === key && callbackPromise) return callbackPromise;
  callbackKey = key;
  callbackPromise = (async () => {
    try {
      if (params.has('error') || params.has('error_code') || params.has('error_description')) {
        throw authFailure(params.get('error_code') || params.get('error') || 'invalid_callback', 'Authentication was not completed.');
      }
      const auth = requireClient();
      const code = params.get('code');
      const tokenHash = params.get('token_hash');
      const accessToken = params.get('access_token');
      if (code) {
        const { data, error } = await auth.exchangeCodeForSession(code);
        if (error) throw error;
        if (data.user && data.session && !data.user.is_anonymous) return data.user;
      } else if (tokenHash) {
        const type = emailVerificationType(params.get('type'));
        if (!type) throw authFailure('invalid_callback', 'This confirmation link is not supported.');
        const { data, error } = await auth.verifyOtp({ token_hash: tokenHash, type });
        if (error) throw error;
        if (data.user && data.session && !data.user.is_anonymous) return data.user;
      } else if (accessToken) {
        const refreshToken = params.get('refresh_token');
        if (!refreshToken) throw authFailure('invalid_callback', 'This sign-in link is incomplete.');
        const { data, error } = await auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
        if (error) throw error;
        if (data.user && data.session && !data.user.is_anonymous) return data.user;
      }
      throw authFailure('invalid_callback', 'This sign-in link could not be completed.');
    } finally {
      cleanAuthCallback();
    }
  })();
  return callbackPromise;
}

/** Also supports email confirmation callbacks, which do not need a Google destination marker. */
export function hasAuthCallback(search = typeof window === 'undefined' ? '' : window.location.search, hash = typeof window === 'undefined' ? '' : window.location.hash): boolean {
  const params = new URLSearchParams(hash.slice(1));
  new URLSearchParams(search).forEach((value, key) => params.set(key, value));
  return ['code', 'error', 'error_code', 'error_description', 'token_hash', 'access_token'].some((key) => params.has(key));
}

export function popupFlowId(): string | null {
  const value = new URLSearchParams(window.location.search).get('authPopup');
  return value && /^[A-Za-z0-9_-]{8,100}$/.test(value) ? value : null;
}

/** Notify the opener without passing any session token, and only to the application origin. */
export function notifyAuthPopup(flow: string, error?: unknown): void {
  if (!window.opener) return;
  try { window.opener.postMessage({ type: 'catalystlab:auth', flow, ok: !error, code: error ? errorCode(error) : undefined }, window.location.origin); } catch { /* The opener may already be closed. */ }
  try { window.close(); } catch { /* The callback still completed in this tab. */ }
}

function newPopupFlow(): string {
  return typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export async function signInWithEmail(email: string, password: string): Promise<void> {
  const { data, error } = await requireClient().signInWithPassword({ email: email.trim(), password });
  if (error) throw error;
  if (!data.session?.user || data.session.user.is_anonymous) throw authFailure('session_missing', 'Sign-in did not create a session.');
}

/** Supabase returns a user without a session when email confirmation is required. */
export async function signUpWithEmail(email: string, password: string, name = '', destination: unknown = '/workspace'): Promise<EmailSignUpResult> {
  const displayName = name.trim();
  const { data, error } = await requireClient().signUp({
    email: email.trim(), password,
    options: { emailRedirectTo: signupCallbackUrl(destination), data: displayName ? { full_name: displayName, name: displayName } : {} },
  });
  if (error) throw error;
  return data.session?.user && !data.session.user.is_anonymous ? 'signed-in' : 'confirmation-required';
}

export async function resendSignupConfirmation(email: string, destination: unknown = '/workspace'): Promise<void> {
  const { error } = await requireClient().resend({ type: 'signup', email: email.trim(), options: { emailRedirectTo: signupCallbackUrl(destination) } });
  if (error) throw error;
}

/**
 * Passwordless email sign-in: Supabase sends a one-time code and a magic link.
 * Verifying either one creates a session. `shouldCreateUser` is explicit rather than
 * defaulted: CatalystLab keeps signup enabled, and the passwordless button is offered
 * on both sign-in and sign-up, so a first verified code creates the account (and
 * confirms the email) exactly like the password sign-up flow's confirmation link.
 * The redirect is the existing /login callback on this app's own origin with the
 * destination sanitized by workspaceDestination — never a caller-supplied URL.
 */
export async function sendEmailOtp(email: string, destination: unknown = '/workspace'): Promise<void> {
  const { error } = await requireClient().signInWithOtp({
    email: email.trim(),
    options: { emailRedirectTo: authCallbackUrl(destination), shouldCreateUser: true },
  });
  if (error) throw error;
}

export async function verifyEmailOtp(email: string, token: string): Promise<void> {
  const { data, error } = await requireClient().verifyOtp({ email: email.trim(), token: token.trim(), type: 'email' });
  if (error) throw error;
  if (!data.session?.user || data.session.user.is_anonymous) throw authFailure('session_missing', 'Sign-in did not finish. Please try again.');
}

export async function requestPasswordReset(email: string, destination: unknown = '/workspace'): Promise<void> {
  const redirect = new URL(authCallbackUrl(destination));
  redirect.searchParams.set('authAction', 'recovery');
  const { error } = await requireClient().resetPasswordForEmail(email.trim(), { redirectTo: redirect.toString() });
  if (error) throw error;
}

export async function updatePassword(password: string): Promise<void> {
  const { data, error } = await requireClient().updateUser({ password });
  if (error) throw error;
  if (!data.user || data.user.is_anonymous) throw authFailure('session_missing', 'Password recovery did not create a session.');
}

const OAUTH_PROVIDER_LABELS: Record<OAuthProvider, string> = {
  google: 'Google',
  github: 'GitHub',
};

/** Uses Supabase OAuth; the provider is reached through Supabase's authorize redirect. */
async function providerOAuthUrl(provider: OAuthProvider, destination: unknown, popupFlow?: string): Promise<string> {
  const label = OAUTH_PROVIDER_LABELS[provider];
  const config = supabaseBrowserConfig();
  const { data, error } = await requireClient().signInWithOAuth({
    provider,
    options: {
      redirectTo: authCallbackUrl(destination, popupFlow),
      skipBrowserRedirect: true,
      // GitHub identity only: read the basic profile and email needed by Supabase. No repository access is requested.
      ...(provider === 'github' ? { scopes: 'read:user user:email' } : {}),
    },
  });
  if (error) throw error;
  if (!data.url) throw authFailure('invalid_callback', `${label} did not return a sign-in URL.`);
  let url: URL;
  try { url = new URL(data.url); } catch { throw authFailure('invalid_callback', `${label} returned an invalid sign-in URL.`); }
  const expectedOrigin = config ? new URL(config.url).origin : null;
  if (url.origin !== expectedOrigin) {
    throw authFailure('invalid_callback', `${label} returned an invalid sign-in URL.`);
  }
  return url.toString();
}

export async function redirectToOAuthProvider(provider: OAuthProvider, destination: unknown = '/workspace'): Promise<void> {
  const url = await providerOAuthUrl(provider, destination);
  window.location.assign(url);
}

export async function redirectToGoogle(destination: unknown = '/workspace'): Promise<void> {
  return redirectToOAuthProvider('google', destination);
}

export async function redirectToGitHub(destination: unknown = '/workspace'): Promise<void> {
  return redirectToOAuthProvider('github', destination);
}

/** The panel opens a blank popup synchronously to preserve user activation, then supplies it here. */
export async function signInWithOAuthProvider(provider: OAuthProvider, destination: unknown = '/workspace', popup?: Window | null): Promise<void> {
  const label = OAUTH_PROVIDER_LABELS[provider];
  const opened = popup === undefined ? window.open('about:blank', '_blank') : popup;
  if (!opened) throw authFailure('popup_blocked', `The browser blocked the ${label} sign-in window.`);
  const flow = newPopupFlow();
  let timer: ReturnType<typeof setInterval> | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let listener: ((event: MessageEvent<unknown>) => void) | undefined;
  let subscription: { unsubscribe: () => void } | undefined;
  const cleanup = () => {
    if (timer) clearInterval(timer);
    if (timeout) clearTimeout(timeout);
    if (listener) window.removeEventListener('message', listener);
    subscription?.unsubscribe();
  };
  try {
    const url = await providerOAuthUrl(provider, destination, flow);
    if (opened.closed) throw authFailure('popup_closed_by_user', `${label} sign-in was closed.`);
    opened.location.href = url;
    await new Promise<void>((resolve, reject) => {
      subscription = requireClient().onAuthStateChange((event, session) => {
        if (event === 'SIGNED_IN' && session?.user && !session.user.is_anonymous) { cleanup(); resolve(); }
      }).data.subscription;
      listener = (event) => {
        const data = event.data;
        if (event.origin !== window.location.origin || event.source !== opened || !data || typeof data !== 'object') return;
        if (!('type' in data) || data.type !== 'catalystlab:auth' || !('flow' in data) || data.flow !== flow) return;
        if ('ok' in data && data.ok === true) { cleanup(); resolve(); }
        else { cleanup(); reject(authFailure('code' in data && typeof data.code === 'string' ? data.code : 'invalid_callback', `${label} sign-in did not finish.`)); }
      };
      window.addEventListener('message', listener);
      timer = setInterval(() => {
        if (opened.closed) { cleanup(); reject(authFailure('popup_closed_by_user', `${label} sign-in was closed.`)); }
      }, 500);
      timeout = setTimeout(() => { cleanup(); reject(authFailure('popup_timeout', `${label} sign-in timed out.`)); }, 120_000);
    });
  } catch (error) {
    cleanup();
    try { opened.close(); } catch { /* The popup may already have closed. */ }
    throw error;
  }
}

export async function signInWithGoogle(destination: unknown = '/workspace', popup?: Window | null): Promise<void> {
  return signInWithOAuthProvider('google', destination, popup);
}

export async function signInWithGitHub(destination: unknown = '/workspace', popup?: Window | null): Promise<void> {
  return signInWithOAuthProvider('github', destination, popup);
}

/** Browser restrictions can retry with a same-tab OAuth redirect. */
export function shouldRedirectOAuthSignIn(error: unknown): boolean {
  return ['popup_blocked', 'operation_not_supported', 'web_storage_unsupported'].includes(errorCode(error));
}

export function shouldRedirectGoogleSignIn(error: unknown): boolean {
  return shouldRedirectOAuthSignIn(error);
}

/** The access token is refreshed by Supabase and sent only to the same-origin workspace API. */
export async function getSupabaseAccessToken(): Promise<string | null> {
  if (!supabaseBrowserConfig()) return null;
  try {
    const { data } = await requireClient().getSession();
    return data.session && !data.session.user.is_anonymous ? data.session.access_token : null;
  } catch {
    return null;
  }
}

export function subscribeSupabaseAuth(listener: (user: User | null) => void): () => void {
  if (!supabaseBrowserConfig()) { listener(null); return () => undefined; }
  try {
    const { data } = requireClient().onAuthStateChange((_event, session) => {
      listener(session?.user && !session.user.is_anonymous ? session.user : null);
    });
    return () => data.subscription.unsubscribe();
  } catch {
    listener(null);
    return () => undefined;
  }
}

export async function signOutSupabase(): Promise<void> {
  if (!supabaseBrowserConfig()) return;
  try { await requireClient().signOut({ scope: 'local' }); } catch { /* The API still rejects stale tokens. */ }
}

export function describeSupabaseAuthError(error: unknown, provider: 'Google' | 'GitHub' | 'Email/Password' | 'Password reset' | 'Email confirmation' | 'Password update' = 'Google'): string {
  const code = errorCode(error);
  const oauthProvider = provider === 'GitHub' ? 'GitHub' : 'Google';
  switch (code) {
    case 'popup_closed_by_user':
    case 'access_denied':
      return `${oauthProvider} sign-in was cancelled. Try again when you are ready.`;
    case 'popup_blocked':
      return `Your browser blocked the ${oauthProvider} sign-in window. Allow pop-ups for this site and retry.`;
    case 'operation_not_supported':
      return `${oauthProvider} sign-in is unavailable in this browser context. Open this page in a new tab and try again.`;
    case 'web_storage_unsupported':
      return `${oauthProvider} sign-in needs browser storage. Allow site data or open this page in a regular browser tab and try again.`;
    case 'provider_disabled':
      return `${oauthProvider} sign-in is unavailable right now. Try email instead or try again later.`;
    case 'validation_failed':
      return 'We couldn’t complete sign-in. Please try again, or use email instead.';
    case 'provider_email_needs_verification':
      return `Verify your email with ${oauthProvider} before signing in.`;
    case 'invalid_credentials':
      return 'That email and password combination is not recognized. Check them and try again.';
    case 'email_not_confirmed':
      return 'Confirm your email address using the link we sent before signing in.';
    case 'user_already_exists':
    case 'email_exists':
      return 'An account already exists for that email. Sign in instead, or use a different address.';
    case 'validation_failed_email':
    case 'email_address_invalid':
      return 'Enter a valid email address.';
    case 'weak_password':
      return 'Choose a stronger password with at least 8 characters.';
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit':
    case 'over_sms_send_rate_limit':
      return 'Too many attempts. Wait a moment and try again.';
    case 'user_banned':
      return 'This account has been disabled. Contact support if you need access.';
    case 'signup_disabled':
      return 'Account creation is currently unavailable.';
    case 'pkce_code_verifier_not_found':
    case 'bad_code_verifier':
    case 'otp_expired':
      return 'This sign-in link expired or was opened in a different browser. Start again from the sign-in page.';
    case 'not_configured':
      return 'Account services are temporarily unavailable. Please try again shortly.';
    case 'session_missing':
      return 'Sign-in did not finish. Please try again.';
    case 'popup_timeout':
      return `${oauthProvider} sign-in timed out. Please try again.`;
    case 'invalid_callback':
      return 'This sign-in link could not be completed. Please start again.';
    default:
      if (error instanceof TypeError || (error instanceof Error && /fetch|network/i.test(error.message))) return 'The network could not be reached. Check your connection and try again.';
      if (provider === 'Password reset') return 'We couldn’t send the reset email. Please try again.';
      if (provider === 'Email confirmation') return 'We couldn’t resend the confirmation email. Please try again.';
      if (provider === 'Password update') return 'We couldn’t update your password. Please try again.';
      return `${provider === 'Email/Password' ? 'Email' : provider} sign-in failed. Please try again.`;
  }
}
