/**
 * Premium API - API Key Management
 *
 * GET/POST /api/premium/api-keys
 *
 * Manage API keys for programmatic access:
 * - Generate new API keys
 * - List the caller's own keys (the wallet proven by its access pass or by the
 *   x402 payment for this request); nobody sees another wallet's keys
 * - Set rate limits and permissions within the Free tier
 *
 * Price: one basic premium call ($0.001) per request, or an access pass. A key
 * bought here is a Free-tier key (100 requests/day, Free-tier permissions):
 * Pro is bought with POST /api/upgrade and Enterprise through sales, so a
 * request for a Pro or Enterprise permission is refused with 403.
 *
 * @module api/premium/api-keys
 */

import { NextRequest, NextResponse } from 'next/server';
import { withX402 } from '@x402/next';
import { x402Server, getRouteConfig } from '@/lib/x402-server';
import { get, set, del, scan, isPersistentStorage } from '@/lib/storage';
import { API_KEY_ALPHABET, randomString } from '@/lib/secure-random';
import { getVerifiedCaller, withPremiumPass } from '@/lib/premium-pass';
import {
  PER_CALL_KEY_DAILY_LIMIT,
  PER_CALL_KEY_PERMISSIONS,
  PER_CALL_KEY_TIER,
} from '@/lib/x402/pricing';

export const runtime = 'nodejs';

interface APIKey {
  id: string;
  /** Lowercase wallet that created the key; keys are listed only to it */
  owner: string;
  key: string;
  name: string;
  /** Tier the key's price pays for; always Free for keys bought here */
  tier: typeof PER_CALL_KEY_TIER;
  permissions: string[];
  rateLimit: number;
  usageToday: number;
  usageMonth: number;
  createdAt: string;
  lastUsedAt?: string;
  expiresAt: string;
  active: boolean;
}

interface CreateKeyRequest {
  name: string;
  permissions?: string[];
  rateLimit?: number;
}

interface APIKeysResponse {
  keys: APIKey[];
  limits: {
    maxKeys: number;
    currentKeys: number;
    defaultRateLimit: number;
    maxRateLimit: number;
  };
  premium: true;
  metadata: {
    generatedAt: string;
    subscription: {
      active: boolean;
      expiresAt: string;
    };
  };
}

// Storage key prefix for API keys
const API_KEY_PREFIX = 'apikeys:';

/**
 * Get all API keys from storage
 */
async function getAllKeys(): Promise<APIKey[]> {
  const keys: APIKey[] = [];
  
  if (isPersistentStorage()) {
    // Scan for all API keys in storage
    let cursor = '0';
    do {
      const result = await scan(`${API_KEY_PREFIX}*`, cursor, 100);
      cursor = result.cursor;
      
      for (const key of result.keys) {
        const keyData = await get<APIKey>(key);
        if (keyData) {
          keys.push(keyData);
        }
      }
    } while (cursor !== '0');
  } else {
    // Fall back to in-memory for development
    keyStore.forEach((value) => keys.push(value));
  }
  
  return keys;
}

/**
 * Save an API key to storage
 */
async function saveKey(apiKey: APIKey): Promise<void> {
  const storageKey = `${API_KEY_PREFIX}${apiKey.id}`;
  
  if (isPersistentStorage()) {
    // Calculate TTL based on expiration (plus 1 day buffer)
    const expiresAt = new Date(apiKey.expiresAt).getTime();
    const ttlSeconds = Math.max(0, Math.floor((expiresAt - Date.now()) / 1000) + 86400);
    await set(storageKey, apiKey, { ttl: ttlSeconds });
  }
  
  // Also keep in memory for quick access
  keyStore.set(apiKey.id, apiKey);
}

/**
 * Delete an API key from storage
 */
async function deleteKey(keyId: string): Promise<void> {
  const storageKey = `${API_KEY_PREFIX}${keyId}`;
  
  if (isPersistentStorage()) {
    await del(storageKey);
  }
  
  keyStore.delete(keyId);
}

// In-memory cache (synced with persistent storage)
const keyStore = new Map<string, APIKey>();

/**
 * Generate a secure API key
 */
function generateAPIKey(): string {
  const prefix = 'cda_'; // crypto-data-aggregator
  // 32 characters from a 62-symbol alphabet: about 190 bits from the CSPRNG.
  return prefix + randomString(32, API_KEY_ALPHABET);
}

/**
 * Generate a unique ID from the platform CSPRNG
 */
function generateId(): string {
  return `key_${crypto.randomUUID()}`;
}

const MAX_KEYS_PER_WALLET = 10;

/**
 * Keys created by one wallet
 */
async function getKeysOwnedBy(owner: string): Promise<APIKey[]> {
  return (await getAllKeys()).filter((k) => k.owner === owner);
}

/**
 * Available permissions
 */
const AVAILABLE_PERMISSIONS = [
  'market:read',
  'trending:read',
  'search:read',
  'market:premium',
  'defi:read',
  'defi:premium',
  'portfolio:read',
  'portfolio:analytics',
  'ai:analyze',
  'alerts:read',
  'alerts:write',
  'export:csv',
  'export:json',
  'streams:subscribe',
];

/**
 * Handler for GET requests - list keys
 */
async function handleGet(owner: string): Promise<NextResponse<APIKeysResponse>> {
  // Only the caller's keys, with the key value masked
  const ownKeys = await getKeysOwnedBy(owner);
  const keys = ownKeys.map((k) => ({
    ...k,
    key: k.key.substring(0, 8) + '...' + k.key.substring(k.key.length - 4),
  }));

  const expiresAt = new Date();
  expiresAt.setMonth(expiresAt.getMonth() + 1);

  return NextResponse.json({
    keys,
    limits: {
      maxKeys: MAX_KEYS_PER_WALLET,
      currentKeys: keys.length,
      defaultRateLimit: PER_CALL_KEY_DAILY_LIMIT,
      maxRateLimit: PER_CALL_KEY_DAILY_LIMIT,
    },
    premium: true,
    metadata: {
      generatedAt: new Date().toISOString(),
      subscription: {
        active: true,
        expiresAt: expiresAt.toISOString(),
      },
    },
  });
}

