/**
 * Same-origin read-only proxy for CoinGecko, used by browser code.
 *
 * Browser components must not call the CoinGecko host directly: the request
 * would carry no key and no rate-limit handling, and a key must never be sent
 * to the browser. They call `/api/coingecko/<path>` instead, and the route in
 * `src/app/api/coingecko/[...path]/route.ts` forwards an allowlisted request
 * through the shared client in `market-data.ts`.
 *
 * This file is pure (no server imports) so client components can import it.
 */

export const COINGECKO_PROXY_PREFIX = '/api/coingecko';

type ProxyQuery = Record<string, string | number | boolean | null | undefined>;

/** Same-origin URL for a CoinGecko path, for use from client components. */
export function coingeckoProxyUrl(path: string, query?: ProxyQuery): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) params.set(key, String(value));
  }
  const qs = params.toString();
  return `${COINGECKO_PROXY_PREFIX}/${path.replace(/^\/+/, '')}${qs ? `?${qs}` : ''}`;
}

interface AllowedEndpoint {
  /** Matches the path below /api/v3 */
  pattern: RegExp;
  /** Query parameters that are forwarded; anything else is dropped */
  params: readonly string[];
  /** Seconds a response is cached in memory and by CDNs */
  ttl: number;
}

/** A coin id. `list`, `markets` and `categories` are other endpoints, not coins. */
const ID = '(?!(?:list|markets|categories)$)[A-Za-z0-9][A-Za-z0-9_.-]{0,99}';

const ENDPOINTS: readonly AllowedEndpoint[] = [
  {
    pattern: /^simple\/price$/,
    params: [
      'ids',
      'vs_currencies',
      'include_market_cap',
      'include_24hr_vol',
      'include_24hr_change',
      'include_last_updated_at',
      'precision',
    ],
    ttl: 30,
  },
  {
    pattern: /^coins\/markets$/,
    params: [
      'vs_currency',
      'ids',
      'category',
      'order',
      'per_page',
      'page',
      'sparkline',
      'price_change_percentage',
    ],
    ttl: 60,
  },
  {
    pattern: new RegExp(`^coins/${ID}$`),
    params: [
      'localization',
      'tickers',
      'market_data',
      'community_data',
      'developer_data',
      'sparkline',
    ],
    ttl: 120,
  },
  {
    pattern: new RegExp(`^coins/${ID}/market_chart$`),
    params: ['vs_currency', 'days', 'interval'],
    ttl: 300,
  },
  { pattern: /^search\/trending$/, params: [], ttl: 300 },
  { pattern: /^exchange_rates$/, params: [], ttl: 3600 },
];

const PARAM_VALUE = /^[A-Za-z0-9_.,:-]{1,1000}$/;
const MAX_PER_PAGE = 250;

export interface ResolvedProxyRequest {
  path: string;
  query: Record<string, string>;
  ttl: number;
}

/**
 * Validate a proxied request against the allowlist. Returns null for a path
 * that is not allowed, a parameter value with unexpected characters, or an
 * out-of-range `per_page`. Unknown parameters are dropped.
 */
export function resolveProxyRequest(
  segments: readonly string[],
  searchParams: URLSearchParams
): ResolvedProxyRequest | null {
  const path = segments.join('/');
  const endpoint = ENDPOINTS.find((e) => e.pattern.test(path));
  if (!endpoint) return null;

  const query: Record<string, string> = {};
  for (const name of endpoint.params) {
    const value = searchParams.get(name);
    if (value === null) continue;
    if (!PARAM_VALUE.test(value)) return null;
    query[name] = value;
  }
  if (query.per_page !== undefined) {
    const perPage = Number(query.per_page);
    if (!Number.isInteger(perPage) || perPage < 1 || perPage > MAX_PER_PAGE) return null;
  }
  return { path, query, ttl: endpoint.ttl };
}
