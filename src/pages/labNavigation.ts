export function labDestination(value: unknown): string {
  return typeof value === 'string' && /^\/lab(?:\/[A-Za-z0-9_-]+)?$/.test(value) ? value : '/lab';
}

export function labCloseDestination(value: unknown): string {
  return typeof value === 'string' && /^\/lab(?:\/[A-Za-z0-9_-]+)?$/.test(value) ? value : '/';
}

const GOOGLE_REDIRECT_RETURN_TO = 'clab.googleRedirectReturnTo';
const GOOGLE_REDIRECT_MODE = 'clab.googleRedirectMode';

export function rememberGoogleRedirectDestination(value: unknown, mode?: 'sign-in' | 'sign-up'): void {
  try {
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem(GOOGLE_REDIRECT_RETURN_TO, labDestination(value));
      if (mode) window.sessionStorage.setItem(GOOGLE_REDIRECT_MODE, mode);
      else window.sessionStorage.removeItem(GOOGLE_REDIRECT_MODE);
    }
  } catch {
    // Redirects can still use the default workspace destination.
  }
}

export function googleRedirectMode(): 'sign-in' | 'sign-up' | null {
  try {
    const value = typeof window !== 'undefined' ? window.sessionStorage.getItem(GOOGLE_REDIRECT_MODE) : null;
    return value === 'sign-in' || value === 'sign-up' ? value : null;
  } catch { return null; }
}

export function googleRedirectDestination(): string | null {
  try {
    if (typeof window === 'undefined') return null;
    const value = window.sessionStorage.getItem(GOOGLE_REDIRECT_RETURN_TO);
    return value ? labDestination(value) : null;
  } catch {
    return null;
  }
}

export function clearGoogleRedirectDestination(): void {
  try {
    if (typeof window !== 'undefined') {
      window.sessionStorage.removeItem(GOOGLE_REDIRECT_RETURN_TO);
      window.sessionStorage.removeItem(GOOGLE_REDIRECT_MODE);
    }
  } catch {
    // Storage may be unavailable in private or embedded contexts.
  }
}

export const PROJECTS_ORIGIN_STATE = { fromProjects: true } as const;

export function openedFromProjects(state: unknown): boolean {
  return typeof state === 'object' && state !== null && 'fromProjects' in state && state.fromProjects === true;
}
