/**
 * Topic Page
 * Shows news filtered by a specific topic/tag
 */

import Header from '@/components/Header';
import Footer from '@/components/Footer';
import Posts from '@/components/Posts';
import { searchNews } from '@/lib/crypto-news';
import { BreadcrumbStructuredData, NewsListStructuredData } from '@/components/StructuredData';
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
    alternates: {
      canonical: `/topic/${topic}`,
    },
    openGraph: {
      title: `${info.title} - Crypto Data Aggregator`,
      description: info.description,
      type: 'website',
      url: `https://crypto-data-aggregator.modelcontextprotocol.name/topic/${topic}`,
    },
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

  // Breadcrumb data for enhanced SEO
  const breadcrumbs = [
    { name: 'Home', url: 'https://crypto-data-aggregator.modelcontextprotocol.name' },
    { name: 'Topics', url: 'https://crypto-data-aggregator.modelcontextprotocol.name/topics' },
    { name: info.title, url: `https://crypto-data-aggregator.modelcontextprotocol.name/topic/${topic}` },
  ];

  return (
    <div className="min-h-screen bg-surface">
      {/* Structured Data for SEO */}
      <BreadcrumbStructuredData items={breadcrumbs} />
      <NewsListStructuredData
        articles={data.articles.slice(0, 10).map(a => ({
          title: a.title || '',
          link: a.link || '',
          pubDate: a.pubDate,
          source: a.source,
        }))}
        listName={info.title}
      />
      
      <div className="max-w-7xl mx-auto">
        <Header />
        
        <main className="px-4 py-8">
          {/* Breadcrumb Navigation */}
          <nav aria-label="Breadcrumb" className="mb-6 text-sm">
            <ol className="flex items-center gap-2 text-text-muted">
              <li>
                <Link href="/" className="hover:text-text-primary transition-colors">
                  Home
                </Link>
              </li>
              <li aria-hidden="true">/</li>
              <li>
                <Link href="/topics" className="hover:text-text-primary transition-colors">
                  Topics
                </Link>
              </li>
              <li aria-hidden="true">/</li>
              <li className="text-text-primary">{info.title}</li>
            </ol>
          </nav>

          {/* Topic Header */}
          <div className="text-center mb-8">
            <span className="text-5xl mb-4 block">{info.emoji}</span>
            <h1 className="text-4xl font-bold mb-3">{info.title}</h1>
            <p className="text-text-secondary max-w-2xl mx-auto">
              {info.description}
            </p>
            <p className="text-sm text-text-muted mt-2">
              {data.totalCount} articles found
            </p>
          </div>

          {/* Related Topics and Categories */}
          {(info.relatedTopics.length > 0 || info.relatedCategories.length > 0) && (
            <div className="mb-8 text-center">
              <span className="text-sm text-text-muted">Related: </span>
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
                  <Link href={related.href} className="text-sm text-primary hover:underline">
                    {related.label}
                  </Link>
                  {index < all.length - 1 && <span className="text-text-muted"> • </span>}
                </span>
              ))}
            </div>
          )}

          {/* News Grid */}
          {data.articles.length > 0 ? (
            <Posts articles={data.articles} />
          ) : (
            <div className="text-center py-12 bg-surface rounded-xl border border-surface-border">
              <span className="text-5xl mb-4 block">🔍</span>
              <p className="text-text-muted mb-2">No articles found for this topic.</p>
              <p className="text-sm text-text-muted">
                Try checking back later or browse all news.
              </p>
            </div>
          )}

          {/* All Topics Link */}
          <div className="text-center mt-8">
            <Link href="/topics" className="text-primary hover:underline">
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
