export class LabApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'LabApiError';
  }
}

// Bearer attachment for Firebase sessions. The static env guard means builds
// without VITE_FIREBASE_API_KEY never reference the Firebase chunk at all —
// keep the `import.meta.env` check literal at this call site so the bundler
// can drop the branch.
async function firebaseAuthorizationHeader(): Promise<Record<string, string>> {
  if (!import.meta.env.VITE_FIREBASE_API_KEY) return {};
  try {
    const { getFirebaseIdToken } = await import('../lib/firebase');
    const token = await getFirebaseIdToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

export async function labFetcher<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    credentials: 'same-origin',
    headers: await firebaseAuthorizationHeader(),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new LabApiError(typeof body.error === 'string' ? body.error : 'Workspace request failed.', response.status);
  }
  return response.json() as Promise<T>;
}

export async function labMutation<T>(url: string, method: 'POST' | 'PUT' | 'DELETE', body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(await firebaseAuthorizationHeader()) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new LabApiError(typeof result.error === 'string' ? result.error : 'Workspace change could not be saved.', response.status);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}
