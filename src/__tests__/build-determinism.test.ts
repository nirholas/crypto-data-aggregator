import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Pages that read live CoinGecko data must not be prerendered at build time:
 * a build that depends on a third party's rate limiter passes or fails at
 * random. A page is safe when it renders per request (`dynamic =
 * 'force-dynamic'`) or, for pages that own a dynamic segment, when
 * generateStaticParams returns no paths so each page is generated on its
 * first request and then revalidated.
 */

const APP = join(__dirname, '..', 'app');

const FIXED_PAGES = [
  '(home)',
  'defi',
  'dominance',
  'heatmap',
  'screener',
  'markets',
  'markets/new',
  'markets/trending',
  'markets/gainers',
  'markets/losers',
  'markets/exchanges',
  'movers',
  'coin/[coinId]',
];

const SEGMENT_PAGES = [
  'markets/categories/[id]',
  '[locale]/defi/chain/[slug]',
  '[locale]/defi/protocol/[slug]',
  '[locale]/markets/exchanges/[id]',
  '[locale]/markets/categories/[id]',
];

function source(route: string): string {
  return readFileSync(join(APP, route, 'page.tsx'), 'utf8');
}

describe('market pages do not fetch at build time', () => {
  const fixed = [...FIXED_PAGES, ...FIXED_PAGES.map((p) => `[locale]/${p}`)];

  it.each(fixed)('%s renders per request', (route) => {
    expect(source(route)).toMatch(/export const dynamic = 'force-dynamic';/);
  });

  it.each(SEGMENT_PAGES)('%s generates no path at build', (route) => {
    const src = source(route);
    expect(src).toMatch(
      /export function generateStaticParams\(\)\s*\{\s*return \[\];\s*\}/
    );
  });
});
