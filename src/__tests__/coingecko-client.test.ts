import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const PUBLIC_BASE = 'https://api.coingecko.com/api/v3';
const PRO_BASE = 'https://pro-api.coingecko.com/api/v3';

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  });
}

async function loadMarketData() {
  vi.resetModules();
  return import('@/lib/market-data');
}

beforeEach(() => {
  vi.stubEnv('COINGECKO_API_KEY', '');
  vi.stubEnv('COINGECKO_PRO_API_KEY', '');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('coingeckoRequestConfig', () => {
  it('stays keyless on the public host when no key is set', async () => {
    const { coingeckoRequestConfig } = await import('@/lib/coingecko');
    expect(coingeckoRequestConfig({})).toEqual({ base: PUBLIC_BASE, headers: {} });
  });

  it('sends a demo key to the public host in x-cg-demo-api-key', async () => {
    const { coingeckoRequestConfig } = await import('@/lib/coingecko');
    expect(coingeckoRequestConfig({ COINGECKO_API_KEY: 'CG-demo' })).toEqual({
      base: PUBLIC_BASE,
      headers: { 'x-cg-demo-api-key': 'CG-demo' },
    });
  });

  it('sends a pro key to the pro host in x-cg-pro-api-key', async () => {
    const { coingeckoRequestConfig } = await import('@/lib/coingecko');
    expect(coingeckoRequestConfig({ COINGECKO_PRO_API_KEY: 'CG-pro' })).toEqual({
      base: PRO_BASE,
      headers: { 'x-cg-pro-api-key': 'CG-pro' },
    });
  });

  it('prefers the pro key when both are set and ignores blank values', async () => {
    const { coingeckoRequestConfig } = await import('@/lib/coingecko');
    expect(
      coingeckoRequestConfig({ COINGECKO_API_KEY: 'CG-demo', COINGECKO_PRO_API_KEY: 'CG-pro' }).base
    ).toBe(PRO_BASE);
    expect(coingeckoRequestConfig({ COINGECKO_API_KEY: '   ', COINGECKO_PRO_API_KEY: '' })).toEqual({
      base: PUBLIC_BASE,
      headers: {},
    });
  });
});

describe('market-data upstream request', () => {
  it('carries no key header when no key is configured', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse([{ id: 'bitcoin' }]));
    vi.stubGlobal('fetch', fetchMock);
    const { getTopCoins } = await loadMarketData();
    await getTopCoins(3);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url).startsWith(`${PUBLIC_BASE}/coins/markets`)).toBe(true);
    expect(Object.keys(init.headers).some((h) => h.toLowerCase().startsWith('x-cg-'))).toBe(false);
  });

  it('carries the demo key header to the public host when COINGECKO_API_KEY is set', async () => {
    vi.stubEnv('COINGECKO_API_KEY', 'CG-demo');
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse([{ id: 'bitcoin' }]));
    vi.stubGlobal('fetch', fetchMock);
    const { getTopCoins } = await loadMarketData();
    await getTopCoins(4);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url).startsWith(`${PUBLIC_BASE}/coins/markets`)).toBe(true);
    expect(init.headers['x-cg-demo-api-key']).toBe('CG-demo');
  });

  it('carries the pro key header to the pro host when COINGECKO_PRO_API_KEY is set', async () => {
    vi.stubEnv('COINGECKO_PRO_API_KEY', 'CG-pro');
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse([{ id: 'bitcoin' }]));
    vi.stubGlobal('fetch', fetchMock);
    const { getTopCoins } = await loadMarketData();
    await getTopCoins(5);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url).startsWith(`${PRO_BASE}/coins/markets`)).toBe(true);
    expect(init.headers['x-cg-pro-api-key']).toBe('CG-pro');
  });
});

