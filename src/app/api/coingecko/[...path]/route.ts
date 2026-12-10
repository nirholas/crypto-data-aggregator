import { NextRequest } from 'next/server';
import { coingeckoGet } from '@/lib/market-data';
import { marketUnavailableResponse } from '@/lib/market-route-errors';
import { resolveProxyRequest } from '@/lib/coingecko-proxy';

export const runtime = 'edge';

/**
 * GET /api/coingecko/<path>
 *
 * Read-only, allowlisted proxy to the CoinGecko API for browser code. It goes
 * through the shared client, so requests carry the configured key, share the
 * request budget and cache with the rest of the app, and fall back to the last
 * good value when CoinGecko rate limits. When there is nothing to serve the
 * answer is a 503 with Retry-After, never an empty 200.
 *
 * Allowed: simple/price, coins/markets, coins/{id}, coins/{id}/market_chart,
 * search/trending, exchange_rates.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params;
  const resolved = resolveProxyRequest(path, new URL(request.url).searchParams);
  if (!resolved) {
    return Response.json(
      { error: 'not_allowed', message: 'This CoinGecko path or its parameters are not available through the proxy.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  try {
    const data = await coingeckoGet(resolved.path, resolved.query, {
      ttl: resolved.ttl,
      revalidate: resolved.ttl,
    });
    return Response.json(data, {
      headers: {
        'Cache-Control': `public, s-maxage=${resolved.ttl}, stale-while-revalidate=${resolved.ttl * 2}`,
      },
    });
  } catch (error) {
    const status = (error as { statusCode?: number }).statusCode;
    if (status === 404) {
      return Response.json(
        { error: 'not_found', message: 'CoinGecko does not know this resource.' },
        { status: 404, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    return marketUnavailableResponse(error);
  }
}
