/**
 * Candles and 24h tickers with a real second source.
 *
 * Binance answers HTTP 451 from US-hosted regions, which includes Cloud Run in
 * us-central1, so a Binance-only read is dead in production. These readers try
 * Binance first (it is the deepest book and the finest granularity) and fall
 * back to Kraken, which is already an upstream of this repo and serves US
 * addresses. When Kraken cannot serve the request either, the original
 * `UpstreamUnavailableError` is rethrown so callers can answer 503 with a
 * message that names the region restriction.
 *
 * Differences a caller can see when Kraken answers (`source: 'kraken'`):
 * - quotes are USD pairs, not USDT
 * - Kraken returns at most its 720 most recent candles per request
 * - the 24h change is measured from today's open (00:00 UTC), because Kraken
 *   publishes no rolling 24h open
 * - intervals Kraken does not offer (3m, 3d, 1M) are not served
 *
 * @module exchange-fallback
 */

import { isUpstreamUnavailableError, upstreamFetch, upstreamJson } from './upstream-fetch';

export type CandleInterval =
  | '1m'
  | '3m'
  | '5m'
  | '15m'
  | '30m'
  | '1h'
  | '2h'
  | '4h'
  | '6h'
  | '8h'
  | '12h'
  | '1d'
  | '3d'
  | '1w'
  | '1M';

