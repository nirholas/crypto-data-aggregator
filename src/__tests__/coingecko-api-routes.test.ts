import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * The API routes that used to call api.coingecko.com directly now go through
 * the shared client. These tests drive each route with a stubbed fetch and
 * check three things: the key reaches CoinGecko, the success body keeps its
 * shape, and a rate limit becomes a 503 with Retry-After instead of a 502 or
 * an empty 200.
 */

vi.mock('@/lib/x402', () => ({ hybridAuthMiddleware: vi.fn().mockResolvedValue(null) }));
// Payment is not under test here: pass the handler straight through.
vi.mock('@x402/next', () => ({ withX402: (handler: unknown) => handler }));
vi.mock('@/lib/x402-server', () => ({ x402Server: {}, getRouteConfig: () => ({}) }));

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), { status: 200, ...init });
const rateLimited = () => new Response('{}', { status: 429, headers: { 'retry-after': '23' } });

interface RouteCase {
  name: string;
  module: string;
  url: string;
  params?: Record<string, string>;
  upstream: unknown;
  expectUpstreamUrl: string;
  expectBody: (body: any) => void;
}

const cases: RouteCase[] = [
  {
    name: 'v1/coins',
    module: '@/app/api/v1/coins/route',
    url: 'https://x.test/api/v1/coins?per_page=2&page=1',
    upstream: [{ id: 'bitcoin' }, { id: 'ethereum' }],
    expectUpstreamUrl:
      'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=2&page=1&sparkline=false&price_change_percentage=24h%2C7d%2C30d',
    expectBody: (b) => {
      expect(b.success).toBe(true);
      expect(b.data).toHaveLength(2);
      expect(b.meta.count).toBe(2);
    },
  },
  {
    name: 'v1/trending',
    module: '@/app/api/v1/trending/route',
    url: 'https://x.test/api/v1/trending',
    upstream: { coins: [{ item: { id: 'a', symbol: 'a', name: 'A', score: 0 } }], nfts: [], categories: [] },
    expectUpstreamUrl: 'https://api.coingecko.com/api/v3/search/trending',
    expectBody: (b) => expect(b.data.coins[0].symbol).toBe('A'),
  },
  {
    name: 'v1/exchanges',
    module: '@/app/api/v1/exchanges/route',
    url: 'https://x.test/api/v1/exchanges?per_page=10',
    upstream: [],
    expectUpstreamUrl: 'https://api.coingecko.com/api/v3/exchanges?per_page=10&page=1',
    expectBody: (b) => expect(b.success).toBe(true),
  },
  {
    name: 'v1/search',
    module: '@/app/api/v1/search/route',
    url: 'https://x.test/api/v1/search?q=bit%20coin',
    upstream: { coins: [], exchanges: [], categories: [], nfts: [] },
    expectUpstreamUrl: 'https://api.coingecko.com/api/v3/search?query=bit+coin',
    expectBody: (b) => expect(b.data.coins).toEqual([]),
  },
  {
    name: 'v1/alerts',
    module: '@/app/api/v1/alerts/route',
    url: 'https://x.test/api/v1/alerts',
    upstream: [],
    expectUpstreamUrl:
      'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=100&page=1&sparkline=false&price_change_percentage=1h%2C24h%2C7d',
    expectBody: (b) => expect(b.success).toBe(true),
  },
  {
    name: 'v1/coin/[coinId]',
    module: '@/app/api/v1/coin/[coinId]/route',
    url: 'https://x.test/api/v1/coin/bitcoin',
    params: { coinId: 'bitcoin' },
    upstream: { id: 'bitcoin', symbol: 'btc', name: 'Bitcoin', market_data: {}, links: {} },
    expectUpstreamUrl:
      'https://api.coingecko.com/api/v3/coins/bitcoin?localization=false&tickers=true&market_data=true&community_data=true&developer_data=false&sparkline=true',
    expectBody: (b) => expect(b.data.id).toBe('bitcoin'),
  },
  {
    name: 'v1/historical/[coinId]',
    module: '@/app/api/v1/historical/[coinId]/route',
    url: 'https://x.test/api/v1/historical/bitcoin?days=7',
    params: { coinId: 'bitcoin' },
    upstream: { prices: [[1, 2]], total_volumes: [[1, 3]], market_caps: [[1, 4]] },
    expectUpstreamUrl:
      'https://api.coingecko.com/api/v3/coins/bitcoin/market_chart?vs_currency=usd&days=7&interval=',
    expectBody: (b) => expect(b.success).toBe(true),
  },
  {
    name: 'v1/export (coins)',
    module: '@/app/api/v1/export/route',
    url: 'https://x.test/api/v1/export?type=coins&limit=3',
    upstream: [{ id: 'bitcoin' }],
    expectUpstreamUrl:
      'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=3&page=1&sparkline=false&price_change_percentage=24h%2C7d%2C30d',
    expectBody: (b) => expect(b.meta.count).toBe(1),
  },
  {
    name: 'charts',
    module: '@/app/api/charts/route',
    url: 'https://x.test/api/charts?coin=bitcoin&range=7d',
    upstream: { prices: [[1, 2]], total_volumes: [[1, 3]] },
    expectUpstreamUrl: 'https://api.coingecko.com/api/v3/coins/bitcoin/market_chart?vs_currency=usd&days=7',
    expectBody: (b) => expect(b.coinId).toBe('bitcoin'),
  },
];

