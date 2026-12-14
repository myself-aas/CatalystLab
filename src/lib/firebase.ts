// Firebase client bootstrap for the optional Google sign-in path.
//
// The module stays inert unless the deployment provides the public Firebase
// web configuration (VITE_FIREBASE_*). Consumers reach it through guarded
// dynamic imports, so builds without that configuration compile the call
// sites out and the browser never fetches this chunk. The web API key here
// is a public browser identifier restricted by HTTP referrer rules in the
// Firebase console — not a secret; server-side verification uses the
// service account instead (serverAuth.ts).

import { getApps, initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type Auth,
  type User,
} from 'firebase/auth';

export type FirebaseUser = User;

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

/** True when the deployment supplied a usable Firebase web configuration. */
export const isFirebaseAuthEnabled = Boolean(
  firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId && firebaseConfig.appId,
);

let firebaseAuth: Auth | null = null;

function requireAuth(): Auth {
  if (!isFirebaseAuthEnabled) throw new Error('Firebase Auth is not configured for this deployment.');
  if (!firebaseAuth) {
    const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
    firebaseAuth = getAuth(app);
  }
  return firebaseAuth;
}

/** Opens the Google sign-in popup. Rejects with the original Firebase error. */
export async function signInWithGoogle(): Promise<void> {
  await signInWithPopup(requireAuth(), new GoogleAuthProvider());
}

/** Signs in with an email/password credential. Rejects with the original Firebase error. */
export async function signInWithEmail(email: string, password: string): Promise<void> {
  await signInWithEmailAndPassword(requireAuth(), email.trim(), password);
}

/**
 * Creates an email/password account (Firebase signs the user in
 * automatically) and records the display name on the profile. A profile
 * write failure never rolls back the signed-in account.
 */
export async function signUpWithEmail(email: string, password: string, name: string): Promise<void> {
  const credential = await createUserWithEmailAndPassword(requireAuth(), email.trim(), password);
  const displayName = name.trim();
  if (displayName) {
    try {
      await updateProfile(credential.user, { displayName });
    } catch {
      // The session is already established; the label can be fixed later.
    }
  }
}

/** Returns the current user's ID token, or null when signed out/unconfigured. */
export async function getFirebaseIdToken(): Promise<string | null> {
  if (!isFirebaseAuthEnabled) return null;
  try {
    const user = requireAuth().currentUser;
    return user ? await user.getIdToken() : null;
  } catch {
    return null;
  }
}

/**
 * Subscribes to Firebase auth state. When Firebase is not configured the
 * listener fires once with null and the returned unsubscribe is a no-op, so
 * callers can treat both deployments uniformly.
 */
export function subscribeFirebaseAuth(listener: (user: User | null) => void): () => void {
  if (!isFirebaseAuthEnabled) {
    listener(null);
    return () => undefined;
  }
  try {
    return onAuthStateChanged(requireAuth(), listener, () => listener(null));
  } catch {
    listener(null);
    return () => undefined;
  }
}

/** Signs the Firebase user out; a failure never blocks the workspace. */
export async function signOutFirebase(): Promise<void> {
  if (!isFirebaseAuthEnabled) return;
  try {
    await signOut(requireAuth());
  } catch {
    // Stale tokens keep failing server-side verification anyway.
  }
}

/** Maps Firebase Auth SDK errors to copy safe to show on the sign-in panel. */
export function describeFirebaseAuthError(
  error: unknown,
  provider: 'Google' | 'Email/Password' = 'Google',
): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google sign-in was cancelled. Try again when you are ready.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the Google sign-in window. Allow pop-ups for this site and retry.';
    case 'auth/operation-not-allowed':
      return `${provider} sign-in is not enabled for this Firebase project yet. Turn it on under Authentication → Sign-in method in the Firebase console.`;
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized for Firebase sign-in. Add it under Authentication → Settings → Authorized domains in the Firebase console.';
    case 'auth/network-request-failed':
      return 'The network could not be reached. Check your connection and try again.';
    case 'auth/invalid-api-key':
      return 'Firebase is not configured correctly for this deployment.';
    case 'auth/invalid-credential':
    case 'auth/invalid-login-credentials':
    case 'auth/user-not-found':
    case 'auth/wrong-password':
      return 'That email and password combination is not recognized. Check them and try again.';
    case 'auth/email-already-in-use':
      return 'An account already exists for that email. Sign in instead, or use a different address.';
    case 'auth/invalid-email':
      return 'Enter a valid email address.';
    case 'auth/weak-password':
      return 'Choose a password with at least 6 characters.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a moment and try again.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Contact support if you need access.';
    default:
      return `${provider} sign-in failed. Please try again.`;
  }
}
