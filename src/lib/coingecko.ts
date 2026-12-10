/**
 * CoinGecko request configuration.
 *
 * Anonymous traffic to the public CoinGecko host is heavily rate limited, so
 * a key is sent whenever one is configured:
 *
 * - `COINGECKO_PRO_API_KEY`: paid plan key. Sent in `x-cg-pro-api-key` to
 *   `https://pro-api.coingecko.com/api/v3`.
 * - `COINGECKO_API_KEY`: free Demo plan key. Sent in `x-cg-demo-api-key` to
 *   `https://api.coingecko.com/api/v3`.
 *
 * With neither set the request is keyless on the public host. If both are
 * set, the pro key wins. See https://docs.coingecko.com/reference/authentication.
 *
 * - `COINGECKO_API_BASE_URL`: send every request to this API root instead
 *   (a caching proxy, a self-hosted gateway, or a local server that answers a
 *   fixed status so rate-limit handling can be exercised end to end). Any key
 *   that is configured is still sent, so point it only at a host you control.
 *
 * The environment is read on every call so the module works in the Edge
 * runtime and in tests that change the environment.
 */

export const COINGECKO_PUBLIC_BASE = 'https://api.coingecko.com/api/v3';
export const COINGECKO_PRO_BASE = 'https://pro-api.coingecko.com/api/v3';

export interface CoinGeckoRequestConfig {
  base: string;
  headers: Record<string, string>;
}

type EnvLike = Record<string, string | undefined>;

export function coingeckoRequestConfig(
  env: EnvLike = typeof process !== 'undefined' ? process.env : {}
): CoinGeckoRequestConfig {
  const override = env.COINGECKO_API_BASE_URL?.trim().replace(/\/+$/, '');
  const proKey = env.COINGECKO_PRO_API_KEY?.trim();
  if (proKey) {
    return { base: override || COINGECKO_PRO_BASE, headers: { 'x-cg-pro-api-key': proKey } };
  }
  const demoKey = env.COINGECKO_API_KEY?.trim();
  if (demoKey) {
    return { base: override || COINGECKO_PUBLIC_BASE, headers: { 'x-cg-demo-api-key': demoKey } };
  }
  return { base: override || COINGECKO_PUBLIC_BASE, headers: {} };
}

/**
 * Rewrite a CoinGecko public-API URL onto the configured host and return the
 * key headers to send with it. URLs for other hosts pass through unchanged and
 * get no key, so a key is never sent to a third party.
 */
export function coingeckoAuthorize(url: string): { url: string; headers: Record<string, string> } {
  if (!url.startsWith(COINGECKO_PUBLIC_BASE)) {
    return { url, headers: {} };
  }
  const { base, headers } = coingeckoRequestConfig();
  return { url: base + url.slice(COINGECKO_PUBLIC_BASE.length), headers };
}
