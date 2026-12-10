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
}

export function marketUnavailableResponse(error: unknown): Response {
  const e = (error ?? {}) as UpstreamErrorLike;
  const retryAfter =
    typeof e.retryAfter === 'number' && e.retryAfter > 0
      ? Math.ceil(e.retryAfter)
      : DEFAULT_RETRY_AFTER_SECONDS;
  const message = e.isRateLimited
    ? 'The upstream market data provider is rate limiting requests right now. Retry after the delay in the Retry-After header.'
    : 'The upstream market data provider did not return data. Retry after the delay in the Retry-After header.';

  return Response.json(
    { error: 'market_data_unavailable', message, retry_after: retryAfter },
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
