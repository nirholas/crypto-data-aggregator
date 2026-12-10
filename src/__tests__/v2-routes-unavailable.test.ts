import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * The v2 routes answered 503 when every upstream failed, but without a
 * Retry-After header and with the route's public s-maxage cache header, so a
 * CDN could keep serving the outage for five minutes. coin/[id] and
 * historical/[id] answered 404 for every failure, including a rate limit.
 */

vi.mock('@/lib/x402', () => ({ hybridAuthMiddleware: vi.fn().mockResolvedValue(null) }));

const rateLimited = () => new Response('{}', { status: 429, headers: { 'retry-after': '23' } });
const notFound = () => new Response('{}', { status: 404 });

interface RouteCase {
  name: string;
  module: string;
  url: string;
  params?: Record<string, string>;
}

const unavailableCases: RouteCase[] = [
  { name: 'global', module: '@/app/api/v2/global/route', url: 'https://x.test/api/v2/global' },
  { name: 'coins', module: '@/app/api/v2/coins/route', url: 'https://x.test/api/v2/coins' },
  { name: 'trending', module: '@/app/api/v2/trending/route', url: 'https://x.test/api/v2/trending' },
  { name: 'search', module: '@/app/api/v2/search/route', url: 'https://x.test/api/v2/search?q=bitcoin' },
  { name: 'gas', module: '@/app/api/v2/gas/route', url: 'https://x.test/api/v2/gas' },
  { name: 'defi', module: '@/app/api/v2/defi/route', url: 'https://x.test/api/v2/defi' },
  { name: 'volatility', module: '@/app/api/v2/volatility/route', url: 'https://x.test/api/v2/volatility?ids=bitcoin' },
  {
    name: 'coin/[id]',
    module: '@/app/api/v2/coin/[id]/route',
    url: 'https://x.test/api/v2/coin/bitcoin',
    params: { id: 'bitcoin' },
  },
  {
    name: 'historical/[id]',
    module: '@/app/api/v2/historical/[id]/route',
    url: 'https://x.test/api/v2/historical/bitcoin?days=7',
    params: { id: 'bitcoin' },
  },
];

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

async function call(c: RouteCase, upstream: () => Response) {
  vi.resetModules();
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => upstream()));
  const route = await import(/* @vite-ignore */ c.module);
  return (await route.GET(new NextRequest(c.url), {
    params: Promise.resolve(c.params ?? {}),
  })) as Response;
}

describe.each(unavailableCases)('v2 $name', (c) => {
  it('answers 503 with Retry-After and no-store when every upstream rate limits', async () => {
    const res = await call(c, rateLimited);

    expect(res.status).toBe(503);
    const retryAfter = Number(res.headers.get('retry-after'));
    expect(Number.isInteger(retryAfter) && retryAfter > 0).toBe(true);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.code).toBe('SERVICE_UNAVAILABLE');
  });
});

describe('v2 coins', () => {
  it('passes the provider Retry-After through', async () => {
    const res = await call(unavailableCases[1], rateLimited);

    expect(res.headers.get('retry-after')).toBe('23');
  });
});

describe('v2 unknown ids', () => {
  it.each(['coin/[id]', 'historical/[id]'])('%s keeps its 404 when the provider says the id does not exist', async (name) => {
    const res = await call(unavailableCases.find((x) => x.name === name)!, notFound);

    expect(res.status).toBe(404);
    expect((await res.json()).code).toBe('NOT_FOUND');
  });
});
