// Server-side Firebase ID token verification (fail-closed).
//
// Identity-dependent routes accept either a Better Auth session cookie or a
// Firebase ID token presented as `Authorization: Bearer <token>`. Verification
// needs a service account supplied through FIREBASE_SERVICE_ACCOUNT_JSON or
// FIREBASE_SERVICE_ACCOUNT_PATH — never through Git. When neither is present,
// or firebase-admin rejects the credential or the token, verification returns
// null and the API answers 401 rather than trusting the client. CI points
// FIREBASE_SERVICE_ACCOUNT_PATH at .github/fixtures/ci-service-account.json,
// a deliberate non-credential stand-in.

import { readFileSync } from 'node:fs';
import type { ServiceAccount } from 'firebase-admin/app';
import type { Auth as FirebaseAdminAuth } from 'firebase-admin/auth';
import { logger } from '../../server/core/logger';

export interface FirebaseIdentity {
  uid: string;
  email: string | null;
}

// Only a successful initialization is cached: broken or absent configuration
// is re-read per call so fixes (and tests) take effect without a restart.
let cachedAdminAuth: FirebaseAdminAuth | null = null;

function loadServiceAccount(): ServiceAccount | null {
  const inline = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (inline) {
    try {
      const parsed: unknown = JSON.parse(inline);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as ServiceAccount;
      logger.warn('[firebase] FIREBASE_SERVICE_ACCOUNT_JSON is not a service account object.');
    } catch {
      logger.warn('[firebase] FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON.');
    }
    return null;
  }

  const filePath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH;
  if (filePath) {
    try {
      const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as ServiceAccount;
      logger.warn('[firebase] FIREBASE_SERVICE_ACCOUNT_PATH does not contain a service account object.');
    } catch (error) {
      logger.warn({ error }, '[firebase] could not read FIREBASE_SERVICE_ACCOUNT_PATH.');
    }
    return null;
  }

  return null;
}

async function getAdminAuth(): Promise<FirebaseAdminAuth | null> {
  if (cachedAdminAuth) return cachedAdminAuth;
  const serviceAccount = loadServiceAccount();
  if (!serviceAccount) return null;
  const { cert, getApps, initializeApp } = await import('firebase-admin/app');
  const { getAuth } = await import('firebase-admin/auth');
  const app = getApps().length > 0 ? getApps()[0] : initializeApp({ credential: cert(serviceAccount) });
  cachedAdminAuth = getAuth(app);
  return cachedAdminAuth;
}

/**
 * Verifies a Firebase ID token and returns the owning identity, or null when
 * verification is unavailable or the token is invalid. Never throws: the
 * caller must fail closed on null.
 */
export async function verifyFirebaseIdToken(rawToken: unknown): Promise<FirebaseIdentity | null> {
  if (typeof rawToken !== 'string' || rawToken.length === 0 || rawToken.length > 4096) return null;
  try {
    const adminAuth = await getAdminAuth();
    if (!adminAuth) return null;
    const decoded = await adminAuth.verifyIdToken(rawToken);
    if (!decoded || typeof decoded.uid !== 'string' || decoded.uid.length === 0) return null;
    return { uid: decoded.uid, email: typeof decoded.email === 'string' ? decoded.email : null };
  } catch (error) {
    logger.warn({ error }, '[firebase] ID token verification failed');
    return null;
  }
}

/**
 * Owner key for a Firebase identity. The prefix guarantees Firebase UIDs can
 * never collide with Better Auth user IDs in lab_projects.user_id, so each
 * identity space keeps its own project list.
 */
export function firebaseOwnerId(uid: string): string {
  return `firebase:${uid}`;
}
