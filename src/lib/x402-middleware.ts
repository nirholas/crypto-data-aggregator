/**
 * x402 Payment Middleware for Next.js
 *
 * Proper implementation using x402 protocol for premium API monetization.
 * Supports both pay-per-request and time-based access passes (bought through
 * /api/premium/pass/{duration} and presented as a bearer token, see
 * lib/premium-pass).
 */

import { NextRequest, NextResponse } from 'next/server';
import {
  PREMIUM_PRICING,
  PremiumEndpoint,
  getPaymentRequirements,
  usdToUsdc,
  USDC_BASE,
  USDC_BASE_SEPOLIA,
  SUPPORTED_NETWORKS,
} from './x402-config';
import { verifyAndSettlePayment } from './x402-settlement';
import { checkPremiumPass } from './premium-pass';

// Environment configuration. With no payee configured, paid endpoints refuse
// requests rather than advertise or accept payment to a placeholder address.
const PAYMENT_ADDRESS = process.env.X402_PAYMENT_ADDRESS || '';
const FACILITATOR_URL = process.env.X402_FACILITATOR_URL || 'https://x402.org/facilitator';
const IS_TESTNET = process.env.X402_TESTNET === 'true';
const NETWORK = IS_TESTNET ? 'baseSepolia' : 'base';
// Settlement is bound to the network and token this server advertises in its 402.
const SETTLEMENT_NETWORK = SUPPORTED_NETWORKS[NETWORK];
const SETTLEMENT_ASSET = IS_TESTNET ? USDC_BASE_SEPOLIA : USDC_BASE;

// Rate limiting per wallet
const rateLimits = new Map<string, { count: number; resetAt: number }>();

interface VerificationResult {
  isValid: boolean;
  invalidReason?: string;
  walletAddress?: string;
  amountPaid?: string;
  transactionHash?: string;
}

/**
 * Verify payment with the facilitator
 */
async function verifyPaymentWithFacilitator(
  paymentHeader: string,
  expectedAmount: string,
  resource: string
): Promise<VerificationResult> {
  const result = await verifyAndSettlePayment(paymentHeader, {
    amount: expectedAmount,
    payTo: PAYMENT_ADDRESS,
    resource,
    facilitatorUrl: FACILITATOR_URL,
    network: SETTLEMENT_NETWORK,
    asset: SETTLEMENT_ASSET,
  });
  if (!result.ok) {
    return { isValid: false, invalidReason: result.reason };
  }
  return {
    isValid: true,
    walletAddress: result.payer,
    amountPaid: result.amountPaid,
    transactionHash: result.transactionHash,
  };
}

/**
 * Check rate limit for wallet
 */
function checkRateLimit(
  walletAddress: string,
  limit: number
): { allowed: boolean; remaining: number; resetAt: number } {
  const now = Date.now();
  const windowMs = 60 * 1000; // 1 minute window

  const key = walletAddress.toLowerCase();
  const record = rateLimits.get(key);

  if (!record || record.resetAt < now) {
    rateLimits.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: limit - 1, resetAt: now + windowMs };
  }

  if (record.count >= limit) {
    return { allowed: false, remaining: 0, resetAt: record.resetAt };
  }

  record.count++;
  return { allowed: true, remaining: limit - record.count, resetAt: record.resetAt };
}

/**
 * Create 402 Payment Required response
 */
function create402Response(
  endpoint: PremiumEndpoint,
  requestId: string,
  freeAlternative?: string
): NextResponse {
  const config = PREMIUM_PRICING[endpoint];
  const requirements = getPaymentRequirements(endpoint, PAYMENT_ADDRESS, NETWORK);

  const response = NextResponse.json(
    {
      error: 'Payment Required',
      code: 'PAYMENT_REQUIRED',
      message: config.description,
      price: {
        usd: config.price,
        usdc: usdToUsdc(config.price),
      },
      features: config.features,
      freeAlternative: freeAlternative || null,
      documentation: 'https://docs.x402.org',
      ...requirements,
    },
    {
      status: 402,
      headers: {
        'X-Request-Id': requestId,
        'X-Price-USD': config.price.toString(),
        'X-Payment-Required': Buffer.from(JSON.stringify(requirements)).toString('base64'),
      },
    }
  );

  return response;
}

