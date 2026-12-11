// @vitest-environment node
/**
 * POST /api/premium/api-keys settles $0.001 (pricing.basic). A key bought there
 * must not carry more than that buys: no Pro or Enterprise permissions, and no
 * Pro ($29/month) or Enterprise ($99/month) tier when the key is presented.
 *
 * Before the fix, checkApiKey derived the tier from the permissions the buyer
 * asked for, so `permissions: ["market:premium"]` on a $0.001 key gave the
 * unlimited Enterprise tier, and the route accepted any permission.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const PAY_TO = '0x1111111111111111111111111111111111111111';
const BUYER = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

afterEach(() => {
  vi.doUnmock('@/lib/storage');
  vi.doUnmock('@/lib/api-keys');
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A key record exactly as POST /api/premium/api-keys stored it before the fix. */
function cheapKeyRecord(key: string, permissions: string[]) {
  const now = new Date();
  const expiresAt = new Date(now);
  expiresAt.setMonth(expiresAt.getMonth() + 1);
  return {
    id: `key_${crypto.randomUUID()}`,
    owner: BUYER,
    key,
    name: 'Cheap key',
    permissions,
    rateLimit: 10000,
    usageToday: 0,
    usageMonth: 0,
    createdAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
    active: true,
  };
}

/** Load lib/x402 over a persistent store that holds the given premium-store records. */
async function loadX402With(records: ReturnType<typeof cheapKeyRecord>[]) {
  vi.resetModules();
  vi.stubEnv('X402_PAYMENT_ADDRESS', PAY_TO);
  const store = new Map(records.map((r) => [`apikeys:${r.id}`, r]));
  vi.doMock('@/lib/storage', () => ({
    get: vi.fn(async (k: string) => store.get(k) ?? null),
    scan: vi.fn(async () => ({ cursor: '0', keys: [...store.keys()] })),
    isPersistentStorage: () => true,
  }));
  vi.doMock('@/lib/api-keys', () => ({ validateApiKey: vi.fn(async () => null) }));
  return import('@/lib/x402');
}

function keyRequest(key: string, path = '/api/v2/global') {
  return new NextRequest(`https://api.test${path}`, { headers: { 'X-API-Key': key } });
}

describe('checkApiKey on keys bought through /api/premium/api-keys', () => {
  it('does not give a $0.001 key with market:premium the unlimited enterprise tier', async () => {
    const key = 'cda_' + 'P'.repeat(32);
    const { checkApiKey } = await loadX402With([cheapKeyRecord(key, ['market:premium'])]);

    const info = await checkApiKey(keyRequest(key));

    expect(info).not.toBeNull();
    expect(info?.tier).not.toBe('enterprise');
    expect(info).toEqual({ tier: 'free', remaining: 100 });
  });

  it('does not give a $0.001 key with ai:analyze the pro tier', async () => {
    const key = 'cda_' + 'A'.repeat(32);
    const { checkApiKey } = await loadX402With([cheapKeyRecord(key, ['ai:analyze'])]);

    expect((await checkApiKey(keyRequest(key)))?.tier).toBe('free');
  });

  it('holds a $0.001 key with market:premium to the free daily limit on v2 routes', async () => {
    const key = 'cda_' + 'L'.repeat(32);
    const { hybridAuthMiddleware, API_TIERS } = await loadX402With([
      cheapKeyRecord(key, ['market:premium']),
    ]);

    const limit = API_TIERS.free.requestsPerDay;
    for (let i = 0; i < limit; i++) {
      expect(await hybridAuthMiddleware(keyRequest(key), '/api/v2/global')).toBeNull();
    }
    const over = await hybridAuthMiddleware(keyRequest(key), '/api/v2/global');
    expect(over?.status).toBe(429);
  });
});

// --- The route itself ---------------------------------------------------------

function passPayment(from: string, amount: string, to: string, network: string, asset: string) {
  const now = Math.floor(Date.now() / 1000);
  return Buffer.from(
    JSON.stringify({
      x402Version: 2,
      scheme: 'exact',
      network,
      payload: {
        signature: '0xabc',
        authorization: { from, to, asset, amount, nonce: '0x01', validAfter: now - 10, validBefore: now + 300 },
      },
    })
  ).toString('base64');
}

async function routeWithPass() {
  vi.resetModules();
  vi.stubEnv('X402_PAYMENT_ADDRESS', PAY_TO);
  vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '');
  const config = await import('@/lib/x402/config');
  const passes = await import('@/lib/x402/passes');
  const passRoute = await import('@/app/api/premium/pass/[duration]/route');

  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (String(url).endsWith('/verify')) return new Response(JSON.stringify({ isValid: true }));
      if (String(url).endsWith('/settle')) {
        return new Response(JSON.stringify({ success: true, transaction: '0xfeed' }));
      }
      return new Response('unexpected', { status: 500 });
    })
  );
  const bought = await passRoute.POST(
    new NextRequest('http://localhost/api/premium/pass/hour', {
      method: 'POST',
      headers: {
        'X-Payment': passPayment(
          BUYER,
          passes.PASS_CONFIG.hour.priceUsdc,
          config.PAYMENT_ADDRESS,
          config.CURRENT_NETWORK,
          config.USDC_ADDRESS
        ),
      },
    }),
    { params: Promise.resolve({ duration: 'hour' }) }
  );
  const { pass } = (await bought.json()) as { pass: { token: string } };
  vi.stubGlobal('fetch', vi.fn());
  const route = await import('@/app/api/premium/api-keys/route');

  const create = (body: Record<string, unknown>) =>
    route.POST(
      new NextRequest('http://localhost/api/premium/api-keys', {
        method: 'POST',
        headers: { 'X-Pass-Token': pass.token, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
    );
  const list = async () =>
    (
      await route.GET(
        new NextRequest('http://localhost/api/premium/api-keys', { headers: { 'X-Pass-Token': pass.token } })
      )
    ).json();
  return { create, list };
}

describe('POST /api/premium/api-keys', () => {
  it.each([['market:premium'], ['defi:premium'], ['ai:analyze'], ['export:json']])(
    'refuses %s on a key that only settled the $0.001 key price, and stores nothing',
    async (permission) => {
      const { create, list } = await routeWithPass();

      const res = await create({ name: 'Greedy key', permissions: ['market:read', permission] });
      const body = await res.json();

      expect(res.status).toBe(403);
      expect(body.error).toBe('Permission requires a paid tier');
      expect(body.message).toContain(permission);
      expect((await list()).keys).toEqual([]);
    }
  );

  it('issues a free-tier key held to the free daily limit, whatever rate limit is asked for', async () => {
    const { create, list } = await routeWithPass();

    const res = await create({ name: 'Honest key', permissions: ['market:read'], rateLimit: 10000 });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.key.tier).toBe('free');
    expect(body.key.permissions).toEqual(['market:read']);
    expect(body.key.rateLimit).toBe(100);

    const listed = await list();
    expect(listed.limits).toMatchObject({ defaultRateLimit: 100, maxRateLimit: 100 });
  });
});
