import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * The /api/market routes that read CoinGecko through the legacy getters used
 * to answer an empty 200 (or a 500) when CoinGecko rate limited. An empty 200
 * looks like a real answer and gets cached by CDNs and clients. These tests
 * pin the contract: no last good value means 503 + Retry-After + no-store, an
 * upstream 404 stays a 404, and a last good value is served instead.
 */

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), { status: 200, ...init });
const rateLimited = () => new Response('{}', { status: 429, headers: { 'retry-after': '23' } });
const serverError = () => new Response('{}', { status: 502 });
const notFound = () => new Response('{}', { status: 404 });

interface RouteCase {
  name: string;
  module: string;
  url: string;
  params?: Record<string, string>;
  ok: unknown;
}

const cases: RouteCase[] = [
  {
    name: 'categories',
    module: '@/app/api/market/categories/route',
    url: 'https://x.test/api/market/categories',
    ok: [{ id: 'defi', name: 'DeFi' }],
  },
  {
    name: 'categories/[id]',
    module: '@/app/api/market/categories/[id]/route',
    url: 'https://x.test/api/market/categories/defi',
    params: { id: 'defi' },
    ok: [{ id: 'aave' }],
  },
  {
    name: 'compare',
    module: '@/app/api/market/compare/route',
    url: 'https://x.test/api/market/compare?ids=bitcoin,ethereum',
    ok: [{ id: 'bitcoin', symbol: 'btc', name: 'Bitcoin' }],
  },
  {
    name: 'defi',
    module: '@/app/api/market/defi/route',
    url: 'https://x.test/api/market/defi',
    ok: { data: { defi_market_cap: '1' } },
  },
  {
    name: 'derivatives',
    module: '@/app/api/market/derivatives/route',
    url: 'https://x.test/api/market/derivatives',
    ok: [{ market: 'Binance (Futures)', symbol: 'BTCUSDT' }],
  },
  {
    name: 'exchanges/[id]',
    module: '@/app/api/market/exchanges/[id]/route',
    url: 'https://x.test/api/market/exchanges/binance',
    params: { id: 'binance' },
    ok: { name: 'Binance', tickers: [] },
  },
  {
    name: 'search',
    module: '@/app/api/market/search/route',
    url: 'https://x.test/api/market/search?q=bitcoin',
    ok: { coins: [{ id: 'bitcoin' }], exchanges: [], categories: [], nfts: [] },
  },
  {
    name: 'snapshot/[coinId]',
    module: '@/app/api/market/snapshot/[coinId]/route',
    url: 'https://x.test/api/market/snapshot/bitcoin?date=01-01-2024',
    params: { coinId: 'bitcoin' },
    ok: { id: 'bitcoin', symbol: 'btc', name: 'Bitcoin' },
  },
  {
    name: 'social/[coinId] (all)',
    module: '@/app/api/market/social/[coinId]/route',
    url: 'https://x.test/api/market/social/bitcoin',
    params: { coinId: 'bitcoin' },
    ok: { developer_data: { forks: 1 }, community_data: { twitter_followers: 1 } },
  },
  {
    name: 'social/[coinId] (developer)',
    module: '@/app/api/market/social/[coinId]/route',
    url: 'https://x.test/api/market/social/bitcoin?type=developer',
    params: { coinId: 'bitcoin' },
    ok: { developer_data: { forks: 1 } },
  },
  {
    name: 'social/[coinId] (community)',
    module: '@/app/api/market/social/[coinId]/route',
    url: 'https://x.test/api/market/social/bitcoin?type=community',
    params: { coinId: 'bitcoin' },
    ok: { community_data: { twitter_followers: 1 } },
  },
  {
    name: 'tickers/[coinId]',
    module: '@/app/api/market/tickers/[coinId]/route',
    url: 'https://x.test/api/market/tickers/bitcoin',
    params: { coinId: 'bitcoin' },
    ok: { name: 'Bitcoin', tickers: [{ base: 'BTC' }] },
  },
  {
    name: 'coins (list)',
    module: '@/app/api/market/coins/route',
    url: 'https://x.test/api/market/coins?type=list',
    ok: [{ id: 'bitcoin', symbol: 'btc', name: 'Bitcoin' }],
  },
];

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function load(c: RouteCase) {
  return import(/* @vite-ignore */ c.module);
}

async function call(route: any, c: RouteCase) {
  return (await route.GET(new NextRequest(c.url), {
    params: Promise.resolve(c.params ?? {}),
  })) as Response;
}

describe.each(cases)('$name', (c) => {
  it('answers 200 with data when CoinGecko answers', async () => {
    vi.resetModules();
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => json(c.ok)));
    const res = await call(await load(c), c);

    expect(res.status).toBe(200);
  });

  it.each([
    ['429', rateLimited, '23'],
    ['502', serverError, '30'],
  ])('answers 503 with Retry-After on an upstream %s and nothing cached', async (_label, upstream, retryAfter) => {
    vi.resetModules();
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => upstream()));
    const res = await call(await load(c), c);

    expect(res.status).toBe(503);
    expect(res.headers.get('retry-after')).toBe(retryAfter);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect((await res.json()).error).toBe('market_data_unavailable');
  });
});

describe('an upstream 404 stays a 404', () => {
  it.each(['exchanges/[id]', 'snapshot/[coinId]', 'tickers/[coinId]', 'social/[coinId] (developer)'])(
    '%s',
    async (name) => {
      const c = cases.find((x) => x.name === name)!;
      vi.resetModules();
      vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => notFound()));
      const res = await call(await load(c), c);

      expect(res.status).toBe(404);
    }
  );
});

describe('last good data', () => {
  it('categories serves the last good list instead of an error once the cache has expired', async () => {
    vi.resetModules();
    vi.useFakeTimers();
    try {
      let answer: () => Response = () => json([{ id: 'defi', name: 'DeFi' }]);
      vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => answer()));
      const c = cases[0];
      const route = await load(c);
      expect((await call(route, c)).status).toBe(200);

      vi.advanceTimersByTime(3 * 60 * 60 * 1000);
      answer = serverError;
      const [res] = await Promise.all([call(route, c), vi.advanceTimersByTimeAsync(10_000)]);

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual([{ id: 'defi', name: 'DeFi' }]);
    } finally {
      vi.useRealTimers();
    }
  });
});
