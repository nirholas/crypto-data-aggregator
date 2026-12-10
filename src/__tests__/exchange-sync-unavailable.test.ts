import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * Account sync reads the user's own exchange account, so it has no second
 * source. When the exchange refuses this server's region (Binance and Bybit
 * answer HTTP 451 or 403 from US-hosted regions) the API must say so with a
 * 503 and a message naming the cause, not a 400 "Invalid credentials" or a 500.
 */

vi.mock('@/lib/auth', () => ({
  getSessionFromCookie: async () => ({ user: { id: 'user-1' } }),
}));

const regionBlocked = () => new Response('{}', { status: 451 });
const rateLimited = () => new Response('{}', { status: 429, headers: { 'retry-after': '120' } });

function connect(exchange: string) {
  return new NextRequest('https://x.test/api/exchanges', {
    method: 'POST',
    body: JSON.stringify({ action: 'connect', exchange, apiKey: 'key', apiSecret: 'secret' }),
  });
}

describe('exchange account connection when the exchange is unreachable', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.resetModules();
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('answers 503 naming the region restriction when Binance returns 451', async () => {
    fetchMock.mockImplementation(async () => regionBlocked());
    const { POST } = await import('@/app/api/exchanges/route');

    const response = await POST(connect('binance'));
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(response.headers.get('retry-after')).toBeTruthy();
    expect(body.error).toBe('upstream_region_restricted');
    expect(body.message).toMatch(/region/i);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('answers 503 with Retry-After when the exchange rate limits the connection test', async () => {
    fetchMock.mockImplementation(async () => rateLimited());
    const { POST } = await import('@/app/api/exchanges/route');

    const response = await POST(connect('bybit'));

    expect(response.status).toBe(503);
    expect(response.headers.get('retry-after')).toBe('120');
  });

  it('does not retry a signed request, so a nonce is never replayed', async () => {
    fetchMock.mockImplementation(async () => new Response('{}', { status: 500 }));
    const { POST } = await import('@/app/api/exchanges/route');

    await POST(connect('kraken'));

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('still answers 400 for credentials the exchange rejects', async () => {
    fetchMock.mockImplementation(
      async () => new Response(JSON.stringify({ msg: 'Invalid API-key' }), { status: 401 })
    );
    const { POST } = await import('@/app/api/exchanges/route');

    const response = await POST(connect('binance'));

    expect(response.status).toBe(400);
  });
});
