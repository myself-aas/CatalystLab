import { beforeEach, describe, expect, it, vi } from 'vitest';

// The Firebase web config must exist before src/lib/firebase.ts computes
// isFirebaseAuthEnabled at module load.
vi.hoisted(() => {
  vi.stubEnv('VITE_FIREBASE_API_KEY', 'test-api-key');
  vi.stubEnv('VITE_FIREBASE_AUTH_DOMAIN', 'test-project.firebaseapp.com');
  vi.stubEnv('VITE_FIREBASE_PROJECT_ID', 'test-project');
  vi.stubEnv('VITE_FIREBASE_APP_ID', '1:000000000000:web:test');
});

vi.mock('firebase/app', () => ({
  getApps: vi.fn(() => []),
  initializeApp: vi.fn(() => ({ name: 'test-app' })),
}));

vi.mock('firebase/auth', () => ({
  GoogleAuthProvider: class GoogleAuthProvider {},
  createUserWithEmailAndPassword: vi.fn(),
  getAuth: vi.fn(() => ({ currentUser: null })),
  getRedirectResult: vi.fn(),
  onAuthStateChanged: vi.fn(),
  signInWithEmailAndPassword: vi.fn(),
  signInWithPopup: vi.fn(),
  signInWithRedirect: vi.fn(),
  signOut: vi.fn(),
  updateProfile: vi.fn(),
}));

import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  getAuth,
  getRedirectResult,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  updateProfile,
} from 'firebase/auth';
import { completeGoogleRedirect, describeFirebaseAuthError, prefersGoogleRedirect, redirectToGoogle, shouldRedirectGoogleSignIn, signInWithEmail, signInWithGoogle, signUpWithEmail } from '@/lib/firebase';

const mockedSignIn = vi.mocked(signInWithEmailAndPassword);
const mockedCreate = vi.mocked(createUserWithEmailAndPassword);
const mockedUpdateProfile = vi.mocked(updateProfile);
const mockedPopup = vi.mocked(signInWithPopup);
const mockedRedirect = vi.mocked(signInWithRedirect);
const mockedRedirectResult = vi.mocked(getRedirectResult);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getAuth).mockReturnValue({ currentUser: null } as never);
});

describe('Firebase email/password sign-in', () => {
  it('signs in with the trimmed email', async () => {
    mockedSignIn.mockResolvedValue({ user: {} } as never);
    await signInWithEmail('  dev@clab.tech  ', 'hunter22');
    expect(mockedSignIn).toHaveBeenCalledTimes(1);
    const [, email, password] = mockedSignIn.mock.calls[0];
    expect(email).toBe('dev@clab.tech');
    expect(password).toBe('hunter22');
  });

  it('propagates sign-in failures for the panel to map', async () => {
    const failure = Object.assign(new Error('bad credentials'), { code: 'auth/invalid-credential' });
    mockedSignIn.mockRejectedValue(failure);
    await expect(signInWithEmail('dev@clab.tech', 'wrong')).rejects.toThrow('bad credentials');
  });

  it('creates the account and stores the display name', async () => {
    const user = {};
    mockedCreate.mockResolvedValue({ user } as never);
    mockedUpdateProfile.mockResolvedValue(undefined as never);
    await signUpWithEmail('new@clab.tech', 'hunter22', '  Ada  ');
    expect(mockedCreate).toHaveBeenCalledWith(expect.anything(), 'new@clab.tech', 'hunter22');
    expect(mockedUpdateProfile).toHaveBeenCalledWith(user, { displayName: 'Ada' });
  });

  it('never fails the sign-up when the profile write fails', async () => {
    mockedCreate.mockResolvedValue({ user: {} } as never);
    mockedUpdateProfile.mockRejectedValue(new Error('profile write failed'));
    await expect(signUpWithEmail('new@clab.tech', 'hunter22', 'Ada')).resolves.toBeUndefined();
  });

  it('skips the profile write when no name was given', async () => {
    mockedCreate.mockResolvedValue({ user: {} } as never);
    await signUpWithEmail('new@clab.tech', 'hunter22', '   ');
    expect(mockedUpdateProfile).not.toHaveBeenCalled();
  });
});

describe('Firebase Google sign-in', () => {
  it('opens the Google popup for both new and existing accounts', async () => {
    mockedPopup.mockResolvedValue({ user: {} } as never);
    await signInWithGoogle();
    expect(mockedPopup).toHaveBeenCalledWith(expect.anything(), expect.any(GoogleAuthProvider));
  });

  it('starts and completes the redirect fallback', async () => {
    mockedRedirect.mockResolvedValue(undefined as never);
    mockedRedirectResult.mockResolvedValue({ user: { uid: 'google-user' } } as never);
    await redirectToGoogle();
    await expect(completeGoogleRedirect()).resolves.toEqual({ uid: 'google-user' });
    expect(mockedRedirect).toHaveBeenCalledWith(expect.anything(), expect.any(GoogleAuthProvider));
  });

  it('returns null when no Google redirect completed', async () => {
    mockedRedirectResult.mockResolvedValue(null);
    await expect(completeGoogleRedirect()).resolves.toBeNull();
  });

  it.each([
    ['Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Mobile Safari/537.36', 0, true],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile Safari/604.1', 5, true],
    ['Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile Safari/604.1', 5, true],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 Safari/604.1', 5, true],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 Safari/604.1', 0, false],
    ['Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36', 0, false],
    ['', 0, false],
  ])('selects the appropriate Google flow for %s', (userAgent, maxTouchPoints, expected) => {
    expect(prefersGoogleRedirect(userAgent, maxTouchPoints)).toBe(expected);
  });

  it.each(['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/web-storage-unsupported'])('falls back for %s', (code) => {
    expect(shouldRedirectGoogleSignIn({ code })).toBe(true);
  });

  it.each(['auth/popup-closed-by-user', 'auth/unauthorized-continue-uri', 'auth/operation-not-allowed', 'unknown'])('does not redirect for %s', (code) => {
    expect(shouldRedirectGoogleSignIn({ code })).toBe(false);
  });

  it.each(['auth/unauthorized-domain', 'auth/unauthorized-continue-uri'])('explains the Firebase authorized-domain error %s', (code) => {
    expect(describeFirebaseAuthError({ code })).toContain('Authorized domains');
  });

  it('explains browser storage and OAuth configuration failures', () => {
    expect(describeFirebaseAuthError({ code: 'auth/web-storage-unsupported' })).toContain('browser storage');
    expect(describeFirebaseAuthError({ code: 'auth/invalid-oauth-client-id' })).toContain('OAuth client');
  });
});

describe('describeFirebaseAuthError for Email/Password', () => {
  it('maps wrong credentials', () => {
    const error = Object.assign(new Error('x'), { code: 'auth/invalid-credential' });
    expect(describeFirebaseAuthError(error, 'Email/Password')).toContain('not recognized');
  });

  it('maps a duplicate email', () => {
    const error = Object.assign(new Error('x'), { code: 'auth/email-already-in-use' });
    expect(describeFirebaseAuthError(error, 'Email/Password')).toContain('already exists');
  });

  it('keeps the Google default copy', () => {
    expect(describeFirebaseAuthError(new Error('boom'))).toBe('Google sign-in failed. Please try again.');
  });

  it('names the provider in the fallback', () => {
    expect(describeFirebaseAuthError(new Error('boom'), 'Email/Password')).toBe(
      'Email/Password sign-in failed. Please try again.',
    );
  });
});
