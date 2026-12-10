import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  });
}

async function load() {
  vi.resetModules();
  return import('@/lib/data-sources');
}

const COIN = {
  id: 'bitcoin',
  symbol: 'btc',
  name: 'Bitcoin',
  current_price: 100,
  market_cap: 2000,
  market_cap_rank: 1,
  total_volume: 50,
  price_change_24h: 1,
  price_change_percentage_24h: 1,
  circulating_supply: 20,
  total_supply: 21,
  max_supply: 21,
  ath: 120,
  ath_change_percentage: -10,
  last_updated: '2026-12-10T00:00:00Z',
};

beforeEach(() => {
  vi.stubEnv('COINGECKO_API_KEY', '');
  vi.stubEnv('COINGECKO_PRO_API_KEY', '');
  vi.stubEnv('SOURCE_ALPHA_URL', '');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('data-sources CoinGecko (ALPHA) requests', () => {
  it('keeps the /api/v3 prefix in the request URL', async () => {
    const fetchMock = vi.fn(async () => jsonResponse([COIN]));
    vi.stubGlobal('fetch', fetchMock);
    const { getCoinMarkets } = await load();

    const coins = await getCoinMarkets({ perPage: 1 });

    expect(coins[0].id).toBe('bitcoin');
    const url = new URL(String((fetchMock.mock.calls[0] as unknown[])[0]));
    expect(url.origin + url.pathname).toBe('https://api.coingecko.com/api/v3/coins/markets');
    expect(url.searchParams.get('per_page')).toBe('1');
  });

  it('sends the configured demo key', async () => {
    vi.stubEnv('COINGECKO_API_KEY', 'demo-key');
    const fetchMock = vi.fn(async () => jsonResponse([COIN]));
    vi.stubGlobal('fetch', fetchMock);
    const { getCoinMarkets } = await load();

    await getCoinMarkets({});

    const init = (fetchMock.mock.calls[0] as unknown[])[1] as { headers: Record<string, string> };
    expect(init.headers['x-cg-demo-api-key']).toBe('demo-key');
  });

  it('answers a rate limit with the generic unavailable error and no other-provider fallback', async () => {
    const fetchMock = vi.fn(async () => new Response('slow down', { status: 429 }));
    vi.stubGlobal('fetch', fetchMock);
    const { getCoinMarkets, DataSourceError } = await load();

    const error = await getCoinMarkets({}).catch((e) => e);

    expect(error).toBeInstanceOf(DataSourceError);
    expect(error.code).toBe('SERVICE_UNAVAILABLE');
    const hosts = fetchMock.mock.calls.map((c) => new URL(String((c as unknown[])[0])).host);
    expect(hosts.every((h) => h === 'api.coingecko.com')).toBe(true);
  });
});

describe('data-sources URL building for other providers', () => {
  it('keeps the base path of the provider', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: [] }));
    vi.stubGlobal('fetch', fetchMock);
    const { fetchFromSource } = await load();

    await fetchFromSource({ source: 'BETA', path: '/assets', params: { limit: 1 } });

    const url = new URL(String((fetchMock.mock.calls[0] as unknown[])[0]));
    expect(url.origin + url.pathname).toBe('https://api.coincap.io/v2/assets');
  });
});
