/**
 * Shared fetch for the exchange and DeFi upstreams (Binance, Bybit, Kraken,
 * DefiLlama). CoinGecko has its own client in `market-data.ts`.
 *
 * What every caller gets:
 * - a timeout (default 10 s), so a hung exchange cannot hang a request
 * - 429 handling that respects `Retry-After`: a short delay is waited out, a
 *   long one fails fast and is remembered so the next calls do not hammer a
 *   provider that already said no
 * - 5xx and network failures retried with bounded exponential backoff
 * - HTTP 451 (and 403 from Binance or Bybit) recognised as a region
 *   restriction: never retried, remembered for ten minutes, and reported with
 *   a message that names the cause. Binance and Bybit refuse US-hosted
 *   addresses, which includes Cloud Run in us-central1.
 * - one typed failure, `UpstreamUnavailableError`, that routes map to 503 with
 *   `Retry-After`
 *
 * Responses with any other status (200, and 400 or 404 for a bad symbol) are
 * returned to the caller, because those are answers and not outages.
 *
 * The module is isomorphic: it uses only `fetch`, timers and `Date`.
 */

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_RETRIES = 2;
const BACKOFF_BASE_MS = 300;
const BACKOFF_CAP_MS = 2_000;
/** Longest Retry-After a call will sleep through instead of failing fast. */
const MAX_INLINE_WAIT_MS = 2_000;
/** How long a host that answered 451 is assumed to stay blocked. */
const REGION_BLOCK_MS = 10 * 60 * 1000;
const DEFAULT_RETRY_AFTER_SECONDS = 30;

/** Hosts whose 403 is a geo block rather than a permissions error. */
const GEO_BLOCKING_HOSTS = /(^|\.)(binance|bybit)\.(com|us)$/;

export class UpstreamUnavailableError extends Error {
  readonly host: string;
  readonly statusCode?: number;
  readonly isRateLimited: boolean;
  readonly retryAfter?: number;
  readonly regionRestricted: boolean;

  constructor(
    message: string,
    details: {
      host: string;
      statusCode?: number;
      isRateLimited?: boolean;
      retryAfter?: number;
      regionRestricted?: boolean;
    }
  ) {
    super(message);
    this.name = 'UpstreamUnavailableError';
    this.host = details.host;
    this.statusCode = details.statusCode;
    this.isRateLimited = details.isRateLimited ?? false;
    this.retryAfter = details.retryAfter;
    this.regionRestricted = details.regionRestricted ?? false;
  }
}

/** A non-2xx answer from `upstreamJson` that is not an outage (a 400 or 404). */
export class UpstreamHttpError extends Error {
  readonly host: string;
  readonly statusCode: number;

  constructor(host: string, statusCode: number) {
    super(`${host} answered HTTP ${statusCode}`);
    this.name = 'UpstreamHttpError';
    this.host = host;
    this.statusCode = statusCode;
  }
}

export interface UpstreamFetchOptions extends RequestInit {
  /** Per-attempt timeout in milliseconds. Default 10 000. */
  timeoutMs?: number;
  /** Extra attempts after the first for 5xx, network errors and short 429s. Default 2. */
  retries?: number;
}

interface HostBlock {
  until: number;
  error: UpstreamUnavailableError;
}

const blocks = new Map<string, HostBlock>();

/** Forget remembered blocks. Tests use this; production never needs to. */
export function resetUpstreamState(): void {
  blocks.clear();
}

function hostOf(url: string | URL): string {
  try {
    return new URL(url.toString()).host;
  } catch {
    return String(url);
  }
}

function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds);
  const at = Date.parse(value);
  if (Number.isNaN(at)) return undefined;
  return Math.max(0, Math.ceil((at - Date.now()) / 1000));
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function backoffMs(attempt: number): number {
  return Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** attempt);
}

function regionError(host: string, statusCode: number): UpstreamUnavailableError {
  return new UpstreamUnavailableError(
    `${host} refused the request (HTTP ${statusCode}): the exchange does not serve this server's region. ` +
      'Binance and Bybit block US-hosted addresses, which includes Cloud Run in us-central1.',
    { host, statusCode, regionRestricted: true }
  );
}

function remember(host: string, error: UpstreamUnavailableError, ms: number): void {
  blocks.set(host, { until: Date.now() + ms, error });
}