/**
 * Handler for POST requests - create key
 */
async function handlePost(
  request: NextRequest,
  owner: string
): Promise<NextResponse<{ key: APIKey; premium: true } | { error: string; message: string }>> {
  let body: CreateKeyRequest;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON', message: 'Request body must be valid JSON' },
      { status: 400 }
    );
  }

  const { name, permissions = ['market:read'], rateLimit = PER_CALL_KEY_DAILY_LIMIT } = body;

  if (!name || name.length < 3 || name.length > 50) {
    return NextResponse.json(
      { error: 'Invalid name', message: 'name must be 3-50 characters' },
      { status: 400 }
    );
  }

  // Validate permissions
  if (!Array.isArray(permissions) || permissions.some((p) => typeof p !== 'string')) {
    return NextResponse.json(
      { error: 'Invalid permissions', message: 'permissions must be an array of permission names' },
      { status: 400 }
    );
  }
  const invalidPerms = permissions.filter((p) => !AVAILABLE_PERMISSIONS.includes(p));
  if (invalidPerms.length > 0) {
    return NextResponse.json(
      {
        error: 'Invalid permissions',
        message: `Invalid: ${invalidPerms.join(', ')}. Valid: ${AVAILABLE_PERMISSIONS.join(', ')}`,
      },
      { status: 400 }
    );
  }

  // A key bought here settled $0.001, so it carries Free-tier permissions only
  const aboveTier = permissions.filter((p) => !PER_CALL_KEY_PERMISSIONS.includes(p));
  if (aboveTier.length > 0) {
    return NextResponse.json(
      {
        error: 'Permission requires a paid tier',
        message:
          `${aboveTier.join(', ')} ${aboveTier.length === 1 ? 'is' : 'are'} not part of the Free tier. ` +
          `A key bought here costs $0.001 and may carry: ${PER_CALL_KEY_PERMISSIONS.join(', ')}. ` +
          'For Pro ($29/month, 10,000 requests/day) register a key with POST /api/register and ' +
          'upgrade it with POST /api/upgrade; Enterprise ($99/month) is arranged through sales. ' +
          'Or pay per request with x402, which needs no key.',
        allowedPermissions: [...PER_CALL_KEY_PERMISSIONS],
        upgrade: '/api/upgrade',
      },
      { status: 403 }
    );
  }

  // Check this wallet's key limit
  const existingKeys = await getKeysOwnedBy(owner);
  if (existingKeys.length >= MAX_KEYS_PER_WALLET) {
    return NextResponse.json(
      {
        error: 'Key limit reached',
        message: `Maximum ${MAX_KEYS_PER_WALLET} API keys per wallet`,
      },
      { status: 400 }
    );
  }

  // Daily limit: at most what the Free tier allows
  const validatedRateLimit =
    typeof rateLimit === 'number' && Number.isFinite(rateLimit)
      ? Math.min(Math.max(1, Math.floor(rateLimit)), PER_CALL_KEY_DAILY_LIMIT)
      : PER_CALL_KEY_DAILY_LIMIT;

  // Generate new key
  const now = new Date();
  const expiresAt = new Date(now);
  expiresAt.setMonth(expiresAt.getMonth() + 1);

  const newKey: APIKey = {
    id: generateId(),
    owner,
    key: generateAPIKey(),
    name,
    tier: PER_CALL_KEY_TIER,
    permissions,
    rateLimit: validatedRateLimit,
    usageToday: 0,
    usageMonth: 0,
    createdAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
    active: true,
  };

  // Store the key in persistent storage
  await saveKey(newKey);

  return NextResponse.json(
    {
      key: newKey,
      premium: true,
    },
    {
      headers: {
        'Cache-Control': 'private, no-store',
      },
    }
  );
}

/**
 * Combined handler
 */
async function handler(request: NextRequest): Promise<NextResponse> {
  // Reached only through an honoured pass or an SDK-verified x402 payment
  const owner = getVerifiedCaller(request);
  if (!owner) {
    return NextResponse.json(
      {
        error: 'Unknown caller',
        message: 'Pay with an x402 PAYMENT-SIGNATURE or present an access pass to manage your API keys',
      },
      { status: 401 }
    );
  }

  if (request.method === 'GET') {
    return handleGet(owner);
  } else if (request.method === 'POST') {
    return handlePost(request, owner);
  }

  return NextResponse.json(
    { error: 'Method not allowed', message: 'Use GET or POST' },
    { status: 405 }
  );
}

/**
 * GET /api/premium/api-keys
 *
 * List the caller's API keys (masked)
 *
 * @example
 * GET /api/premium/api-keys
 */
export const GET = withPremiumPass(
  handler,
  withX402(handler, getRouteConfig('/api/premium/api-keys'), x402Server)
);

/**
 * POST /api/premium/api-keys
 *
 * Create a new API key
 *
 * Request body:
 * {
 *   "name": "My Trading Bot",
 *   "permissions": ["market:read", "trending:read"],
 *   "rateLimit": 100
 * }
 *
 * @example
 * POST /api/premium/api-keys
 * Body: { "name": "Production Key", "permissions": [...] }
 */
export const POST = withPremiumPass(
  handler,
  withX402(handler, getRouteConfig('/api/premium/api-keys'), x402Server)
);
