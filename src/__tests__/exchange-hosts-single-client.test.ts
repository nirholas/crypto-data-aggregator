import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';

/**
 * Binance, Bybit, Kraken and DefiLlama calls go through src/lib/upstream-fetch.ts
 * (timeout, bounded backoff, Retry-After, region-block detection, typed outage
 * error). A bare `fetch(` aimed at one of those hosts has no timeout, treats a
 * 429 as an empty answer and turns Binance's HTTP 451 (US-hosted regions, which
 * includes Cloud Run in us-central1) into a crash.
 *
 * The test reads every non-test source file, finds each bare `fetch(` call and
 * fails when its URL (or the `const` the URL came from) names one of those hosts
 * or one of the config constants that hold them.
 *
 * Not centralised yet, and listed in the README: etherscan, alternative.me,
 * mempool.space, blockstream, coinglass, messari, coincap, cryptocompare,
 * coinbase, coinpaprika, blockchain.info, okx, kucoin, dydx, deribit and
 * hyperliquid.
 */
const CENTRALISED_HOST =
  /(?:api|fapi|dapi)\.binance\.(?:com|us)|api\.bybit\.com|api\.kraken\.com|(?:api|yields|coins|stablecoins|bridges)\.llama\.fi|EXTERNAL_APIS\.(?:BINANCE|BINANCE_FUTURES|BYBIT|KRAKEN|LLAMA_YIELDS|DEFILLAMA)\b|DEFILLAMA_BASE|\bBINANCE_\w*|\bBYBIT_\w*|\bKRAKEN_\w*/;
const BARE_FETCH = /(?<![\w.$])fetch\(/g;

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

/** Text between the parentheses of the call that starts at `start`. */
function callArguments(source: string, start: number): string {
  let depth = 1;
  let i = start;
  while (i < source.length && depth > 0) {
    const c = source[i];
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    i++;
  }
  return source.slice(start, i - 1);
}

/** The URL expression of a call, following a plain identifier back to its declaration. */
function urlExpression(source: string, callStart: number, args: string): string {
  const first = args.trimStart().startsWith('`') ? args : args.split(',')[0];
  const identifier = first.trim();
  if (!/^\w+$/.test(identifier)) return first;
  const before = source.slice(0, callStart);
  const declaration = Math.max(
    before.lastIndexOf(`const ${identifier}`),
    before.lastIndexOf(`let ${identifier}`)
  );
  return declaration === -1 ? first : `${first} ${before.slice(declaration, declaration + 400)}`;
}

/** Names a file gives to a centralised host, for example `const BASE_URL = EXTERNAL_APIS.BINANCE`. */
function hostAliases(source: string): RegExp | null {
  const names = new Set<string>();
  const declaration = /(?:const|let)\s+(\w+)\s*(?::[^=\n]+)?=\s*([^;\n]*)/g;
  for (let pass = 0; pass < 2; pass++) {
    for (const match of source.matchAll(declaration)) {
      const value = match[2];
      if (/\bupstream(?:Fetch|Json)\(/.test(value)) continue;
      const refersToAlias = [...names].some((n) => new RegExp(`\\b${n}\\b`).test(value));
      if (CENTRALISED_HOST.test(value) || refersToAlias) names.add(match[1]);
    }
  }
  return names.size ? new RegExp(`\\b(?:${[...names].join('|')})\\b`) : null;
}

function findOffenders(): string[] {
  const found: string[] = [];
  for (const file of walk('src')) {
    const source = fs.readFileSync(path.join(root, file), 'utf-8');
    const aliases = hostAliases(source);
    for (const match of source.matchAll(BARE_FETCH)) {
      const start = (match.index ?? 0) + match[0].length;
      const expression = urlExpression(source, match.index ?? 0, callArguments(source, start));
      if (CENTRALISED_HOST.test(expression) || aliases?.test(expression)) {
        const line = source.slice(0, match.index).split('\n').length;
        found.push(`${file}:${line}`);
      }
    }
  }
  return found.sort();
}

describe('single client for Binance, Bybit, Kraken and DefiLlama', () => {
  it('has no bare fetch aimed at those hosts', () => {
    const offenders = findOffenders();
    expect(
      offenders,
      `Use upstreamFetch or upstreamJson from src/lib/upstream-fetch.ts:\n${offenders.join('\n')}`
    ).toEqual([]);
  });

  it('would flag a bare Binance fetch (the check itself works)', () => {
    const source = "const r = await fetch(`https://api.binance.com/api/v3/ticker`);";
    const start = source.indexOf('fetch(') + 'fetch('.length;
    expect(CENTRALISED_HOST.test(urlExpression(source, start, callArguments(source, start)))).toBe(true);
  });

  it('follows a URL held in a const', () => {
    const source = "const url = 'https://api.kraken.com/0/public/Ticker';\nawait fetch(url);";
    const call = source.indexOf('fetch(');
    const start = call + 'fetch('.length;
    expect(CENTRALISED_HOST.test(urlExpression(source, call, callArguments(source, start)))).toBe(true);
  });

  it('follows a file-level alias of a centralised host', () => {
    const source = "const BASE_URL = EXTERNAL_APIS.BINANCE;\nawait fetch(`${BASE_URL}/ticker/price`);";
    const aliases = hostAliases(source);
    const call = source.indexOf('fetch(');
    const expression = urlExpression(source, call, callArguments(source, call + 'fetch('.length));
    expect(aliases?.test(expression)).toBe(true);
  });

  it('lets other hosts through', () => {
    const source = "await fetch('https://api.kucoin.com/api/v1/market/allTickers');";
    const start = source.indexOf('fetch(') + 'fetch('.length;
    expect(CENTRALISED_HOST.test(urlExpression(source, start, callArguments(source, start)))).toBe(false);
  });
});
