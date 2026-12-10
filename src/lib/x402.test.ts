// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => {
  process.env.X402_PAYMENT_ADDRESS = '0x1111111111111111111111111111111111111111';
  process.env.INTERNAL_API_KEY = 'internal-secret-for-tests-0123456789';
  return {
    verifyPayment: vi.fn(),
    settlePayment: vi.fn(),
    validateApiKey: vi.fn(),
  };
});

vi.mock('@x402/core/server', () => ({
  HTTPFacilitatorClient: class {},
  x402ResourceServer: class {
    verifyPayment = mocks.verifyPayment;
    settlePayment = mocks.settlePayment;
  },
}));
vi.mock('@x402/evm/exact/server', () => ({ registerExactEvmScheme: vi.fn() }));
vi.mock('./webhooks', () => ({
  sendWebhook: vi.fn().mockResolvedValue(undefined),
  webhookPayloads: { paymentReceived: vi.fn(() => ({})) },
}));
vi.mock('@/lib/storage', () => ({
  get: vi.fn().mockResolvedValue(null),
  scan: vi.fn().mockResolvedValue({ cursor: '0', keys: [] }),
  isPersistentStorage: () => false,
}));
vi.mock('@/lib/api-keys', () => ({ validateApiKey: mocks.validateApiKey }));

import {
  checkApiKey,
  createPaymentRequired,
  hybridAuthMiddleware,
  verifyX402Payment,
} from './x402';

function paidRequest(headers: Record<string, string> = {}) {
  const required = createPaymentRequired('0.001', 'test', 'https://api.test/api/v2/coins');
  const payment = { x402Version: 2, accepted: required.accepts[0], payload: { signature: '0xsig' } };
  const header = Buffer.from(JSON.stringify(payment)).toString('base64');
  return {
    required,
    request: new NextRequest('https://api.test/api/v2/coins', {
      headers: { 'X-PAYMENT': header, ...headers },
    }),
  };
}

beforeEach(() => {
  mocks.verifyPayment.mockReset();
  mocks.settlePayment.mockReset();
  mocks.validateApiKey.mockReset().mockResolvedValue(null);
});

describe('verifyX402Payment', () => {
  it('rejects a payment whose settlement fails, even though it verified', async () => {
    mocks.verifyPayment.mockResolvedValue({ isValid: true });
    mocks.settlePayment.mockResolvedValue({ success: false, errorReason: 'transaction reverted' });
    const { request, required } = paidRequest();

    const result = await verifyX402Payment(request, required);

    expect(result.valid).toBe(false);
    expect(result.error).toContain('transaction reverted');
  });

  it('accepts a payment only after settlement succeeds', async () => {
    mocks.verifyPayment.mockResolvedValue({ isValid: true });
    mocks.settlePayment.mockResolvedValue({ success: true, transaction: '0xabc' });
    const { request, required } = paidRequest();

    const result = await verifyX402Payment(request, required);

    expect(result).toEqual({ valid: true, settlementId: '0xabc' });
    expect(mocks.settlePayment).toHaveBeenCalledWith(expect.anything(), required.accepts[0]);
  });

  it('rejects when the facilitator throws during settlement', async () => {
    mocks.verifyPayment.mockResolvedValue({ isValid: true });
    mocks.settlePayment.mockRejectedValue(new Error('facilitator down'));
    const { request, required } = paidRequest();

    expect((await verifyX402Payment(request, required)).valid).toBe(false);
  });
});

describe('checkApiKey', () => {
  it.each(['ent_made_up', 'cda_ent_made_up', 'pro_made_up', 'cda_made_up', 'free_x'])(
    'gives no tier to an unissued key that only has a tier-looking prefix (%s)',
    async (key) => {
      const request = new NextRequest('https://api.test/api/v2/coins', {
        headers: { 'X-API-Key': key },
      });
      expect(await checkApiKey(request)).toBeNull();
    }
  );

  it('uses the tier of a key the key store actually issued', async () => {
    mocks.validateApiKey.mockResolvedValue({
      tier: 'pro',
      rateLimit: 10000,
      usageToday: 10,
      active: true,
    });
    const request = new NextRequest('https://api.test/api/v2/coins', {
      headers: { 'X-API-Key': 'cda_pro_issued_key_for_test' },
    });
    expect(await checkApiKey(request)).toEqual({ tier: 'pro', remaining: 9990 });
  });
});

describe('hybridAuthMiddleware', () => {
  it('does not let a client skip payment by claiming to be an internal batch call', async () => {
    const request = new NextRequest('https://api.test/api/v2/coins', {
      headers: { 'X-Internal-Batch': 'true', 'X-API-Key': 'ent_made_up' },
    });
    const response = await hybridAuthMiddleware(request, '/api/v2/coins');
    expect(response?.status).toBe(402);
  });

  it('refuses access when the payment verified but did not settle', async () => {
    mocks.verifyPayment.mockResolvedValue({ isValid: true });
    mocks.settlePayment.mockResolvedValue({ success: false, errorReason: 'insufficient funds' });
    const { request } = paidRequest();
    const response = await hybridAuthMiddleware(request, '/api/v2/coins');
    expect(response?.status).toBe(402);
  });

  it('accepts a batch sub-request that carries the server-held internal secret', async () => {
    const request = new NextRequest('https://api.test/api/v2/coins', {
      headers: { 'X-Internal-Batch': 'internal-secret-for-tests-0123456789' },
    });
    expect(await hybridAuthMiddleware(request, '/api/v2/coins')).toBeNull();
  });
});
