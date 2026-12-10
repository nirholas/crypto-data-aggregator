import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * How the shared CoinGecko client behaves when the upstream pushes back.
 *
 * A production build prerenders thousands of pages. When CoinGecko answered
 * HTTP 429 the client threw on the first response, so one rate limit failed
 * the whole build. The client now waits out a short Retry-After, retries
 * 5xx and network failures a bounded number of times, and gives up with a
 * typed MarketDataError that carries the status and the delay to retry after.
 */

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  });
}

function limited(retryAfter?: string): Response {
  return new Response('{}', {
    status: 429,
    headers: retryAfter === undefined ? {} : { 'retry-after': retryAfter },
  });
}

async function load() {
  vi.resetModules();
  return import('@/lib/market-data');
}

beforeEach(() => {
  vi.stubEnv('COINGECKO_API_KEY', '');
  vi.stubEnv('COINGECKO_PRO_API_KEY', '');
  vi.stubEnv('COINGECKO_API_BASE_URL', '');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('429 handling', () => {
  it('waits out a short Retry-After and returns the retried response', async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(limited('1'))
      .mockResolvedValue(jsonResponse([{ id: 'bitcoin', current_price: 100000 }]));
    vi.stubGlobal('fetch', fetchMock);
    const { getTopCoins } = await load();

    const pending = getTopCoins(5, { strict: true });
    await vi.advanceTimersByTimeAsync(1_000);

    await expect(pending).resolves.toEqual([{ id: 'bitcoin', current_price: 100000 }]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not sleep through a long Retry-After: fails at once with the delay on a typed error', async () => {
    const fetchMock = vi.fn().mockResolvedValue(limited('60'));
    vi.stubGlobal('fetch', fetchMock);
    const { getTopCoins, MarketDataError } = await load();

    const err = await getTopCoins(5, { strict: true }).catch((e) => e);

    expect(err).toBeInstanceOf(MarketDataError);
    expect(err).toMatchObject({ statusCode: 429, isRateLimited: true, retryAfter: 60 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('stops retrying a 429 that has no Retry-After after a bounded number of attempts', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockImplementation(async () => limited());
    vi.stubGlobal('fetch', fetchMock);
    const { getTopCoins, MarketDataError } = await load();

    const pending = getTopCoins(5, { strict: true }).catch((e) => e);
    await vi.advanceTimersByTimeAsync(10_000);
    const err = await pending;

    expect(err).toBeInstanceOf(MarketDataError);
    expect(err).toMatchObject({ statusCode: 429, isRateLimited: true });
    expect(err.retryAfter).toBeGreaterThan(0);
    expect(fetchMock.mock.calls.length).toBeGreaterThan(1);
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(3);
  });

  it('remembers the limit, so later calls fail without another request', async () => {
    const fetchMock = vi.fn().mockResolvedValue(limited('60'));
    vi.stubGlobal('fetch', fetchMock);
    const { getTopCoins, getTrending } = await load();

    await getTopCoins(5, { strict: true }).catch(() => {});
    const err = await getTrending({ strict: true }).catch((e) => e);

    expect(err).toMatchObject({ name: 'MarketDataError', statusCode: 429, isRateLimited: true });
    expect(err.retryAfter).toBeGreaterThan(0);
    expect(err.retryAfter).toBeLessThanOrEqual(60);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('5xx and network failures', () => {
  it('retries a 503 and returns the recovered response', async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('{}', { status: 503 }))
      .mockResolvedValue(jsonResponse([{ id: 'ethereum' }]));
    vi.stubGlobal('fetch', fetchMock);
    const { getTopCoins } = await load();

    const pending = getTopCoins(5, { strict: true });
    await vi.advanceTimersByTimeAsync(5_000);

    await expect(pending).resolves.toEqual([{ id: 'ethereum' }]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('gives up on a persistent 500 with a typed, retryable error', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockImplementation(async () => new Response('{}', { status: 500 }));
    vi.stubGlobal('fetch', fetchMock);
    const { getTopCoins, MarketDataError } = await load();

    const pending = getTopCoins(5, { strict: true }).catch((e) => e);
    await vi.advanceTimersByTimeAsync(10_000);
    const err = await pending;

    expect(err).toBeInstanceOf(MarketDataError);
    expect(err).toMatchObject({ statusCode: 500, isRateLimited: false });
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(3);
    const { isUpstreamUnavailable } = await import('@/lib/market-route-errors');
    expect(isUpstreamUnavailable(err)).toBe(true);
  });

  it('turns a network failure into the same typed error instead of a raw TypeError', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
    vi.stubGlobal('fetch', fetchMock);
    const { getTopCoins, MarketDataError } = await load();

    const pending = getTopCoins(5, { strict: true }).catch((e) => e);
    await vi.advanceTimersByTimeAsync(10_000);
    const err = await pending;

    expect(err).toBeInstanceOf(MarketDataError);
    expect(err.message).toContain('could not be reached');
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(3);
  });

  it('never retries a 4xx that is not a rate limit', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 404 }));
    vi.stubGlobal('fetch', fetchMock);
    const { getCoinDetails } = await load();

    await expect(getCoinDetails('no-such-coin', { strict: true })).resolves.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('COINGECKO_API_BASE_URL', () => {
  it('sends requests to the configured host instead of the public one', async () => {
    vi.stubEnv('COINGECKO_API_BASE_URL', 'http://127.0.0.1:9/api/v3/');
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse([]));
    vi.stubGlobal('fetch', fetchMock);
    const { getTopCoins } = await load();

    await getTopCoins(3, { strict: true });

    expect(String(fetchMock.mock.calls[0][0])).toMatch(/^http:\/\/127\.0\.0\.1:9\/api\/v3\/coins\/markets\?/);
  });

  it('is reported by coingeckoRequestConfig and still wins over the key host', async () => {
    const { coingeckoRequestConfig } = await import('@/lib/coingecko');
    const config = coingeckoRequestConfig({
      COINGECKO_API_BASE_URL: 'https://gecko.internal.example/api/v3',
      COINGECKO_API_KEY: 'CG-demo',
    });
    expect(config.base).toBe('https://gecko.internal.example/api/v3');
    expect(config.headers).toEqual({ 'x-cg-demo-api-key': 'CG-demo' });
  });
});
