import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * /api/v1/defi and /api/v1/export (type=defi) read DefiLlama. When DefiLlama
 * rate limits or fails they used to answer 500 or 502 with no Retry-After.
 * They now answer 503 with Retry-After and no-store, like every other route.
 */

vi.mock('@/lib/x402', () => ({ hybridAuthMiddleware: async () => null }));

const rateLimited = () => new Response('{}', { status: 429, headers: { 'retry-after': '90' } });
const serverError = () => new Response('{}', { status: 500 });
const protocols = [
  {
    name: 'Aave',
    symbol: 'AAVE',
    category: 'Lending',
    chain: 'Ethereum',
    chains: ['Ethereum'],
    tvl: 10,
    slug: 'aave',
  },
];

const routes = [
  { name: 'v1/defi', module: '@/app/api/v1/defi/route', url: 'https://x.test/api/v1/defi' },
  {
    name: 'v1/export defi',
    module: '@/app/api/v1/export/route',
    url: 'https://x.test/api/v1/export?type=defi',
  },
];

describe.each(routes)('$name', ({ module, url }) => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    vi.resetModules();
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const load = async () => {
    const { GET } = await import(/* @vite-ignore */ module);
    return () => GET(new NextRequest(url));
  };
  const call = async () => (await load())();

  it('answers 200 with protocols when DefiLlama answers', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(protocols), { status: 200 }));

    const response = await call();

    expect(response.status).toBe(200);
  });

  it('answers 503 with Retry-After and no-store when DefiLlama rate limits', async () => {
    fetchMock.mockImplementation(async () => rateLimited());

    const response = await call();

    expect(response.status).toBe(503);
    expect(response.headers.get('retry-after')).toBe('90');
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = await response.json();
    expect(body.success).toBe(false);
  });

  it('answers 503 with Retry-After when DefiLlama keeps failing with 5xx', async () => {
    const get = await load();
    vi.useFakeTimers();
    fetchMock.mockImplementation(async () => serverError());

    const pending = get();
    await vi.advanceTimersByTimeAsync(30_000);
    const response = await pending;
    vi.useRealTimers();

    expect(response.status).toBe(503);
    expect(Number(response.headers.get('retry-after'))).toBeGreaterThan(0);
  });
});
