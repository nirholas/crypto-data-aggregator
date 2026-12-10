/**
 * Resolve ticker symbols (BTC, ETH) to CoinGecko coin ids (bitcoin, ethereum).
 *
 * Coin pages are keyed by CoinGecko id, so a link built from a bare ticker
 * points at a page that does not exist. Callers link only the tickers that
 * resolve here and render the rest as plain text.
 */
import { coingeckoGet } from '@/lib/market-data';
import { getCoinUrlForId, knownCoinIdForSymbol, MARKETS_URL } from '@/lib/urls';

interface SearchCoin {
  id: string;
  symbol: string;
  market_cap_rank: number | null;
}

interface SearchResponse {
  coins?: SearchCoin[];
}

const PLAIN_SYMBOL = /^[A-Za-z0-9]{1,12}$/;
const SEARCH_TTL_SECONDS = 6 * 60 * 60;

async function resolveOne(symbol: string): Promise<string | undefined> {
  const known = knownCoinIdForSymbol(symbol);
  if (known) return known;
  const data = await coingeckoGet<SearchResponse>(
    'search',
    { query: symbol },
    { ttl: SEARCH_TTL_SECONDS, timeoutMs: 5000, revalidate: SEARCH_TTL_SECONDS },
  );
  const wanted = symbol.toUpperCase();
  const matches = (data.coins ?? []).filter((coin) => coin.symbol?.toUpperCase() === wanted);
  matches.sort(
    (a, b) => (a.market_cap_rank ?? Number.MAX_SAFE_INTEGER) - (b.market_cap_rank ?? Number.MAX_SAFE_INTEGER),
  );
  return matches[0]?.id;
}

/**
 * Link to the coin page for a ticker, or to the markets page when the ticker
 * resolves nowhere (no exact symbol match, or CoinGecko is unavailable). A
 * coin id the caller already holds skips the lookup.
 */
export async function resolveCoinUrl(symbol: string, coinId?: string): Promise<string> {
  if (coinId) return getCoinUrlForId(coinId);
  const ids = await resolveTickerCoinIds([symbol]);
  const id = ids[symbol];
  return id ? getCoinUrlForId(id) : MARKETS_URL;
}

/**
 * Returns a map of ticker (as given) to CoinGecko id for the tickers that
 * resolve, from the shared symbol map first and CoinGecko search after. A ticker with no exact-symbol match, or any upstream failure, is
 * simply absent from the result.
 */
export async function resolveTickerCoinIds(tickers: string[]): Promise<Record<string, string>> {
  const unique = [...new Set(tickers.filter((t) => PLAIN_SYMBOL.test(t)))];
  const entries = await Promise.all(
    unique.map(async (ticker) => {
      try {
        const id = await resolveOne(ticker);
        return id ? ([ticker, id] as const) : null;
      } catch {
        return null;
      }
    }),
  );
  return Object.fromEntries(entries.filter((e): e is readonly [string, string] => e !== null));
}