/** One attempt with its own timeout. Returns the response or throws UpstreamUnavailableError. */
async function attempt(
  url: string | URL,
  host: string,
  init: RequestInit,
  timeoutMs: number,
  outer?: AbortSignal
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onOuterAbort = () => controller.abort();
  outer?.addEventListener('abort', onOuterAbort, { once: true });
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (outer?.aborted) throw error;
    const timedOut = controller.signal.aborted;
    throw new UpstreamUnavailableError(
      timedOut
        ? `${host} did not answer within ${Math.round(timeoutMs / 1000)}s`
        : `${host} could not be reached: ${error instanceof Error ? error.message : String(error)}`,
      { host }
    );
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', onOuterAbort);
  }
}

/**
 * Fetch from an upstream with a timeout, bounded retries and typed failure.
 * Resolves with the Response for 2xx and for 4xx answers that are not an
 * outage; throws `UpstreamUnavailableError` otherwise.
 */
export async function upstreamFetch(
  url: string | URL,
  options: UpstreamFetchOptions = {}
): Promise<Response> {
  const {
    timeoutMs = DEFAULT_TIMEOUT_MS,
    retries = DEFAULT_RETRIES,
    signal: callerSignal,
    ...init
  } = options;
  const signal = callerSignal ?? undefined;
  const host = hostOf(url);

  const known = blocks.get(host);
  if (known) {
    if (known.until > Date.now()) {
      const remaining = Math.ceil((known.until - Date.now()) / 1000);
      throw new UpstreamUnavailableError(known.error.message, {
        host,
        statusCode: known.error.statusCode,
        isRateLimited: known.error.isRateLimited,
        regionRestricted: known.error.regionRestricted,
        retryAfter: known.error.isRateLimited ? remaining : known.error.retryAfter,
      });
    }
    blocks.delete(host);
  }

  let last: UpstreamUnavailableError | undefined;

  for (let tries = 0; tries <= retries; tries++) {
    const isLast = tries === retries;
    let response: Response;
    try {
      response = await attempt(url, host, init, timeoutMs, signal);
    } catch (error) {
      if (!(error instanceof UpstreamUnavailableError)) throw error;
      last = error;
      if (!isLast) await sleep(backoffMs(tries), signal);
      continue;
    }

    const status = response.status;

    if (status === 451 || (status === 403 && GEO_BLOCKING_HOSTS.test(host))) {
      const error = regionError(host, status);
      remember(host, error, REGION_BLOCK_MS);
      throw error;
    }

    if (status === 429) {
      const retryAfter = parseRetryAfter(response.headers.get('retry-after'));
      const waitMs = (retryAfter ?? backoffMs(tries) / 1000) * 1000;
      if (!isLast && waitMs <= MAX_INLINE_WAIT_MS) {
        await sleep(waitMs, signal);
        continue;
      }
      const seconds = retryAfter ?? DEFAULT_RETRY_AFTER_SECONDS;
      const error = new UpstreamUnavailableError(`${host} is rate limiting requests (HTTP 429)`, {
        host,
        statusCode: 429,
        isRateLimited: true,
        retryAfter: seconds,
      });
      remember(host, error, seconds * 1000);
      throw error;
    }

    if (status >= 500) {
      last = new UpstreamUnavailableError(`${host} answered HTTP ${status}`, {
        host,
        statusCode: status,
      });
      if (!isLast) await sleep(backoffMs(tries), signal);
      continue;
    }

    return response;
  }

  throw last ?? new UpstreamUnavailableError(`${host} is unavailable`, { host });
}

/**
 * `upstreamFetch` plus JSON parsing. A 4xx answer (bad symbol, unknown pair)
 * throws `UpstreamHttpError` so callers can tell it from an outage.
 */
export async function upstreamJson<T = unknown>(
  url: string | URL,
  options: UpstreamFetchOptions = {}
): Promise<T> {
  const response = await upstreamFetch(url, options);
  if (!response.ok) throw new UpstreamHttpError(hostOf(url), response.status);
  return (await response.json()) as T;
}

/** True for the typed outage error, including copies that crossed a module boundary. */
export function isUpstreamUnavailableError(error: unknown): error is UpstreamUnavailableError {
  return (
    error instanceof UpstreamUnavailableError ||
    (typeof error === 'object' &&
      error !== null &&
      (error as { name?: string }).name === 'UpstreamUnavailableError')
  );
}
