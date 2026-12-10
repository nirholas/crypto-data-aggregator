/**
 * Random secrets from the platform CSPRNG (Web Crypto `getRandomValues`, available
 * in Node, the Edge runtime and browsers). Use these for anything a user holds as a
 * credential: API keys, unsubscribe links, invite codes. Never use Math.random for them.
 *
 * @module lib/secure-random
 */

export const API_KEY_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/**
 * `length` characters drawn uniformly from `alphabet`. Bytes at or above the largest
 * multiple of the alphabet size are discarded, so no character is more likely than another.
 */
export function randomString(length: number, alphabet: string = API_KEY_ALPHABET): string {
  const n = alphabet.length;
  if (n < 2 || n > 256) throw new RangeError('alphabet must have 2 to 256 characters');
  const limit = 256 - (256 % n);
  // getRandomValues fills at most 65,536 bytes per call.
  const buf = new Uint8Array(Math.min(65_536, Math.max(16, length * 2)));
  let out = '';
  while (out.length < length) {
    crypto.getRandomValues(buf);
    for (const byte of buf) {
      if (byte >= limit) continue;
      out += alphabet[byte % n];
      if (out.length === length) break;
    }
  }
  return out;
}

/** `bytes` random bytes as lowercase hex (so `randomHex(32)` is 256 bits). */
export function randomHex(bytes: number): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}
