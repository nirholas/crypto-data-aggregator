import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { cleanup, render, waitFor } from '@testing-library/react';
import { resolveProxyRequest } from '@/lib/coingecko-proxy';

import PriceWidget from '@/components/PriceWidget';
import { CryptoCalculator } from '@/components/CryptoCalculator';
import { GasTracker } from '@/components/GasTracker';
import { MarketHeatmap } from '@/components/MarketHeatmap';
import { CorrelationMatrix } from '@/components/CorrelationMatrix';
import VolatilityAnalysis from '@/components/VolatilityAnalysis';
import { SocialBuzz } from '@/components/SocialBuzz';
import { SentimentDashboard } from '@/components/SentimentDashboard';
import { CurrencyProvider } from '@/components/CurrencySelector';
import PredictionsDashboard from '@/app/[locale]/predictions/PredictionsDashboard';

/**
 * Browser components reach CoinGecko only through the same-origin proxy, and
 * every request they make must be one the proxy accepts. The stub answers 503
 * (what the proxy returns during a rate limit), so this also covers the
 * degraded path: the components must render, not throw.
 */
let requested: string[];

beforeEach(() => {
  requested = [];
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: unknown) => {
      requested.push(String(input));
      return new Response(JSON.stringify({ error: 'market_data_unavailable' }), {
        status: 503,
        headers: { 'content-type': 'application/json', 'Retry-After': '30' },
      });
    })
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function geckoRequests(): string[] {
  return requested.filter((url) => /coingecko|\/api\/coingecko/.test(url));
}

const COMPONENTS: Array<[string, () => React.ReactElement]> = [
  ['PriceWidget', () => <PriceWidget />],
  ['CryptoCalculator', () => <CryptoCalculator />],
  ['GasTracker', () => <GasTracker />],
  ['MarketHeatmap', () => <MarketHeatmap />],
  ['CorrelationMatrix', () => <CorrelationMatrix />],
  ['VolatilityAnalysis', () => <VolatilityAnalysis />],
  ['SocialBuzz', () => <SocialBuzz />],
  ['SentimentDashboard', () => <SentimentDashboard />],
  ['CurrencyProvider', () => <CurrencyProvider>{null}</CurrencyProvider>],
  ['PredictionsDashboard', () => <PredictionsDashboard />],
];

describe('browser components call CoinGecko through the same-origin proxy', () => {
  it.each(COMPONENTS)('%s sends only requests the proxy accepts', async (_name, element) => {
    render(element());

    await waitFor(() => expect(geckoRequests().length).toBeGreaterThan(0));

    for (const url of geckoRequests()) {
      expect(url, url).toMatch(/^\/api\/coingecko\//);
      const parsed = new URL(url, 'http://localhost');
      const segments = parsed.pathname.replace(/^\/api\/coingecko\//, '').split('/');
      expect(resolveProxyRequest(segments, parsed.searchParams), url).not.toBeNull();
    }
  });
});

describe('PredictionsDashboard reference prices', () => {
  it('shows that a price is unavailable instead of an invented one', async () => {
    const { findByText } = render(<PredictionsDashboard />);

    expect(await findByText(/Bitcoin \(BTC\) - price unavailable/)).toBeTruthy();
  });
});
