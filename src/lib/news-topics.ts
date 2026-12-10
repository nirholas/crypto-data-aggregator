/**
 * The news topics behind `/topic/<id>`.
 *
 * This is the one list of valid topic ids. The topic pages (root and
 * `[locale]`), the `/topics` index, the sitemap and the trending lists all read
 * it, and the topic pages answer 404 for any id that is not a key here.
 *
 * A related link may point at another topic (`relatedTopics`) or at a news
 * category (`relatedCategories`); both are typed against their id lists, and a
 * test resolves every one of them.
 */

import { isNewsCategory, newsCategoryUrl, type NewsCategoryId } from '@/lib/news-categories';

export const NEWS_TOPIC_IDS = [
  'bitcoin-etf',
  'ethereum-etf',
  'stablecoin',
  'regulation',
  'hack',
  'institutional',
  'layer2',
  'airdrop',
  'mining',
  'ai',
  'gaming',
  'exchange',
  'whale',
] as const;

export type NewsTopicId = (typeof NEWS_TOPIC_IDS)[number];

export interface NewsTopic {
  title: string;
  description: string;
  emoji: string;
  /** Terms the topic page searches the news feeds for. */
  keywords: string[];
  relatedTopics: NewsTopicId[];
  relatedCategories: NewsCategoryId[];
  /** Short name for index cards. */
  label: string;
  /** One-line summary for the `/topics` index. */
  blurb: string;
}

