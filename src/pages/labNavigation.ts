const WORKSPACE_DESTINATION = /^\/(?:lab|workspace|studio)(?:\/[A-Za-z0-9_-]+)?$/; // lab kept one stage: stored legacy destinations canonicalize on navigation

export function labDestination(value: unknown): string {
  return typeof value === 'string' && WORKSPACE_DESTINATION.test(value) ? value : '/workspace';
}

export function labCloseDestination(value: unknown): string {
  return typeof value === 'string' && WORKSPACE_DESTINATION.test(value) ? value : '/';
}

export type OAuthProvider = 'google' | 'github';

const GOOGLE_REDIRECT_RETURN_TO = 'clab.googleRedirectReturnTo';
const GOOGLE_REDIRECT_MODE = 'clab.googleRedirectMode';
const OAUTH_REDIRECT_RETURN_TO = 'clab.oauthRedirectReturnTo';
const OAUTH_REDIRECT_MODE = 'clab.oauthRedirectMode';
const OAUTH_REDIRECT_PROVIDER = 'clab.oauthRedirectProvider';

function readSessionValue(key: string): string | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

export function rememberOAuthRedirectDestination(value: unknown, mode?: 'sign-in' | 'sign-up', provider: OAuthProvider = 'google'): void {
  try {
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem(OAUTH_REDIRECT_RETURN_TO, labDestination(value));
      window.sessionStorage.setItem(OAUTH_REDIRECT_PROVIDER, provider);
      if (mode) window.sessionStorage.setItem(OAUTH_REDIRECT_MODE, mode);
      else window.sessionStorage.removeItem(OAUTH_REDIRECT_MODE);
      // The generic marker supersedes the legacy Google-only marker for this tab.
      window.sessionStorage.removeItem(GOOGLE_REDIRECT_RETURN_TO);
      window.sessionStorage.removeItem(GOOGLE_REDIRECT_MODE);
    }
  } catch {
    // Redirects can still use the default workspace destination.
  }
}

export function oauthRedirectMode(): 'sign-in' | 'sign-up' | null {
  const value = readSessionValue(OAUTH_REDIRECT_MODE) ?? (oauthRedirectDestination() && !readSessionValue(OAUTH_REDIRECT_PROVIDER) ? readSessionValue(GOOGLE_REDIRECT_MODE) : null);
  return value === 'sign-in' || value === 'sign-up' ? value : null;
}

export function oauthRedirectProvider(): OAuthProvider | null {
  const value = readSessionValue(OAUTH_REDIRECT_PROVIDER);
  if (value === 'google' || value === 'github') return value;
  // Tabs that started a Google redirect before the generic marker existed keep the legacy marker.
  return readSessionValue(GOOGLE_REDIRECT_RETURN_TO) ? 'google' : null;
}

export function oauthRedirectDestination(): string | null {
  const value = readSessionValue(OAUTH_REDIRECT_RETURN_TO) ?? readSessionValue(GOOGLE_REDIRECT_RETURN_TO);
  return value ? labDestination(value) : null;
}

export function clearOAuthRedirectDestination(): void {
  try {
    if (typeof window !== 'undefined') {
      window.sessionStorage.removeItem(OAUTH_REDIRECT_RETURN_TO);
      window.sessionStorage.removeItem(OAUTH_REDIRECT_MODE);
      window.sessionStorage.removeItem(OAUTH_REDIRECT_PROVIDER);
      window.sessionStorage.removeItem(GOOGLE_REDIRECT_RETURN_TO);
      window.sessionStorage.removeItem(GOOGLE_REDIRECT_MODE);
    }
  } catch {
    // Storage may be unavailable in private or embedded contexts.
  }
}

export function rememberGoogleRedirectDestination(value: unknown, mode?: 'sign-in' | 'sign-up'): void {
  rememberOAuthRedirectDestination(value, mode, 'google');
}

export function googleRedirectMode(): 'sign-in' | 'sign-up' | null {
  return oauthRedirectProvider() === 'google' ? oauthRedirectMode() : null;
}

export function googleRedirectDestination(): string | null {
  return oauthRedirectProvider() === 'google' ? oauthRedirectDestination() : null;
}

export function clearGoogleRedirectDestination(): void {
  clearOAuthRedirectDestination();
}

export const PROJECTS_ORIGIN_STATE = { fromProjects: true } as const;

export function openedFromProjects(state: unknown): boolean {
  return typeof state === 'object' && state !== null && 'fromProjects' in state && state.fromProjects === true;
}
