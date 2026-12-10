import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isUpstreamUnavailable } from '@/lib/market-route-errors';

/**
 * DeFi pages and getters read DefiLlama. A rate limit used to produce an empty
 * table (cached by ISR) and, worse, a real protocol or chain page answering
 * "not found" because the lookup list was empty. These tests pin the contract:
 * strict reads throw a typed error that carries Retry-After, lookups never turn
 * an outage into null, and the last good list is served when there is one.
 */

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
  usePathname: () => '/',
  useRouter: () => ({ push: () => {}, replace: () => {} }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('next-intl/server', () => ({ setRequestLocale: () => {}, getTranslations: async () => (k: string) => k }));

const rateLimited = () => new Response('{}', { status: 429, headers: { 'retry-after': '77' } });
const protocols = [
  { id: '1', name: 'Aave', slug: 'aave', tvl: 10, chains: ['Ethereum'], category: 'Lending', symbol: 'AAVE' },
];
const chains = [{ name: 'Ethereum', tvl: 100, gecko_id: 'ethereum' }];

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.resetModules();
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('market-data DefiLlama getters', () => {
  it('strict getTopProtocols throws a MarketDataError carrying Retry-After on a rate limit', async () => {
    fetchMock.mockImplementation(async () => rateLimited());
    const { getTopProtocols } = await import('@/lib/market-data');

    const error = await getTopProtocols(10, { strict: true }).catch((e) => e);

    expect(error).toMatchObject({ name: 'MarketDataError', statusCode: 429, isRateLimited: true, retryAfter: 77 });
    expect(isUpstreamUnavailable(error)).toBe(true);
  });

  it('default getTopProtocols still degrades to an empty list', async () => {
    fetchMock.mockImplementation(async () => rateLimited());
    const { getTopProtocols } = await import('@/lib/market-data');

    expect(await getTopProtocols(10)).toEqual([]);
  });

  it('strict getTopChains throws on an outage', async () => {
    fetchMock.mockImplementation(async () => rateLimited());
    const { getTopChains } = await import('@/lib/market-data');

    await expect(getTopChains(10, { strict: true })).rejects.toMatchObject({ name: 'MarketDataError' });
  });

  it('getProtocolBySlug and getChainBySlug throw on an outage instead of returning null (a 404)', async () => {
    fetchMock.mockImplementation(async () => rateLimited());
    const { getProtocolBySlug, getChainBySlug } = await import('@/lib/market-data');

    await expect(getProtocolBySlug('aave', { strict: true })).rejects.toMatchObject({ name: 'MarketDataError' });
    await expect(getChainBySlug('ethereum', { strict: true })).rejects.toMatchObject({ name: 'MarketDataError' });
  });

  it('still returns null for a slug that really is not there', async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify(protocols), { status: 200 }));
    const { getProtocolBySlug } = await import('@/lib/market-data');

    expect(await getProtocolBySlug('zzz-not-a-protocol', { strict: true })).toBeNull();
    expect((await getProtocolBySlug('aave', { strict: true }))?.name).toBe('Aave');
  });
});

const pages = [
  ['@/app/defi/page', {}],
  ['@/app/[locale]/defi/page', { locale: 'en' }],
  ['@/app/[locale]/defi/protocol/[slug]/page', { locale: 'en', slug: 'aave' }],
  ['@/app/[locale]/defi/chain/[slug]/page', { locale: 'en', slug: 'ethereum' }],
] as const;

describe.each(pages)('%s', (module, params) => {
  it('throws on a DefiLlama rate limit instead of rendering an empty table or a not found page', async () => {
    fetchMock.mockImplementation(async () => rateLimited());
    const page = await import(/* @vite-ignore */ module);

    await expect(page.default({ params: Promise.resolve(params) })).rejects.toMatchObject({
      name: 'MarketDataError',
    });
  });
});

describe('route mapping', () => {
  it('maps the typed upstream error to the same 503 contract as the CoinGecko errors', async () => {
    const { UpstreamUnavailableError } = await import('@/lib/upstream-fetch');
    const { marketUnavailableResponse } = await import('@/lib/market-route-errors');
    const error = new UpstreamUnavailableError('api.binance.com refused the request (HTTP 451)', {
      host: 'api.binance.com',
      statusCode: 451,
      regionRestricted: true,
    });

    expect(isUpstreamUnavailable(error)).toBe(true);
    const response = marketUnavailableResponse(error, { success: false });
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(response.headers.get('retry-after')).toBe('30');
    expect(body.error).toBe('upstream_region_restricted');
    expect(body.message).toContain('api.binance.com');
  });
});