export const NEWS_TOPICS: Record<NewsTopicId, NewsTopic> = {
  'bitcoin-etf': {
    title: 'Bitcoin ETF',
    description: 'Latest news on Bitcoin ETFs, spot ETF approvals, and institutional investment products',
    emoji: '📈',
    keywords: ['bitcoin etf', 'spot etf', 'btc etf', 'blackrock', 'fidelity', 'grayscale', 'gbtc', 'ibit'],
    relatedTopics: ['institutional', 'regulation'],
    relatedCategories: ['bitcoin'],
    label: 'Bitcoin ETF',
    blurb: 'ETF approvals & institutional products',
  },
  'ethereum-etf': {
    title: 'Ethereum ETF',
    description: 'News about Ethereum ETF approvals, filings, and institutional Ethereum products',
    emoji: '📊',
    keywords: ['ethereum etf', 'eth etf', 'spot eth'],
    relatedTopics: ['institutional', 'regulation'],
    relatedCategories: ['ethereum'],
    label: 'Ethereum ETF',
    blurb: 'ETH ETF news & filings',
  },
  stablecoin: {
    title: 'Stablecoins',
    description: 'Stablecoin news including USDT, USDC, DAI, regulations, and depegging events',
    emoji: '💵',
    keywords: ['stablecoin', 'usdt', 'usdc', 'dai', 'tether', 'circle', 'peg', 'depeg', 'cbdc'],
    relatedTopics: ['regulation'],
    relatedCategories: ['defi'],
    label: 'Stablecoins',
    blurb: 'USDT, USDC, DAI & CBDC news',
  },
  regulation: {
    title: 'Crypto Regulation',
    description: 'Cryptocurrency regulation news, SEC actions, policy updates, and legal developments',
    emoji: '⚖️',
    keywords: ['regulation', 'sec', 'cftc', 'lawsuit', 'legal', 'compliance', 'bill', 'law', 'policy', 'congress', 'senate'],
    relatedTopics: ['stablecoin', 'institutional'],
    relatedCategories: [],
    label: 'Regulation',
    blurb: 'SEC, laws & compliance',
  },
  hack: {
    title: 'Crypto Hacks & Security',
    description: 'Security incidents, exchange hacks, DeFi exploits, and cybersecurity news',
    emoji: '🔓',
    keywords: ['hack', 'exploit', 'breach', 'stolen', 'vulnerability', 'security', 'attack', 'drain'],
    relatedTopics: ['exchange'],
    relatedCategories: ['defi'],
    label: 'Hacks & Security',
    blurb: 'Exploits & security incidents',
  },
  institutional: {
    title: 'Institutional Crypto',
    description: 'Institutional investment news, corporate Bitcoin adoption, and Wall Street developments',
    emoji: '🏦',
    keywords: ['institutional', 'blackrock', 'fidelity', 'jpmorgan', 'goldman', 'morgan stanley', 'corporate', 'treasury', 'microstrategy'],
    relatedTopics: ['bitcoin-etf', 'regulation'],
    relatedCategories: [],
    label: 'Institutional',
    blurb: 'Wall Street & corporate adoption',
  },
  layer2: {
    title: 'Layer 2 & Scaling',
    description: 'Layer 2 scaling solutions, rollups, and blockchain scalability news',
    emoji: '🔗',
    keywords: ['layer 2', 'l2', 'rollup', 'arbitrum', 'optimism', 'base', 'zksync', 'polygon', 'scaling', 'lightning'],
    relatedTopics: [],
    relatedCategories: ['ethereum', 'bitcoin'],
    label: 'Layer 2',
    blurb: 'Rollups & scaling solutions',
  },
  airdrop: {
    title: 'Airdrops',
    description: 'Cryptocurrency airdrop announcements, eligibility, and token distribution news',
    emoji: '🪂',
    keywords: ['airdrop', 'token distribution', 'claim', 'eligibility', 'snapshot'],
    relatedTopics: ['layer2'],
    relatedCategories: ['defi'],
    label: 'Airdrops',
    blurb: 'Token distributions & claims',
  },
  mining: {
    title: 'Crypto Mining',
    description: 'Bitcoin mining, hashrate, mining difficulty, and proof-of-work news',
    emoji: '⛏️',
    keywords: ['mining', 'miner', 'hashrate', 'difficulty', 'pow', 'asic', 'mining pool', 'halving'],
    relatedTopics: [],
    relatedCategories: ['bitcoin'],
    label: 'Mining',
    blurb: 'Hashrate, miners & difficulty',
  },
  ai: {
    title: 'AI & Crypto',
    description: 'Artificial intelligence and cryptocurrency intersection, AI tokens, and blockchain AI',
    emoji: '🤖',
    keywords: ['ai', 'artificial intelligence', 'machine learning', 'gpt', 'chatgpt', 'bittensor', 'render', 'fetch'],
    relatedTopics: [],
    relatedCategories: ['defi'],
    label: 'AI & Crypto',
    blurb: 'AI tokens & blockchain AI',
  },
  gaming: {
    title: 'Crypto Gaming',
    description: 'Blockchain gaming, play-to-earn, GameFi, and metaverse gaming news',
    emoji: '🎮',
    keywords: ['gaming', 'play-to-earn', 'p2e', 'gamefi', 'metaverse', 'axie', 'sandbox', 'decentraland'],
    relatedTopics: [],
    relatedCategories: ['nft'],
    label: 'Gaming',
    blurb: 'GameFi & play-to-earn',
  },
  exchange: {
    title: 'Crypto Exchanges',
    description: 'Cryptocurrency exchange news, listings, delistings, and trading platform updates',
    emoji: '🏪',
    keywords: ['exchange', 'binance', 'coinbase', 'kraken', 'okx', 'bybit', 'listing', 'delist', 'trading'],
    relatedTopics: ['regulation', 'hack'],
    relatedCategories: [],
    label: 'Exchanges',
    blurb: 'CEX & DEX news',
  },
  whale: {
    title: 'Whale Activity',
    description: 'Large cryptocurrency transactions, whale movements, and significant on-chain activity',
    emoji: '🐋',
    keywords: ['whale', 'large transaction', 'move', 'transfer', 'accumulation', 'dump'],
    relatedTopics: [],
    relatedCategories: ['bitcoin', 'ethereum'],
    label: 'Whale Activity',
    blurb: 'Large transactions & moves',
  },
};

export function isNewsTopic(id: string): id is NewsTopicId {
  return Object.prototype.hasOwnProperty.call(NEWS_TOPICS, id);
}

export function getNewsTopic(id: string): NewsTopic | undefined {
  return isNewsTopic(id) ? NEWS_TOPICS[id] : undefined;
}

export function newsTopicUrl(id: NewsTopicId): string {
  return `/topic/${id}`;
}

/**
 * Where a free-form label (an article tag, a coin's category name) should link.
 *
 * Only ids defined above have pages, so a label that matches a topic or a
 * category goes there and any other label goes to a news search for it. Linking
 * a label straight to `/topic/<label>` would be a 404.
 */
export function newsUrlForLabel(label: string): string {
  const id = label.trim().toLowerCase().replace(/\s+/g, '-');
  if (isNewsTopic(id)) return newsTopicUrl(id);
  if (isNewsCategory(id)) return newsCategoryUrl(id);
  return `/search?q=${encodeURIComponent(label.trim())}`;
}
