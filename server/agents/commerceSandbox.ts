/**
 * Commerce sandbox experiments (A8, MP-4): mock-only adapters for the
 * ACP / UCP / AP2 / x402 / MPP protocol names. There is deliberately NO
 * route, tool, or manifest surface for this module — it is a library for
 * sandbox experiments and default-deny tests until live payments are
 * separately authorized (legal + processor), which has not happened.
 *
 * Default-deny contract (PAY-01…04):
 * - PAY-01: with `COMMERCE_SANDBOX_ENABLED` anything but exactly "1",
 *   every call is denied. Even when enabled, the only transport is an
 *   in-process mock (or an injected one) that never touches the network
 *   and only ever addresses *.invalid sandbox URLs.
 * - PAY-02: the mock 402 flow (x402/MPP) returns a challenge receipt
 *   first; the receipt is recorded in the ledger before completion.
 * - PAY-03: a duplicate idempotency key returns the original receipt
 *   without a second charge (transport is not called again).
 * - PAY-04: a checkout without an explicit user approval
 *   (`approvedByUser`) is denied — approval gates are never bypassed.
 */
import { createHash } from 'node:crypto';
import { validateOutboundUrl } from './outboundUrl';

export type CommerceProtocol = 'acp' | 'ucp' | 'ap2' | 'x402' | 'mpp';

export const COMMERCE_PROTOCOLS: readonly CommerceProtocol[] = ['acp', 'ucp', 'ap2', 'x402', 'mpp'];

/** Protocols whose mock flow starts with a 402-style payment challenge. */
const CHALLENGE_PROTOCOLS = new Set<CommerceProtocol>(['x402', 'mpp']);

export type CommerceDeniedCode = 'sandbox-disabled' | 'approval-required' | 'invalid-request' | 'transport-unavailable';

export class CommerceDeniedError extends Error {
  readonly code: CommerceDeniedCode;
  constructor(code: CommerceDeniedCode, message: string) {
    super(message);
    this.name = 'CommerceDeniedError';
    this.code = code;
  }
}

export interface CommerceTransportResponse {
  status: number;
  body: Record<string, unknown>;
}

export interface CommerceTransport {
  post(url: string, body: Record<string, unknown>): Promise<CommerceTransportResponse>;
}

export interface MockCheckoutRequest {
  protocol: CommerceProtocol;
  amountCents: number;
  currency: string;
  idempotencyKey: string;
  approvedByUser?: string;
  paymentProof?: string;
}

export interface MockReceipt {
  ok: true;
  protocol: CommerceProtocol;
  receiptId: string;
  amountCents: number;
  currency: string;
  status: 'mock_completed' | 'mock_402_challenge';
  duplicate: boolean;
  recordedAt: string;
}

export interface CommerceSandboxDeps {
  env?: Record<string, string | undefined>;
  /** Explicit transport injection (tests). Defaults to the in-process mock. */
  transport?: CommerceTransport;
  ledger?: Map<string, MockReceipt>;
  now?: () => Date;
}

export function commerceSandboxEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.COMMERCE_SANDBOX_ENABLED === '1';
}

export function createMockCommerceLedger(): Map<string, MockReceipt> {
  return new Map();
}

/**
 * In-process mock transport: deterministic, network-free, and refuses
 * any URL that is not an https *.invalid sandbox origin (validated with
 * the same SSRF validator production outbound traffic uses).
 */
export function createMockCommerceTransport(): CommerceTransport {
  return {
    async post(url: string, body: Record<string, unknown>): Promise<CommerceTransportResponse> {
      const parsed = validateOutboundUrl(url, {
        allowMockHost: (candidate) => candidate.hostname.endsWith('.invalid'),
      });
      if (!parsed.hostname.endsWith('.invalid')) {
        throw new CommerceDeniedError('transport-unavailable', 'Mock commerce transport only addresses sandbox .invalid origins.');
      }
      const challenge = body.paymentProof === undefined;
      if (challenge) return { status: 402, body: { challenge: 'mock-payment-required' } };
      return { status: 200, body: { settled: true } };
    },
  };
}

function receiptIdFor(protocol: CommerceProtocol, idempotencyKey: string): string {
  const digest = createHash('sha256').update(`${protocol}:${idempotencyKey}`).digest('hex');
  return `mock_${digest.slice(0, 24)}`;
}

const defaultLedger = createMockCommerceLedger();

export async function executeMockCheckout(
  deps: CommerceSandboxDeps,
  request: MockCheckoutRequest,
): Promise<MockReceipt> {
  const env = deps.env ?? process.env;
  // PAY-01: default-deny. The flag dominates every other input.
  if (!commerceSandboxEnabled(env)) {
    throw new CommerceDeniedError('sandbox-disabled', 'Commerce sandbox is disabled (set COMMERCE_SANDBOX_ENABLED=1 for mock experiments).');
  }
  // PAY-04: user approval is required before any charge-shaped call.
  if (!request.approvedByUser?.trim()) {
    throw new CommerceDeniedError('approval-required', 'Mock checkout requires explicit user approval (approvedByUser).');
  }
  if (!COMMERCE_PROTOCOLS.includes(request.protocol)) {
    throw new CommerceDeniedError('invalid-request', 'Unknown commerce protocol.');
  }
  if (!Number.isSafeInteger(request.amountCents) || request.amountCents <= 0) {
    throw new CommerceDeniedError('invalid-request', 'amountCents must be a positive integer.');
  }
  if (!/^[A-Z]{3}$/.test(request.currency)) {
    throw new CommerceDeniedError('invalid-request', 'currency must be a three-letter uppercase code.');
  }
  if (!request.idempotencyKey.trim()) {
    throw new CommerceDeniedError('invalid-request', 'idempotencyKey is required.');
  }

  const ledger = deps.ledger ?? defaultLedger;
  const existing = ledger.get(request.idempotencyKey);
  // PAY-03: duplicate transaction blocked — same receipt, no second charge.
  if (existing && existing.status === 'mock_completed') {
    return { ...existing, duplicate: true };
  }

  const transport = deps.transport ?? createMockCommerceTransport();
  const url = `https://${request.protocol}.commerce-sandbox.invalid/checkout`;
  const receiptId = receiptIdFor(request.protocol, request.idempotencyKey);
  const recordedAt = (deps.now?.() ?? new Date()).toISOString();

  if (CHALLENGE_PROTOCOLS.has(request.protocol) && !request.paymentProof) {
    // PAY-02: mock 402 flow records the challenge receipt first.
    await transport.post(url, { amountCents: request.amountCents, currency: request.currency });
    const challenge: MockReceipt = {
      ok: true,
      protocol: request.protocol,
      receiptId,
      amountCents: request.amountCents,
      currency: request.currency,
      status: 'mock_402_challenge',
      duplicate: false,
      recordedAt,
    };
    ledger.set(request.idempotencyKey, challenge);
    return challenge;
  }

  const response = await transport.post(url, {
    amountCents: request.amountCents,
    currency: request.currency,
    paymentProof: request.paymentProof ?? 'mock-approved',
    idempotencyKey: request.idempotencyKey,
  });
  if (response.status !== 200) {
    throw new CommerceDeniedError('transport-unavailable', `Mock transport returned status ${response.status}.`);
  }
  const completed: MockReceipt = {
    ok: true,
    protocol: request.protocol,
    receiptId,
    amountCents: request.amountCents,
    currency: request.currency,
    status: 'mock_completed',
    duplicate: false,
    recordedAt,
  };
  ledger.set(request.idempotencyKey, completed);
  return completed;
}
