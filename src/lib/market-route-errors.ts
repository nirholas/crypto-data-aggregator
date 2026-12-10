/**
 * Shared error response for /api/market routes when the upstream data
 * provider cannot serve a request (rate limit, outage, timeout).
 *
 * An empty list with HTTP 200 looks like a real answer and gets cached by
 * CDNs and clients, so routes answer 503 with Retry-After instead.
 */

const DEFAULT_RETRY_AFTER_SECONDS = 30;

interface UpstreamErrorLike {
  statusCode?: number;
  isRateLimited?: boolean;
  retryAfter?: number;
  regionRestricted?: boolean;
}

const UPSTREAM_ERROR_NAMES = new Set(['MarketDataError', 'UpstreamUnavailableError']);

/**
 * True when a failure is worth retrying later: a rate limit, a timeout, a
 * network failure or a 5xx from the data provider. A 4xx other than 429 (an
 * unknown coin, a bad parameter) is the caller's problem and never clears up
 * by waiting, so routes keep answering those themselves.
 */
export function isUpstreamUnavailable(error: unknown): boolean {
  const e = error as (UpstreamErrorLike & { name?: string }) | null;
  if (!e || !e.name || !UPSTREAM_ERROR_NAMES.has(e.name)) return false;
  if (e.name === 'UpstreamUnavailableError') return true;
  const status = e.statusCode;
  return status === undefined || status === 429 || status >= 500;
}

/** HTTP status CoinGecko returned for a failed shared-client call, when there was one. */
export function upstreamStatus(error: unknown): number | undefined {
  const e = error as (UpstreamErrorLike & { name?: string }) | null;
  return e && e.name === 'MarketDataError' ? e.statusCode : undefined;
}

/**
 * @param extra - Fields merged into the body first, so a route can keep its
 *   own envelope (for example `{ success: false }`) next to the error code.
 */
export function marketUnavailableResponse(
  error: unknown,
  extra: Record<string, unknown> = {}
): Response {
  const e = (error ?? {}) as UpstreamErrorLike & { name?: string; message?: string };
  const retryAfter =
    typeof e.retryAfter === 'number' && e.retryAfter > 0
      ? Math.ceil(e.retryAfter)
      : DEFAULT_RETRY_AFTER_SECONDS;
  const typed = e.name === 'UpstreamUnavailableError' && typeof e.message === 'string';
  const message = typed
    ? e.regionRestricted
      ? (e.message as string)
      : `${e.message}${e.message?.endsWith('.') ? '' : '.'} Retry after the delay in the Retry-After header.`
    : e.isRateLimited
      ? 'The upstream market data provider is rate limiting requests right now. Retry after the delay in the Retry-After header.'
      : 'The upstream market data provider did not return data. Retry after the delay in the Retry-After header.';

  return Response.json(
    {
      ...extra,
      error: e.regionRestricted ? 'upstream_region_restricted' : 'market_data_unavailable',
      message,
      retry_after: retryAfter,
    },
    {
      status: 503,
      headers: {
        'Retry-After': String(retryAfter),
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
      },
    }
  );
}
