# Crypto Data Aggregator: agent guide

Crypto Data Aggregator is a Next.js 16 / React 19 / TypeScript app that serves real-time crypto prices, DeFi analytics, news, sentiment and portfolio tracking through a web UI, a REST API under `/api/` and MCP servers. Live site: https://crypto-data-aggregator.modelcontextprotocol.name

## Requirements

- Node.js `^22.20.0 || >=24.5.0` (enforced by `engines` in `package.json`)
- npm (a `package-lock.json` is committed)
- Copy `.env.example` to `.env.local`. Every variable is optional for local browsing: `COINGECKO_API_KEY` (Demo plan, header `x-cg-demo-api-key`) or `COINGECKO_PRO_API_KEY` (paid plan, header `x-cg-pro-api-key`, pro host) raises the CoinGecko rate limit and is read only by `src/lib/coingecko.ts`, `GROQ_API_KEY` or `OPENAI_API_KEY` enable the AI features, `ETHERSCAN_API_KEY` enables explorer data, and `KV_REST_API_URL` with `KV_REST_API_TOKEN` back the API key system.

## Commands

| Task | Command |
|---|---|
| Install | `npm install` |
| Dev server (port 3000) | `npm run dev` |
| Production build | `npm run build`, then `npm start` |
| Lint | `npm run lint` (`npm run lint:fix` to autofix) |
| Type check | `npm run typecheck` |
| Unit tests (vitest) | `npm run test:run` (watch mode: `npm test`) |
| Format check | `npm run format:check` (`npm run format` to write) |
| All quality checks | `npm run check-all` (lint, typecheck, tests) |
| E2E (Playwright) | config in `playwright.config.ts`, specs in `e2e/` |

Run `npm run typecheck` and `npm run test:run` before proposing a change.

## Layout

- `src/app/`: App Router pages and `api/` route handlers. Localized pages live in `src/app/[locale]/` (18 locales, see `src/i18n/config.ts`; copy in `messages/`).
- `src/proxy.ts`: request gate. `/api/v1/*` and `/api/v2/*` need an API key; `/api/market/*` is open; `/api/premium/*` accepts a key or x402 payment.
- `src/lib/`: data sources (CoinGecko, DeFiLlama and others), caching, API keys, x402 pricing in `src/lib/x402/`.
- `src/__tests__/` and `src/**/*.test.ts`: vitest suites.
- `mcp/`: stdio crypto news MCP server (its own `package.json`, run `cd mcp && npm install`).
- `public/`: static files, including `llms.txt`, `llms-full.txt`, `agents.json` and `.well-known/`.
- `docs/`: long-form documentation (API, authentication, data sources, x402).

## Conventions

- Match the existing code style; Prettier and ESLint configs are in the repo.
- Add or update a test beside the code you change.
- Keep `public/llms.txt`, `public/llms-full.txt` and the root copies in sync when endpoints change.
- Do not edit `LICENSE`. The code is proprietary, all rights reserved.
- All CoinGecko calls in `src/lib/market-data.ts` go through `fetchWithTimeout`, which adds the key. `/api/market/*` routes pass `{ strict: true }` so an upstream failure becomes a 503 with `Retry-After` (see `src/lib/market-route-errors.ts`) instead of an empty 200.
- Never commit secrets; configuration comes from environment variables.

## Terminal use

- Run commands in background terminals and close them when the command finishes, so stale sessions do not block later runs.
- If a terminal stops responding, kill it and start a new one instead of retrying in the same session.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the contribution process.
