/**
 * 404 page for every URL that matches no page, including coin and exchange ids
 * the upstream data provider does not know (the proxy rewrites those here so
 * the response carries a real 404 status).
 */

import type { Metadata } from 'next';
import Link from 'next/link';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import { Search } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Page Not Found',
  robots: { index: false, follow: true },
};

export default function NotFound() {
  return (
    <div className="min-h-screen bg-gradient-to-b from-surface via-surface to-surface-alt">
      <div className="max-w-7xl mx-auto">
        <Header />

        <main className="px-4 py-16 flex items-center justify-center min-h-[60vh]">
          <div className="max-w-md w-full text-center">
            <div className="w-24 h-24 mx-auto mb-6 rounded-full bg-surface-alt flex items-center justify-center">
              <Search className="w-12 h-12 text-text-muted" />
            </div>

            <h1 className="text-3xl font-bold text-text-primary mb-3">Page Not Found</h1>

            <p className="text-text-muted mb-8">
              Nothing lives at this address. A coin or exchange id may have been mistyped, or the
              listing may have been removed.
            </p>

            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <Link
                href="/markets"
                className="px-6 py-3 bg-brand-500 hover:bg-brand-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 text-white font-semibold rounded-xl transition-colors"
              >
                Browse All Coins
              </Link>

              <Link
                href="/"
                className="px-6 py-3 bg-surface-alt hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 text-text-primary font-medium rounded-xl transition-colors"
              >
                Back to Home
              </Link>
            </div>
          </div>
        </main>

        <Footer />
      </div>
    </div>
  );
}
