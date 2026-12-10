import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { coingeckoProxyUrl, resolveProxyRequest } from '@/lib/coingecko-proxy';

const resolve = (path: string, qs = '') => resolveProxyRequest(path.split('/'), new URLSearchParams(qs));

describe('coingeckoProxyUrl', () => {
  it('builds a same-origin URL and drops empty values', () => {
    expect(coingeckoProxyUrl('simple/price', { ids: 'bitcoin,ethereum', vs_currencies: 'usd', x: undefined })).toBe(
      '/api/coingecko/simple/price?ids=bitcoin%2Cethereum&vs_currencies=usd'
    );
    expect(coingeckoProxyUrl('/exchange_rates')).toBe('/api/coingecko/exchange_rates');
  });
});

describe('resolveProxyRequest', () => {
  it('allows the endpoints the browser components use', () => {
    expect(resolve('simple/price', 'ids=bitcoin&vs_currencies=usd&include_24hr_change=true')?.query).toEqual({
      ids: 'bitcoin',
      vs_currencies: 'usd',
      include_24hr_change: 'true',
    });
    expect(resolve('coins/markets', 'vs_currency=usd&per_page=50&price_change_percentage=1h,24h,7d')).not.toBeNull();
    expect(resolve('coins/avalanche-2', 'localization=false')).not.toBeNull();
    expect(resolve('coins/bitcoin/market_chart', 'vs_currency=usd&days=30')).not.toBeNull();
    expect(resolve('search/trending')).not.toBeNull();
    expect(resolve('exchange_rates')).not.toBeNull();
  });

  it('refuses every other path, including traversal and pro-only data', () => {
    for (const path of [
      'coins/list',
      'ping',
      'key',
      'coins/bitcoin/tickers',
      'coins/bitcoin/market_chart/range',
      'coins/../key',
      'coins/%2e%2e/key',
      'simple/price/extra',
    ]) {
      expect(resolve(path), path).toBeNull();
    }
  });

  it('drops unknown parameters, so a caller cannot pass an api key or another host', () => {
    const resolved = resolve('simple/price', 'ids=bitcoin&vs_currencies=usd&x_cg_pro_api_key=abc&x-cg-demo-api-key=abc');
    expect(resolved?.query).toEqual({ ids: 'bitcoin', vs_currencies: 'usd' });
  });

  it('refuses values with unexpected characters and out-of-range page sizes', () => {
    expect(resolve('simple/price', 'ids=bitcoin&vs_currencies=usd/../../x')).toBeNull();
    expect(resolve('simple/price', 'ids=bitcoin%0d%0aX:1&vs_currencies=usd')).toBeNull();
    expect(resolve('coins/markets', 'vs_currency=usd&per_page=251')).toBeNull();
    expect(resolve('coins/markets', 'vs_currency=usd&per_page=0')).toBeNull();
  });
});

describe('GET /api/coingecko/[...path]', () => {
  beforeEach(() => {
    vi.stubEnv('COINGECKO_API_KEY', 'CG-demo');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function call(path: string, qs = '') {
    vi.resetModules();
    const { GET } = await import('@/app/api/coingecko/[...path]/route');
    const request = new Request(`https://example.test/api/coingecko/${path}${qs ? `?${qs}` : ''}`);
    return GET(request as never, { params: Promise.resolve({ path: path.split('/') }) });
  }

  it('forwards an allowed request with the key and caches it for clients', async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(async () => new Response(JSON.stringify({ bitcoin: { usd: 1 } }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const res = await call('simple/price', 'ids=bitcoin&vs_currencies=usd');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ bitcoin: { usd: 1 } });
    expect(res.headers.get('cache-control')).toContain('s-maxage=30');
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd');
    expect(fetchMock.mock.calls[0][1].headers['x-cg-demo-api-key']).toBe('CG-demo');
  });

  it('answers 400 for a path that is not allowlisted without calling CoinGecko', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const res = await call('key');

    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('answers 503 with Retry-After when CoinGecko rate limits and nothing is cached', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async () => new Response('{}', { status: 429, headers: { 'retry-after': '17' } }))
    );

    const res = await call('search/trending');

    expect(res.status).toBe(503);
    expect(res.headers.get('retry-after')).toBe('17');
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('answers 404 for a coin CoinGecko does not know', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response('{}', { status: 404 })));

    const res = await call('coins/no-such-coin-xyz');

    expect(res.status).toBe(404);
  });
});
