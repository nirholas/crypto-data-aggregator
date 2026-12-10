// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const SECRET = 'internal-secret-for-tests-0123456789';

const mocks = vi.hoisted(() => {
  process.env.X402_PAYMENT_ADDRESS = '0x1111111111111111111111111111111111111111';
  return { validateApiKey: vi.fn() };
});

vi.mock('@/lib/api-keys', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api-keys')>()),
  validateApiKey: mocks.validateApiKey,
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, limit: 10000, remaining: 9999, resetAt: 0 }),
}));
vi.mock('@/lib/redis', () => ({ trackRequest: vi.fn().mockResolvedValue(undefined) }));

import { proxy } from '@/proxy';
import { POST as batch } from '@/app/api/v2/batch/route';

const ISSUED_KEY = 'cda_pro_issued_key_for_test';

beforeEach(() => {
  vi.stubEnv('INTERNAL_API_KEY', SECRET);
  vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://api.test');
  mocks.validateApiKey.mockReset().mockImplementation(async (key: string) =>
    key === ISSUED_KEY
      ? { id: 'key_1', tier: 'pro', rateLimit: 10000, usageToday: 0, active: true }
      : null
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('proxy on /api/v2', () => {
  it('requires an API key from a client that claims to be an internal batch call', async () => {
    const response = await proxy(
      new NextRequest('https://api.test/api/v2/coins', { headers: { 'X-Internal-Batch': 'true' } })
    );
    expect(response.status).toBe(401);
  });

  it('passes a batch sub-request that carries the server-held secret', async () => {
    const response = await proxy(
      new NextRequest('https://api.test/api/v2/coins', { headers: { 'X-Internal-Batch': SECRET } })
    );
    expect(response.headers.get('x-middleware-next')).toBe('1');
  });

  it('never treats a request as internal when no secret is configured', async () => {
    vi.stubEnv('INTERNAL_API_KEY', '');
    const response = await proxy(
      new NextRequest('https://api.test/api/v2/coins', { headers: { 'X-Internal-Batch': '' } })
    );
    expect(response.status).toBe(401);
  });
});

describe('POST /api/v2/batch', () => {
  const body = JSON.stringify({ requests: [{ endpoint: 'global' }] });

  it('authenticates a caller that sends X-Internal-Batch: true instead of paying', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const response = await batch(
      new NextRequest('https://api.test/api/v2/batch', {
        method: 'POST',
        body,
        headers: { 'X-Internal-Batch': 'true', 'X-API-Key': 'ent_made_up' },
      })
    );
    expect(response.status).toBe(402);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('signs sub-requests with the server-held secret once the caller is authenticated', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ data: { ok: 1 } })));
    vi.stubGlobal('fetch', fetchMock);
    const response = await batch(
      new NextRequest('https://api.test/api/v2/batch', {
        method: 'POST',
        body,
        headers: { 'X-API-Key': ISSUED_KEY },
      })
    );
    expect(response.status).toBe(200);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.test/api/v2/global');
    expect(new Headers(init.headers).get('X-Internal-Batch')).toBe(SECRET);
  });

  it('never sends the secret to an origin taken from the Host header', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', '');
    vi.stubEnv('NEXT_PUBLIC_BASE_URL', '');
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ data: { ok: 1 } })));
    vi.stubGlobal('fetch', fetchMock);
    await batch(
      new NextRequest('https://attacker.example/api/v2/batch', {
        method: 'POST',
        body,
        headers: { 'X-API-Key': ISSUED_KEY },
      })
    );
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(new Headers(init.headers).get('X-Internal-Batch')).toBeNull();
  });

  it("forwards the caller's own API key when no internal secret is configured", async () => {
    vi.stubEnv('INTERNAL_API_KEY', '');
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ data: { ok: 1 } })));
    vi.stubGlobal('fetch', fetchMock);
    await batch(
      new NextRequest('https://api.test/api/v2/batch', {
        method: 'POST',
        body,
        headers: { 'X-API-Key': ISSUED_KEY },
      })
    );
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const headers = new Headers(init.headers);
    expect(headers.get('X-Internal-Batch')).toBeNull();
    expect(headers.get('X-API-Key')).toBe(ISSUED_KEY);
  });
});
