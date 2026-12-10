import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/components/Header', () => ({ default: () => null }));
vi.mock('@/components/Footer', () => ({ default: () => null }));

import { NEWS_CATEGORIES, NEWS_CATEGORY_IDS, isNewsCategory } from '@/lib/news-categories';
import {
  NEWS_TOPICS,
  NEWS_TOPIC_IDS,
  isNewsTopic,
  newsUrlForLabel,
} from '@/lib/news-topics';
import { categories as navCategories } from '@/lib/categories';

const SRC = join(process.cwd(), 'src');

function resolves(path: string): boolean {
  const topic = /^(?:\/[a-zA-Z-]+)?\/topic\/([^/?#]+)$/.exec(path);
  if (topic) return isNewsTopic(decodeURIComponent(topic[1]));
  const category = /^(?:\/[a-zA-Z-]+)?\/category\/([^/?#]+)$/.exec(path);
  if (category) return isNewsCategory(decodeURIComponent(category[1]));
  return true;
}

function hrefs(markup: string): string[] {
  return [...markup.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));
}

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === '__tests__' || name === 'node_modules') continue;
      walk(full, out);
    } else if (/\.(ts|tsx)$/.test(name)) {
      out.push(full);
    }
  }
  return out;
}

describe('topic and category definitions', () => {
  it('keys the maps by exactly the id lists', () => {
    expect(Object.keys(NEWS_TOPICS).sort()).toEqual([...NEWS_TOPIC_IDS].sort());
    expect(Object.keys(NEWS_CATEGORIES).sort()).toEqual([...NEWS_CATEGORY_IDS].sort());
  });

  it('resolves every related link a topic page renders', () => {
    for (const [id, topic] of Object.entries(NEWS_TOPICS)) {
      for (const related of topic.relatedTopics) {
        expect(isNewsTopic(related), `${id} -> topic ${related}`).toBe(true);
        expect(related).not.toBe(id);
      }
      for (const related of topic.relatedCategories) {
        expect(isNewsCategory(related), `${id} -> category ${related}`).toBe(true);
      }
    }
  });

  it('does not treat object prototype names as ids', () => {
    for (const id of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      expect(isNewsTopic(id), id).toBe(false);
      expect(isNewsCategory(id), id).toBe(false);
    }
  });

  it('keeps the navigation category list on defined category ids', () => {
    for (const cat of navCategories) {
      expect(isNewsCategory(cat.slug), cat.slug).toBe(true);
    }
  });
});

describe('newsUrlForLabel', () => {
  it('links a known topic or category label to its page', () => {
    expect(newsUrlForLabel('regulation')).toBe('/topic/regulation');
    expect(newsUrlForLabel('Bitcoin ETF')).toBe('/topic/bitcoin-etf');
    expect(newsUrlForLabel('DeFi')).toBe('/category/defi');
  });

  it('sends any other label to a news search instead of a page that 404s', () => {
    expect(newsUrlForLabel('Smart Contract Platform')).toBe('/search?q=Smart%20Contract%20Platform');
    expect(newsUrlForLabel('zzz')).toBe('/search?q=zzz');
  });
});

describe('every topic and category URL in the product resolves to a defined id', () => {
  it('in the sitemap, and lists them all', async () => {
    const { default: sitemap } = await import('@/app/sitemap');
    const urls = sitemap().map((entry) => new URL(entry.url).pathname);
    const topicUrls = urls.filter((u) => u.startsWith('/topic/'));
    const categoryUrls = urls.filter((u) => u.startsWith('/category/'));
    for (const url of [...topicUrls, ...categoryUrls]) expect(resolves(url), url).toBe(true);
    expect(topicUrls.map((u) => u.slice('/topic/'.length)).sort()).toEqual([...NEWS_TOPIC_IDS].sort());
    expect(categoryUrls.map((u) => u.slice('/category/'.length)).sort()).toEqual([...NEWS_CATEGORY_IDS].sort());
  });

  it('on both /topics index pages, which list every id', async () => {
    for (const mod of ['@/app/topics/page', '@/app/[locale]/topics/page']) {
      const page = await import(/* @vite-ignore */ mod);
      const links = hrefs(renderToStaticMarkup(createElement(page.default)));
      for (const link of links.filter((l) => /^\/(topic|category)\//.test(l))) {
        expect(resolves(link), `${mod}: ${link}`).toBe(true);
      }
      expect(links.filter((l) => l.startsWith('/topic/')).length, mod).toBe(NEWS_TOPIC_IDS.length);
      expect(links.filter((l) => l.startsWith('/category/')).length, mod).toBe(NEWS_CATEGORY_IDS.length);
    }
  });

  it('in the category navigation bar', async () => {
    const { default: CategoryNav } = await import('@/components/CategoryNav');
    for (const link of hrefs(renderToStaticMarkup(createElement(CategoryNav)))) {
      expect(resolves(link), link).toBe(true);
    }
  });

  it('in every literal "/topic/<id>" and "/category/<id>" written in the source', () => {
    const found: string[] = [];
    for (const file of walk(SRC)) {
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(/['"`](\/(?:topic|category)\/[a-z0-9-]+)['"`]/g)) {
        found.push(`${file.slice(SRC.length + 1)}: ${m[1]}`);
        expect(resolves(m[1]), `${file}: ${m[1]}`).toBe(true);
      }
    }
    expect(found.length).toBeGreaterThan(5);
  });
});

describe('unknown ids are a real 404', () => {
  const pages = [
    ['topic', '@/app/topic/[topic]/page', 'topic', NEWS_TOPIC_IDS],
    ['topic (locale)', '@/app/[locale]/topic/[topic]/page', 'topic', NEWS_TOPIC_IDS],
    ['category', '@/app/category/[category]/page', 'category', NEWS_CATEGORY_IDS],
    ['category (locale)', '@/app/[locale]/category/[category]/page', 'category', NEWS_CATEGORY_IDS],
  ] as const;

  for (const [label, mod, param, ids] of pages) {
    it(`${label}: prerenders the defined ids and serves nothing else`, async () => {
      const page = await import(/* @vite-ignore */ mod);
      expect(page.dynamicParams, 'dynamicParams').toBe(false);
      const params = (await page.generateStaticParams()) as Record<string, string>[];
      expect(params.map((p) => p[param]).sort()).toEqual([...ids].sort());
    });
  }

  it('keeps the old generic fallbacks out of the page sources', () => {
    for (const file of [
      'app/topic/[topic]/page.tsx',
      'app/[locale]/topic/[topic]/page.tsx',
      'app/category/[category]/page.tsx',
      'app/[locale]/category/[category]/page.tsx',
    ]) {
      const text = readFileSync(join(SRC, file), 'utf8');
      expect(text, file).not.toMatch(/info\??\.title \|\| (topic|category)/);
      expect(text, file).not.toMatch(/categoryInfo\[category\] \|\|/);
      expect(text, file).not.toMatch(/const (topicInfo|categoryInfo)\b/);
    }
  });
});