beforeEach(() => {
  vi.stubEnv('COINGECKO_API_KEY', 'CG-demo');
  vi.stubEnv('COINGECKO_PRO_API_KEY', '');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function run(c: RouteCase, fetchImpl: (url: string) => Response | Promise<Response>) {
  vi.resetModules();
  const fetchMock = vi.fn().mockImplementation(async (url: string) => fetchImpl(url));
  vi.stubGlobal('fetch', fetchMock);
  const route = await import(/* @vite-ignore */ c.module);
  const request = new NextRequest(c.url);
  const res: Response = await route.GET(request, { params: Promise.resolve(c.params ?? {}) });
  return { res, fetchMock };
}

describe.each(cases)('$name', (c) => {
  it('calls CoinGecko through the shared client with the key and keeps its response shape', async () => {
    const { res, fetchMock } = await run(c, (url) =>
      url.includes('/ohlc') ? json([[1, 1, 2, 0, 1]]) : json(c.upstream)
    );

    expect(res.status).toBe(200);
    c.expectBody(await res.json());
    const geckoCall = fetchMock.mock.calls.find(([url]) => url === c.expectUpstreamUrl);
    expect(geckoCall, `no request to ${c.expectUpstreamUrl}`).toBeDefined();
    expect(geckoCall?.[1].headers['x-cg-demo-api-key']).toBe('CG-demo');
  });

  it('answers 503 with Retry-After when CoinGecko rate limits and nothing is cached', async () => {
    const { res } = await run(c, () => rateLimited());

    expect(res.status).toBe(503);
    expect(res.headers.get('retry-after')).toBe('23');
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = await res.json();
    expect(body.error).toBe('market_data_unavailable');
  });
});

describe('unknown coin', () => {
  it.each(['v1/coin/[coinId]', 'v1/historical/[coinId]'])('%s keeps its 404 body', async (name) => {
    const c = cases.find((x) => x.name === name)!;
    const { res } = await run(c, () => new Response('{}', { status: 404 }));

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ success: false, error: 'Coin not found', coinId: 'bitcoin' });
  });
});

describe('v1/market-data', () => {
  const c = {
    module: '@/app/api/v1/market-data/route',
    url: 'https://x.test/api/v1/market-data',
  } as RouteCase;

  it('serves what it has when only one half of the upstream answers', async () => {
    const { res } = await run(c, (url) =>
      url.endsWith('/global')
        ? json({ data: { active_cryptocurrencies: 5, markets: 2 } })
        : rateLimited()
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
  });

  it('answers 503 when neither half answers', async () => {
    const { res } = await run(c, () => rateLimited());

    expect(res.status).toBe(503);
    expect(res.headers.get('retry-after')).toBe('23');
  });
});

describe('premium/export/portfolio', () => {
  const holdings = [{ coinId: 'bitcoin', symbol: 'btc', name: 'Bitcoin', quantity: 2, avgBuyPrice: 100 }];

  async function post(fetchImpl: (url: string) => Response) {
    vi.resetModules();
    const fetchMock = vi.fn().mockImplementation(async (url: string) => fetchImpl(url));
    vi.stubGlobal('fetch', fetchMock);
    const route = await import('@/app/api/premium/export/portfolio/route');
    const request = new NextRequest('https://x.test/api/premium/export/portfolio', {
      method: 'POST',
      body: JSON.stringify({ holdings }),
    });
    const res: Response = await (route.POST as any)(request);
    return { res, fetchMock };
  }

  it('prices holdings from CoinGecko with the key', async () => {
    const { res, fetchMock } = await post(() => json({ bitcoin: { usd: 150 } }));

    expect(res.status).toBe(200);
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd'
    );
    expect(fetchMock.mock.calls[0][1].headers['x-cg-demo-api-key']).toBe('CG-demo');
    const body = await res.json();
    expect(JSON.stringify(body)).toContain('150');
  });

  it('answers 503 instead of reporting every position at cost when prices are unavailable', async () => {
    const { res } = await post(() => rateLimited());

    expect(res.status).toBe(503);
    expect(res.headers.get('retry-after')).toBe('23');
  });
});

describe('portfolio token lookup', () => {
  it('resolves a coin through the shared client when DexScreener has no match', async () => {
    vi.resetModules();
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('dexscreener')) return json({ pairs: [] });
      if (url.includes('/search?query=')) return json({ coins: [{ id: 'bitcoin', symbol: 'btc', name: 'Bitcoin' }] });
      if (url.includes('/simple/price')) return json({ bitcoin: { usd: 150, usd_24h_change: 1 } });
      return json({});
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.doMock('@/lib/crypto-news', () => ({ getLatestNews: async () => ({ articles: [] }) }));
    const route = await import('@/app/api/portfolio/route');

    const res: Response = await route.GET(new NextRequest('https://x.test/api/portfolio?coins=bitcoin') as never);
    const geckoUrls = fetchMock.mock.calls.map(([u]) => String(u)).filter((u) => u.includes('coingecko'));

    expect(geckoUrls.length).toBe(2);
    for (const [url, init] of fetchMock.mock.calls) {
      if (String(url).includes('coingecko')) expect(init.headers['x-cg-demo-api-key']).toBe('CG-demo');
    }
    expect(res.status).toBeLessThan(500);
  });
});
