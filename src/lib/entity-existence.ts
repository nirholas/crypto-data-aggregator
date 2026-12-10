/**
 * Decide whether a coin or exchange detail URL points at something that exists,
 * before the page starts streaming.
 *
 * A page that calls `notFound()` cannot change the status of a response that a
 * `loading.tsx` Suspense boundary has already started (the shell is flushed
 * with 200 first), so an unknown id used to answer 200 "Coin Not Found". The
 * proxy asks this module first and answers a real 404 for ids the upstream
 * says do not exist.
 *
 * "Missing" means the upstream answered 404. A rate limit, outage or timeout is
 * "unknown": the proxy lets the request through and the page deals with it, so
 * a real coin never turns into a 404 because CoinGecko was busy.
 */
import { locales } from '@/i18n/config';
import { MarketDataError, coingeckoGet } from '@/lib/market-data';

export type EntityKind = 'coin' | 'exchange' | 'category';
export type Existence = 'exists' | 'missing' | 'unknown';

export interface EntityRoute {
  kind: EntityKind;
  id: string;
}

const ROUTE = /^(?:\/([^/]+))?\/(coin|markets\/exchanges|markets\/categories)\/([^/]+)\/?$/;
const COINGECKO_ID = /^[a-z0-9][a-z0-9._-]{0,127}$/i;

const EXISTS_TTL_SECONDS = 60 * 60;
const MISSING_TTL_MS = 10 * 60 * 1000;
const MISSING_CACHE_LIMIT = 500;

const missing = new Map<string, number>();

/**
 * The market category pages (`/markets/categories/<id>`) are a fixed set that
 * lives in the page files' CATEGORY_META tables. A test keeps this list equal
 * to both tables.
 */
export const MARKET_CATEGORY_IDS: readonly string[] = [
  'defi',
  'nft',
  'gaming',
  'layer-1',
  'layer-2',
  'meme',
  'ai',
  'exchange',
  'stablecoin',
  'privacy',
  'storage',
  'oracle',
];

/** The entity a request path names, or null when the path is not a detail route. */
export function matchEntityRoute(pathname: string): EntityRoute | null {
  const match = ROUTE.exec(pathname);
  if (!match) return null;
  const [, locale, segment, rawId] = match;
  if (locale && !(locales as readonly string[]).includes(locale)) return null;
  let id: string;
  try {
    id = decodeURIComponent(rawId);
  } catch {
    id = rawId;
  }
  const kind: EntityKind =
    segment === 'coin' ? 'coin' : segment === 'markets/exchanges' ? 'exchange' : 'category';
  return { kind, id };
}

export function resetEntityExistenceCache(): void {
  missing.clear();
}

export async function entityExistence(kind: EntityKind, id: string): Promise<Existence> {
  if (kind === 'category') return MARKET_CATEGORY_IDS.includes(id) ? 'exists' : 'missing';
  if (!COINGECKO_ID.test(id)) return 'missing';

  const key = `${kind}:${id}`;
  const until = missing.get(key);
  if (until !== undefined) {
    if (until > Date.now()) return 'missing';
    missing.delete(key);
  }

  try {
    if (kind === 'coin') {
      await coingeckoGet(
        `coins/${id}`,
        {
          localization: false,
          tickers: false,
          market_data: false,
          community_data: false,
          developer_data: false,
          sparkline: false,
        },
        { ttl: EXISTS_TTL_SECONDS, timeoutMs: 4000, revalidate: EXISTS_TTL_SECONDS },
      );
    } else {
      await coingeckoGet(`exchanges/${id}`, undefined, {
        ttl: EXISTS_TTL_SECONDS,
        timeoutMs: 4000,
        revalidate: EXISTS_TTL_SECONDS,
      });
    }
    return 'exists';
  } catch (error) {
    if (error instanceof MarketDataError && error.statusCode === 404) {
      if (missing.size >= MISSING_CACHE_LIMIT) {
        const oldest = missing.keys().next().value;
        if (oldest !== undefined) missing.delete(oldest);
      }
      missing.set(key, Date.now() + MISSING_TTL_MS);
      return 'missing';
    }
    return 'unknown';
  }
}
