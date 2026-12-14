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
  onAuthStateChanged: vi.fn(),
  signInWithEmailAndPassword: vi.fn(),
  signInWithPopup: vi.fn(),
  signOut: vi.fn(),
  updateProfile: vi.fn(),
}));

import {
  createUserWithEmailAndPassword,
  getAuth,
  signInWithEmailAndPassword,
  updateProfile,
} from 'firebase/auth';
import { describeFirebaseAuthError, signInWithEmail, signUpWithEmail } from '@/lib/firebase';

const mockedSignIn = vi.mocked(signInWithEmailAndPassword);
const mockedCreate = vi.mocked(createUserWithEmailAndPassword);
const mockedUpdateProfile = vi.mocked(updateProfile);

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
