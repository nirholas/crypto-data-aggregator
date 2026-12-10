import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * getCoinUrl used to fall back to the lowercased symbol, so an alert for a
 * coin outside its table linked to /coin/<symbol>, a page that does not exist.
 * Price alert emails build their link from it.
 */

const coingeckoGet = vi.fn();
vi.mock('@/lib/market-data', () => ({
  coingeckoGet: (...args: unknown[]) => coingeckoGet(...args),
}));

import { getCoinUrl, knownCoinIdForSymbol } from '@/lib/urls';

describe('getCoinUrl', () => {
  it('resolves a known symbol, in any case, to its CoinGecko id', () => {
    expect(getCoinUrl('BTC')).toBe('/coin/bitcoin');
    expect(getCoinUrl('eth')).toBe('/coin/ethereum');
    expect(getCoinUrl('Bitcoin')).toBe('/coin/bitcoin');
  });

  it('keeps a known coin id as it is', () => {
    expect(getCoinUrl('bitcoin')).toBe('/coin/bitcoin');
    expect(getCoinUrl('avalanche-2')).toBe('/coin/avalanche-2');
  });

  it('links to the markets page, not a made-up coin page, when it cannot resolve', () => {
    expect(getCoinUrl('ZZZNOTACOIN')).toBe('/markets');
    expect(getCoinUrl('zzznotacoin')).toBe('/markets');
    expect(getCoinUrl('')).toBe('/markets');
  });

  it('uses the real CoinGecko ids for SNX and ORDI', () => {
    expect(knownCoinIdForSymbol('SNX')).toBe('havven');
    expect(knownCoinIdForSymbol('ORDI')).toBe('ordinals');
  });
});

describe('price alert email link', () => {
  let sent: { html: string; text: string } | undefined;

  beforeEach(() => {
    vi.resetModules();
    coingeckoGet.mockReset();
    sent = undefined;
    process.env.RESEND_API_KEY = 'test-key';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: { body: string }) => {
        sent = JSON.parse(init.body);
        return new Response(JSON.stringify({ id: 'email_1' }), { status: 200 });
      })
    );
  });

  afterEach(() => {
    delete process.env.RESEND_API_KEY;
    vi.unstubAllGlobals();
  });

  const alert = {
    coinName: 'Mystery',
    coinSymbol: 'MYST',
    currentPrice: 1,
    targetPrice: 1,
    condition: 'above' as const,
    alertId: 'a1',
  };

  it('links to the coin page for a symbol in the shared map without asking CoinGecko', async () => {
    const { sendPriceAlert } = await import('@/lib/email');
    await sendPriceAlert('a@b.test', { ...alert, coinName: 'Ether', coinSymbol: 'ETH' });

    expect(sent?.html).toContain('/coin/ethereum"');
    expect(sent?.text).toContain('/coin/ethereum');
    expect(coingeckoGet).not.toHaveBeenCalled();
  });

  it('resolves a symbol outside the map through CoinGecko search', async () => {
    coingeckoGet.mockResolvedValue({ coins: [{ id: 'mystery-coin', symbol: 'myst', market_cap_rank: 400 }] });
    const { sendPriceAlert } = await import('@/lib/email');
    await sendPriceAlert('a@b.test', alert);

    expect(sent?.html).toContain('/coin/mystery-coin"');
  });

  it('uses the coin id the alert carries', async () => {
    const { sendPriceAlert } = await import('@/lib/email');
    await sendPriceAlert('a@b.test', { ...alert, coinId: 'mystery-coin' });

    expect(sent?.html).toContain('/coin/mystery-coin"');
    expect(coingeckoGet).not.toHaveBeenCalled();
  });

  it('links to the markets page when the symbol resolves nowhere', async () => {
    coingeckoGet.mockResolvedValue({ coins: [] });
    const { sendPriceAlert } = await import('@/lib/email');
    await sendPriceAlert('a@b.test', alert);

    expect(sent?.html).toContain('/markets"');
    expect(sent?.html).not.toContain('/coin/myst');
    expect(sent?.text).not.toContain('/coin/myst');
  });

  it('links to the markets page when CoinGecko is rate limited', async () => {
    coingeckoGet.mockImplementation(async () => {
      throw new Error('rate limited');
    });
    const { sendPriceAlert } = await import('@/lib/email');
    await sendPriceAlert('a@b.test', alert);

    expect(sent?.html).toContain('/markets"');
  });
});
