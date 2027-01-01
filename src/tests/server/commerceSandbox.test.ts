// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  CommerceDeniedError,
  createMockCommerceLedger,
  createMockCommerceTransport,
  executeMockCheckout,
  type CommerceTransport,
} from '../../../server/agents/commerceSandbox';
import { validateOutboundUrl } from '../../../server/agents/outboundUrl';

/**
 * PAY-01…04 default-deny matrix (A8/MP-4): commerce stays sandbox-only.
 * PAY-01 default-deny all real payments; PAY-02 mock 402 flow records
 * receipt; PAY-03 duplicate transaction blocked; PAY-04 user approval
 * required. Live payments require separate legal/processor authorization.
 */

const ENABLED = { COMMERCE_SANDBOX_ENABLED: '1' };
const baseRequest = {
  protocol: 'acp' as const,
  amountCents: 1299,
  currency: 'USD',
  idempotencyKey: 'order-1',
  approvedByUser: 'owner-1',
};

function countingTransport(): CommerceTransport & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async post(url: string) {
      calls.push(url);
      return { status: 200, body: { settled: true } };
    },
  };
}

async function expectDenied(promise: Promise<unknown>, code: string): Promise<void> {
  let caught: unknown = null;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(CommerceDeniedError);
  expect((caught as CommerceDeniedError).code).toBe(code);
}

describe('PAY-01 default-deny', () => {
  it('denies when the sandbox flag is unset, empty, or anything but exactly "1"', async () => {
    await expectDenied(executeMockCheckout({}, baseRequest), 'sandbox-disabled');
    await expectDenied(executeMockCheckout({ env: { COMMERCE_SANDBOX_ENABLED: '' } }, baseRequest), 'sandbox-disabled');
    await expectDenied(executeMockCheckout({ env: { COMMERCE_SANDBOX_ENABLED: 'true' } }, baseRequest), 'sandbox-disabled');
    await expectDenied(executeMockCheckout({ env: { COMMERCE_SANDBOX_ENABLED: 'yes' } }, baseRequest), 'sandbox-disabled');
  });

  it('the flag dominates even an injected transport', async () => {
    const transport = countingTransport();
    await expectDenied(
      executeMockCheckout({ env: {}, transport, ledger: createMockCommerceLedger() }, baseRequest),
      'sandbox-disabled',
    );
    expect(transport.calls).toEqual([]);
  });

  it('the built-in mock transport never addresses a reachable origin', async () => {
    // The sandbox URL passes the SSRF validator only under the explicit
    // mock allowance; production validation still rejects it outright.
    expect(() => validateOutboundUrl('https://acp.commerce-sandbox.invalid/checkout')).toThrow();
    const receipt = await executeMockCheckout(
      { env: ENABLED, ledger: createMockCommerceLedger() },
      baseRequest,
    );
    expect(receipt.status).toBe('mock_completed');
  });
});

describe('PAY-04 user approval required', () => {
  it('denies without approvedByUser even when enabled', async () => {
    await expectDenied(
      executeMockCheckout({ env: ENABLED, ledger: createMockCommerceLedger() }, { ...baseRequest, approvedByUser: undefined }),
      'approval-required',
    );
    await expectDenied(
      executeMockCheckout({ env: ENABLED, ledger: createMockCommerceLedger() }, { ...baseRequest, approvedByUser: '  ' }),
      'approval-required',
    );
  });
});

describe('PAY-02 mock 402 flow records receipt', () => {
  it('x402 returns a recorded challenge first, then completes with proof', async () => {
    const ledger = createMockCommerceLedger();
    const transport = countingTransport();
    const challenge = await executeMockCheckout(
      { env: ENABLED, transport, ledger },
      { ...baseRequest, protocol: 'x402', idempotencyKey: 'x402-1' },
    );
    expect(challenge.status).toBe('mock_402_challenge');
    expect(ledger.get('x402-1')).toMatchObject({ status: 'mock_402_challenge', receiptId: challenge.receiptId });

    const completed = await executeMockCheckout(
      { env: ENABLED, transport, ledger },
      { ...baseRequest, protocol: 'x402', idempotencyKey: 'x402-1', paymentProof: 'mock-proof' },
    );
    expect(completed.status).toBe('mock_completed');
    expect(completed.receiptId).toBe(challenge.receiptId);
    expect(ledger.get('x402-1')?.status).toBe('mock_completed');
  });

  it('mock transport challenge is a 402 for the built-in transport', async () => {
    const transport = createMockCommerceTransport();
    const response = await transport.post('https://x402.commerce-sandbox.invalid/checkout', { amountCents: 500 });
    expect(response.status).toBe(402);
  });
});

describe('PAY-03 duplicate transaction blocked', () => {
  it('same idempotency key returns the original receipt without a second charge', async () => {
    const ledger = createMockCommerceLedger();
    const transport = countingTransport();
    const first = await executeMockCheckout({ env: ENABLED, transport, ledger }, baseRequest);
    const second = await executeMockCheckout({ env: ENABLED, transport, ledger }, baseRequest);
    expect(second.receiptId).toBe(first.receiptId);
    expect(second.duplicate).toBe(true);
    expect(first.duplicate).toBe(false);
    expect(transport.calls).toHaveLength(1);
    expect(ledger.size).toBe(1);
  });

  it('different idempotency keys are independent transactions', async () => {
    const ledger = createMockCommerceLedger();
    const transport = countingTransport();
    const a = await executeMockCheckout({ env: ENABLED, transport, ledger }, { ...baseRequest, idempotencyKey: 'a' });
    const b = await executeMockCheckout({ env: ENABLED, transport, ledger }, { ...baseRequest, idempotencyKey: 'b' });
    expect(a.receiptId).not.toBe(b.receiptId);
    expect(transport.calls).toHaveLength(2);
  });
});

describe('request validation', () => {
  it('denies non-positive, fractional, or malformed amounts and currencies', async () => {
    const deps = { env: ENABLED, ledger: createMockCommerceLedger() };
    await expectDenied(executeMockCheckout(deps, { ...baseRequest, amountCents: 0 }), 'invalid-request');
    await expectDenied(executeMockCheckout(deps, { ...baseRequest, amountCents: -5 }), 'invalid-request');
    await expectDenied(executeMockCheckout(deps, { ...baseRequest, amountCents: 12.5 }), 'invalid-request');
    await expectDenied(executeMockCheckout(deps, { ...baseRequest, currency: 'usd' }), 'invalid-request');
    await expectDenied(executeMockCheckout(deps, { ...baseRequest, currency: 'USDT' }), 'invalid-request');
    await expectDenied(executeMockCheckout(deps, { ...baseRequest, idempotencyKey: ' ' }), 'invalid-request');
  });
});
