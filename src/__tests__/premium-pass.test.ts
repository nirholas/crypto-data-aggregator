// @vitest-environment node
/**
 * Access passes bought through POST /api/premium/pass/{duration} must unlock the
 * real premium routes, be bound to the wallet that settled the payment (never
 * to a header), use CSPRNG identifiers, refuse to sell in production when they
 * cannot be persisted, and must not let one payer see another payer's API keys.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const PAY_TO = '0x1111111111111111111111111111111111111111';
const BUYER_A = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const BUYER_B = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

function passPayment(from: string, amount: string, to: string, network: string, asset: string) {
  const now = Math.floor(Date.now() / 1000);
  return Buffer.from(
    JSON.stringify({
      x402Version: 2,
      scheme: 'exact',
      network,
      payload: {
        signature: '0xabc',
        authorization: {
          from,
          to,
          asset,
          amount,
          nonce: '0x01',
          validAfter: now - 10,
          validBefore: now + 300,
        },
      },
    })
  ).toString('base64');
}

function settlingFacilitator() {
  return vi.fn(async (url: string) => {
    if (String(url).endsWith('/verify')) return new Response(JSON.stringify({ isValid: true }));
    if (String(url).endsWith('/settle')) {
      return new Response(JSON.stringify({ success: true, transaction: '0xfeed' }));
    }
    return new Response('unexpected', { status: 500 });
  });
}

async function loadModules(env: Record<string, string> = {}) {
  vi.resetModules();
  vi.stubEnv('X402_PAYMENT_ADDRESS', PAY_TO);
  vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '');
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  const config = await import('@/lib/x402/config');
  const passes = await import('@/lib/x402/passes');
  const passRoute = await import('@/app/api/premium/pass/[duration]/route');
  return { config, passes, passRoute };
}

async function buyHourPass(
  mods: Awaited<ReturnType<typeof loadModules>>,
  from: string,
  extraHeaders: Record<string, string> = {}
) {
  const { config, passes, passRoute } = mods;
  const header = passPayment(
    from,
    passes.PASS_CONFIG.hour.priceUsdc,
    config.PAYMENT_ADDRESS,
    config.CURRENT_NETWORK,
    config.USDC_ADDRESS
  );
  vi.stubGlobal('fetch', settlingFacilitator());
  const res = await passRoute.POST(
    new NextRequest('http://localhost/api/premium/pass/hour', {
      method: 'POST',
      headers: { 'X-Payment': header, ...extraHeaders },
    }),
    { params: Promise.resolve({ duration: 'hour' }) }
  );
  vi.unstubAllGlobals();
  return res;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('access pass purchase', () => {
  it('issues a bearer token with a CSPRNG pass id, never Math.random', async () => {
    const mods = await loadModules();
    const random = vi.spyOn(Math, 'random');

    const res = await buyHourPass(mods, BUYER_A);
    const body = await res.json();

    expect(res.status).toBe(201);
    expect(body.pass.id).toMatch(/^pass_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(body.pass.token).toMatch(/^cdapass_[A-Za-z0-9]{43}$/);
    expect(res.headers.get('Cache-Control')).toContain('no-store');
    expect(random).not.toHaveBeenCalled();
  });

  it('binds the pass to the settled payer, not to an X-Wallet-Address header', async () => {
    const mods = await loadModules();
    const res = await buyHourPass(mods, BUYER_A, { 'X-Wallet-Address': BUYER_B });
    expect(res.status).toBe(201);

    expect(await mods.passes.getActivePass(BUYER_A)).not.toBeNull();
    expect(await mods.passes.getActivePass(BUYER_B)).toBeNull();
  });

  it('refuses to sell a pass in production when passes cannot be persisted', async () => {
    const mods = await loadModules({ NODE_ENV: 'production' });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const res = await mods.passRoute.POST(
      new NextRequest('http://localhost/api/premium/pass/hour', { method: 'POST' }),
      { params: Promise.resolve({ duration: 'hour' }) }
    );

    expect(res.status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('never returns the stored token hash', async () => {
    const mods = await loadModules();
    await buyHourPass(mods, BUYER_A);

    const res = await mods.passRoute.GET(
      new NextRequest('http://localhost/api/premium/pass/hour', {
        headers: { 'X-Wallet-Address': BUYER_A },
      }),
      { params: Promise.resolve({ duration: 'hour' }) }
    );
    const text = await res.text();

    expect(res.status).toBe(200);
    expect(text).toContain('"activePass"');
    expect(text).not.toContain('tokenHash');
  });
});

describe('premium routes honour a valid pass', () => {
  it('serves a custom-middleware premium route on the pass token without a payment', async () => {
    const mods = await loadModules();
    const { pass } = (await (await buyHourPass(mods, BUYER_A)).json()) as {
      pass: { token: string };
    };
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { x402PremiumMiddleware } = await import('@/lib/x402-middleware');

    const result = await x402PremiumMiddleware(
      new NextRequest('http://localhost/api/premium/ai/sentiment', {
        headers: { Authorization: `Bearer ${pass.token}` },
      }),
      '/api/premium/ai/sentiment'
    );

    expect(result).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('serves an @x402/next premium route on the pass token without a payment', async () => {
    const mods = await loadModules();
    const { pass } = (await (await buyHourPass(mods, BUYER_A)).json()) as {
      pass: { token: string };
    };
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { GET } = await import('@/app/api/premium/api-keys/route');
    // The x402 SDK syncs with its facilitator when the route module loads;
    // only calls made while serving the request matter here.
    await new Promise((resolve) => setImmediate(resolve));
    fetchMock.mockClear();

    const res = await GET(
      new NextRequest('http://localhost/api/premium/api-keys', {
        headers: { 'X-Pass-Token': pass.token },
      })
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('X-RateLimit-Limit')).toBe(String(mods.passes.PASS_CONFIG.hour.rateLimit));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not unlock anything from a wallet address header alone', async () => {
    const mods = await loadModules();
    await buyHourPass(mods, BUYER_A);
    vi.stubGlobal('fetch', vi.fn());
    const { x402PremiumMiddleware } = await import('@/lib/x402-middleware');

    const result = await x402PremiumMiddleware(
      new NextRequest('http://localhost/api/premium/ai/sentiment', {
        headers: { 'X-Wallet-Address': BUYER_A },
      }),
      '/api/premium/ai/sentiment'
    );

    expect(result?.status).toBe(402);
  });

  it('answers 401 for an unknown or forged pass token', async () => {
    await loadModules();
    vi.stubGlobal('fetch', vi.fn());
    const { x402PremiumMiddleware } = await import('@/lib/x402-middleware');

    const result = await x402PremiumMiddleware(
      new NextRequest('http://localhost/api/premium/ai/sentiment', {
        headers: { 'X-Pass-Token': `cdapass_${'A'.repeat(43)}` },
      }),
      '/api/premium/ai/sentiment'
    );

    expect(result?.status).toBe(401);
  });
});

describe('GET /api/premium/api-keys', () => {
  it("lists only the caller's own keys", async () => {
    const mods = await loadModules();
    const tokenA = ((await (await buyHourPass(mods, BUYER_A)).json()) as { pass: { token: string } })
      .pass.token;
    const tokenB = ((await (await buyHourPass(mods, BUYER_B)).json()) as { pass: { token: string } })
      .pass.token;
    vi.stubGlobal('fetch', vi.fn());
    const { GET, POST } = await import('@/app/api/premium/api-keys/route');

    const created = await POST(
      new NextRequest('http://localhost/api/premium/api-keys', {
        method: 'POST',
        headers: { 'X-Pass-Token': tokenA, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Buyer A bot' }),
      })
    );
    expect(created.status).toBe(200);

    const listA = await (
      await GET(new NextRequest('http://localhost/api/premium/api-keys', { headers: { 'X-Pass-Token': tokenA } }))
    ).json();
    const listB = await (
      await GET(new NextRequest('http://localhost/api/premium/api-keys', { headers: { 'X-Pass-Token': tokenB } }))
    ).json();

    expect(listA.keys.map((k: { name: string }) => k.name)).toEqual(['Buyer A bot']);
    expect(listB.keys).toEqual([]);
  });
});

describe('getVerifiedCaller', () => {
  it('reads the signer of the SDK-verified PAYMENT-SIGNATURE, never X-Payment or a wallet header', async () => {
    await loadModules();
    const { getVerifiedCaller } = await import('@/lib/premium-pass');
    const signed = (from: string) =>
      Buffer.from(JSON.stringify({ x402Version: 2, payload: { authorization: { from } } })).toString('base64');

    expect(
      getVerifiedCaller(
        new NextRequest('http://localhost/x', { headers: { 'PAYMENT-SIGNATURE': signed(BUYER_A.toUpperCase().replace('0X', '0x')) } })
      )
    ).toBe(BUYER_A);
    expect(
      getVerifiedCaller(
        new NextRequest('http://localhost/x', { headers: { 'X-Payment': signed(BUYER_A), 'X-Wallet-Address': BUYER_A } })
      )
    ).toBeNull();
  });
});
