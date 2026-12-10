import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

/**
 * MarketStats is rendered into statically generated news pages. When CoinGecko
 * is rate limited the market overview comes back as an empty shell; the card
 * must say the figures are unavailable instead of printing blank values.
 */

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

async function renderCard(): Promise<string> {
  vi.resetModules();
  const { default: MarketStats } = await import('@/components/MarketStats');
  return renderToStaticMarkup(await MarketStats());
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
  vi.restoreAllMocks();
});

describe('MarketStats', () => {
  it('shows an unavailable state, not blank figures, while CoinGecko rate limits', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async () => jsonResponse({}, 429, { 'retry-after': '60' }))
    );

    const html = await renderCard();

    expect(html).toContain('data-testid="market-stats-unavailable"');
    expect(html).toContain('unavailable right now');
    expect(html).not.toContain('Total Market Cap');
  });

  it('renders the real figures when the upstream answers', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (url: string) => {
        const u = String(url);
        if (u.includes('/global') && !u.includes('decentralized')) {
          return jsonResponse({
            data: {
              active_cryptocurrencies: 10,
              markets: 5,
              total_market_cap: { usd: 3_200_000_000_000 },
              total_volume: { usd: 150_000_000_000 },
              market_cap_percentage: { btc: 58.4 },
              market_cap_change_percentage_24h_usd: 1.2,
              updated_at: 1,
            },
          });
        }
        if (u.includes('simple/price')) return jsonResponse({ bitcoin: { usd: 100000 } });
        if (u.includes('search/trending')) return jsonResponse({ coins: [] });
        if (u.includes('coins/markets')) return jsonResponse([]);
        return jsonResponse({ data: [{ value: '55', value_classification: 'Neutral' }] });
      })
    );

    const html = await renderCard();

    expect(html).not.toContain('market-stats-unavailable');
    expect(html).toContain('Total Market Cap');
    expect(html).toContain('58.4');
  });
});
