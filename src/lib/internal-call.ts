/**
 * Trusted internal calls (the v2 batch fan-out).
 *
 * The batch endpoint authenticates its caller once, then calls the other v2
 * routes on the caller's behalf. Those sub-requests carry the server-held
 * INTERNAL_API_KEY in the X-Internal-Batch header. A client cannot forge one:
 * a header value that does not equal the secret (such as "true") is ignored and
 * the request is authenticated like any other. With no secret configured, no
 * request is ever treated as internal.
 *
 * The secret is only ever sent to the site's own configured origin
 * (NEXT_PUBLIC_APP_URL or NEXT_PUBLIC_BASE_URL), never to an origin derived
 * from the incoming request's Host header, which the client controls.
 */

export const INTERNAL_CALL_HEADER = 'X-Internal-Batch';

const MIN_SECRET_LENGTH = 16;

/** The internal-call secret, or null when it is unset or too short to trust. */
export function internalCallSecret(): string | null {
  const secret = process.env.INTERNAL_API_KEY;
  return secret && secret.length >= MIN_SECRET_LENGTH ? secret : null;
}

/** The site's configured origin, the only place the internal secret is sent. */
export function internalCallOrigin(): string | null {
  const raw = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_BASE_URL;
  if (!raw) return null;
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

/** Compare two strings in time that does not depend on where they differ. */
function constantTimeEqual(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  let diff = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i++) {
    diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  }
  return diff === 0;
}

/** True only when the request carries the configured internal-call secret. */
export function isTrustedInternalCall(headers: Headers): boolean {
  const secret = internalCallSecret();
  if (!secret) return false;
  const presented = headers.get(INTERNAL_CALL_HEADER);
  return presented !== null && constantTimeEqual(presented, secret);
}