/**
 * Main x402 middleware for premium API routes
 */
export async function x402PremiumMiddleware(
  request: NextRequest,
  endpoint: PremiumEndpoint
): Promise<NextResponse | null> {
  const requestId = crypto.randomUUID();
  const config = PREMIUM_PRICING[endpoint];

  if (!PAYMENT_ADDRESS) {
    return NextResponse.json(
      {
        error: 'Payments not configured',
        code: 'PAYMENTS_NOT_CONFIGURED',
        message: 'This premium endpoint is unavailable until the operator sets X402_PAYMENT_ADDRESS.',
      },
      { status: 503, headers: { 'X-Request-Id': requestId } }
    );
  }

  // A valid access pass serves the request without a per-request payment.
  const passCheck = await checkPremiumPass(request);
  if (passCheck.kind === 'denied') return passCheck.response;
  if (passCheck.kind === 'granted') return null;

  // Check for payment header
  const paymentHeader =
    request.headers.get('X-Payment') ||
    request.headers.get('Payment') ||
    request.headers.get('X-402-Payment');

  // No valid pass - need payment
  if (!paymentHeader) {
    // Determine free alternative if available
    const freeAlternative = getFreeAlternative(endpoint);
    return create402Response(endpoint, requestId, freeAlternative);
  }

  // Verify payment
  const expectedAmount = usdToUsdc(config.price);
  const verification = await verifyPaymentWithFacilitator(paymentHeader, expectedAmount, endpoint);

  if (!verification.isValid) {
    return NextResponse.json(
      {
        error: 'Payment Invalid',
        code: 'PAYMENT_INVALID',
        reason: verification.invalidReason,
      },
      { status: 402 }
    );
  }

  // Check rate limits for this wallet
  const rateLimit = checkRateLimit(verification.walletAddress!, config.rateLimit);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      {
        error: 'Rate limit exceeded',
        message: 'You have exceeded the rate limit for this endpoint',
        resetAt: new Date(rateLimit.resetAt).toISOString(),
        suggestion: 'Consider purchasing an access pass for higher limits',
      },
      {
        status: 429,
        headers: {
          'X-RateLimit-Limit': config.rateLimit.toString(),
          'X-RateLimit-Remaining': rateLimit.remaining.toString(),
          'X-RateLimit-Reset': rateLimit.resetAt.toString(),
        },
      }
    );
  }

  // Payment valid and within limits - allow request
  return null;
}

/**
 * Get free alternative endpoint if available
 */
function getFreeAlternative(endpoint: PremiumEndpoint): string | undefined {
  const freeAlternatives: Record<string, string> = {
    '/api/premium/ai/sentiment': '/api/sentiment?limit=5',
    '/api/premium/screener/advanced': '/api/market/coins?limit=100',
    '/api/premium/history/full': '/api/charts/history?days=30',
    '/api/premium/export/full': '/api/v1/coins?limit=100',
  };

  return freeAlternatives[endpoint];
}

/**
 * Wrapper to apply x402 middleware to a route handler
 */
export function withX402<
  T extends (request: NextRequest, ...args: unknown[]) => Promise<NextResponse>,
>(endpoint: PremiumEndpoint, handler: T): T {
  return (async (request: NextRequest, ...args: unknown[]) => {
    const middlewareResult = await x402PremiumMiddleware(request, endpoint);
    if (middlewareResult) {
      return middlewareResult;
    }
    return handler(request, ...args);
  }) as T;
}

/**
 * Get pricing information for all premium endpoints
 */
export function getPremiumPricingInfo() {
  return {
    endpoints: Object.entries(PREMIUM_PRICING).map(([path, config]) => ({
      path,
      price: config.price,
      priceUsdc: usdToUsdc(config.price),
      description: config.description,
      category: config.category,
      features: config.features,
      rateLimit: `${config.rateLimit}/min`,
    })),
    paymentInfo: {
      network: IS_TESTNET ? 'Base Sepolia (Testnet)' : 'Base Mainnet',
      token: 'USDC',
      tokenAddress: SETTLEMENT_ASSET,
      payTo: PAYMENT_ADDRESS || null,
      facilitator: FACILITATOR_URL,
    },
    documentation: {
      x402: 'https://docs.x402.org',
      api: '/api/v1',
    },
  };
}
