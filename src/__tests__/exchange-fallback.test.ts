import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetUpstreamState, UpstreamUnavailableError } from '@/lib/upstream-fetch';
import { fetchCandles, fetchPerpSnapshots, fetchTicker24h } from '@/lib/exchange-fallback';

/**
 * Binance answers HTTP 451 from US-hosted regions, which includes Cloud Run in
 * us-central1. Candle and ticker readers must then be served by Kraken, which
 * is already an upstream of this repo, and must say a region restriction when
 * nothing can serve them.
 */

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const binance451 = () => json({ msg: 'Service unavailable from a restricted location' }, 451);

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  resetUpstreamState();
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const krakenOhlc = (rows: number[][]) =>
  json({ error: [], result: { XXBTZUSD: rows.map((r) => [r[0], String(r[1]), String(r[2]), String(r[3]), String(r[4]), '0', String(r[5]), 1]), last: 0 } });

describe('fetchCandles', () => {
  it('returns Binance klines when Binance answers', async () => {
    fetchMock.mockResolvedValueOnce(
      json([[1700000000000, '1', '2', '0.5', '1.5', '10', 1700000059999, '0', 1, '0', '0', '0']])
    );

    const result = await fetchCandles('BTC', '1h', { limit: 10 });

    expect(result.source).toBe('binance');
    expect(result.candles).toEqual([{ time: 1700000000000, open: 1, high: 2, low: 0.5, close: 1.5, volume: 10 }]);
  });

  it('falls back to Kraken OHLC on a Binance 451 and keeps the requested window', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).includes('binance.com')) return binance451();
      return krakenOhlc([
        [1700000000, 1, 2, 0.5, 1.5, 10],
        [1700003600, 2, 3, 1, 2.5, 20],
        [1700007200, 3, 4, 2, 3.5, 30],
      ]);
    });

    const result = await fetchCandles('BTC', '1h', {
      startTime: 1700000000000,
      endTime: 1700004000000,
      limit: 1000,
    });

    expect(result.source).toBe('kraken');
    expect(result.candles.map((c) => c.time)).toEqual([1700000000000, 1700003600000]);
    expect(result.candles[1]).toEqual({ time: 1700003600000, open: 2, high: 3, low: 1, close: 2.5, volume: 20 });
    const krakenUrl = String(fetchMock.mock.calls.find((c) => String(c[0]).includes('kraken'))?.[0]);
    expect(krakenUrl).toContain('pair=XBTUSD');
    expect(krakenUrl).toContain('interval=60');
  });

  it('builds 4h candles from Kraken natively and 2h candles by combining hourly ones', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).includes('binance.com')) return binance451();
      return krakenOhlc([
        [7200, 1, 5, 1, 2, 1],
        [10800, 2, 6, 0.5, 3, 2],
      ]);
    });

    const result = await fetchCandles('BTC', '2h', {});

    expect(result.candles).toEqual([{ time: 7200000, open: 1, high: 6, low: 0.5, close: 3, volume: 3 }]);
  });

  it('rethrows the Binance region error when Kraken cannot serve the interval either', async () => {
    fetchMock.mockImplementation(async () => binance451());

    const error = await fetchCandles('BTC', '3m', {}).catch((e) => e);

    expect(error).toBeInstanceOf(UpstreamUnavailableError);
    expect(error.regionRestricted).toBe(true);
    expect(error.message).toMatch(/region/i);
  });

  it('returns no candles when Kraken does not list the pair', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      String(url).includes('binance.com') ? binance451() : json({ error: ['EQuery:Unknown asset pair'], result: {} })
    );

    const result = await fetchCandles('NOTACOIN', '1h', {});

    expect(result).toEqual({ candles: [], source: 'kraken' });
  });
});

describe('fetchTicker24h', () => {
  it('returns Binance numbers when Binance answers', async () => {
    fetchMock.mockResolvedValueOnce(
      json({
        lastPrice: '100', openPrice: '90', prevClosePrice: '91', highPrice: '110', lowPrice: '85',
        volume: '5', bidPrice: '99', askPrice: '101', priceChange: '10', priceChangePercent: '11.1',
      })
    );

    const ticker = await fetchTicker24h('BTC');

    expect(ticker.source).toBe('binance');
    expect(ticker.lastPrice).toBe(100);
    expect(ticker.priceChangePercent).toBe(11.1);
  });

  it('falls back to Kraken on a Binance 451 and derives the change from the open', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).includes('binance.com')) return binance451();
      return json({
        error: [],
        result: {
          XXBTZUSD: { a: ['101', '1', '1'], b: ['99', '1', '1'], c: ['100', '1'], v: ['2', '5'], h: ['108', '110'], l: ['88', '85'], o: '80' },
        },
      });
    });

    const ticker = await fetchTicker24h('BTC');

    expect(ticker).toMatchObject({
      source: 'kraken', lastPrice: 100, openPrice: 80, highPrice: 110, lowPrice: 85,
      volume: 5, bidPrice: 99, askPrice: 101, priceChange: 20, priceChangePercent: 25,
    });
  });

  it('throws the region error when both venues fail', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      String(url).includes('binance.com') ? binance451() : json({ error: ['EService:Unavailable'], result: {} })
    );

    const error = await fetchTicker24h('BTC').catch((e) => e);

    expect(error).toBeInstanceOf(UpstreamUnavailableError);
    expect(error.regionRestricted).toBe(true);
  });
});

describe('fetchPerpSnapshots', () => {
  it('reads Binance futures funding and the BTC open interest when Binance answers', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      String(url).includes('premiumIndex')
        ? json([
            { symbol: 'BTCUSDT', lastFundingRate: '0.0001' },
            { symbol: 'ETHUSDT', lastFundingRate: '-0.0002' },
            { symbol: 'BTCUSDT_240628', lastFundingRate: '0' },
          ])
        : json({ openInterest: '1234.5' })
    );

    const result = await fetchPerpSnapshots();

    expect(result.source).toBe('binance');
    expect(result.perps).toEqual([
      { symbol: 'BTCUSDT', fundingRatePercent: 0.01, openInterest: 1234.5 },
      { symbol: 'ETHUSDT', fundingRatePercent: -0.02, openInterest: null },
    ]);
  });

  it('falls back to Bybit linear tickers on a Binance 451, with open interest for every symbol', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).includes('binance.com')) return binance451();
      return json({
        retCode: 0,
        result: {
          list: [
            { symbol: 'BTCUSDT', fundingRate: '0.0001', openInterest: '50' },
            { symbol: 'ETHUSDT', fundingRate: '0.0003', openInterest: '70' },
            { symbol: 'BTCPERP', fundingRate: '0.0001', openInterest: '1' },
          ],
        },
      });
    });

    const result = await fetchPerpSnapshots();

    expect(result.source).toBe('bybit');
    expect(result.perps).toEqual([
      { symbol: 'BTCUSDT', fundingRatePercent: 0.01, openInterest: 50 },
      { symbol: 'ETHUSDT', fundingRatePercent: 0.03, openInterest: 70 },
    ]);
  });

  it('throws the Binance region error when Bybit is blocked too', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      String(url).includes('binance.com') ? binance451() : json({}, 403)
    );

    const error = await fetchPerpSnapshots().catch((e) => e);

    expect(error).toBeInstanceOf(UpstreamUnavailableError);
    expect(error.regionRestricted).toBe(true);
  });
});
