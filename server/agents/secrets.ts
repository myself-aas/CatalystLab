import { openSecret, sealSecret } from '../../src/crypto/aead';
import { KeyConfigError, keyringFromEnv, type Keyring } from '../../src/crypto/keys';
import type { SealedEnvelope } from '../db/agentSchema';

/**
 * Thrown when a secret write/open is attempted without a configured
 * keyring. Fail-closed by design: callers must never fall back to
 * storing plaintext when this surfaces (connections ADR decision 2).
 */
export class SecretsUnavailableError extends Error {
  constructor() {
    super('Secret storage is not configured.');
    this.name = 'SecretsUnavailableError';
  }
}

export interface SecretStore {
  sealConnectionSecret(connectionId: string, plaintext: string): Promise<SealedEnvelope>;
  openConnectionSecret(connectionId: string, envelope: unknown): Promise<string>;
  sealOAuthVerifier(stateId: string, verifier: string): Promise<SealedEnvelope>;
  openOAuthVerifier(stateId: string, envelope: unknown): Promise<string>;
  /** Generic context-bound seal/open (D9 deployment credentials). */
  sealWithContext(context: string, plaintext: string): Promise<SealedEnvelope>;
  openWithContext(context: string, envelope: unknown): Promise<string>;
}

/** The seal context binds each envelope to its row; envelopes cannot be moved between rows. */
export function connectionContext(connectionId: string): string {
  return `connection:${connectionId}`;
}

export function oauthStateContext(stateId: string): string {
  return `oauth-state:${stateId}`;
}

export function createSecretStore(keyring: Keyring | null): SecretStore {
  return {
    async sealConnectionSecret(connectionId, plaintext) {
      if (!keyring) throw new SecretsUnavailableError();
      return sealSecret(plaintext, keyring, connectionContext(connectionId));
    },
    async openConnectionSecret(connectionId, envelope) {
      if (!keyring) throw new SecretsUnavailableError();
      return openSecret(envelope, keyring, connectionContext(connectionId));
    },
    async sealOAuthVerifier(stateId, verifier) {
      if (!keyring) throw new SecretsUnavailableError();
      return sealSecret(verifier, keyring, oauthStateContext(stateId));
    },
    async openOAuthVerifier(stateId, envelope) {
      if (!keyring) throw new SecretsUnavailableError();
      return openSecret(envelope, keyring, oauthStateContext(stateId));
    },
    async sealWithContext(context, plaintext) {
      if (!keyring) throw new SecretsUnavailableError();
      return sealSecret(plaintext, keyring, context);
    },
    async openWithContext(context, envelope) {
      if (!keyring) throw new SecretsUnavailableError();
      return openSecret(envelope, keyring, context);
    },
  };
}

/**
 * Builds a store from an environment-shaped record (`DATA_KEY_*` +
 * `DATA_KEY_CURRENT`). A missing/invalid keyring yields a fail-closed
 * null store rather than throwing at boot: read paths still work, and
 * every secret write/open surfaces `SecretsUnavailableError`.
 */
export async function secretStoreFromEnv(env: Record<string, unknown>): Promise<SecretStore> {
  try {
    return createSecretStore(await keyringFromEnv(env));
  } catch (error) {
    if (error instanceof KeyConfigError) return createSecretStore(null);
    throw error;
  }
}
