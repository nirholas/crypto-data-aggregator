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

describe('coingeckoGet', () => {
  it('builds the URL from a path and a query object and sends no key by default', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ bitcoin: { usd: 1 } }));
    vi.stubGlobal('fetch', fetchMock);
    const { coingeckoGet } = await load();

    const data = await coingeckoGet('/simple/price', { ids: 'bitcoin', vs_currencies: 'usd' });

    expect(data).toEqual({ bitcoin: { usd: 1 } });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd');
    expect((init.headers as Record<string, string>)['x-cg-demo-api-key']).toBeUndefined();
  });

  it('accepts a prebuilt query string and skips undefined values', async () => {
    const fetchMock = vi.fn().mockImplementation(async () => jsonResponse([]));
    vi.stubGlobal('fetch', fetchMock);
    const { coingeckoGet } = await load();

    await coingeckoGet('exchanges', 'per_page=100&page=2');
    await coingeckoGet('coins/markets', { vs_currency: 'usd', page: undefined, per_page: 5 });

    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://api.coingecko.com/api/v3/exchanges?per_page=100&page=2'
    );
    expect(fetchMock.mock.calls[1][0]).toBe(
      'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&per_page=5'
    );
  });

  it('sends the pro key to the pro host', async () => {
    vi.stubEnv('COINGECKO_PRO_API_KEY', 'CG-pro');
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({}));
    vi.stubGlobal('fetch', fetchMock);
    const { coingeckoGet } = await load();

    await coingeckoGet('global');

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://pro-api.coingecko.com/api/v3/global');
    expect((init.headers as Record<string, string>)['x-cg-pro-api-key']).toBe('CG-pro');
  });

  it('serves the in-memory copy until the ttl passes, then refetches', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockImplementation(async () => jsonResponse({ n: fetchMock.mock.calls.length }));
    vi.stubGlobal('fetch', fetchMock);
    const { coingeckoGet } = await load();

    const first = await coingeckoGet('global', undefined, { ttl: 30 });
    vi.advanceTimersByTime(29_000);
    const second = await coingeckoGet('global', undefined, { ttl: 30 });
    vi.advanceTimersByTime(2_000);
    const third = await coingeckoGet('global', undefined, { ttl: 30 });

    expect(first).toEqual({ n: 1 });
    expect(second).toEqual({ n: 1 });
    expect(third).toEqual({ n: 2 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('passes the revalidate window and timeout through to fetch', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({}));
    vi.stubGlobal('fetch', fetchMock);
    const { coingeckoGet } = await load();

    await coingeckoGet('global', undefined, { revalidate: 300 });

    expect(fetchMock.mock.calls[0][1].next).toEqual({ revalidate: 300 });
    expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });

  it('serves the last good value when the upstream rate limits after the ttl', async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ ok: true }))
      .mockResolvedValue(jsonResponse({ status: { error_code: 429 } }, { status: 429, headers: { 'retry-after': '42' } }));
    vi.stubGlobal('fetch', fetchMock);
    const { coingeckoGet } = await load();

    await coingeckoGet('global', undefined, { ttl: 10 });
    vi.advanceTimersByTime(60_000);

    await expect(coingeckoGet('global', undefined, { ttl: 10 })).resolves.toEqual({ ok: true });
  });

  it('throws a rate-limited MarketDataError carrying Retry-After when there is nothing to serve', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse({}, { status: 429, headers: { 'retry-after': '42' } }));
    vi.stubGlobal('fetch', fetchMock);
    const { coingeckoGet, MarketDataError } = await load();

    const error = await coingeckoGet('global').catch((e) => e);

    expect(error).toBeInstanceOf(MarketDataError);
    expect(error.statusCode).toBe(429);
    expect(error.isRateLimited).toBe(true);
    expect(error.retryAfter).toBe(42);
  });

  it('throws 404 for an unknown resource without serving stale data for it', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ error: 'coin not found' }, { status: 404 }));
    vi.stubGlobal('fetch', fetchMock);
    const { coingeckoGet } = await load();

    const error = await coingeckoGet('coins/nope').catch((e) => e);

    expect(error.statusCode).toBe(404);
  });

  it('throws a typed error on a persistent 5xx and on a network failure', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (String(url).endsWith('/a')) return jsonResponse({}, { status: 500 });
      throw new TypeError('fetch failed');
    });
    vi.stubGlobal('fetch', fetchMock);
    const { coingeckoGet, MarketDataError } = await load();

    const [a, b] = await Promise.all([
      coingeckoGet('a').catch((e) => e),
      coingeckoGet('b').catch((e) => e),
      vi.advanceTimersByTimeAsync(10_000),
    ]);

    expect(a).toBeInstanceOf(MarketDataError);
    expect(a.statusCode).toBe(500);
    expect(b).toBeInstanceOf(MarketDataError);
    expect(b.statusCode).toBeUndefined();
    expect(b.message).toContain('could not be reached');
  });

  it('allows 25 requests a minute without a key and many more with one', async () => {
    const run = async (keyed: boolean) => {
      vi.stubEnv('COINGECKO_API_KEY', keyed ? 'CG-demo' : '');
      vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => jsonResponse({})));
      const { coingeckoGet } = await load();
      let failures = 0;
      for (let i = 0; i < 40; i++) {
        await coingeckoGet(`coins/c${i}`).catch(() => failures++);
      }
      return failures;
    };

    expect(await run(false)).toBe(15);
    expect(await run(true)).toBe(0);
  });

  it('with fresh: true skips the cached copy and the last-good fallback', async () => {
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(async () => jsonResponse({ ok: 1 }))
      .mockImplementationOnce(async () => jsonResponse({ ok: 2 }))
      .mockImplementationOnce(async () =>
        jsonResponse({}, { status: 429, headers: { 'retry-after': '60' } })
      );
    vi.stubGlobal('fetch', fetchMock);
    const { coingeckoGet } = await load();

    expect(await coingeckoGet('ping', undefined, { fresh: true })).toEqual({ ok: 1 });
    expect(await coingeckoGet('ping', undefined, { fresh: true })).toEqual({ ok: 2 });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const error = await coingeckoGet('ping', undefined, { fresh: true }).catch((e) => e);
    expect(error.statusCode).toBe(429);
    // The same call without fresh still recovers from the stored copy.
    expect(await coingeckoGet('ping')).toEqual({ ok: 2 });
  });
});
