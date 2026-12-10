/**
 * Topic Page
 * Shows news filtered by a specific topic/tag
 */

import Header from '@/components/Header';
import Footer from '@/components/Footer';
import Posts from '@/components/Posts';
import { searchNews } from '@/lib/crypto-news';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { NEWS_TOPICS, NEWS_TOPIC_IDS, getNewsTopic } from '@/lib/news-topics';
import { NEWS_CATEGORIES } from '@/lib/news-categories';

interface Props {
  params: Promise<{ topic: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { topic } = await params;
  const info = getNewsTopic(topic);
  if (!info) notFound();

  return {
    title: info.title,
    description: info.description,
  };
}

export const revalidate = 300; // 5 minutes

// Only the ids in NEWS_TOPICS exist. Anything else is a real 404, not a thin page.
export const dynamicParams = false;

export default async function TopicPage({ params }: Props) {
  const { topic } = await params;
  const info = getNewsTopic(topic);
  if (!info) notFound();

  const keywords = info.keywords.join(',');
  const data = await searchNews(keywords, 30);

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-slate-900">
      <div className="max-w-7xl mx-auto">
        <Header />
        
        <main className="px-4 py-8">
          {/* Topic Header */}
          <div className="text-center mb-8">
            <span className="text-5xl mb-4 block">{info.emoji}</span>
            <h1 className="text-4xl font-bold mb-3 text-gray-900 dark:text-white">{info.title}</h1>
            <p className="text-gray-600 dark:text-slate-400 max-w-2xl mx-auto">
              {info.description}
            </p>
            <p className="text-sm text-gray-500 dark:text-slate-500 mt-2">
              {data.totalCount} articles found
            </p>
          </div>

          {/* Related Topics and Categories */}
          {(info.relatedTopics.length > 0 || info.relatedCategories.length > 0) && (
            <div className="mb-8 text-center">
              <span className="text-sm text-gray-500 dark:text-slate-500">Related: </span>
              {[
                ...info.relatedTopics.map((id) => ({
                  href: `/topic/${id}`,
                  label: NEWS_TOPICS[id].title,
                })),
                ...info.relatedCategories.map((id) => ({
                  href: `/category/${id}`,
                  label: NEWS_CATEGORIES[id].title,
                })),
              ].map((related, index, all) => (
                <span key={related.href}>
                  <Link
                    href={related.href}
                    className="text-sm text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    {related.label}
                  </Link>
                  {index < all.length - 1 && <span className="text-gray-400 dark:text-slate-600"> • </span>}
                </span>
              ))}
            </div>
          )}

          {/* News Grid */}
          {data.articles.length > 0 ? (
            <Posts articles={data.articles} />
          ) : (
            <div className="text-center py-12 bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700">
              <span className="text-5xl mb-4 block">🔍</span>
              <p className="text-gray-500 dark:text-slate-400 mb-2">No articles found for this topic.</p>
              <p className="text-sm text-gray-400 dark:text-slate-500">
                Try checking back later or browse all news.
              </p>
            </div>
          )}

          {/* All Topics Link */}
          <div className="text-center mt-8">
            <Link href="/topics" className="text-blue-600 dark:text-blue-400 hover:underline">
              View All Topics →
            </Link>
          </div>
        </main>
        
        <Footer />
      </div>
    </div>
  );
}

// Generate static paths
export async function generateStaticParams() {
  return NEWS_TOPIC_IDS.map((topic) => ({ topic }));
}
