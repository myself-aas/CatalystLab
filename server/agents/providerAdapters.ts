import { createHash } from 'node:crypto';

/**
 * Provider adapters (Plan 04): the seam between the connection registry
 * and OAuth/MCP providers. Only the deterministic in-repo mock adapter
 * exists in this deployment; the live factory fails closed because no
 * provider registrations exist (connections ADR decision 1). Nothing
 * here performs network I/O.
 */

export class ProviderNotConfiguredError extends Error {
  constructor(message = 'Live provider adapter is not configured in this deployment.') {
    super(message);
    this.name = 'ProviderNotConfiguredError';
  }
}

export class ProviderCallbackError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProviderCallbackError';
  }
}

export interface BeginAuthorizationInput {
  connectionId: string;
  state: string;
  nonce: string;
  codeChallenge: string;
  redirectUri: string;
  scopes: string[];
}

export interface CompleteCallbackInput {
  code: string;
  state: string;
  codeVerifier: string;
  redirectUri: string;
}

export interface TokenSet {
  accessToken: string;
  refreshToken?: string;
  expiresInSeconds: number;
  scopes: string[];
  subject?: string;
  nonceEcho?: string;
}

export interface DiscoveredTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface ProviderAdapter {
  readonly providerId: string;
  beginAuthorization(input: BeginAuthorizationInput): { authorizeUrl: string };
  completeCallback(input: CompleteCallbackInput): Promise<TokenSet>;
  revoke(input: { accessToken: string }): Promise<void>;
  discover(input: { endpoint: string }): Promise<DiscoveredTool[]>;
}

/** PKCE S256 code challenge: base64url(SHA-256(verifier)), no padding. */
export function pkceCodeChallenge(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

interface PendingAuthorization {
  code: string;
  codeChallenge: string;
  redirectUri: string;
  scopes: string[];
  nonce: string;
  subject: string;
}

export const MOCK_PROVIDER_SUBJECT = 'mock-user@example.invalid';

/**
 * Deterministic mock provider on `https://mock.invalid`. Pending
 * authorizations are keyed by state; codes are single-use and bound to
 * the PKCE challenge + redirect URI recorded at begin time.
 */
export class MockProviderAdapter implements ProviderAdapter {
  readonly providerId = 'mock';
  private pending = new Map<string, PendingAuthorization>();
  private counter = 0;
  private declared: DiscoveredTool[] = [];

  /** Simulation control: sets the tool set the next discover() calls return. */
  declareTools(tools: DiscoveredTool[]): void {
    this.declared = structuredClone(tools);
  }

  async discover(_input: { endpoint: string }): Promise<DiscoveredTool[]> {
    return structuredClone(this.declared);
  }

  beginAuthorization(input: BeginAuthorizationInput): { authorizeUrl: string } {
    this.counter += 1;
    const code = `mock-code-${this.counter}`;
    this.pending.set(input.state, {
      code,
      codeChallenge: input.codeChallenge,
      redirectUri: input.redirectUri,
      scopes: [...input.scopes],
      nonce: input.nonce,
      subject: MOCK_PROVIDER_SUBJECT,
    });
    const url = new URL('https://mock.invalid/authorize');
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', 'mock-client');
    url.searchParams.set('redirect_uri', input.redirectUri);
    url.searchParams.set('state', input.state);
    url.searchParams.set('code_challenge', input.codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('scope', input.scopes.join(' '));
    return { authorizeUrl: url.toString() };
  }

  /**
   * Test/simulation helper: mimics the provider redirecting the browser
   * back to the redirect URI with `?code&state`. Not part of the
   * ProviderAdapter contract used by repositories.
   */
  simulateRedirect(authorizeUrl: string): { code: string; state: string } {
    const url = new URL(authorizeUrl);
    const state = url.searchParams.get('state') ?? '';
    const pending = this.pending.get(state);
    if (!pending) throw new ProviderCallbackError('Unknown authorization state.');
    return { code: pending.code, state };
  }

  async completeCallback(input: CompleteCallbackInput): Promise<TokenSet> {
    const pending = this.pending.get(input.state);
    if (!pending || pending.code !== input.code) {
      throw new ProviderCallbackError('Unknown authorization code.');
    }
    // Consume the attempt: any callback burns the code, success or not.
    this.pending.delete(input.state);
    if (input.redirectUri !== pending.redirectUri) {
      throw new ProviderCallbackError('Redirect URI does not match the authorization request.');
    }
    if (pkceCodeChallenge(input.codeVerifier) !== pending.codeChallenge) {
      throw new ProviderCallbackError('PKCE verifier does not match the code challenge.');
    }
    return {
      accessToken: `mock.at.${pending.code}`,
      refreshToken: `mock.rt.${pending.code}`,
      expiresInSeconds: 3600,
      scopes: [...pending.scopes],
      subject: pending.subject,
      nonceEcho: pending.nonce,
    };
  }

  async revoke(_input: { accessToken: string }): Promise<void> {
    // Mock provider: tokens are opaque strings with no server to notify.
  }
}

export function createMockProviderAdapter(): MockProviderAdapter {
  return new MockProviderAdapter();
}

/**
 * Live adapter factory. No live provider registrations exist in this
 * deployment, so this fails closed until credentials + a real
 * implementation land (Plan 03 runtime remainder).
 */
export function createLiveProviderAdapter(_env: Record<string, unknown>): ProviderAdapter {
  throw new ProviderNotConfiguredError();
}

let sharedMock: MockProviderAdapter | undefined;

/** Process-wide mock adapter so begin/callback pairs survive across calls in simulation. */
export function getProviderAdapter(providerId: string, env: Record<string, unknown> = {}): ProviderAdapter {
  if (providerId === 'mock') {
    sharedMock ??= new MockProviderAdapter();
    return sharedMock;
  }
  return createLiveProviderAdapter(env);
}
