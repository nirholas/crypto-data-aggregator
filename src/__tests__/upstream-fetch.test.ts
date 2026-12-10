import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  UpstreamHttpError,
  UpstreamUnavailableError,
  resetUpstreamState,
  upstreamFetch,
  upstreamJson,
} from '@/lib/upstream-fetch';

const BINANCE = 'https://api.binance.com/api/v3/ticker/24hr?symbol=BTCUSDT';
const KRAKEN = 'https://api.kraken.com/0/public/Ticker?pair=XBTUSD';

const res = (status: number, body: unknown = {}, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  resetUpstreamState();
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Run a call to completion while fake timers drive its sleeps and timeouts. */
async function settle<T>(promise: Promise<T>): Promise<PromiseSettledResult<T>> {
  const outcome = promise.then(
    (value) => ({ status: 'fulfilled', value }) as const,
    (reason) => ({ status: 'rejected', reason }) as const
  );
  await vi.advanceTimersByTimeAsync(60_000);
  return outcome;
}

describe('upstreamFetch', () => {
  it('returns a successful response untouched', async () => {
    fetchMock.mockResolvedValue(res(200, { price: '1' }));

    const response = await upstreamFetch(BINANCE);

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('hands a 400 or 404 back to the caller, which is not an outage', async () => {
    fetchMock.mockResolvedValue(res(400, { msg: 'Invalid symbol.' }));

    const response = await upstreamFetch(BINANCE);

    expect(response.status).toBe(400);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('waits out a short Retry-After and tries again', async () => {
    fetchMock
      .mockResolvedValueOnce(res(429, {}, { 'retry-after': '1' }))
      .mockResolvedValueOnce(res(200));

    const result = await settle(upstreamFetch(KRAKEN));

    expect(result.status).toBe('fulfilled');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('fails fast with the provider delay when Retry-After is longer than the wait budget, and remembers it', async () => {
    fetchMock.mockResolvedValue(res(429, {}, { 'retry-after': '120' }));

    const result = await settle(upstreamFetch(KRAKEN));

    expect(result.status).toBe('rejected');
    const error = (result as PromiseRejectedResult).reason as UpstreamUnavailableError;
    expect(error).toBeInstanceOf(UpstreamUnavailableError);
    expect(error.isRateLimited).toBe(true);
    expect(error.retryAfter).toBe(120);
    expect(error.host).toBe('api.kraken.com');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const again = await settle(upstreamFetch(KRAKEN));
    expect(again.status).toBe('rejected');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries a 503 with bounded backoff and then reports the outage', async () => {
    fetchMock.mockResolvedValue(res(503));

    const result = await settle(upstreamFetch(KRAKEN, { retries: 2 }));

    expect(result.status).toBe('rejected');
    const error = (result as PromiseRejectedResult).reason as UpstreamUnavailableError;
    expect(error.statusCode).toBe(503);
    expect(error.isRateLimited).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('recovers when a retry succeeds', async () => {
    fetchMock.mockResolvedValueOnce(res(502)).mockResolvedValueOnce(res(200));

    const result = await settle(upstreamFetch(KRAKEN));

    expect(result.status).toBe('fulfilled');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('treats HTTP 451 as a region restriction: no retry, no further requests, clear message', async () => {
    fetchMock.mockResolvedValue(
      res(451, { msg: 'Service unavailable from a restricted location' })
    );

    const first = await settle(upstreamFetch(BINANCE));

    expect(first.status).toBe('rejected');
    const error = (first as PromiseRejectedResult).reason as UpstreamUnavailableError;
    expect(error.regionRestricted).toBe(true);
    expect(error.statusCode).toBe(451);
    expect(error.message).toMatch(/region/i);
    expect(error.message).toContain('api.binance.com');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const second = await settle(
      upstreamFetch('https://api.binance.com/api/v3/depth?symbol=BTCUSDT')
    );
    expect(second.status).toBe('rejected');
    expect((second as PromiseRejectedResult).reason.regionRestricted).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps one host blocking from affecting another', async () => {
    fetchMock.mockResolvedValueOnce(res(451));
    await settle(upstreamFetch(BINANCE));
    fetchMock.mockResolvedValueOnce(res(200));

    const other = await settle(upstreamFetch(KRAKEN));

    expect(other.status).toBe('fulfilled');
  });

  it('lets the region block lapse so a moved deployment recovers', async () => {
    fetchMock.mockResolvedValueOnce(res(451));
    await settle(upstreamFetch(BINANCE));
    await vi.advanceTimersByTimeAsync(11 * 60 * 1000);
    fetchMock.mockResolvedValueOnce(res(200));

    const result = await settle(upstreamFetch(BINANCE));

    expect(result.status).toBe('fulfilled');
  });

  it('treats a Binance or Bybit 403 as a region restriction but not a Kraken one', async () => {
    fetchMock.mockResolvedValue(res(403));
    const bybit = await settle(
      upstreamFetch('https://api.bybit.com/v5/market/tickers?category=spot')
    );
    expect((bybit as PromiseRejectedResult).reason.regionRestricted).toBe(true);

    const kraken = await settle(upstreamFetch(KRAKEN));
    const krakenResponse = (kraken as PromiseFulfilledResult<Response>).value;
    expect(krakenResponse.status).toBe(403);
  });

  it('gives up after the timeout and reports it as unavailable', async () => {
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError'))
          );
        })
    );

    const result = await settle(upstreamFetch(KRAKEN, { timeoutMs: 500, retries: 1 }));

    expect(result.status).toBe('rejected');
    const error = (result as PromiseRejectedResult).reason as UpstreamUnavailableError;
    expect(error).toBeInstanceOf(UpstreamUnavailableError);
    expect(error.statusCode).toBeUndefined();
    expect(error.message).toMatch(/did not answer/);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('retries a network failure and reports it as unavailable when it persists', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));

    const result = await settle(upstreamFetch(KRAKEN, { retries: 1 }));

    expect(result.status).toBe('rejected');
    expect((result as PromiseRejectedResult).reason).toBeInstanceOf(UpstreamUnavailableError);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('upstreamJson', () => {
  it('parses a successful body', async () => {
    fetchMock.mockResolvedValue(res(200, { symbol: 'BTCUSDT' }));

    expect(await upstreamJson<{ symbol: string }>(BINANCE)).toEqual({ symbol: 'BTCUSDT' });
  });

  it('throws UpstreamHttpError with the status for a 400', async () => {
    fetchMock.mockResolvedValue(res(400, { msg: 'bad' }));

    const result = await settle(upstreamJson(BINANCE));

    const error = (result as PromiseRejectedResult).reason as UpstreamHttpError;
    expect(error).toBeInstanceOf(UpstreamHttpError);
    expect(error.statusCode).toBe(400);
  });
});
