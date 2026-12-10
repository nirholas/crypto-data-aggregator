import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { DominanceChart } from '@/components/DominanceChart';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import { coingeckoGet } from '@/lib/market-data';

export const metadata: Metadata = {
  title: 'Market Dominance | Crypto Market Share',
  description:
    'Visualize cryptocurrency market dominance. See the market share of Bitcoin, Ethereum, and other top cryptocurrencies.',
  openGraph: {
    title: 'Market Dominance | Crypto Market Share',
    description: 'Visualize cryptocurrency market dominance and market share.',
  },
};

async function getCoins() {
  return await coingeckoGet<any[]>(
    'coins/markets',
    {
      vs_currency: 'usd',
      order: 'market_cap_desc',
      per_page: 100,
      page: 1,
      sparkline: false,
    },
    { ttl: 300, revalidate: 300 }
  );
}

type Props = {
  params: Promise<{ locale: string }>;
};

// Live market data. Prerendering at build time would tie the build to the data
// provider's rate limit, so this page renders per request. The market data
// client keeps its own cache and Next's fetch cache still applies, so upstream
// calls stay bounded.
export const dynamic = 'force-dynamic';

export default async function DominancePage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const coins = await getCoins();

  return (
    <div className="min-h-screen bg-white dark:bg-slate-900">
      <Header />
      <main id="main-content" className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="mb-8">
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-2">
            Market Dominance
          </h1>
          <p className="text-gray-600 dark:text-slate-400">
            Visualize market share across the crypto ecosystem. See how BTC and ETH compare to
            altcoins.
          </p>
        </div>

        <DominanceChart coins={coins} />
      </main>
      <Footer />
    </div>
  );
}
