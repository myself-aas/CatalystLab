export class WorkspaceApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'WorkspaceApiError';
  }
}

// Only configured deployments load the Supabase chunk. Tokens are attached to
// same-origin project requests; no session cookie or client-supplied owner is used.
export async function supabaseAuthorizationHeader(): Promise<Record<string, string>> {
  if (!import.meta.env.VITE_SUPABASE_URL || !(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY)) return {};
  try {
    const { getSupabaseAccessToken } = await import('../lib/supabase');
    const token = await getSupabaseAccessToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

export async function workspaceFetcher<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    credentials: 'same-origin',
    headers: await supabaseAuthorizationHeader(),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new WorkspaceApiError(typeof body.error === 'string' ? body.error : 'Workspace request failed.', response.status);
  }
  return response.json() as Promise<T>;
}

export async function workspaceMutation<T>(url: string, method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(await supabaseAuthorizationHeader()) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new WorkspaceApiError(typeof result.error === 'string' ? result.error : 'Workspace change could not be saved.', response.status);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}
