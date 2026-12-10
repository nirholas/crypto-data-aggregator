// @vitest-environment node
/**
 * Secrets handed to users (API keys, unsubscribe tokens, session JWTs) must come
 * from a CSPRNG and a real signing key, never from Math.random or a placeholder.
 * Stored exchange API keys must be sealed with an operator key, never a public default.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));

const src = (rel: string) => readFileSync(path.join(__dirname, '..', rel), 'utf8');
const body = (code: string, fn: string) => {
  const start = code.indexOf(`function ${fn}(`);
  expect(start, `${fn} exists`).toBeGreaterThan(-1);
  return code.slice(start, code.indexOf('\n}', start));
};

describe('user-facing secrets', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('API keys and unsubscribe tokens do not use Math.random', () => {
    expect(body(src('app/api/premium/api-keys/route.ts'), 'generateAPIKey')).not.toMatch(/Math\.random/);
    expect(body(src('lib/newsletter.ts'), 'generateToken')).not.toMatch(/Math\.random/);
  });

  it('randomString draws from the CSPRNG, not Math.random', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { randomString, API_KEY_ALPHABET } = await import('./secure-random');
    const a = randomString(32, API_KEY_ALPHABET);
    const b = randomString(32, API_KEY_ALPHABET);
    expect(a).toHaveLength(32);
    expect(a).not.toBe(b);
    expect([...a].every((c) => API_KEY_ALPHABET.includes(c))).toBe(true);
  });

  it('randomString covers the whole alphabet without bias toward its start', async () => {
    const { randomString } = await import('./secure-random');
    const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const counts = new Map<string, number>();
    for (const c of randomString(62_000, alphabet)) counts.set(c, (counts.get(c) ?? 0) + 1);
    expect(counts.size).toBe(62);
    for (const n of counts.values()) expect(n).toBeGreaterThan(700); // expected 1000 each
  });

  it('randomHex returns the requested number of random bytes as hex', async () => {
    const { randomHex } = await import('./secure-random');
    const t = randomHex(32);
    expect(t).toMatch(/^[0-9a-f]{64}$/);
    expect(randomHex(32)).not.toBe(t);
  });

  it('refuses to sign session tokens with the placeholder key in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('AUTH_SECRET', '');
    vi.stubEnv('JWT_SECRET', '');
    const { createSessionToken } = await import('./auth');
    const session = { id: 'ses_1', userId: 'usr_1', expiresAt: new Date(Date.now() + 60_000).toISOString() };
    await expect(createSessionToken(session as never)).rejects.toThrow(/AUTH_SECRET/);
  });

  it('signs and verifies session tokens when AUTH_SECRET is set in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('AUTH_SECRET', 'a'.repeat(64));
    const { createSessionToken, verifySessionToken } = await import('./auth');
    const session = { id: 'ses_1', userId: 'usr_1', expiresAt: new Date(Date.now() + 60_000).toISOString() };
    const token = await createSessionToken(session as never);
    await expect(verifySessionToken(token)).resolves.toEqual({ sessionId: 'ses_1', userId: 'usr_1' });
  });

  it('refuses to seal exchange credentials with the public default key in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('EXCHANGE_ENCRYPTION_KEY', '');
    const { exchangeEncryptionKey } = await import('./exchange-sync');
    expect(() => exchangeEncryptionKey()).toThrow(/EXCHANGE_ENCRYPTION_KEY/);
  });

  it('reads EXCHANGE_ENCRYPTION_KEY as 64 hex characters, or as the 32-byte string earlier releases used', async () => {
    const { exchangeEncryptionKey } = await import('./exchange-sync');
    vi.stubEnv('EXCHANGE_ENCRYPTION_KEY', 'ab'.repeat(32));
    expect(exchangeEncryptionKey()).toEqual(Buffer.alloc(32, 0xab));
    vi.stubEnv('EXCHANGE_ENCRYPTION_KEY', 'k'.repeat(32));
    expect(exchangeEncryptionKey()).toEqual(Buffer.from('k'.repeat(32)));
    vi.stubEnv('EXCHANGE_ENCRYPTION_KEY', 'too-short');
    expect(() => exchangeEncryptionKey()).toThrow(/32 bytes/);
  });
});