describe('upstream rate limiting', () => {
  it('strict mode throws a rate-limit error with Retry-After instead of returning an empty list', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('{}', { status: 429, headers: { 'retry-after': '42' } }))
    );
    const { getTopCoins, MarketDataError } = await loadMarketData();
    const err = await getTopCoins(6, { strict: true }).catch((e) => e);
    expect(err).toBeInstanceOf(MarketDataError);
    expect(err.statusCode).toBe(429);
    expect(err.isRateLimited).toBe(true);
    expect(err.retryAfter).toBe(42);
  });

  it('strict mode serves the last good value after the cache window when the upstream is limited', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-10T10:00:00Z'));
    const good = [{ id: 'bitcoin', current_price: 1 }];
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(good))
      .mockResolvedValue(new Response('{}', { status: 429, headers: { 'retry-after': '60' } }));
    vi.stubGlobal('fetch', fetchMock);
    const { getTopCoins } = await loadMarketData();
    expect(await getTopCoins(7, { strict: true })).toEqual(good);
    vi.setSystemTime(new Date('2026-12-10T12:00:00Z'));
    expect(await getTopCoins(7, { strict: true })).toEqual(good);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not cache a failed response as an empty list', async () => {
    vi.useFakeTimers();
    const good = [{ id: 'ethereum' }];
    // One initial attempt plus the bounded retries all fail, then the upstream recovers.
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('{}', { status: 500 }))
      .mockResolvedValueOnce(new Response('{}', { status: 500 }))
      .mockResolvedValueOnce(new Response('{}', { status: 500 }))
      .mockResolvedValue(jsonResponse(good));
    vi.stubGlobal('fetch', fetchMock);
    const { getTopCoins } = await loadMarketData();
    const [failed] = await Promise.all([getTopCoins(8), vi.advanceTimersByTimeAsync(10_000)]);
    expect(failed).toEqual([]);
    expect(await getTopCoins(8)).toEqual(good);
  });
});

describe('marketUnavailableResponse', () => {
  it('answers 503 with Retry-After, no-store and a plain message for a rate limit', async () => {
    const { MarketDataError } = await loadMarketData();
    const { marketUnavailableResponse } = await import('@/lib/market-route-errors');
    const res = marketUnavailableResponse(new MarketDataError('Rate limited', 429, true, 30));
    expect(res.status).toBe(503);
    expect(res.headers.get('Retry-After')).toBe('30');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const body = await res.json();
    expect(body.error).toBe('market_data_unavailable');
    expect(body.message).toMatch(/rate limit/i);
    expect(body.retry_after).toBe(30);
  });

  it('answers 503 with a default Retry-After for other upstream failures', async () => {
    const { MarketDataError } = await loadMarketData();
    const { marketUnavailableResponse } = await import('@/lib/market-route-errors');
    const res = marketUnavailableResponse(new MarketDataError('Failed', 502));
    expect(res.status).toBe(503);
    expect(Number(res.headers.get('Retry-After'))).toBeGreaterThan(0);
  });
});

describe('getCoinDetails', () => {
  it('returns null for a coin the upstream says does not exist (404)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"error":"coin not found"}', { status: 404 })));
    const { getCoinDetails } = await loadMarketData();
    expect(await getCoinDetails('no-such-coin', { strict: true })).toBeNull();
  });

  it('strict mode throws, not null, when the upstream is rate limited, so a real coin is never reported as missing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 429 })));
    const { getCoinDetails, MarketDataError } = await loadMarketData();
    const err = await getCoinDetails('bitcoin', { strict: true }).catch((e) => e);
    expect(err).toBeInstanceOf(MarketDataError);
    expect(err.statusCode).toBe(429);
  });

  it('strict mode throws on an upstream 500', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 500 })));
    const { getCoinDetails, MarketDataError } = await loadMarketData();
    await expect(getCoinDetails('ethereum', { strict: true })).rejects.toBeInstanceOf(MarketDataError);
  });

  it('keeps returning null on failure for non-strict callers', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 500 })));
    const { getCoinDetails } = await loadMarketData();
    expect(await getCoinDetails('solana')).toBeNull();
  });

  it('serves the last good details when the upstream later fails', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-10T10:00:00Z'));
    const good = { id: 'bitcoin', name: 'Bitcoin' };
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(jsonResponse(good)).mockResolvedValue(new Response('{}', { status: 500 }))
    );
    const { getCoinDetails } = await loadMarketData();
    expect(await getCoinDetails('bitcoin', { strict: true })).toEqual(good);
    vi.setSystemTime(new Date('2026-12-10T11:00:00Z'));
    const [again] = await Promise.all([
      getCoinDetails('bitcoin', { strict: true }),
      vi.advanceTimersByTimeAsync(10_000),
    ]);
    expect(again).toEqual(good);
  });
});
