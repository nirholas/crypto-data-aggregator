/**
 * x402 Access Pass System
 *
 * Implements time-based access passes for unlimited API usage.
 * Passes grant access to all premium endpoints for a duration
 * without per-request payments.
 *
 * Pass Types:
 * - hour: 1 hour unlimited access ($0.25)
 * - day: 24 hour unlimited access ($2.00)
 * - week: 7 day unlimited access ($10.00)
 * 
 * A pass is owned by the wallet that settled the x402 payment for it. Access
 * is proven with a bearer token issued once, at purchase, to the party that
 * presented that settled payment. Only a SHA-256 hash of the token is stored,
 * and the pass id (which status endpoints show) is not a credential.
 *
 * Uses unified storage layer (Upstash Redis when UPSTASH_REDIS_REST_URL and
 * UPSTASH_REDIS_REST_TOKEN are set). Without it, passes live in one process's
 * memory, so production refuses to sell them (see passStorageIsPersistent).
 */

import { CURRENT_NETWORK, PAYMENT_ADDRESS, USDC_ADDRESS } from './config';
import { createReceipt } from './payments';
import * as storage from '../storage';
import { API_KEY_ALPHABET, randomString } from '../secure-random';

// Storage namespace for pass data
const NAMESPACE = 'x402:passes';
const PASSES_KEY = 'passes'; // Hash of pass ID -> pass data
const WALLET_INDEX_PREFIX = 'wallet:'; // wallet:address -> list of pass IDs
const ACTIVE_PASSES_KEY = 'active'; // Set of active pass IDs
const TOKEN_INDEX_KEY = 'tokens'; // Hash of SHA-256(token) -> pass ID
const RATE_PREFIX = 'rate:'; // rate:<passId>:<minute> -> request count

/** Prefix of pass access tokens, so they are recognisable in an Authorization header. */
export const PASS_TOKEN_PREFIX = 'cdapass_';

// =============================================================================
// TYPES
// =============================================================================

export type PassDuration = 'hour' | 'day' | 'week';

export interface AccessPass {
  /** Unique pass ID (public, not a credential) */
  id: string;
  /** SHA-256 hex of the access token; the token itself is never stored */
  tokenHash: string;
  /** Wallet address that owns this pass */
  walletAddress: string;
  /** Pass type/duration */
  duration: PassDuration;
  /** ISO timestamp when pass starts */
  startsAt: string;
  /** ISO timestamp when pass expires */
  expiresAt: string;
  /** Amount paid (in USDC atomic units) */
  amountPaid: string;
  /** Transaction hash */
  transactionHash?: string;
  /** Network used */
  network: string;
  /** Current status */
  status: 'active' | 'expired' | 'cancelled';
  /** Number of requests made */
  requestCount: number;
  /** Last request timestamp */
  lastRequestAt?: string;
  /** Created timestamp */
  createdAt: string;
}

export interface PassConfig {
  duration: PassDuration;
  durationSeconds: number;
  priceUsd: number;
  priceUsdc: string;
  name: string;
  description: string;
  features: string[];
  rateLimit: number; // requests per minute
}

export interface PassPurchaseResult {
  success: boolean;
  pass?: AccessPass;
  receipt?: string;
  error?: string;
  paymentRequired?: {
    x402Version: number;
    accepts: Array<{
      scheme: string;
      network: string;
      asset: string;
      payTo: string;
      maxAmountRequired: string;
      resource: string;
      description: string;
    }>;
  };
}

// =============================================================================
// CONFIGURATION
// =============================================================================

