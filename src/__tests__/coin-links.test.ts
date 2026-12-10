import { describe, it, expect, vi, beforeEach } from 'vitest';

const coingeckoGet = vi.fn();
vi.mock('@/lib/market-data', () => ({
  coingeckoGet: (...args: unknown[]) => coingeckoGet(...args),
}));

import sitemap from '@/app/sitemap';
import { resolveTickerCoinIds } from '@/lib/ticker-coins';

describe('sitemap coin URLs', () => {
  const coinIds = sitemap()
    .map((entry) => entry.url.match(/\/coin\/([^/?#]+)$/)?.[1])
    .filter((id): id is string => Boolean(id));

  // Ids that were listed but do not exist on CoinGecko (checked against /coins/list on 2026-12-10).
  const unknownIds = [
    'polygon',
    'stacks',
    'klaytn',
    'xdc-network',
    'lido-staked-ether',
    'synthetix-network-token',
    'treasure-tokens',
  ];

  it('lists coin pages', () => {
    expect(coinIds.length).toBeGreaterThan(80);
    expect(coinIds).toContain('bitcoin');
  });

  it('does not list ids that CoinGecko does not know', () => {
    expect(coinIds.filter((id) => unknownIds.includes(id))).toEqual([]);
  });

  it('lists each coin once', () => {
    expect(coinIds.filter((id, i) => coinIds.indexOf(id) !== i)).toEqual([]);
  });

  it('lists the CoinGecko ids for the coins whose ids were wrong', () => {
    for (const id of ['blockstack', 'klay-token', 'xdce-crowd-sale', 'staked-ether', 'havven']) {
      expect(coinIds).toContain(id);
    }
  });
});

describe('resolveTickerCoinIds', () => {
  beforeEach(() => {
    coingeckoGet.mockReset();
  });

  it('maps a ticker to the id of the best-ranked coin with that exact symbol', async () => {
    coingeckoGet.mockResolvedValue({
      coins: [
        { id: 'wrapped-myst-fake', symbol: 'MYST', market_cap_rank: null },
        { id: 'mysterium', symbol: 'MYST', market_cap_rank: 1 },
        { id: 'mystery-cash', symbol: 'MYC', market_cap_rank: 20 },
      ],
    });
    expect(await resolveTickerCoinIds(['MYST'])).toEqual({ MYST: 'mysterium' });
    expect(coingeckoGet).toHaveBeenCalledWith('search', { query: 'MYST' }, expect.any(Object));
  });

  it('resolves a ticker in the shared symbol map without asking CoinGecko', async () => {
    expect(await resolveTickerCoinIds(['BTC', 'eth'])).toEqual({ BTC: 'bitcoin', eth: 'ethereum' });
    expect(coingeckoGet).not.toHaveBeenCalled();
  });

  it('leaves out tickers no coin matches', async () => {
    coingeckoGet.mockResolvedValue({ coins: [{ id: 'bitcoin', symbol: 'BTC', market_cap_rank: 1 }] });
    expect(await resolveTickerCoinIds(['NOPE'])).toEqual({});
  });

  it('leaves out tickers when the upstream is unavailable instead of guessing an id', async () => {
    coingeckoGet.mockImplementation(async () => {
      throw new Error('rate limited');
    });
    expect(await resolveTickerCoinIds(['MYST', 'ZED'])).toEqual({});
  });

  it('ignores tickers that are not plain symbols', async () => {
    expect(await resolveTickerCoinIds(['../x', '', 'a b'])).toEqual({});
    expect(coingeckoGet).not.toHaveBeenCalled();
  });
});
