import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const coingeckoGet = vi.fn();
vi.mock('@/lib/market-data', () => ({
  coingeckoGet: (...args: unknown[]) => coingeckoGet(...args),
  MarketDataError: class MarketDataError extends Error {
    constructor(
      message: string,
      public statusCode?: number,
      public isRateLimited = false,
    ) {
      super(message);
      this.name = 'MarketDataError';
    }
  },
}));

import { MarketDataError } from '@/lib/market-data';
import {
  entityExistence,
  MARKET_CATEGORY_IDS,
  matchEntityRoute,
  resetEntityExistenceCache,
} from '@/lib/entity-existence';
import { proxy } from '@/proxy';

beforeEach(() => {
  coingeckoGet.mockReset();
  resetEntityExistenceCache();
});

describe('matchEntityRoute', () => {
  it('recognises coin and exchange detail routes, with and without a locale', () => {
    expect(matchEntityRoute('/coin/bitcoin')).toEqual({ kind: 'coin', id: 'bitcoin' });
    expect(matchEntityRoute('/en/coin/bitcoin')).toEqual({ kind: 'coin', id: 'bitcoin' });
    expect(matchEntityRoute('/zh-CN/coin/bitcoin/')).toEqual({ kind: 'coin', id: 'bitcoin' });
    expect(matchEntityRoute('/markets/exchanges/binance')).toEqual({ kind: 'exchange', id: 'binance' });
    expect(matchEntityRoute('/de/markets/exchanges/binance')).toEqual({ kind: 'exchange', id: 'binance' });
    expect(matchEntityRoute('/markets/categories/defi')).toEqual({ kind: 'category', id: 'defi' });
    expect(matchEntityRoute('/fr/markets/categories/defi')).toEqual({ kind: 'category', id: 'defi' });
  });

  it('ignores everything else', () => {
    for (const path of [
      '/',
      '/coin',
      '/coin/bitcoin/opengraph-image',
      '/xx/coin/bitcoin',
      '/markets/exchanges',
      '/api/v1/coin/bitcoin',
    ]) {
      expect(matchEntityRoute(path), path).toBeNull();
    }
  });
});

describe('entityExistence', () => {
  it('is exists when the upstream answers', async () => {
    coingeckoGet.mockResolvedValue({ id: 'bitcoin' });
    expect(await entityExistence('coin', 'bitcoin')).toBe('exists');
    expect(coingeckoGet.mock.calls[0][0]).toBe('coins/bitcoin');
  });

  it('is missing only when the upstream says 404', async () => {
    coingeckoGet.mockRejectedValue(new MarketDataError('nope', 404));
    expect(await entityExistence('coin', 'zzznotacoin')).toBe('missing');
    expect(await entityExistence('exchange', 'zzznotanexchange')).toBe('missing');
  });

  it('stays unknown when the upstream is rate limited or down', async () => {
    coingeckoGet.mockRejectedValue(new MarketDataError('slow down', 429, true));
    expect(await entityExistence('coin', 'bitcoin')).toBe('unknown');
    coingeckoGet.mockRejectedValue(new MarketDataError('boom', 503));
    expect(await entityExistence('coin', 'bitcoin')).toBe('unknown');
    coingeckoGet.mockRejectedValue(new Error('network'));
    expect(await entityExistence('coin', 'bitcoin')).toBe('unknown');
  });

  it('treats ids that cannot be CoinGecko ids as missing without calling out', async () => {
    expect(await entityExistence('coin', '../etc/passwd')).toBe('missing');
    expect(await entityExistence('coin', 'a b')).toBe('missing');
    expect(coingeckoGet).not.toHaveBeenCalled();
  });

  it('remembers a 404 so crawlers probing junk ids do not spend the request budget', async () => {
    coingeckoGet.mockRejectedValue(new MarketDataError('nope', 404));
    await entityExistence('coin', 'zzznotacoin');
    await entityExistence('coin', 'zzznotacoin');
    expect(coingeckoGet).toHaveBeenCalledTimes(1);
  });

  it('does not remember a failure', async () => {
    coingeckoGet.mockRejectedValueOnce(new MarketDataError('slow down', 429, true));
    coingeckoGet.mockResolvedValueOnce({ id: 'bitcoin' });
    expect(await entityExistence('coin', 'bitcoin')).toBe('unknown');
    expect(await entityExistence('coin', 'bitcoin')).toBe('exists');
  });
});

