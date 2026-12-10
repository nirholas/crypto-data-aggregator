/**
 * Response init for a v2 route whose upstream data providers all failed.
 *
 * The routes' normal headers carry a public s-maxage, which would let a CDN
 * keep serving an outage for minutes, so the failure answer is always
 * no-store and tells the client when to come back.
 */

import { DataSourceError } from '@/lib/data-sources';

const DEFAULT_RETRY_AFTER_SECONDS = 30;

export function unavailableInit(
  error: unknown,
  baseHeaders: Record<string, string>
): { status: 503; headers: Record<string, string> } {
  const retryAfter =
    error instanceof DataSourceError && error.retryAfter && error.retryAfter > 0
      ? Math.ceil(error.retryAfter)
      : DEFAULT_RETRY_AFTER_SECONDS;

  return {
    status: 503,
    headers: {
      ...baseHeaders,
      'Cache-Control': 'no-store',
      'Retry-After': String(retryAfter),
    },
  };
}

/** True when the provider said the requested id does not exist. */
export function isNotFound(error: unknown): boolean {
  return error instanceof DataSourceError && error.notFound;
}
