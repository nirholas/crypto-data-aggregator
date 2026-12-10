import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@vercel/kv', () => ({
  kv: {
    get: vi.fn(async () => ({
      userId: 'u1',
      items: [{ coinId: 'bitcoin', symbol: 'BTC', name: 'Bitcoin', addedAt: '2026-01-01' }],
      updatedAt: '2026-01-01',
    })),
    set: vi.fn(),
    ping: vi.fn(async () => 'PONG'),
  },
}));
vi.mock('@/lib/x402/server', () => ({
  x402Server: {},
  getServerStatus: vi.fn(() => ({ ready: true })),
}));

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  });
}

function geckoCalls(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls
    .map((c) => ({ url: String(c[0]), init: (c[1] ?? {}) as { headers?: Record<string, string> } }))
    .filter((c) => /coingecko\.com/.test(c.url));
}

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('COINGECKO_API_KEY', 'demo-key');
  vi.stubEnv('COINGECKO_PRO_API_KEY', '');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('library callers use the shared CoinGecko client', () => {
  it('watchlist prices are requested with the key and read from the response', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ bitcoin: { usd: 101, usd_24h_change: 1 } }));
    vi.stubGlobal('fetch', fetchMock);
    const { getWatchlistWithPrices } = await import('@/lib/watchlist/service');

    const result = await getWatchlistWithPrices('u1');

    expect(result.prices).toEqual({ bitcoin: 101 });
    const [call] = geckoCalls(fetchMock);
    expect(call.url).toContain('https://api.coingecko.com/api/v3/simple/price?');
    expect(call.url).toContain('include_24hr_change=true');
    expect(call.init.headers?.['x-cg-demo-api-key']).toBe('demo-key');
  });

  it('watchlist prices are empty, not invented, while CoinGecko rate limits', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 429 })));
    const { getWatchlistWithPrices } = await import('@/lib/watchlist/service');

    const result = await getWatchlistWithPrices('u1');

    expect(result.prices).toEqual({});
  });

  it('the liquidation heatmap returns no ranges when there is no price', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 429 })));
    const { getLiquidationHeatmap } = await import('@/lib/coinglass');

    const heatmap = await getLiquidationHeatmap('btc');

    expect(heatmap).toEqual({ priceRanges: [], currentPrice: 0 });
  });

  it('wallet analysis answers 503 with Retry-After instead of pricing ETH at a made-up value', async () => {
    const fetchMock = vi.fn(async (input: unknown) => {
      const url = String(input);
      if (url.includes('coingecko.com')) {
        return new Response('', { status: 429, headers: { 'retry-after': '45' } });
      }
      return jsonResponse({ status: '1', result: '0' });
    });
    vi.stubGlobal('fetch', fetchMock);
    const { NextRequest } = await import('next/server');
    const { analyzeWallet } = await import('@/lib/premium-whales');

    const response = await analyzeWallet(
      new NextRequest(
        'http://localhost/api/premium/wallets/analyze?address=0x28c6c06298d514db089934071355e5743bf21d60'
      )
    );

    expect(response.status).toBe(503);
    expect(response.headers.get('Retry-After')).toBe('45');
    const body = await response.json();
    expect(body.error).toBe('market_data_unavailable');
  });

  it('the health probe reports a rate limit as degraded and does not serve an old success', async () => {
    let limited = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown) => {
        const url = String(input);
        if (url.includes('api.coingecko.com')) {
          return limited
            ? new Response('', { status: 429 })
            : jsonResponse({ gecko_says: '(V3) To the Moon!' });
        }
        return jsonResponse({});
      })
    );
    const { performHealthCheck } = await import('@/lib/health-check');

    const first = await performHealthCheck(true);
    expect(first.checks.find((c) => c.name === 'coingecko')?.status).toBe('healthy');

    limited = true;
    const second = await performHealthCheck(true);
    const check = second.checks.find((c) => c.name === 'coingecko');
    expect(check?.status).toBe('degraded');
    expect(check?.error).toBe('HTTP 429');
  });

  it('a timed-out health probe is unhealthy', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown) => {
        if (String(input).includes('api.coingecko.com')) {
          throw new DOMException('The operation was aborted', 'AbortError');
        }
        return jsonResponse({});
      })
    );
    const { performHealthCheck } = await import('@/lib/health-check');

    const result = await performHealthCheck(true);

    expect(result.checks.find((c) => c.name === 'coingecko')?.status).toBe('unhealthy');
  });
});
