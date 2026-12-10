/**
 * The news categories behind `/category/<id>`.
 *
 * This is the one list of valid category ids. The category pages (root and
 * `[locale]`), the `/topics` index, the sitemap, the navigation components and
 * the topic pages' related links all read it, and the category pages answer 404
 * for any id that is not a key here, so an id typed into a URL can never become
 * a thin indexable page.
 */

export const NEWS_CATEGORY_IDS = [
  'bitcoin',
  'ethereum',
  'defi',
  'nft',
  'regulation',
  'markets',
  'mining',
  'altcoins',
  'technology',
  'analysis',
] as const;

export type NewsCategoryId = (typeof NEWS_CATEGORY_IDS)[number];

export interface NewsCategory {
  /** Page heading and search title. */
  title: string;
  description: string;
  emoji: string;
  /** Short name for index cards and navigation. */
  label: string;
  /** One-line summary for the `/topics` index. */
  blurb: string;
}

export const NEWS_CATEGORIES: Record<NewsCategoryId, NewsCategory> = {
  bitcoin: {
    title: 'Bitcoin News',
    description: 'Latest Bitcoin news, price analysis, and BTC updates',
    emoji: '₿',
    label: 'Bitcoin',
    blurb: 'All Bitcoin news',
  },
  ethereum: {
    title: 'Ethereum News',
    description: 'Latest Ethereum news, ETH updates, and ecosystem developments',
    emoji: 'Ξ',
    label: 'Ethereum',
    blurb: 'All Ethereum news',
  },
  defi: {
    title: 'DeFi News',
    description: 'Decentralized finance news, protocols, and yield updates',
    emoji: '🏦',
    label: 'DeFi',
    blurb: 'Decentralized finance',
  },
  nft: {
    title: 'NFT News',
    description: 'Non-fungible token news, collections, and marketplace updates',
    emoji: '🎨',
    label: 'NFTs',
    blurb: 'Non-fungible tokens',
  },
  regulation: {
    title: 'Crypto Regulation',
    description: 'Cryptocurrency regulation, policy, and legal news',
    emoji: '⚖️',
    label: 'Regulation',
    blurb: 'Policy, law and compliance',
  },
  markets: {
    title: 'Market News',
    description: 'Cryptocurrency market analysis, trading, and price movements',
    emoji: '📈',
    label: 'Markets',
    blurb: 'Price & trading analysis',
  },
  mining: {
    title: 'Mining News',
    description: 'Cryptocurrency mining news, hashrate, and industry updates',
    emoji: '⛏️',
    label: 'Mining',
    blurb: 'Hashrate, miners & difficulty',
  },
  altcoins: {
    title: 'Altcoin News',
    description: 'News on alternative cryptocurrencies, tokens, and emerging projects',
    emoji: '🪙',
    label: 'Altcoins',
    blurb: 'Tokens beyond Bitcoin and Ethereum',
  },
  technology: {
    title: 'Blockchain Technology News',
    description: 'Blockchain technology, protocol upgrades, developer updates, and infrastructure',
    emoji: '⚙️',
    label: 'Technology',
    blurb: 'Protocols, upgrades & infrastructure',
  },
  analysis: {
    title: 'Crypto Analysis',
    description: 'Market outlooks, technical analysis, on-chain data, and price forecasts',
    emoji: '📊',
    label: 'Analysis',
    blurb: 'Outlooks, charts & on-chain data',
  },
};

export function isNewsCategory(id: string): id is NewsCategoryId {
  return Object.prototype.hasOwnProperty.call(NEWS_CATEGORIES, id);
}

export function getNewsCategory(id: string): NewsCategory | undefined {
  return isNewsCategory(id) ? NEWS_CATEGORIES[id] : undefined;
}

export function newsCategoryUrl(id: NewsCategoryId): string {
  return `/category/${id}`;
}