describe('proxy on entity routes', () => {
  const req = (path: string) => new NextRequest(`http://localhost:3000${path}`);

  it('answers 404 for a coin the upstream does not know', async () => {
    coingeckoGet.mockRejectedValue(new MarketDataError('nope', 404));
    for (const path of ['/coin/zzznotacoin', '/en/coin/zzznotacoin']) {
      const res = await proxy(req(path));
      expect(res.status, path).toBe(404);
      expect(res.headers.get('x-middleware-rewrite'), path).toBeTruthy();
    }
  });

  it('lets a real coin through', async () => {
    coingeckoGet.mockResolvedValue({ id: 'bitcoin' });
    const res = await proxy(req('/coin/bitcoin'));
    expect(res.status).toBe(200);
    expect(res.headers.get('x-middleware-rewrite')).toBeNull();
  });

  it('lets the page decide when the upstream is rate limited, so a real coin never becomes a 404', async () => {
    coingeckoGet.mockRejectedValue(new MarketDataError('slow down', 429, true));
    const res = await proxy(req('/coin/bitcoin'));
    expect(res.status).toBe(200);
    expect(res.headers.get('x-middleware-rewrite')).toBeNull();
  });

  it('answers 404 for an unknown market category without calling the upstream', async () => {
    for (const path of ['/markets/categories/zzz', '/en/markets/categories/zzz']) {
      expect((await proxy(req(path))).status, path).toBe(404);
    }
    expect((await proxy(req('/markets/categories/defi'))).status).toBe(200);
    expect(coingeckoGet).not.toHaveBeenCalled();
  });

  it('keeps the category list equal to the ids both category pages serve', () => {
    // The pages generate no path at build (live data), so the ids they serve
    // are the keys of their CATEGORY_META tables.
    for (const file of [
      'src/app/markets/categories/[id]/page.tsx',
      'src/app/[locale]/markets/categories/[id]/page.tsx',
    ]) {
      const src = readFileSync(join(process.cwd(), file), 'utf8');
      const table = src.slice(src.indexOf('const CATEGORY_META'));
      const body = table.slice(0, table.indexOf('\n};'));
      const ids = [...body.matchAll(/^ {2}(?:'([\w-]+)'|([\w-]+)): \{/gm)]
        .map((m) => m[1] ?? m[2])
        .sort();
      expect(ids, file).toEqual([...MARKET_CATEGORY_IDS].sort());
    }
  });

  it('answers 404 for an unknown exchange', async () => {
    coingeckoGet.mockRejectedValue(new MarketDataError('nope', 404));
    const res = await proxy(req('/markets/exchanges/zzznotanexchange'));
    expect(res.status).toBe(404);
  });
});

describe('soft 404 guard', () => {
  it('keeps loading.tsx out of the app and [locale] roots', async () => {
    // A loading.tsx at these levels wraps every page below in a Suspense
    // boundary, which streams the shell with 200 before any notFound() runs.
    // The homepage skeletons live in the (home) route groups instead.
    const { existsSync } = await import('node:fs');
    const { join } = await import('node:path');
    const app = join(process.cwd(), 'src/app');
    expect(existsSync(join(app, 'loading.tsx'))).toBe(false);
    expect(existsSync(join(app, '[locale]', 'loading.tsx'))).toBe(false);
    expect(existsSync(join(app, '(home)', 'loading.tsx'))).toBe(true);
    expect(existsSync(join(app, '[locale]', '(home)', 'loading.tsx'))).toBe(true);
  });

  it('has no [locale] route directory that holds only a loading or error file', async () => {
    // An orphan loading.tsx under a dynamic segment with no page never renders
    // and only misleads the next reader about which routes exist.
    const { readdirSync, statSync } = await import('node:fs');
    const { join } = await import('node:path');
    const src = join(process.cwd(), 'src');
    const missing: string[] = [];
    const visit = (dir: string) => {
      const names = readdirSync(dir);
      const hasPage = names.some((n) => /^(page|route)\.(tsx|ts|js|jsx)$/.test(n));
      const children = names.filter((n) => statSync(join(dir, n)).isDirectory());
      const holdsOnlySpecialFiles =
        !hasPage && children.length === 0 && names.some((n) => /^(loading|error|not-found)\./.test(n));
      if (holdsOnlySpecialFiles) missing.push(dir.slice(src.length + 1));
      for (const child of children) visit(join(dir, child));
    };
    visit(join(src, 'app', '[locale]'));
    expect(missing).toEqual([]);
  });
});