export const PASS_CONFIG: Record<PassDuration, PassConfig> = {
  hour: {
    duration: 'hour',
    durationSeconds: 60 * 60, // 1 hour
    priceUsd: 0.25,
    priceUsdc: '250000', // 0.25 USDC
    name: '1 Hour Pass',
    description: 'Unlimited premium API access for 1 hour',
    features: [
      'All premium endpoints',
      'No per-request fees',
      'Standard rate limits (60/min)',
      'Perfect for quick analysis',
    ],
    rateLimit: 60,
  },
  day: {
    duration: 'day',
    durationSeconds: 24 * 60 * 60, // 24 hours
    priceUsd: 2.0,
    priceUsdc: '2000000', // 2 USDC
    name: '24 Hour Pass',
    description: 'Unlimited premium API access for 24 hours',
    features: [
      'All premium endpoints',
      'No per-request fees',
      'Higher rate limits (120/min)',
      'Priority support',
    ],
    rateLimit: 120,
  },
  week: {
    duration: 'week',
    durationSeconds: 7 * 24 * 60 * 60, // 7 days
    priceUsd: 10.0,
    priceUsdc: '10000000', // 10 USDC
    name: 'Weekly Pass',
    description: 'Unlimited premium API access for 7 days',
    features: [
      'All premium endpoints',
      'No per-request fees',
      'Highest rate limits (300/min)',
      'Priority support',
      'Webhook support',
      'Export capabilities',
    ],
    rateLimit: 300,
  },
};

// =============================================================================
// STORAGE HELPERS
// =============================================================================

/**
 * Get pass from storage
 */
async function getPassFromStorage(passId: string): Promise<AccessPass | null> {
  return storage.hget<AccessPass>(`${NAMESPACE}:${PASSES_KEY}`, passId);
}

/**
 * Save pass to storage
 */
async function savePassToStorage(pass: AccessPass): Promise<void> {
  // Store pass in hash
  await storage.hset(`${NAMESPACE}:${PASSES_KEY}`, pass.id, pass);
  
  // Add to wallet index
  const walletKey = `${NAMESPACE}:${WALLET_INDEX_PREFIX}${pass.walletAddress}`;
  await storage.rpush(walletKey, pass.id);
  
  // Index the token hash so a presented token resolves to its pass
  await storage.hset(`${NAMESPACE}:${TOKEN_INDEX_KEY}`, pass.tokenHash, pass.id);

  // Add to active passes set if active
  if (pass.status === 'active') {
    await storage.sadd(`${NAMESPACE}:${ACTIVE_PASSES_KEY}`, pass.id);
  }
}

/**
 * Update pass in storage
 */
async function updatePassInStorage(pass: AccessPass): Promise<void> {
  await storage.hset(`${NAMESPACE}:${PASSES_KEY}`, pass.id, pass);
  
  // Remove from active set if no longer active
  if (pass.status !== 'active') {
    await storage.srem(`${NAMESPACE}:${ACTIVE_PASSES_KEY}`, pass.id);
  }
}

/**
 * Get wallet pass IDs from storage
 */
async function getWalletPassIds(walletAddress: string): Promise<string[]> {
  const walletKey = `${NAMESPACE}:${WALLET_INDEX_PREFIX}${walletAddress}`;
  return storage.lrange(walletKey, 0, -1);
}

// =============================================================================
// PASS MANAGEMENT
// =============================================================================

/**
 * Generate a unique pass ID from the platform CSPRNG
 */
function generatePassId(): string {
  return `pass_${crypto.randomUUID()}`;
}

/**
 * Generate a pass access token: 43 characters from a 62-symbol alphabet
 * (about 256 bits) drawn from the platform CSPRNG.
 */
function generatePassToken(): string {
  return PASS_TOKEN_PREFIX + randomString(43, API_KEY_ALPHABET);
}

/**
 * SHA-256 hex of a pass token (Web Crypto, so it runs in Node and Edge)
 */
export async function hashPassToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Whether passes survive a restart and are shared between instances. Without
 * persistent storage a pass would vanish on the next cold start or be unknown
 * to every other instance, so production must not sell one.
 */
export function passStorageIsPersistent(): boolean {
  return storage.isPersistentStorage();
}

export interface IssuedPass {
  pass: AccessPass;
  /** Bearer token for the pass. Returned once; only its hash is stored. */
  token: string;
}

/**
 * Create a new access pass for the wallet that settled the payment
 */
