import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Server pages that read CoinGecko go through the shared client. A rate limit
 * must not turn a real exchange into a cached "not found" page, and list pages
 * must still render (empty state) instead of failing the whole route.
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

const rateLimited = () => new Response('{}', { status: 429, headers: { 'retry-after': '23' } });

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

const exchangePages = [
  '@/app/markets/exchanges/[id]/page',
  '@/app/[locale]/markets/exchanges/[id]/page',
];

describe.each(exchangePages)('%s', (module) => {
  async function render(status: number) {
    vi.resetModules();
    const fetchMock = vi.fn().mockImplementation(async () =>
      status === 429 ? rateLimited() : new Response('{}', { status })
    );
    vi.stubGlobal('fetch', fetchMock);
    const page = await import(/* @vite-ignore */ module);
    const props = { params: Promise.resolve({ id: 'binance', locale: 'en' }) };
    return { page, props, fetchMock };
  }

  it('shows not found for an exchange CoinGecko does not know', async () => {
    const { page, props } = await render(404);

    await expect(page.default(props)).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('throws on a rate limit so the error page can retry, instead of a cached not found', async () => {
    const { page, props } = await render(429);

    await expect(page.default(props)).rejects.toMatchObject({ name: 'MarketDataError', statusCode: 429 });
  });
});

describe.each([
  ['@/app/screener/page'],
  ['@/app/heatmap/page'],
  ['@/app/dominance/page'],
  ['@/app/markets/exchanges/page'],
])('%s', (module) => {
  it('requests CoinGecko with the key and still renders when it is rate limited', async () => {
    vi.resetModules();
    const fetchMock = vi.fn().mockImplementation(async () => rateLimited());
    vi.stubGlobal('fetch', fetchMock);
    const page = await import(/* @vite-ignore */ module);

    const tree = await page.default({ params: Promise.resolve({ locale: 'en' }) });

    expect(tree).toBeTruthy();
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/^https:\/\/api\.coingecko\.com\/api\/v3\//);
    expect(fetchMock.mock.calls[0][1].headers['x-cg-demo-api-key']).toBe('CG-demo');
  });
});
