import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';

/**
 * Every call to the CoinGecko API goes through src/lib/coingecko.ts (key, host)
 * and src/lib/market-data.ts (cache, rate limit, last good value, 503). A file
 * that spells out the API host builds its own URL, never sends the key and
 * has no 429 handling.
 *
 * www., assets. and coin-images. hosts are links and images, not the API.
 */
const API_HOST = /(?:pro-)?api\.coingecko\.com/;
const SHARED_CLIENT = 'src/lib/coingecko.ts';

const root = process.cwd();

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
      walk(rel, out);
    } else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name) && !/\.test\./.test(entry.name)) {
      out.push(rel);
    }
  }
  return out;
}

const offenders = walk('src')
  .filter((file) => file !== SHARED_CLIENT)
  .filter((file) => API_HOST.test(fs.readFileSync(path.join(root, file), 'utf-8')))
  .sort();

describe('single CoinGecko client', () => {
  it('has no CoinGecko API host literal outside the shared client', () => {
    expect(
      offenders,
      `Route these through src/lib/market-data.ts (server) or src/lib/coingecko-proxy.ts (browser):\n${offenders.join('\n')}`
    ).toEqual([]);
  });
});