export async function createPass(
  walletAddress: string,
  duration: PassDuration,
  transactionHash?: string
): Promise<IssuedPass> {
  const config = PASS_CONFIG[duration];
  const now = new Date();
  const expiresAt = new Date(now.getTime() + config.durationSeconds * 1000);
  const token = generatePassToken();

  const pass: AccessPass = {
    id: generatePassId(),
    tokenHash: await hashPassToken(token),
    walletAddress: walletAddress.toLowerCase(),
    duration,
    startsAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
    amountPaid: config.priceUsdc,
    transactionHash,
    network: CURRENT_NETWORK,
    status: 'active',
    requestCount: 0,
    createdAt: now.toISOString(),
  };

  // Store pass in persistent storage
  await savePassToStorage(pass);

  // Create receipt (async, don't await)
  createReceipt({
    walletAddress: pass.walletAddress,
    amount: config.priceUsdc,
    resource: `/api/premium/pass/${duration}`,
    description: config.description,
    transactionHash,
  }).catch(err => console.error('[Passes] Failed to create receipt:', err));

  return { pass, token };
}

/**
 * Resolve a presented access token to its pass. Returns the pass only while
 * it is active and unexpired; anything else (unknown token, expired or
 * cancelled pass) returns null.
 */
export async function getPassByToken(token: string): Promise<AccessPass | null> {
  if (!token.startsWith(PASS_TOKEN_PREFIX)) return null;
  const passId = await storage.hget<string>(
    `${NAMESPACE}:${TOKEN_INDEX_KEY}`,
    await hashPassToken(token)
  );
  if (!passId) return null;

  const pass = await getPassFromStorage(passId);
  if (!pass || pass.status !== 'active') return null;

  if (new Date(pass.expiresAt) <= new Date()) {
    pass.status = 'expired';
    await updatePassInStorage(pass);
    return null;
  }
  return pass;
}

export interface PassRateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Epoch milliseconds when the current window ends */
  resetAt: number;
}

/**
 * Count a request against the pass's per-minute rate limit. The counter lives
 * in the shared store, so the limit holds across instances.
 */
export async function consumePassRateLimit(pass: AccessPass): Promise<PassRateLimitResult> {
  const limit = getPassRateLimit(pass);
  const windowMs = 60_000;
  const window = Math.floor(Date.now() / windowMs);
  const resetAt = (window + 1) * windowMs;
  const key = `${NAMESPACE}:${RATE_PREFIX}${pass.id}:${window}`;

  const count = await storage.incr(key);
  if (count === 1) await storage.expire(key, 120);

  return {
    allowed: count <= limit,
    limit,
    remaining: Math.max(0, limit - count),
    resetAt,
  };
}

/**
 * A pass without its token hash, for responses
 */
export function publicPassView(pass: AccessPass): Omit<AccessPass, 'tokenHash'> {
  const { tokenHash: _tokenHash, ...view } = pass;
  return view;
}

/**
 * Get active pass for a wallet
 */
export async function getActivePass(walletAddress: string): Promise<AccessPass | null> {
  const normalizedAddress = walletAddress.toLowerCase();
  const passIds = await getWalletPassIds(normalizedAddress);

  const now = new Date();

  // Check most recent first (reverse order)
  for (let i = passIds.length - 1; i >= 0; i--) {
    const passId = passIds[i];
    const pass = await getPassFromStorage(passId);
    if (!pass) continue;

    // Check if expired
    if (new Date(pass.expiresAt) < now) {
      if (pass.status === 'active') {
        pass.status = 'expired';
        await updatePassInStorage(pass);
      }
      continue;
    }

    if (pass.status === 'active') {
      return pass;
    }
  }

  return null;
}

/**
 * Check if wallet has active pass
 */
export async function hasActivePass(walletAddress: string): Promise<boolean> {
  const pass = await getActivePass(walletAddress);
  return pass !== null;
}

/**
 * Record a request against a pass
 */
export async function recordPassRequest(passId: string): Promise<boolean> {
  const pass = await getPassFromStorage(passId);
  if (!pass) return false;

  if (pass.status !== 'active') return false;

  // Check if expired
  if (new Date(pass.expiresAt) < new Date()) {
    pass.status = 'expired';
    await updatePassInStorage(pass);
    return false;
  }

  pass.requestCount += 1;
  pass.lastRequestAt = new Date().toISOString();
  await updatePassInStorage(pass);

  return true;
}

/**
 * Get pass by ID
 */
export async function getPass(passId: string): Promise<AccessPass | null> {
  return getPassFromStorage(passId);
}

/**
 * Get all passes for a wallet
 */
