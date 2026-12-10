/**
 * robots.txt tests
 *
 * Search engines and AI answer engines must be explicitly allowed to read the
 * public pages, the sitemap and the agent-facing files.
 */

import { describe, it, expect } from 'vitest';
import robots from '../app/robots';

const AI_AND_SEARCH_CRAWLERS = [
  'GPTBot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'ClaudeBot',
  'Claude-SearchBot',
  'Claude-User',
  'Claude-Web',
  'Anthropic-AI',
  'PerplexityBot',
  'Perplexity-User',
  'Google-Extended',
  'Applebot-Extended',
  'CCBot',
  'Cohere-AI',
];

function rulesFor(userAgent: string) {
  const config = robots();
  const rules = Array.isArray(config.rules) ? config.rules : [config.rules];
  return rules.filter((rule) => {
    const agents = Array.isArray(rule.userAgent) ? rule.userAgent : [rule.userAgent];
    return agents.includes(userAgent);
  });
}

describe('robots.txt', () => {
  it.each(AI_AND_SEARCH_CRAWLERS)('allows %s to crawl the site root', (agent) => {
    const matching = rulesFor(agent);
    expect(matching.length).toBeGreaterThan(0);
    const allowed = matching.flatMap((rule) => (Array.isArray(rule.allow) ? rule.allow : [rule.allow]));
    expect(allowed).toContain('/');
    expect(allowed).toContain('/llms.txt');
  });

  it('does not disallow the root for any named crawler', () => {
    for (const agent of AI_AND_SEARCH_CRAWLERS) {
      for (const rule of rulesFor(agent)) {
        const disallowed = Array.isArray(rule.disallow) ? rule.disallow : [rule.disallow];
        expect(disallowed).not.toContain('/');
      }
    }
  });

  it('names the sitemap on the production host', () => {
    const config = robots();
    expect(config.sitemap).toBe('https://crypto-data-aggregator.modelcontextprotocol.name/sitemap.xml');
  });
});
