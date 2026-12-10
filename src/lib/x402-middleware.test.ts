// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const PAY_TO = '0x1111111111111111111111111111111111111111';
const USDC_BASE = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';

function paymentHeader(network: string, asset: string) {
  const now = Math.floor(Date.now() / 1000);
  return Buffer.from(
    JSON.stringify({
      x402Version: 2,
      scheme: 'exact',
      network,
      payload: {
        signature: '0xdeadbeef',
        authorization: {
          from: '0x2222222222222222222222222222222222222222',
          to: PAY_TO,
          asset,
          amount: '1000000000',
          nonce: '0x01',
          validAfter: now - 10,
          validBefore: now + 300,
        },
      },
    })
  ).toString('base64');
}

async function loadMiddleware(env: Record<string, string>) {
  vi.resetModules();
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  return import('./x402-middleware');
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('x402PremiumMiddleware', () => {
  it('binds settlement to Base mainnet USDC even when the client names another network', async () => {
    const { x402PremiumMiddleware } = await loadMiddleware({
      X402_PAYMENT_ADDRESS: PAY_TO,
      X402_TESTNET: 'false',
    });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const request = new NextRequest('https://api.test/api/premium/ai/sentiment', {
      headers: { 'X-Payment': paymentHeader('eip155:84532', '0x036CbD53842c5426634e7929541eC2318f3dCF7e') },
    });

    const response = await x402PremiumMiddleware(request, '/api/premium/ai/sentiment');

    expect(response?.status).toBe(402);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends the facilitator the server's network and asset", async () => {
    const { x402PremiumMiddleware } = await loadMiddleware({
      X402_PAYMENT_ADDRESS: PAY_TO,
      X402_TESTNET: 'false',
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ isValid: true })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true, transaction: '0xabc' })));
    vi.stubGlobal('fetch', fetchMock);
    const request = new NextRequest('https://api.test/api/premium/ai/sentiment', {
      headers: { 'X-Payment': paymentHeader('eip155:8453', USDC_BASE) },
    });

    expect(await x402PremiumMiddleware(request, '/api/premium/ai/sentiment')).toBeNull();
    const sent = JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body));
    expect(sent.paymentRequirements).toMatchObject({ network: 'eip155:8453', asset: USDC_BASE, payTo: PAY_TO });
  });

  it('refuses paid requests instead of asking for payment to the zero address when no payee is set', async () => {
    const { x402PremiumMiddleware } = await loadMiddleware({ X402_PAYMENT_ADDRESS: '' });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const response = await x402PremiumMiddleware(
      new NextRequest('https://api.test/api/premium/ai/sentiment'),
      '/api/premium/ai/sentiment'
    );
    expect(response?.status).toBe(503);
    expect(JSON.stringify(await response!.json())).not.toContain('0x0000000000000000000000000000000000000000');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
