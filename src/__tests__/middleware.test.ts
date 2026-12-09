/**
 * @fileoverview Middleware and Security Tests
 * Tests for global middleware, rate limiting, and security utilities
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import {
  generateRequestId,
  getClientIp,
  getUserAgent,
  isBot,
  getBotType,
  validateOrigin,
  sanitizeInput,
  sanitizeObject,
  isValidEmail,
  isValidUrl,
  SECURITY_HEADERS,
  getSecurityHeaders,
  getRateLimitKey,
} from '@/lib/security';
import {
  checkRateLimit,
  resetRateLimit,
  getUsage,
  checkRateLimitByRequest,
  getRateLimitErrorResponse,
  isRedisConfigured,
  type TierConfig,
} from '@/lib/ratelimit';
import {
  checkRateLimit as checkInMemoryRateLimit,
  addRateLimitHeaders,
  rateLimitResponse,
} from '@/lib/rate-limit';

const REDIS_ENV_KEYS = [
  'KV_REST_API_URL',
  'KV_REST_API_TOKEN',
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
];

// Helper to create mock NextRequest
function createMockRequest(
  url: string,
  options: {
    headers?: Record<string, string>;
    method?: string;
  } = {}
): NextRequest {
  const { headers = {}, method = 'GET' } = options;
  
  const request = new NextRequest(new URL(url, 'http://localhost:3000'), {
    method,
    headers: new Headers(headers),
  });
  
  return request;
}

// =============================================================================
// REQUEST ID GENERATION TESTS
// =============================================================================

describe('generateRequestId', () => {
  it('should generate unique request IDs', () => {
    const id1 = generateRequestId();
    const id2 = generateRequestId();
    
    expect(id1).not.toBe(id2);
  });

  it('should have correct prefix format', () => {
    const id = generateRequestId();
    
    expect(id.startsWith('req_')).toBe(true);
  });

  it('should have reasonable length', () => {
    const id = generateRequestId();
    
    // Format: req_{timestamp36}_{random12}
    expect(id.length).toBeGreaterThan(15);
    expect(id.length).toBeLessThan(30);
  });

  it('should contain only URL-safe characters', () => {
    const id = generateRequestId();
    const urlSafePattern = /^[a-zA-Z0-9_]+$/;
    
    expect(urlSafePattern.test(id)).toBe(true);
  });
});

// =============================================================================
// CLIENT IP EXTRACTION TESTS
// =============================================================================

describe('getClientIp', () => {
  it('should extract IP from x-forwarded-for header', () => {
    const request = createMockRequest('http://localhost/api/test', {
      headers: { 'x-forwarded-for': '192.168.1.1, 10.0.0.1' },
    });
    
    expect(getClientIp(request)).toBe('192.168.1.1');
  });

  it('should extract IP from x-real-ip header', () => {
    const request = createMockRequest('http://localhost/api/test', {
      headers: { 'x-real-ip': '10.20.30.40' },
    });
    
    expect(getClientIp(request)).toBe('10.20.30.40');
  });

  it('should extract IP from cf-connecting-ip header', () => {
    const request = createMockRequest('http://localhost/api/test', {
      headers: { 'cf-connecting-ip': '203.0.113.50' },
    });
    
    expect(getClientIp(request)).toBe('203.0.113.50');
  });

  it('should prioritize x-forwarded-for over other headers', () => {
    const request = createMockRequest('http://localhost/api/test', {
      headers: {
        'x-forwarded-for': '1.2.3.4',
        'x-real-ip': '5.6.7.8',
        'cf-connecting-ip': '9.10.11.12',
      },
    });
    
    expect(getClientIp(request)).toBe('1.2.3.4');
  });

  it('should return unknown when no IP headers present', () => {
    const request = createMockRequest('http://localhost/api/test');
    
    expect(getClientIp(request)).toBe('unknown');
  });
});

// =============================================================================
// USER AGENT TESTS
// =============================================================================

describe('getUserAgent', () => {
  it('should extract user agent from request', () => {
    const request = createMockRequest('http://localhost/api/test', {
      headers: { 'user-agent': 'Mozilla/5.0' },
    });
    
    expect(getUserAgent(request)).toBe('Mozilla/5.0');
  });

  it('should return unknown when no user agent', () => {
    const request = createMockRequest('http://localhost/api/test');
    
    expect(getUserAgent(request)).toBe('unknown');
  });
});

describe('isBot', () => {
  it('should detect googlebot', () => {
    const request = createMockRequest('http://localhost/api/test', {
      headers: { 'user-agent': 'Googlebot/2.1 (+http://www.google.com/bot.html)' },
    });
    
    expect(isBot(request)).toBe(true);
  });

  it('should detect curl', () => {
    const request = createMockRequest('http://localhost/api/test', {
      headers: { 'user-agent': 'curl/7.68.0' },
    });
    
    expect(isBot(request)).toBe(true);
  });

  it('should detect python-requests', () => {
    const request = createMockRequest('http://localhost/api/test', {
      headers: { 'user-agent': 'python-requests/2.28.0' },
    });
    
    expect(isBot(request)).toBe(true);
  });

  it('should not flag regular browsers as bots', () => {
    const request = createMockRequest('http://localhost/api/test', {
      headers: {
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
    });
    
    expect(isBot(request)).toBe(false);
  });
});

describe('getBotType', () => {
  it('should identify googlebot', () => {
    const request = createMockRequest('http://localhost/api/test', {
      headers: { 'user-agent': 'Googlebot/2.1' },
    });
    
    expect(getBotType(request)).toBe('googlebot');
  });

  it('should identify discord bot', () => {
    const request = createMockRequest('http://localhost/api/test', {
      headers: { 'user-agent': 'DiscordBot (https://discord.com)' },
    });
    
    expect(getBotType(request)).toBe('discord');
  });

  it('should return null for regular browsers', () => {
    const request = createMockRequest('http://localhost/api/test', {
      headers: { 'user-agent': 'Mozilla/5.0 Chrome/100' },
    });
    
    expect(getBotType(request)).toBe(null);
  });
});

// =============================================================================
// ORIGIN VALIDATION TESTS
// =============================================================================

describe('validateOrigin', () => {
  it('should allow request without origin', () => {
    const request = createMockRequest('http://localhost/api/test');
    
    expect(validateOrigin(request, ['https://example.com'])).toBe(true);
  });

  it('should allow exact origin match', () => {
    const request = createMockRequest('http://localhost/api/test', {
      headers: { origin: 'https://example.com' },
    });
    
    expect(validateOrigin(request, ['https://example.com'])).toBe(true);
  });

  it('should reject non-matching origin', () => {
    const request = createMockRequest('http://localhost/api/test', {
      headers: { origin: 'https://evil.com' },
    });
    
    expect(validateOrigin(request, ['https://example.com'])).toBe(false);
  });

  it('should allow wildcard origin', () => {
    const request = createMockRequest('http://localhost/api/test', {
      headers: { origin: 'https://anything.com' },
    });
    
    expect(validateOrigin(request, ['*'])).toBe(true);
  });

  it('should allow subdomain wildcard', () => {
    const request = createMockRequest('http://localhost/api/test', {
      headers: { origin: 'https://sub.example.com' },
    });
    
    expect(validateOrigin(request, ['*.example.com'])).toBe(true);
  });
});

// =============================================================================
// INPUT SANITIZATION TESTS
// =============================================================================

describe('sanitizeInput', () => {
  it('should remove HTML tags', () => {
    // The sanitizeInput removes HTML tags completely
    expect(sanitizeInput('<script>alert("xss")</script>')).toBe('alert("xss")');
  });

  it('should remove javascript: protocol', () => {
    expect(sanitizeInput('javascript:alert(1)')).toBe('alert(1)');
  });

  it('should remove event handlers', () => {
    expect(sanitizeInput('onclick=evil()')).toBe('evil()');
  });

  it('should trim whitespace', () => {
    expect(sanitizeInput('  hello world  ')).toBe('hello world');
  });

  it('should preserve normal text', () => {
    expect(sanitizeInput('Hello, this is normal text!')).toBe('Hello, this is normal text!');
  });
});

describe('sanitizeObject', () => {
  it('should sanitize string values in object', () => {
    const input = { name: '<script>evil</script>' };
    const result = sanitizeObject(input);
    
    expect(result.name).not.toContain('<script>');
  });

  it('should recursively sanitize nested objects', () => {
    const input = {
      user: {
        name: '<b>John</b>',
        bio: 'javascript:void(0)',
      },
    };
    const result = sanitizeObject(input);
    
    expect(result.user.name).not.toContain('<');
    expect(result.user.bio).not.toContain('javascript:');
  });

  it('should preserve non-string values', () => {
    const input = { count: 42, active: true };
    const result = sanitizeObject(input);
    
    expect(result.count).toBe(42);
    expect(result.active).toBe(true);
  });
});

// =============================================================================
// VALIDATION TESTS
// =============================================================================

describe('isValidEmail', () => {
  it('should validate correct email formats', () => {
    expect(isValidEmail('user@example.com')).toBe(true);
    expect(isValidEmail('user.name@domain.org')).toBe(true);
    expect(isValidEmail('user+tag@gmail.com')).toBe(true);
  });

  it('should reject invalid email formats', () => {
    expect(isValidEmail('not-an-email')).toBe(false);
    expect(isValidEmail('@domain.com')).toBe(false);
    expect(isValidEmail('user@')).toBe(false);
    expect(isValidEmail('user @domain.com')).toBe(false);
  });
});

describe('isValidUrl', () => {
  it('should validate HTTP/HTTPS URLs', () => {
    expect(isValidUrl('https://example.com')).toBe(true);
    expect(isValidUrl('http://localhost:3000')).toBe(true);
    expect(isValidUrl('https://api.example.com/v1/resource')).toBe(true);
  });

  it('should reject non-HTTP URLs', () => {
    expect(isValidUrl('ftp://files.example.com')).toBe(false);
    expect(isValidUrl('javascript:alert(1)')).toBe(false);
    expect(isValidUrl('file:///etc/passwd')).toBe(false);
  });

  it('should reject invalid URLs', () => {
    expect(isValidUrl('not a url')).toBe(false);
    expect(isValidUrl('example.com')).toBe(false);
  });
});

// =============================================================================
// SECURITY HEADERS TESTS
// =============================================================================

describe('SECURITY_HEADERS', () => {
  it('should include X-Content-Type-Options', () => {
    expect(SECURITY_HEADERS['X-Content-Type-Options']).toBe('nosniff');
  });

  it('should include X-Frame-Options', () => {
    expect(SECURITY_HEADERS['X-Frame-Options']).toBe('DENY');
  });

  it('should include X-XSS-Protection', () => {
    expect(SECURITY_HEADERS['X-XSS-Protection']).toBe('1; mode=block');
  });

  it('should include Referrer-Policy', () => {
    expect(SECURITY_HEADERS['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
  });
});

describe('getSecurityHeaders', () => {
  it('should return Headers object with all security headers', () => {
    const headers = getSecurityHeaders();
    
    expect(headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(headers.get('X-Frame-Options')).toBe('DENY');
    expect(headers.get('X-XSS-Protection')).toBe('1; mode=block');
  });
});

// =============================================================================
// RATE LIMIT KEY TESTS
// =============================================================================

describe('getRateLimitKey', () => {
  it('should generate key with prefix, IP, and path', () => {
    const request = createMockRequest('http://localhost/api/news', {
      headers: { 'x-forwarded-for': '192.168.1.1' },
    });
    
    const key = getRateLimitKey(request, 'free');
    
    expect(key).toBe('free:192.168.1.1:/api/news');
  });
});

// =============================================================================
// DISTRIBUTED RATE LIMITING (@/lib/ratelimit, Upstash sliding window)
// =============================================================================

const FREE_TIER: TierConfig = { name: 'free', requestsPerDay: 1000, requestsPerMinute: 30 };
const UNLIMITED_TIER: TierConfig = { name: 'enterprise', requestsPerDay: -1, requestsPerMinute: -1 };

describe('distributed rate limiting without Redis configured', () => {
  beforeEach(() => {
    for (const key of REDIS_ENV_KEYS) vi.stubEnv(key, '');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('reports Redis as not configured when no credentials are set', () => {
    expect(isRedisConfigured()).toBe(false);
  });

  it('reports Redis as configured when Upstash credentials are set', () => {
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://example.upstash.io');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'token');
    expect(isRedisConfigured()).toBe(true);
  });

  it('fails open with the full tier allowance when Redis is missing', async () => {
    const result = await checkRateLimit('test:key', FREE_TIER);

    expect(result.allowed).toBe(true);
    expect(result.limit).toBe(1000);
    expect(result.remaining).toBe(1000);
  });

  it('sets a reset timestamp about one day ahead when failing open', async () => {
    const before = Date.now();
    const result = await checkRateLimit('test:key', FREE_TIER);

    expect(result.resetAt).toBeGreaterThanOrEqual(before + 86400000);
    expect(result.resetAt).toBeLessThanOrEqual(Date.now() + 86400000);
  });

  it('never limits an unlimited tier', async () => {
    const result = await checkRateLimit('test:key', UNLIMITED_TIER);

    expect(result).toEqual({ allowed: true, remaining: -1, limit: -1, resetAt: 0 });
  });

  it('returns no usage and cannot reset without Redis', async () => {
    expect(await getUsage('status:key', FREE_TIER)).toBeNull();
    expect(await resetRateLimit('status:key', FREE_TIER)).toBe(false);
  });

  it('derives a request identifier and applies the free tier', async () => {
    const request = createMockRequest('http://localhost/api/news', {
      headers: { 'x-forwarded-for': '192.168.1.1' },
    });
    const result = await checkRateLimitByRequest(request);

    expect(result.allowed).toBe(true);
    expect(result.limit).toBe(1000);
  });
});

describe('getRateLimitErrorResponse', () => {
  it('returns a 429 with rate limit headers and a retryAfter', async () => {
    const resetAt = Date.now() + 30000;
    const response = getRateLimitErrorResponse({ allowed: false, remaining: 0, limit: 30, resetAt });

    expect(response.status).toBe(429);
    expect(response.headers.get('X-RateLimit-Limit')).toBe('30');
    expect(response.headers.get('X-RateLimit-Remaining')).toBe('0');
    expect(response.headers.get('X-RateLimit-Reset')).toBe(String(resetAt));

    const retryAfter = Number(response.headers.get('Retry-After'));
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(30);

    const body = await response.json();
    expect(body.error.code).toBe('RATE_LIMIT_EXCEEDED');
    expect(body.error.retryAfter).toBe(retryAfter);
  });
});

// =============================================================================
// IN-MEMORY RATE LIMITER (@/lib/rate-limit, deprecated per-instance limiter)
// =============================================================================

describe('in-memory rate limiter', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('counts requests per client IP and decrements the remaining allowance', () => {
    const request = createMockRequest('http://localhost/api/news', {
      headers: { 'x-forwarded-for': '10.1.0.1' },
    });

    const first = checkInMemoryRateLimit(request);
    const second = checkInMemoryRateLimit(request);

    expect(first.allowed).toBe(true);
    expect(first.limit).toBe(60);
    expect(second.remaining).toBe(first.remaining - 1);
    expect(second.resetTime).toBe(first.resetTime);
  });

  it('blocks a client after the per-minute limit is exhausted', () => {
    const request = createMockRequest('http://localhost/api/news', {
      headers: { 'x-forwarded-for': '10.1.0.2' },
    });

    let last = checkInMemoryRateLimit(request);
    for (let i = 1; i < 60; i++) last = checkInMemoryRateLimit(request);
    expect(last.allowed).toBe(true);
    expect(last.remaining).toBe(0);

    const blocked = checkInMemoryRateLimit(request);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
  });

  it('keeps separate counters for different client IPs', () => {
    const a = createMockRequest('http://localhost/api/news', { headers: { 'x-forwarded-for': '10.1.0.3' } });
    const b = createMockRequest('http://localhost/api/news', { headers: { 'x-forwarded-for': '10.1.0.4' } });

    checkInMemoryRateLimit(a);
    checkInMemoryRateLimit(a);
    const fresh = checkInMemoryRateLimit(b);

    expect(fresh.remaining).toBe(59);
  });

  it('builds a 429 response with Retry-After', async () => {
    const resetTime = Date.now() + 45000;
    const response = rateLimitResponse({ allowed: false, remaining: 0, limit: 60, resetTime });

    expect(response.status).toBe(429);
    expect(Number(response.headers.get('Retry-After'))).toBeGreaterThan(0);
    const body = await response.json();
    expect(body.error).toBe('Rate limit exceeded');
  });

  it('adds rate limit headers to a response', () => {
    const response = addRateLimitHeaders(NextResponse.json({ ok: true }), {
      allowed: true,
      remaining: 42,
      limit: 60,
      resetTime: 1700000000000,
    });

    expect(response.headers.get('X-RateLimit-Limit')).toBe('60');
    expect(response.headers.get('X-RateLimit-Remaining')).toBe('42');
    expect(response.headers.get('X-RateLimit-Reset')).toBe('1700000000000');
  });
});
