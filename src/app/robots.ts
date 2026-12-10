/**
 * Robots.txt Configuration
 * Controls search engine crawling behavior
 */

import { MetadataRoute } from 'next';

const AGENT_ALLOW = ['/', '/llms.txt', '/llms-full.txt', '/agents.json', '/.well-known/'];

export default function robots(): MetadataRoute.Robots {
  const baseUrl = 'https://crypto-data-aggregator.modelcontextprotocol.name';

  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: [
          '/api/', // Don't crawl API routes
          '/_next/', // Don't crawl Next.js internals
          '/admin/', // Don't crawl admin (if exists)
        ],
      },
      // Search and AI crawlers: allow the public site and the agent-facing files
      {
        userAgent: 'GPTBot',
        allow: AGENT_ALLOW,
      },
      {
        userAgent: 'OAI-SearchBot',
        allow: AGENT_ALLOW,
      },
      {
        userAgent: 'ChatGPT-User',
        allow: AGENT_ALLOW,
      },
      {
        userAgent: 'ClaudeBot',
        allow: AGENT_ALLOW,
      },
      {
        userAgent: 'Claude-SearchBot',
        allow: AGENT_ALLOW,
      },
      {
        userAgent: 'Claude-User',
        allow: AGENT_ALLOW,
      },
      {
        userAgent: 'Claude-Web',
        allow: AGENT_ALLOW,
      },
      {
        userAgent: 'Anthropic-AI',
        allow: AGENT_ALLOW,
      },
      {
        userAgent: 'Cohere-AI',
        allow: AGENT_ALLOW,
      },
      {
        userAgent: 'PerplexityBot',
        allow: AGENT_ALLOW,
      },
      {
        userAgent: 'Perplexity-User',
        allow: AGENT_ALLOW,
      },
      {
        userAgent: 'Google-Extended',
        allow: AGENT_ALLOW,
      },
      {
        userAgent: 'Applebot-Extended',
        allow: AGENT_ALLOW,
      },
      {
        userAgent: 'CCBot',
        allow: AGENT_ALLOW,
      },
      {
        userAgent: 'x402-agent',
        allow: [...AGENT_ALLOW, '/api/'],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
    host: baseUrl,
  };
}