export async function getWalletPasses(walletAddress: string): Promise<AccessPass[]> {
  const normalizedAddress = walletAddress.toLowerCase();
  const passIds = await getWalletPassIds(normalizedAddress);

  const passPromises = passIds.map((id: string) => getPassFromStorage(id));
  const passesRaw = await Promise.all(passPromises);

  return passesRaw
    .filter((p): p is AccessPass => p !== null)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

/**
 * Get rate limit for a pass
 */
export function getPassRateLimit(pass: AccessPass): number {
  return PASS_CONFIG[pass.duration].rateLimit;
}

// =============================================================================
// PAYMENT REQUIREMENTS
// =============================================================================

/**
 * Get x402 payment requirements for a pass
 */
export function getPassPaymentRequirements(duration: PassDuration) {
  const config = PASS_CONFIG[duration];

  return {
    x402Version: 2,
    accepts: [
      {
        scheme: 'exact',
        network: CURRENT_NETWORK,
        asset: USDC_ADDRESS,
        payTo: PAYMENT_ADDRESS,
        maxAmountRequired: config.priceUsdc,
        resource: `/api/premium/pass/${duration}`,
        description: config.description,
        mimeType: 'application/json',
        maxTimeoutSeconds: 300,
      },
    ],
  };
}

/**
 * Validate pass purchase payment
 */
export function validatePassPayment(
  duration: PassDuration,
  amountPaid: string
): { valid: boolean; reason?: string } {
  const config = PASS_CONFIG[duration];
  const required = BigInt(config.priceUsdc);
  const paid = BigInt(amountPaid);

  if (paid < required) {
    return {
      valid: false,
      reason: `Insufficient payment. Required: ${config.priceUsd} USDC, Paid: ${Number(paid) / 1_000_000} USDC`,
    };
  }

  return { valid: true };
}

// =============================================================================
// PASS STATUS
// =============================================================================

/**
 * Get pass status info for display
 */
export function getPassStatus(pass: AccessPass): {
  isActive: boolean;
  remainingSeconds: number;
  remainingFormatted: string;
  progress: number;
  config: PassConfig;
} {
  const config = PASS_CONFIG[pass.duration];
  const now = new Date();
  const expiresAt = new Date(pass.expiresAt);
  const startsAt = new Date(pass.startsAt);

  const remainingSeconds = Math.max(0, Math.floor((expiresAt.getTime() - now.getTime()) / 1000));
  const totalSeconds = config.durationSeconds;
  const elapsedSeconds = Math.floor((now.getTime() - startsAt.getTime()) / 1000);
  const progress = Math.min(100, (elapsedSeconds / totalSeconds) * 100);

  let remainingFormatted: string;
  if (remainingSeconds <= 0) {
    remainingFormatted = 'Expired';
  } else if (remainingSeconds < 60) {
    remainingFormatted = `${remainingSeconds}s`;
  } else if (remainingSeconds < 3600) {
    remainingFormatted = `${Math.floor(remainingSeconds / 60)}m`;
  } else if (remainingSeconds < 86400) {
    remainingFormatted = `${Math.floor(remainingSeconds / 3600)}h ${Math.floor((remainingSeconds % 3600) / 60)}m`;
  } else {
    remainingFormatted = `${Math.floor(remainingSeconds / 86400)}d ${Math.floor((remainingSeconds % 86400) / 3600)}h`;
  }

  return {
    isActive: pass.status === 'active' && remainingSeconds > 0,
    remainingSeconds,
    remainingFormatted,
    progress,
    config,
  };
}

/**
 * Get all pass options for display
 */
export function getPassOptions(): Array<PassConfig & { savings?: string }> {
  const hourlyRate = PASS_CONFIG.hour.priceUsd; // Base comparison
  const estimatedRequestsPerHour = 50;
  const perRequestCost = 0.02; // Average

  return Object.values(PASS_CONFIG).map((config) => {
    const hours = config.durationSeconds / 3600;
    const perRequestTotal = estimatedRequestsPerHour * hours * perRequestCost;
    const savings =
      perRequestTotal > config.priceUsd
        ? `Save up to $${(perRequestTotal - config.priceUsd).toFixed(2)}`
        : undefined;

    return { ...config, savings };
  });
}
