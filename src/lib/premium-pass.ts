/**
 * Access-pass gate for premium API routes.
 *
 * A pass bought through POST /api/premium/pass/{duration} is honoured on every
 * premium route: the holder sends the token returned at purchase, either as
 * `Authorization: Bearer cdapass_...` or `X-Pass-Token: cdapass_...`, and the
 * request is served without a per-request payment. A wallet address header is
 * never enough: the token is the only credential, and it was issued only to
 * the party that presented the settled payment.
 *
 * @module lib/premium-pass
 */

import { NextRequest, NextResponse } from 'next/server';
import {
  PASS_TOKEN_PREFIX,
  consumePassRateLimit,
  getPassByToken,
  recordPassRequest,
  type AccessPass,
} from './x402/passes';

export const PASS_TOKEN_HEADER = 'X-Pass-Token';

/** Wallet proven for this request: the pass owner, recorded when a pass is honoured. */
const verifiedCallers = new WeakMap<Request, string>();

export type PassCheck =
  | { kind: 'none' }
  | { kind: 'granted'; pass: AccessPass; headers: Record<string, string> }
  | { kind: 'denied'; response: NextResponse };

/**
 * The pass token a request carries, or null when it carries none.
 */
export function extractPassToken(headers: Headers): string | null {
  const direct = headers.get(PASS_TOKEN_HEADER)?.trim();
  if (direct) return direct;

  const auth = headers.get('Authorization')?.trim();
  if (auth && /^bearer\s+/i.test(auth)) {
    const token = auth.replace(/^bearer\s+/i, '').trim();
    if (token.startsWith(PASS_TOKEN_PREFIX)) return token;
  }
  return null;
}

function hasPaymentHeader(headers: Headers): boolean {
  return Boolean(
    headers.get('PAYMENT-SIGNATURE') ||
      headers.get('X-Payment') ||
      headers.get('Payment') ||
      headers.get('X-402-Payment')
  );
}

/**
 * Decide whether a request is served on an access pass.
 *
 * - no token: `none`, the route's per-request payment applies.
 * - valid token within its rate limit: `granted`, the request is counted
 *   against the pass and its owner becomes the request's verified caller.
 * - unknown or expired token: `denied` with 401, unless the request also
 *   carries a payment, in which case the payment is used instead.
 * - over the pass rate limit: `denied` with 429.
 */
export async function checkPremiumPass(request: Request): Promise<PassCheck> {
  const token = extractPassToken(request.headers);
  if (!token) return { kind: 'none' };

  const pass = await getPassByToken(token);
  if (!pass) {
    if (hasPaymentHeader(request.headers)) return { kind: 'none' };
    return {
      kind: 'denied',
      response: NextResponse.json(
        {
          error: 'Invalid access pass',
          code: 'PASS_INVALID',
          message:
            'This access pass token is unknown or has expired. Buy a new pass with POST /api/premium/pass/{hour|day|week}, or pay for this request with x402.',
          passes: '/api/premium/pass/status',
        },
        { status: 401, headers: { 'WWW-Authenticate': 'Bearer realm="premium", error="invalid_token"' } }
      ),
    };
  }

  const rate = await consumePassRateLimit(pass);
  const headers: Record<string, string> = {
    'X-Pass-Id': pass.id,
    'X-Pass-Expires': pass.expiresAt,
    'X-RateLimit-Limit': rate.limit.toString(),
    'X-RateLimit-Remaining': rate.remaining.toString(),
    'X-RateLimit-Reset': rate.resetAt.toString(),
  };

  if (!rate.allowed) {
    return {
      kind: 'denied',
      response: NextResponse.json(
        {
          error: 'Rate limit exceeded',
          code: 'PASS_RATE_LIMITED',
          message: `Your ${pass.duration} pass allows ${rate.limit} requests per minute.`,
          resetAt: new Date(rate.resetAt).toISOString(),
        },
        {
          status: 429,
          headers: {
            ...headers,
            'Retry-After': Math.max(1, Math.ceil((rate.resetAt - Date.now()) / 1000)).toString(),
          },
        }
      ),
    };
  }

  await recordPassRequest(pass.id);
  verifiedCallers.set(request, pass.walletAddress);
  return { kind: 'granted', pass, headers };
}

function payerFromPaymentSignature(header: string): string | null {
  try {
    const decoded = JSON.parse(Buffer.from(header, 'base64').toString('utf-8'));
    const from = decoded?.payload?.authorization?.from ?? decoded?.payload?.permit2Authorization?.from;
    return typeof from === 'string' && /^0x[0-9a-fA-F]{40}$/.test(from) ? from.toLowerCase() : null;
  } catch {
    return null;
  }
}

/**
 * The wallet this request is proven to act for, or null.
 *
 * Inside a handler wrapped by `withPremiumPass(handler, withX402(handler, ...))`
 * the handler runs only after one of two proofs: an honoured pass (its owner,
 * recorded above) or a `PAYMENT-SIGNATURE` the x402 SDK verified with the
 * facilitator before calling the handler (its signer). Never call this from a
 * handler that is reachable without one of those gates.
 */
export function getVerifiedCaller(request: Request): string | null {
  const passOwner = verifiedCallers.get(request);
  if (passOwner) return passOwner;
  const signature = request.headers.get('PAYMENT-SIGNATURE');
  return signature ? payerFromPaymentSignature(signature) : null;
}

function withHeaders(response: Response, headers: Record<string, string>): Response {
  try {
    for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
  } catch {
    // Immutable headers (a proxied fetch Response): serve it unchanged.
  }
  return response;
}

/**
 * Serve a premium route on an access pass when the request carries a valid
 * one, otherwise hand it to the route's paid handler.
 *
 * @example
 * export const GET = withPremiumPass(handler, withX402(handler, getRouteConfig(path), x402Server));
 */
export function withPremiumPass<A extends unknown[], R extends Response>(
  handler: (request: NextRequest, ...args: A) => Promise<R>,
  paid: (request: NextRequest, ...args: A) => Promise<Response>
): (request: NextRequest, ...args: A) => Promise<Response> {
  return async (request: NextRequest, ...args: A) => {
    const check = await checkPremiumPass(request);
    if (check.kind === 'denied') return check.response;
    if (check.kind === 'granted') return withHeaders(await handler(request, ...args), check.headers);
    return paid(request, ...args);
  };
}
