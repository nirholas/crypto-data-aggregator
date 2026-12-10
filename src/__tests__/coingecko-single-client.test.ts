import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';

/**
 * Every call to the CoinGecko API goes through src/lib/coingecko.ts (key, host)
 * and src/lib/market-data.ts (cache, rate limit, last good value, 503). A file
 * that spells out the API host builds its own URL, never sends the key and
 * has no 429 handling.
 *
 * www., assets. and coin-images. hosts are links and images, not the API.
 */
const API_HOST = /(?:pro-)?api\.coingecko\.com/;
const SHARED_CLIENT = 'src/lib/coingecko.ts';

/** Files not yet migrated. Shrinks to empty as callers move to the shared client. */
const PENDING: string[] = [
  'src/app/[locale]/dominance/page.tsx',
  'src/app/[locale]/heatmap/page.tsx',
  'src/app/[locale]/layout.tsx',
  'src/app/[locale]/markets/exchanges/[id]/page.tsx',
  'src/app/[locale]/markets/exchanges/page.tsx',
  'src/app/[locale]/predictions/PredictionsDashboard.tsx',
  'src/app/[locale]/screener/page.tsx',
  'src/app/api/charts/route.ts',
  'src/app/api/portfolio/route.ts',
  'src/app/api/premium/export/portfolio/route.ts',
  'src/app/api/v1/alerts/route.ts',
  'src/app/api/v1/coin/[coinId]/route.ts',
  'src/app/api/v1/coins/route.ts',
  'src/app/api/v1/exchanges/route.ts',
  'src/app/api/v1/export/route.ts',
  'src/app/api/v1/historical/[coinId]/route.ts',
  'src/app/api/v1/market-data/route.ts',
  'src/app/api/v1/search/route.ts',
  'src/app/api/v1/trending/route.ts',
  'src/app/dominance/page.tsx',
  'src/app/heatmap/page.tsx',
  'src/app/layout.tsx',
  'src/app/markets/exchanges/[id]/page.tsx',
  'src/app/markets/exchanges/page.tsx',
  'src/app/screener/page.tsx',
  'src/components/CorrelationMatrix.tsx',
  'src/components/CryptoCalculator.tsx',
  'src/components/CurrencySelector.tsx',
  'src/components/GasTracker.tsx',
  'src/components/MarketHeatmap.tsx',
  'src/components/PriceAlerts.tsx',
  'src/components/PriceWidget.tsx',
  'src/components/ResourceHints.tsx',
  'src/components/SentimentDashboard.tsx',
  'src/components/SocialBuzz.tsx',
  'src/components/VolatilityAnalysis.tsx',
  'src/components/alerts/AlertsProvider.tsx',
  'src/lib/additional-sources.ts',
  'src/lib/ai-market-agent.ts',
  'src/lib/backtesting.ts',
  'src/lib/coingecko-proxy.ts',
  'src/lib/coinglass.ts',
  'src/lib/data-sources.ts',
  'src/lib/exchange-sync.ts',
  'src/lib/exports/service.ts',
  'src/lib/external-apis.ts',
  'src/lib/health-check.ts',
  'src/lib/portfolio-history.ts',
  'src/lib/premium-whales.ts',
  'src/lib/price-websocket.ts',
  'src/lib/trading/arbitrage.ts',
  'src/lib/tradingview/datafeed.ts',
  'src/lib/watchlist/service.ts',
];

const root = process.cwd();

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
      walk(rel, out);
    } else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name) && !/\.test\./.test(entry.name)) {
      out.push(rel);
    }
  }
  return out;
}

const offenders = walk('src')
  .filter((file) => file !== SHARED_CLIENT)
  .filter((file) => API_HOST.test(fs.readFileSync(path.join(root, file), 'utf-8')))
  .sort();

describe('single CoinGecko client', () => {
  it('has no CoinGecko API host literal outside the shared client', () => {
    const unexpected = offenders.filter((file) => !PENDING.includes(file));
    expect(unexpected, `Route these through src/lib/market-data.ts:\n${unexpected.join('\n')}`).toEqual([]);
  });

  it('keeps the pending list honest', () => {
    const migrated = PENDING.filter((file) => !offenders.includes(file));
    expect(migrated, `Remove migrated files from PENDING:\n${migrated.join('\n')}`).toEqual([]);
  });
});