export interface Candle {
  /** Open time in milliseconds. */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface CandleRange {
  startTime?: number;
  endTime?: number;
  limit?: number;
}

export interface Ticker24h {
  source: 'binance' | 'kraken';
  lastPrice: number;
  openPrice: number;
  prevClosePrice: number;
  highPrice: number;
  lowPrice: number;
  volume: number;
  bidPrice: number;
  askPrice: number;
  priceChange: number;
  priceChangePercent: number;
}

type FetchInit = Omit<RequestInit, 'signal'>;

const BINANCE = 'https://api.binance.com/api/v3';
const KRAKEN = 'https://api.kraken.com/0/public';

/** Kraken native intervals, in minutes. */
const KRAKEN_NATIVE_MINUTES: Partial<Record<CandleInterval, number>> = {
  '1m': 1,
  '5m': 5,
  '15m': 15,
  '30m': 30,
  '1h': 60,
  '4h': 240,
  '1d': 1440,
  '1w': 10080,
};

/** Intervals built by combining Kraken hourly candles. */
const KRAKEN_FROM_HOURLY_MS: Partial<Record<CandleInterval, number>> = {
  '2h': 2 * 3_600_000,
  '6h': 6 * 3_600_000,
  '8h': 8 * 3_600_000,
  '12h': 12 * 3_600_000,
};

const KRAKEN_ASSET_ALIASES: Record<string, string> = { BTC: 'XBT', DOGE: 'XDG' };

function krakenPair(base: string): string {
  const upper = base.toUpperCase();
  return `${KRAKEN_ASSET_ALIASES[upper] ?? upper}USD`;
}

function num(value: unknown): number {
  const n = typeof value === 'number' ? value : parseFloat(String(value));
  return Number.isFinite(n) ? n : 0;
}

function combine(candles: Candle[], bucketMs: number): Candle[] {
  const buckets = new Map<number, Candle>();
  for (const c of candles) {
    const start = Math.floor(c.time / bucketMs) * bucketMs;
    const existing = buckets.get(start);
    if (!existing) {
      buckets.set(start, { ...c, time: start });
    } else {
      existing.high = Math.max(existing.high, c.high);
      existing.low = Math.min(existing.low, c.low);
      existing.close = c.close;
      existing.volume += c.volume;
    }
  }
  return [...buckets.values()].sort((a, b) => a.time - b.time);
}

async function binanceCandles(
  base: string,
  interval: CandleInterval,
  range: CandleRange,
  init: FetchInit
): Promise<Candle[]> {
  const params = new URLSearchParams({
    symbol: `${base.toUpperCase()}USDT`,
    interval,
    limit: String(range.limit ?? 500),
  });
  if (range.startTime !== undefined) params.set('startTime', String(range.startTime));
  if (range.endTime !== undefined) params.set('endTime', String(range.endTime));

  const rows = await upstreamJson<unknown[][]>(`${BINANCE}/klines?${params}`, init);
  return rows.map((k) => ({
    time: num(k[0]),
    open: num(k[1]),
    high: num(k[2]),
    low: num(k[3]),
    close: num(k[4]),
    volume: num(k[5]),
  }));
}

async function krakenCandles(
  base: string,
  interval: CandleInterval,
  range: CandleRange,
  init: FetchInit
): Promise<Candle[] | null> {
  const native = KRAKEN_NATIVE_MINUTES[interval];
  const combineMs = KRAKEN_FROM_HOURLY_MS[interval];
  const minutes = native ?? (combineMs ? 60 : undefined);
  if (minutes === undefined) return null;

  const params = new URLSearchParams({ pair: krakenPair(base), interval: String(minutes) });
  if (range.startTime !== undefined) params.set('since', String(Math.floor(range.startTime / 1000)));

  const body = await upstreamJson<{ error: string[]; result: Record<string, unknown> }>(
    `${KRAKEN}/OHLC?${params}`,
    init
  );
  if (body.error?.length) return [];
  const key = Object.keys(body.result ?? {}).find((k) => k !== 'last');
  const rows = key ? (body.result[key] as unknown[][]) : [];

  let candles: Candle[] = rows.map((r) => ({
    time: num(r[0]) * 1000,
    open: num(r[1]),
    high: num(r[2]),
    low: num(r[3]),
    close: num(r[4]),
    volume: num(r[6]),
  }));
  if (combineMs) candles = combine(candles, combineMs);

  candles = candles.filter(
    (c) =>
      (range.startTime === undefined || c.time >= range.startTime) &&
      (range.endTime === undefined || c.time <= range.endTime)
  );
  const limit = range.limit ?? 500;
  return range.startTime === undefined ? candles.slice(-limit) : candles.slice(0, limit);
}

/**
 * Candles for `BASE` against USDT (Binance) or USD (Kraken).
 * Throws `UpstreamUnavailableError` only when no venue could serve the request.
 */
export async function fetchCandles(
  base: string,
  interval: CandleInterval,
  range: CandleRange = {},
  init: FetchInit = {}
): Promise<{ candles: Candle[]; source: 'binance' | 'kraken' }> {
  try {
    return { candles: await binanceCandles(base, interval, range, init), source: 'binance' };
  } catch (binanceError) {
    if (!isUpstreamUnavailableError(binanceError)) throw binanceError;
    try {
      const candles = await krakenCandles(base, interval, range, init);
      if (candles) return { candles, source: 'kraken' };
    } catch (krakenError) {
      if (!isUpstreamUnavailableError(krakenError)) throw krakenError;
    }
    throw binanceError;
  }
}

async function binanceTicker(base: string, init: FetchInit): Promise<Ticker24h> {
  const t = await upstreamJson<Record<string, string>>(
    `${BINANCE}/ticker/24hr?symbol=${base.toUpperCase()}USDT`,
    init
  );
  return {
    source: 'binance',
    lastPrice: num(t.lastPrice),
    openPrice: num(t.openPrice),
    prevClosePrice: num(t.prevClosePrice),
    highPrice: num(t.highPrice),
    lowPrice: num(t.lowPrice),
    volume: num(t.volume),
    bidPrice: num(t.bidPrice),
    askPrice: num(t.askPrice),
    priceChange: num(t.priceChange),
    priceChangePercent: num(t.priceChangePercent),
  };
}

async function krakenTicker(base: string, init: FetchInit): Promise<Ticker24h | null> {
  const response = await upstreamFetch(`${KRAKEN}/Ticker?pair=${krakenPair(base)}`, init);
  if (!response.ok) return null;
  const body = (await response.json()) as { error: string[]; result: Record<string, Record<string, unknown>> };
  if (body.error?.length) return null;
  const t = Object.values(body.result ?? {})[0] as
    | { a: string[]; b: string[]; c: string[]; v: string[]; h: string[]; l: string[]; o: string }
    | undefined;
  if (!t) return null;
  const lastPrice = num(t.c?.[0]);
  const openPrice = num(t.o);
  const priceChange = lastPrice - openPrice;
  return {
    source: 'kraken',
    lastPrice,
    openPrice,
    prevClosePrice: openPrice,
    highPrice: num(t.h?.[1]),
    lowPrice: num(t.l?.[1]),
    volume: num(t.v?.[1]),
    bidPrice: num(t.b?.[0]),
    askPrice: num(t.a?.[0]),
    priceChange,
    priceChangePercent: openPrice ? (priceChange / openPrice) * 100 : 0,
  };
}

/**
 * 24h ticker for `BASE`. Binance first, then Kraken. Throws
 * `UpstreamUnavailableError` (with the Binance cause) when neither answers.
 */
export async function fetchTicker24h(base: string, init: FetchInit = {}): Promise<Ticker24h> {
  try {
    return await binanceTicker(base, init);
  } catch (binanceError) {
    if (!isUpstreamUnavailableError(binanceError)) throw binanceError;
    try {
      const ticker = await krakenTicker(base, init);
      if (ticker) return ticker;
    } catch (krakenError) {
      if (!isUpstreamUnavailableError(krakenError)) throw krakenError;
    }
    throw binanceError;
  }
}

export interface PerpSnapshot {
  /** Exchange symbol, for example BTCUSDT. */
  symbol: string;
  /** Current funding rate, in percent. */
  fundingRatePercent: number;
  /** Open interest in base-asset contracts, or null when the venue was not asked for it. */
  openInterest: number | null;
}

const BINANCE_FUTURES = 'https://fapi.binance.com/fapi/v1';
const BYBIT = 'https://api.bybit.com/v5';

async function binancePerps(init: FetchInit): Promise<PerpSnapshot[]> {
  const [premium, btcOi] = await Promise.all([
    upstreamJson<{ symbol: string; lastFundingRate: string }[]>(`${BINANCE_FUTURES}/premiumIndex`, init),
    upstreamJson<{ openInterest: string }>(`${BINANCE_FUTURES}/openInterest?symbol=BTCUSDT`, init).catch(
      (error) => {
        if (isUpstreamUnavailableError(error)) throw error;
        return null;
      }
    ),
  ]);
  return premium
    .filter((p) => p.symbol.endsWith('USDT') && !p.symbol.includes('_'))
    .map((p) => ({
      symbol: p.symbol,
      fundingRatePercent: num(p.lastFundingRate) * 100,
      openInterest: p.symbol === 'BTCUSDT' && btcOi ? num(btcOi.openInterest) : null,
    }));
}

async function bybitPerps(init: FetchInit): Promise<PerpSnapshot[]> {
  const body = await upstreamJson<{
    retCode: number;
    result?: { list?: { symbol: string; fundingRate: string; openInterest: string }[] };
  }>(`${BYBIT}/market/tickers?category=linear`, init);
  if (body.retCode !== 0) return [];
  return (body.result?.list ?? [])
    .filter((t) => t.symbol.endsWith('USDT'))
    .map((t) => ({
      symbol: t.symbol,
      fundingRatePercent: num(t.fundingRate) * 100,
      openInterest: num(t.openInterest),
    }));
}

/**
 * Perpetual funding rates and open interest. Binance futures first, Bybit when
 * Binance refuses this server's region. Throws `UpstreamUnavailableError` (with
 * the Binance cause) when neither answers.
 */
export async function fetchPerpSnapshots(
  init: FetchInit = {}
): Promise<{ perps: PerpSnapshot[]; source: 'binance' | 'bybit' }> {
  try {
    return { perps: await binancePerps(init), source: 'binance' };
  } catch (binanceError) {
    if (!isUpstreamUnavailableError(binanceError)) throw binanceError;
    try {
      return { perps: await bybitPerps(init), source: 'bybit' };
    } catch (bybitError) {
      if (!isUpstreamUnavailableError(bybitError)) throw bybitError;
    }
    throw binanceError;
  }
}
