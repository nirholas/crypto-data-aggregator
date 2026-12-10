# Crypto Data Aggregator

<p align="center">
  <a href="https://github.com/nirholas/crypto-data-aggregator/stargazers"><img src="https://img.shields.io/github/stars/nirholas/crypto-data-aggregator?style=flat-square&logo=github&color=yellow" alt="GitHub Stars"></a>
  <a href="https://github.com/nirholas/crypto-data-aggregator/blob/main/LICENSE"><img src="https://img.shields.io/github/license/nirholas/crypto-data-aggregator?style=flat-square&color=blue" alt="License"></a>
  <img src="https://img.shields.io/badge/Next.js-16-black?style=flat-square&logo=next.js" alt="Next.js 16">
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react" alt="React 19">
  <img src="https://img.shields.io/badge/TypeScript-5-blue?style=flat-square&logo=typescript" alt="TypeScript 5">
  <img src="https://img.shields.io/badge/MCP-server-8B5CF6?style=flat-square" alt="MCP server">
</p>

**Crypto Data Aggregator is a Next.js web app and REST API that serves real-time cryptocurrency prices, DeFi analytics, crypto news, market sentiment, portfolio tracking and price alerts, with MCP servers so AI agents can query the same data.** Market data comes from public sources such as CoinGecko and DeFiLlama, and the interface is available in 18 languages.

<p align="center">
  <a href="https://crypto-data-aggregator.modelcontextprotocol.name"><b>Live app</b></a> ·
  <a href="https://crypto-data-aggregator-docs.modelcontextprotocol.name"><b>Documentation</b></a> ·
  <a href="#faq"><b>FAQ</b></a>
</p>

<p align="center">
  <a href="#quick-start">Quick Start</a> ·
  <a href="#access-and-pricing">Access</a> ·
  <a href="#features">Features</a> ·
  <a href="#api-endpoints">API</a> ·
  <a href="#mcp-servers">MCP</a> ·
  <a href="#ai-agents-and-x402">x402</a> ·
  <a href="#deployment">Deploy</a> ·
  <a href="#faq">FAQ</a> ·
  <a href="docs/API.md">Docs</a>
</p>

---

## Quick Start

Requires Node.js 22.20 or newer in the 22 line, or 24.5 or newer (see `engines` in `package.json`).

```bash
git clone https://github.com/nirholas/crypto-data-aggregator.git
cd crypto-data-aggregator
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). All environment variables are optional for local browsing; copy `.env.example` to `.env.local` to add keys.

Try the hosted API without installing anything. The `/api/market/*` endpoints need no key:

```bash
curl "https://crypto-data-aggregator.modelcontextprotocol.name/api/market/search?q=bitcoin"
curl "https://crypto-data-aggregator.modelcontextprotocol.name/api/market/compare?ids=bitcoin,ethereum"
```

Upstream providers rate-limit unauthenticated requests. When an upstream is rate limiting or down, every data route (`/api/market/*`, `/api/v1/defi`, `/api/v1/export`, `/api/premium/defi/protocols`, `/api/v2/*`, `/api/exchanges`) serves the last good value if one is cached and otherwise answers HTTP 503 with a `Retry-After` header and `Cache-Control: no-store`. It never answers an empty 200. Set `COINGECKO_API_KEY` to avoid the CoinGecko limit (see [Environment Variables](#environment-variables)).

Pages behave the same way: an unknown coin, exchange, market category, news topic or category, source or article id answers a real HTTP 404, and a page that cannot load its data because the upstream is limited shows an error state with a **Try again** button instead of an empty table (the empty result is not cached). An upstream that fails or is rate limited never turns a real coin into a 404.

---

## Access and pricing

| Surface | Access |
| --- | --- |
| Web app | Open, no account needed to browse. |
| `/api/market/*`, `/api/health`, news endpoints | Open, no API key. |
| `/api/v1/*` and `/api/v2/*` | API key required (`X-API-Key` header or `api_key` query parameter). Without one the API answers 401. A few v2 routes are public: `/api/v2`, `/api/v2/health`, `/api/v2/openapi.json` and `GET /api/v2/graphql`. |
| `/api/premium/*` | API key, or pay per request with [x402](https://x402.org) in USDC on Base. |

Get a free key with `POST /api/register` and a JSON body such as `{"email": "you@example.com"}`. The key is shown once.

| Tier | Price | Limits |
| --- | --- | --- |
| Free | $0 | 100 requests per day, 10 per minute |
| Pro | $29 per month | 10,000 requests per day, 100 per minute |
| Enterprise | $99 per month | Unlimited per day, 1,000 per minute |

The v1 API is deprecated and returns `Deprecation` and `Sunset` headers (sunset date 2026-07-25). Use v2 for new integrations.

---

## Features

### Market Data

- **Live Prices**: real-time prices for the coins CoinGecko lists
- **Market Rankings**: Market cap, volume, and supply data
- **Gainers & Losers**: Track top movers (1h, 24h, 7d, 30d)
- **Trending Coins**: CoinGecko trending + social signals
- **Categories**: Filter by DeFi, Gaming, Layer 2, Memecoins, and more
- **New Listings**: Discover newly listed tokens

### DeFi Dashboard

- **Protocols**: TVL rankings from DeFiLlama
- **Chain Analytics**: TVL by chain, for example Ethereum, Solana, Arbitrum and Base
- **Category Filters**: DEX, Lending, Bridges, Liquid Staking, Derivatives
- **Protocol Comparison**: Side-by-side TVL and metrics comparison
- **DeFi Yields**: Track yield farming APYs across protocols

### Advanced Analytics

| Tool                 | Description                                                        |
| -------------------- | ------------------------------------------------------------------ |
| **Heatmap**       | Visual market overview with size-by-market-cap                     |
| **Screener**      | Filter coins by market cap, volume, price change, ATH distance     |
| **Compare**       | Compare up to 5 coins side-by-side with historical charts          |
| **Charts**        | Interactive price charts with OHLC candlesticks                    |
| **Sentiment**     | Fear & Greed Index with historical trends                          |
| **Volatility**    | Risk metrics, Sharpe ratios, max drawdowns                         |
| **Correlation**   | Asset correlation matrix for portfolio diversification             |
| **Liquidations**  | Real-time futures liquidation feed from major exchanges            |
| **Gas Tracker**   | Multi-chain gas prices (ETH, Polygon, Base, Arbitrum, Optimism)    |
| **Funding**       | Funding rates and derivatives data                                 |

### On-Chain Analytics

| Feature              | Description                                                    |
| -------------------- | -------------------------------------------------------------- |
| **Whale Tracking**   | Real-time large transaction alerts via Whale Alert API         |
| **Smart Money**      | Whale and large-wallet movements (premium endpoint)            |
| **Bitcoin On-Chain** | Mempool stats, fee estimates, block data via Mempool.space     |

### Portfolio & Tracking

| Feature                | Description                                            |
| ---------------------- | ------------------------------------------------------ |
| **Portfolio**       | Track holdings with P&L, cost basis, and allocation    |
| **Watchlist**       | Custom watchlists with drag-and-drop reordering        |
| **Price Alerts**    | Set alerts for price targets (above/below)             |
| **Export**          | Export portfolio & watchlist as JSON/CSV               |
| **Exchange Sync**   | Import holdings from exchanges (`src/lib/exchange-sync.ts`) |
| **Analytics**       | Portfolio performance, allocation, and risk metrics    |

### Authentication & User Features

| Feature              | Description                                                |
| -------------------- | ---------------------------------------------------------- |
| **OAuth Login**      | Sign in with Google, GitHub, Discord or Twitter            |
| **Magic Links**      | Passwordless email authentication                          |
| **Email Alerts**     | Receive price alerts and digests via email (Resend)        |
| **Newsletter**       | Daily/weekly crypto news digests                           |
| **Push Notifications**| Browser push for breaking news                            |

### AI Features

| Feature              | Description                                                |
| -------------------- | ---------------------------------------------------------- |
| **AI Analysis**      | LLM-powered market analysis (OpenAI, Groq, Anthropic or OpenRouter, key required) |
| **AI Debate**        | Bull vs Bear AI debates on market topics                   |
| **Claim Extraction** | Extract verifiable claims from news articles               |
| **Clickbait Detector**| Score headlines for clickbait content                     |
| **Summarization**    | AI-powered article summaries                               |
| **Ask AI**           | Natural language queries about crypto data (`/api/ask`)    |

### Power User Features

- **Keyboard Shortcuts**: Vim-style navigation (`j/k`, `g+h/t/w/p`)
- **Command Palette**: Quick actions with `Cmd+K` / `Ctrl+K`
- **Dark Mode**: Beautiful dark theme with `d` toggle
- **PWA**: Install as app on mobile & desktop
- **Cross-Tab Sync**: Watchlist syncs across browser tabs
- **18 Languages**: Full i18n support

---

## Integrations & SDKs

### Official SDKs

| SDK | Source | Installation | Features |
| --- | --- | --- | --- |
| **TypeScript** | [`sdk/typescript/`](sdk/typescript/) | `npm install @nirholas/crypto-news` | Full types, SWR integration |
| **React** | [`sdk/react/`](sdk/react/) | Not published yet. Build from source. | Hooks: `useCryptoNews`, `usePrice` |
| **JavaScript** | [`sdk/javascript/`](sdk/javascript/) | Not published yet. Copy the module. | Browser and Node.js compatible |
| **Python** | [`sdk/python/`](sdk/python/) | Not published yet. Copy `crypto_news.py`. | Zero dependencies, async support |
| **Go** | [`sdk/go/`](sdk/go/) | Not published yet. Vendor the package. | Goroutine-safe, context support |
| **PHP** | [`sdk/php/`](sdk/php/) | Not published yet. Copy `CryptoNews.php`. | PSR-4, Guzzle HTTP |

Only the TypeScript SDK is on npm today. The rest ship as source in this
repository; each folder has its own README with a runnable example.

### Browser Extension

Chrome/Edge extension for quick crypto news access:
- Tab-based navigation (Latest, Breaking, DeFi, Bitcoin)
- Quick coin search and price lookup
- Configurable API base URL

### Raycast Extension

Native Raycast commands:
- `crypto-news`: Latest news
- `crypto-breaking`: Breaking news
- `crypto-trending`: Trending topics

### CLI Tool

The CLI lives in [`cli/`](cli/) and is not published to npm yet, so run it from
a clone:

```bash
node cli/index.js              # Latest news
node cli/index.js --bitcoin    # Bitcoin news only
node cli/index.js -s "ethereum" # Search
node cli/index.js --breaking   # Breaking news
node cli/index.js --json       # JSON output
```

### MCP servers

See [MCP servers](#mcp-servers) below: a hosted gateway with 10 market tools and a local news server with 14 tools.

### ChatGPT plugin files

The OpenAPI description for a ChatGPT plugin is in [`chatgpt/openapi.yaml`](chatgpt/openapi.yaml) in this repository, and the plugin manifest is served at `/.well-known/ai-plugin.json`.

### Embeddable Widgets

The widget sources are in [`widget/`](widget/) (`ticker.html`, `carousel.html`). The hosted site does not serve them, so copy them to your own host and point the iframe at that copy:

```html
<iframe src="https://your-host.example/widget/ticker.html" title="Price ticker"></iframe>
```

---

## Feature Deep Dive

### Market Heatmap

Visualize the entire crypto market at a glance with our interactive heatmap.

| Feature                  | Description                                                 |
| ------------------------ | ----------------------------------------------------------- |
| **Size by Market Cap**   | Larger tiles = larger market cap (uses square root scaling) |
| **Color by Performance** | Light = gains, Dark = losses (monochrome gradient)          |
| **Timeframe Toggle**     | Switch between 24h and 7d performance                       |
| **Top N Filter**         | Show top 25, 50, or 100 coins                               |
| **Sort Options**         | Sort by market cap or absolute change                       |
| **Interactive Tiles**    | Click any coin to view details                              |

**Color Scale:**

- `+20%+`: Lightest (near white)
- `+10%`: Light gray
- `0%`: Mid gray
- `-10%`: Dark gray
- `-20%+`: Darkest (near black)

---

### Advanced Screener

Find coins matching your exact criteria with powerful filters and presets.

**Filter Options:**

| Filter       | Range   | Example         |
| ------------ | ------- | --------------- |
| Market Cap   | Min/Max | $1B - $10B      |
| 24h Volume   | Min/Max | $100M+          |
| Price        | Min/Max | $0.01 - $100    |
| 24h Change   | Min/Max | +5% to +50%     |
| ATH Distance | Min/Max | -10% (near ATH) |

**Built-in Presets:**

| Preset          | Criteria                |
| --------------- | ----------------------- |
| Large Caps   | Market Cap > $10B       |
| Mid Caps     | $1B - $10B              |
| Small Caps   | $100M - $1B             |
| Micro Caps   | < $100M                 |
| Hot Today    | 24h Change > +10%       |
| Dipping      | 24h Change < -10%       |
| Near ATH     | Within -10% of ATH      |
| Far From ATH | More than -50% from ATH |
| High Volume  | Volume > $1B            |

**Additional Features:**

- Real-time search with instant filtering
- Multi-column sorting (click any header)
- Add to watchlist directly from results
- Export filtered results to CSV

---

### Coin Comparison

Compare up to 5 cryptocurrencies side-by-side with synchronized charts.

**Metrics Compared:**

| Metric             | Description                 |
| ------------------ | --------------------------- |
| Current Price      | Live price in USD           |
| Market Cap         | Total market capitalization |
| 24h Volume         | Trading volume              |
| 24h/7d/30d Change  | Price change percentages    |
| All-Time High      | ATH price and distance      |
| Circulating Supply | Coins in circulation        |

**Chart Features:**

- Synchronized historical charts
- Time range: 24h, 7d, 30d, 90d, 1Y
- Normalized percentage view
- Share comparison via URL

**Quick Compare:** Popular pairs pre-loaded: BTC vs ETH, SOL vs ADA, etc.

---

### Sentiment Analysis

Track market psychology with Fear & Greed metrics and social signals.

**Fear & Greed Index:**

| Value  | Label            | Market Condition             |
| ------ | ---------------- | ---------------------------- |
| 0-20   | Extreme Fear  | Potential buying opportunity |
| 21-40  | Fear          | Cautious sentiment           |
| 41-60  | Neutral       | Balanced market              |
| 61-80  | Greed         | Optimistic sentiment         |
| 81-100 | Extreme Greed | Potential correction         |

**Dashboard Components:**

- Real-time Fear & Greed gauge
- Historical sentiment chart (30 days)
- Bullish/Bearish/Neutral breakdown
- Social volume metrics
- Top trending coins by sentiment

---

### Portfolio Tracker

Professional-grade portfolio management with real-time P&L.

**Portfolio Features:**

| Feature             | Description                                |
| ------------------- | ------------------------------------------ |
| **Holdings**        | Add coins with amount, buy price, and date |
| **Real-Time Value** | Live portfolio value calculation           |
| **P&L Tracking**    | Profit/loss per coin and total             |
| **Cost Basis**      | Average purchase price calculation         |
| **Allocation**      | Pie chart of portfolio distribution        |
| **24h Change**      | Daily portfolio performance                |

**Transaction Types:**

- Buy: Add to position
- Sell: Reduce position
- Transfer: Move between wallets

**Import/Export:**

```json
// Export format
{
  "holdings": [
    {
      "coinId": "bitcoin",
      "amount": 0.5,
      "totalCost": 25000,
      "averagePrice": 50000
    }
  ],
  "exportedAt": "2026-01-22T..."
}
```

---

### Watchlist

Create and manage custom watchlists with real-time updates.

**Features:**

| Feature                | Description                          |
| ---------------------- | ------------------------------------ |
| **Unlimited Lists**    | Create multiple watchlists           |
| **Drag & Drop**        | Reorder coins to your preference     |
| **Quick Add**          | Star icon on any coin card           |
| **Bulk Actions**       | Select multiple for batch operations |
| **Cross-Tab Sync**     | Changes sync instantly across tabs   |
| **Persistent Storage** | Saved to localStorage                |

**Export Formats:**

- JSON: Full data with metadata
- CSV: Spreadsheet compatible
- Plain Text: Simple list of symbols

---

### Price Alerts

Set price targets and get notified when coins hit your levels.

**Alert Types:**

| Type            | Trigger                              |
| --------------- | ------------------------------------ |
| **Price Above** | Notify when price exceeds target     |
| **Price Below** | Notify when price drops below target |

**Alert Features:**

- Multiple alerts per coin
- Real-time price monitoring
- Visual notification when triggered
- Alert history with timestamps
- Enable/disable individual alerts

**Example Alerts:**

```
BTC > $100,000  →  "Bitcoin just broke $100K!"
ETH < $2,000    →  "Ethereum dipped below $2K"
SOL > $200      →  "Solana hit your target"
```

---

### DeFi Dashboard

Comprehensive DeFi analytics powered by DeFiLlama.

**Protocol Data:**

| Metric         | Description                    |
| -------------- | ------------------------------ |
| **TVL**        | Total Value Locked in protocol |
| **24h Change** | TVL change in last 24 hours    |
| **7d Change**  | TVL change over 7 days         |
| **Category**   | DEX, Lending, Bridge, etc.     |
| **Chains**     | Supported blockchains          |
| **Audits**     | Security audit status          |

**Chain Analytics:**

- TVL by chain (Ethereum, Solana, etc.)
- Chain dominance percentages
- Cross-chain protocol distribution
- Bridge TVL tracking

**Categories Tracked:**

- DEXes
- Lending
- Bridges
- Liquid staking
- Derivatives
- Yield aggregators

---

### Charts & Technical Data

Interactive price charts with multiple timeframes and data types.

**Chart Types:**

| Type            | Description                 |
| --------------- | --------------------------- |
| **Line Chart**  | Simple price over time      |
| **OHLC**        | Open, High, Low, Close bars |
| **Candlestick** | Traditional trading view    |

**Timeframes:**

- 24 hours
- 7 days
- 30 days
- 90 days
- 1 year
- Max (all available data)

**Data Points:**

- Price history
- Volume overlay
- Market cap history
- Price change annotations

---

## Pages and routes

Pages are served at the root for the main routes and under `/{locale}` (for example `/es/markets`) for the 18 supported locales. Some pages exist only under a locale prefix, such as `/en/ai`.

### Market data

| Route                 | Description                         |
| --------------------- | ----------------------------------- |
| `/`                   | Markets dashboard with global stats |
| `/markets`            | Full coin rankings table            |
| `/markets/trending`   | Trending coins                      |
| `/markets/gainers`    | Top gainers by % change             |
| `/markets/losers`     | Top losers by % change              |
| `/markets/categories` | Browse by category                  |
| `/markets/exchanges`  | Exchange volume rankings            |
| `/markets/new`        | Recently listed coins               |
| `/coin/[coinId]`      | Coin page with charts, stats, links |

### Analytics

| Route          | Description                              |
| -------------- | ---------------------------------------- |
| `/defi`        | DeFi dashboard with protocols and chains |
| `/heatmap`     | Visual market heatmap                    |
| `/screener`    | Coin screener with filters               |
| `/compare`     | Compare multiple coins                   |
| `/sentiment`   | Fear & Greed analysis                    |
| `/movers`      | Top movers overview                      |
| `/volatility`  | Volatility analysis and risk metrics     |
| `/correlation` | Asset correlation matrix                 |
| `/liquidations`| Futures liquidation feed                 |
| `/gas`         | Multi-chain gas tracker                  |
| `/halving`     | Bitcoin halving countdown                |

### User features

| Route           | Description                     |
| --------------- | ------------------------------- |
| `/portfolio`    | Portfolio tracker               |
| `/watchlist`    | Saved coins watchlist           |
| `/auth/login`   | Sign in with OAuth or magic link |
| `/settings`     | User preferences                |

### AI features

| Route                | Description                      |
| -------------------- | -------------------------------- |
| `/{locale}/ai`       | AI market analysis               |
| `/{locale}/ai/debate`| Bull vs Bear AI debates          |

---

## API endpoints

All endpoints return JSON. See [Access and pricing](#access-and-pricing) for which ones need a key. Replace `http://localhost:3000` with `https://crypto-data-aggregator.modelcontextprotocol.name` to use the hosted API.

### Open market endpoints (no key)

```bash
# Top coins by market cap
curl "http://localhost:3000/api/market/coins?type=top&limit=10"

# A coin's data on a past date (date is required, DD-MM-YYYY)
curl "http://localhost:3000/api/market/snapshot/bitcoin?date=30-12-2024"

# Price history
curl "http://localhost:3000/api/market/history/bitcoin?days=7"

# Search coins
curl "http://localhost:3000/api/market/search?q=ethereum"

# Compare coins
curl "http://localhost:3000/api/market/compare?ids=bitcoin,ethereum,solana"
```

### Keyed v2 endpoints

Get a free key first, then pass it in `X-API-Key`:

```bash
curl -X POST "http://localhost:3000/api/register" \
  -H "Content-Type: application/json" \
  -d '{"email": "you@example.com"}'

curl -H "X-API-Key: $CDA_API_KEY" "http://localhost:3000/api/v2/coins"

# Batch requests (POST, up to 10 sub-requests)
curl -X POST "http://localhost:3000/api/v2/batch" \
  -H "X-API-Key: $CDA_API_KEY" -H "Content-Type: application/json" \
  -d '{"requests": [{"endpoint": "/api/v2/global"}, {"endpoint": "/api/v2/trending"}]}'
```

The OpenAPI 3.1 document for v2 is at `/api/v2/openapi.json` and Swagger UI at `/docs/swagger`.

### Endpoint reference

| Endpoint                         | Method | Access   | Description                          |
| -------------------------------- | ------ | -------- | ------------------------------------ |
| `/api/market/coins`              | GET    | open     | Coin list with market data           |
| `/api/market/snapshot/[coinId]`  | GET    | open     | Coin data on a past date (`?date=`)  |
| `/api/market/history/[coinId]`   | GET    | open     | Historical price data                |
| `/api/market/ohlc/[coinId]`      | GET    | open     | OHLC candlestick data                |
| `/api/market/search`             | GET    | open     | Search coins by name or symbol       |
| `/api/market/compare`            | GET    | open     | Compare coins (`?ids=a,b,c`)         |
| `/api/market/categories`         | GET    | open     | List categories                      |
| `/api/market/exchanges`          | GET    | open     | Exchange rankings                    |
| `/api/market/derivatives`        | GET    | open     | Derivatives market data              |
| `/api/market/defi`               | GET    | open     | Global DeFi market figures           |
| `/api/trending`                  | GET    | open     | Trending news topics                 |
| `/api/sentiment`                 | GET    | open     | AI news sentiment (needs `GROQ_API_KEY` on the server) |
| `/api/defi`                      | GET    | open     | DeFi news                            |
| `/api/v1/coins`, `/api/v1/global`, `/api/v1/gas`, `/api/v1/defi` | GET | key | Deprecated v1 data endpoints |
| `/api/v2/coins`, `/api/v2/coin/[id]`, `/api/v2/historical/[id]` | GET | key | Coins, one coin, history |
| `/api/v2/global`, `/api/v2/defi`, `/api/v2/gas`, `/api/v2/ticker`, `/api/v2/search`, `/api/v2/trending`, `/api/v2/volatility` | GET | key | Global stats, DeFi, gas, ticker, search, trending, volatility |
| `/api/v2/batch`                  | POST   | key      | Up to 10 sub-requests in one call    |
| `/api/v2/graphql`                | POST   | key      | GraphQL (the `GET` schema is public) |
| `/api/v2/webhooks`               | GET/POST | key    | Webhook management                   |
| `/api/premium/ai/analyze`        | POST   | key or x402 | AI market analysis                |
| `/api/premium/ai/signals`, `/api/premium/ai/sentiment`, `/api/premium/ai/summary`, `/api/premium/ai/compare` | POST | key or x402 | Other AI endpoints |
| `/api/premium/whales/alerts`, `/api/premium/whales/transactions`, `/api/premium/smart-money` | GET | key or x402 | Whale and smart-money data |
| `/api/premium/analytics/screener`, `/api/premium/screener/advanced` | GET | key or x402 | Screeners |

### More endpoints

Additional news and AI endpoints. Several AI endpoints need a provider key configured on the server and return an error without it.

#### AI Intelligence

| Endpoint             | Method | Description                                   |
| -------------------- | ------ | --------------------------------------------- |
| `/api/signals`       | GET    | AI-generated trading signals with confidence  |
| `/api/narratives`    | GET    | Dominant market narratives (ETF, AI, DeFi)    |
| `/api/entities`      | GET    | Named entity extraction from news             |
| `/api/factcheck`     | POST   | Verify claims in crypto news                  |
| `/api/clickbait`     | POST   | Score headline quality (0-100)                |
| `/api/ask`           | POST   | Natural language Q&A about crypto             |
| `/api/digest`        | GET    | AI-curated daily news digest                  |
| `/api/origins`       | GET    | Trace news to original sources                |

#### Advanced Analytics

| Endpoint                     | Method | Description                          |
| ---------------------------- | ------ | ------------------------------------ |
| `/api/analytics/anomalies`   | GET    | Unusual pattern detection            |
| `/api/analytics/credibility` | GET    | Source credibility scores            |
| `/api/analytics/headlines`   | GET    | Track headline edits over time       |
| `/api/bitcoin/block-height`  | GET    | Current Bitcoin block height         |

#### Developer Tools

| Endpoint               | Method | Description                    |
| ---------------------- | ------ | ------------------------------ |
| `/api/atom`            | GET    | Atom feed (alt to RSS)         |
| `/api/opml`            | GET    | OPML export for RSS readers    |
| `/api/sse`             | GET    | Server-Sent Events stream      |
| `/api/article?url=`    | GET    | Fetch & summarize any article  |
| `/api/v2/openapi.json` | GET    | OpenAPI 3.1 specification      |
| `/docs/swagger`        | GET    | Interactive Swagger UI         |

See [docs/API.md](docs/API.md) for complete API reference with examples.

---

## AI agents and x402

The site publishes machine-readable discovery files and supports the x402 payment protocol on its premium endpoints.

### Discovery Files

AI agents can discover this API through standard discovery endpoints:

| File               | URL                           | Description                          |
| ------------------ | ----------------------------- | ------------------------------------ |
| **llms.txt**       | `/llms.txt`                   | Quick reference for LLMs             |
| **llms-full.txt**  | `/llms-full.txt`              | Extended documentation with examples |
| **agents.json**    | `/agents.json`                | Machine-readable endpoint catalog    |
| **ai-plugin.json** | `/.well-known/ai-plugin.json` | OpenAI plugin manifest               |
| **mcp.json**       | `/.well-known/mcp.json`       | MCP discovery document               |

### x402 Payment Protocol

This API supports the [x402 payment protocol](https://x402.org) for autonomous micropayments:

| Feature         | Details                                |
| --------------- | -------------------------------------- |
| **Protocol**    | HTTP 402 Payment Required              |
| **Networks**    | Base (mainnet), Base Sepolia (testnet) |
| **Asset**       | USDC                                   |
| **Min Payment** | $0.001 per request                     |
| **Scope**       | `/api/premium/*` (an API key also works) |

### For AI Agent Developers

```typescript
import { wrapAxiosWithPayment, x402Client } from '@x402/axios';
import { registerExactEvmScheme } from '@x402/evm/exact/client';
import axios from 'axios';
import { privateKeyToAccount } from 'viem/accounts';

// Setup wallet
const account = privateKeyToAccount('0xYourPrivateKey');
const client = new x402Client();
registerExactEvmScheme(client, { signer: account });

// Create payment-enabled HTTP client
const api = wrapAxiosWithPayment(axios.create({ baseURL: 'https://crypto-data-aggregator.modelcontextprotocol.name/api' }), client);

// Payments are handled automatically on 402 responses
const response = await api.get('/premium/ai/signals');
```

### Bazaar Discovery

The premium routes declare [x402 Bazaar](https://docs.x402.org/core-concepts/bazaar-discovery-layer) discovery metadata (`src/lib/x402/routes.ts`). With a Bazaar-capable facilitator client you can list resources:

```typescript
import { HTTPFacilitatorClient } from '@x402/core/http';
import { withBazaar } from '@x402/extensions';

const client = withBazaar(
  new HTTPFacilitatorClient({
    url: 'https://x402.org/facilitator',
  })
);

const resources = await client.extensions.discovery.listResources({ type: 'http' });
```

See [docs/X402_INTEGRATION.md](docs/X402_INTEGRATION.md) for complete x402 integration guide.

---

## Data Sources

Data is fetched from public APIs. The main sources are CoinGecko, DeFiLlama and Alternative.me; [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md) lists the others (CryptoCompare, Blockchain.com, Messari, CoinGlass, GoPlus Labs, Etherscan, Mempool.space and Blockstream). No upstream key is required for basic usage, but unauthenticated CoinGecko requests are rate limited.

**How upstream calls are made.** CoinGecko goes through one client (`src/lib/market-data.ts`, key header, rate-limit backoff, last good value). Binance, Bybit, Kraken and DefiLlama go through one fetch helper (`src/lib/upstream-fetch.ts`): 10 s timeout, up to 2 retries with exponential backoff, `Retry-After` respected (a short wait is slept through, a long one fails fast and is remembered), and a typed `UpstreamUnavailableError` that routes turn into 503 with `Retry-After`. Two tests (`coingecko-single-client`, `exchange-hosts-single-client`) fail when a file calls those hosts with a bare `fetch`. Hosts not yet on the helper: Etherscan, Alternative.me, Mempool.space, Blockstream, CoinGlass, Messari, CoinCap, CryptoCompare, Coinbase, CoinPaprika, Blockchain.com, OKX, KuCoin, dYdX, Deribit and Hyperliquid.

**Binance and Bybit region note.** Binance and Bybit answer HTTP 451 (or 403) to US-hosted addresses, which includes Google Cloud Run in `us-central1`. The helper recognises this, does not retry, and remembers it for ten minutes. Where another source serves the same data the code falls back: candles and 24h tickers (TradingView history and quotes, the datafeed, backtesting) fall back from Binance to Kraken (USD pairs instead of USDT, the 720 most recent candles, 24h change measured from the 00:00 UTC open, no 3m, 3d or 1M intervals), and perpetual funding and open interest fall back from Binance futures to Bybit. The multi-exchange order book, arbitrage and funding views drop the blocked venue and show the others. Connecting or syncing a Binance or Bybit account has no alternative, so `/api/exchanges` answers 503 with `error: "upstream_region_restricted"` and a message that names the restriction. Run the app from a non-US region if you need those venues.

### CoinGecko

| Data Type    | Endpoint                   | Rate Limit      |
| ------------ | -------------------------- | --------------- |
| Coin Prices  | `/coins/markets`           | 10-50 calls/min |
| Coin Details | `/coins/{id}`              | 10-50 calls/min |
| Historical   | `/coins/{id}/market_chart` | 10-50 calls/min |
| OHLC         | `/coins/{id}/ohlc`         | 10-50 calls/min |
| Search       | `/search`                  | 10-50 calls/min |
| Trending     | `/search/trending`         | 10-50 calls/min |
| Categories   | `/coins/categories`        | 10-50 calls/min |
| Exchanges    | `/exchanges`               | 10-50 calls/min |

### DeFiLlama

| Data Type | Endpoint          | Rate Limit |
| --------- | ----------------- | ---------- |
| Protocols | `/protocols`      | Unlimited (429s are answered with 503 and `Retry-After`) |
| TVL       | `/tvl/{protocol}` | Unlimited  |
| Chains    | `/chains`         | Unlimited  |

### Alternative.me

| Data Type    | Endpoint | Rate Limit |
| ------------ | -------- | ---------- |
| Fear & Greed | `/fng/`  | Unlimited  |

---

## Command Palette

Open the command palette with `Cmd+K` / `Ctrl+K` (or `/`). The commands are defined in `src/components/CommandPalette.tsx`.

| Group      | Commands                                                                                                  |
| ---------- | --------------------------------------------------------------------------------------------------------- |
| Navigation | Home, Markets, DeFi Dashboard, Trending, Top Movers, Bitcoin / Ethereum / NFT / Regulation news, News Sources, Topics, About |
| Search     | Search Bitcoin, Ethereum, DeFi or ETF news                                                                |
| Actions    | Toggle Dark Mode, Open GitHub Repository, View API Documentation, Share this site, View Bookmarks, Clear Local Storage |

Type any coin or topic to search.

---

## Keyboard Shortcuts

Shortcuts are defined in `src/components/KeyboardShortcuts.tsx`. Press `?` in the app to see the list.

### Navigation

| Key       | Action                    |
| --------- | ------------------------- |
| `j` / `k` | Next / previous article   |
| `Enter`   | Open article              |
| `Esc`     | Close dialog              |

### Go to (`g` then a key)

| Keys  | Destination |
| ----- | ----------- |
| `g h` | Home        |
| `g t` | Trending    |
| `g s` | Sources     |
| `g b` | Bookmarks   |
| `g r` | Reader      |
| `g w` | Watchlist   |
| `g p` | Portfolio   |
| `g c` | Compare     |
| `g ,` | Settings    |

### Actions

| Key              | Action                          |
| ---------------- | ------------------------------- |
| `/` or `Cmd+K`   | Open search                     |
| `d`              | Toggle dark mode                |
| `w`              | Toggle watchlist (coin page)    |
| `a`              | Add price alert (coin page)     |
| `?`              | Show shortcuts                  |

---

## Progressive Web App (PWA)

Install Crypto Data Aggregator as an app on any device!

### Features

| Feature             | Description                            |
| ------------------- | -------------------------------------- |
| **Installable**  | Add to home screen on mobile & desktop |
| **Offline Mode** | Browse cached data without internet    |
| **Fast Loading** | Aggressive caching strategies          |
| **Auto Updates** | Seamless background updates            |

### Install

**Desktop (Chrome/Edge):**

1. Click the install icon in the address bar
2. Or use Menu → "Install Crypto Data Aggregator"

**Mobile:**

1. Open in Safari (iOS) or Chrome (Android)
2. Tap "Add to Home Screen"

---

## MCP servers

There are two MCP servers for this project.

### Hosted gateway (10 market tools)

The gateway at `https://modelcontextprotocol.name/mcp/crypto-data-aggregator` speaks [MCP Streamable HTTP](https://modelcontextprotocol.io/specification/2025-03-26/basic/transports#streamable-http), so no local install is needed. It is run by the [modelcontextprotocol.name](https://modelcontextprotocol.name) gateway, not by code in this repository, and it depends on upstream market-data providers, so a tool call can return an upstream error such as HTTP 429.

Claude Code:

```bash
claude mcp add --transport http crypto-data-aggregator https://modelcontextprotocol.name/mcp/crypto-data-aggregator
```

Other MCP clients (Claude Desktop, Cursor and others that support remote servers), add to the client configuration:

```json
{
  "mcpServers": {
    "crypto-data-aggregator": {
      "type": "http",
      "url": "https://modelcontextprotocol.name/mcp/crypto-data-aggregator"
    }
  }
}
```

Tools (10):

| Tool | Description |
|------|-------------|
| `get_price` | Get crypto prices |
| `get_market_overview` | Market overview |
| `get_trending` | Trending coins |
| `search_coins` | Search coins |
| `get_coin_detail` | Coin details |
| `get_global_stats` | Global stats |
| `get_defi_protocols` | DeFi protocols |
| `get_protocol_detail` | Protocol detail |
| `get_chain_tvl` | Chain TVL |
| `get_fear_greed_index` | Fear & Greed Index |

### Example Requests

**Get crypto prices:**
```bash
curl -X POST https://modelcontextprotocol.name/mcp/crypto-data-aggregator \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_price","arguments":{"ids":"bitcoin,ethereum,solana","vs_currencies":"usd"}}}'
```

**Market overview:**
```bash
curl -X POST https://modelcontextprotocol.name/mcp/crypto-data-aggregator \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_market_overview","arguments":{"limit":20}}}'
```

**Trending coins:**
```bash
curl -X POST https://modelcontextprotocol.name/mcp/crypto-data-aggregator \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_trending","arguments":{}}}'
```

### List All Tools

```bash
curl -X POST https://modelcontextprotocol.name/mcp/crypto-data-aggregator \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

### Local news server (14 tools)

The [`mcp/`](mcp/) directory contains a separate stdio MCP server for crypto news. It calls this site's API (set `API_BASE` to point it at another deployment).

```bash
cd mcp && npm install
node index.js          # stdio, for Claude Desktop and similar clients
node index.js --http   # HTTP/SSE mode
```

Tools: `get_crypto_news`, `search_crypto_news`, `get_defi_news`, `get_bitcoin_news`, `get_breaking_news`, `get_news_sources`, `get_api_health`, `get_trending_topics`, `get_crypto_stats`, `analyze_news`, `get_archive`, `get_archive_stats`, `find_original_sources`, `get_portfolio_news`.

The full MCP catalog is at [modelcontextprotocol.name](https://modelcontextprotocol.name).

---

## Deployment

### One-Click Deploy

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fnirholas%2Fcrypto-data-aggregator)

### Docker

```bash
# Build and run
docker build -t crypto-data-aggregator .
docker run -p 3000:3000 crypto-data-aggregator
```

### Production deployment of the hosted site

The hosted app runs on Google Cloud Run and is served through a Cloudflare Worker proxy; the exact command and rollback steps are in [docs/guides/docs-deployment.md](docs/guides/docs-deployment.md). The repository does not use GitHub Actions.

### Manual Deployment

```bash
# Install dependencies
npm install

# Build for production
npm run build

# Start production server
npm start
```

---

## Environment Variables

| Variable                   | Required | Description                                                      |
| -------------------------- | -------- | ---------------------------------------------------------------- |
| **Authentication**         |          |                                                                  |
| `AUTH_SECRET`              | Yes*     | Secret for signing session tokens (at least 32 random bytes; `JWT_SECRET` is also read) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`   | No | Google OAuth                                   |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`   | No | GitHub OAuth                                   |
| `DISCORD_CLIENT_ID` / `DISCORD_CLIENT_SECRET` | No | Discord OAuth                                  |
| `TWITTER_CLIENT_ID` / `TWITTER_CLIENT_SECRET` | No | Twitter OAuth                                  |
| **Market data**            |          |                                                                  |
| `COINGECKO_API_KEY`        | No       | CoinGecko Demo plan key, sent as `x-cg-demo-api-key` to `api.coingecko.com`. Strongly recommended: anonymous requests are rate limited |
| `COINGECKO_PRO_API_KEY`    | No       | CoinGecko paid plan key, sent as `x-cg-pro-api-key` to `pro-api.coingecko.com`. Wins over the demo key |
| `COINGECKO_API_BASE_URL`   | No       | Send CoinGecko requests to this base URL (for example `https://host/api/v3`) instead of the public or pro host. Used to point a build at a proxy or a local test server |
| **Email**                  |          |                                                                  |
| `RESEND_API_KEY`           | No       | Resend API key for email                                         |
| **AI providers**           |          |                                                                  |
| `OPENAI_API_KEY`           | No       | OpenAI                                                           |
| `ANTHROPIC_API_KEY`        | No       | Anthropic                                                        |
| `GROQ_API_KEY`             | No       | Groq (needed by `/api/sentiment` and several AI features)        |
| `OPENROUTER_API_KEY`       | No       | OpenRouter                                                       |
| **Storage**                |          |                                                                  |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | No | Upstash Redis (memory fallback without it)  |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | No | Key-value store that backs API keys                 |
| `EXCHANGE_ENCRYPTION_KEY`  | No       | Encrypts exchange credentials for portfolio sync                 |
| **On-chain**               |          |                                                                  |
| `ETHERSCAN_API_KEY`        | No       | Etherscan explorer data                                          |
| `WHALE_ALERT_API_KEY`      | No       | Whale Alert transactions                                         |
| **x402 payments**          |          |                                                                  |
| `X402_PAYMENT_ADDRESS`     | No       | Address that receives x402 payments (`X402_PAY_TO_ADDRESS` is also read) |
| `X402_NETWORK`             | No       | Payment network                                                  |
| `X402_FACILITATOR_URL`     | No       | Facilitator URL (default `https://x402.org/facilitator`)         |
| **App**                    |          |                                                                  |
| `NEXT_PUBLIC_APP_URL`      | No       | Public base URL of the deployment                                |

*Required only if using authentication features. See `.env.example` for the full list.

Create `.env.local` for local development:

```env
# Required for authentication
AUTH_SECRET=your-random-secret-key

# Optional: For AI features
OPENAI_API_KEY=sk-...

# Optional: For email notifications
RESEND_API_KEY=re_...

# Optional: For Redis caching
UPSTASH_REDIS_REST_URL=https://...
UPSTASH_REDIS_REST_TOKEN=...
```

> **Note:** The web app and the open `/api/market/*` endpoints run without any keys. Keys are only needed for authentication, AI features, email and the v1/v2 API key system.

---

## Tech Stack

| Layer             | Technology                                                                                                                |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------- |
| **Framework**     | [Next.js 16](https://nextjs.org/) with App Router                                                                         |
| **Language**      | [TypeScript 5](https://www.typescriptlang.org/)                                                                           |
| **Styling**       | [Tailwind CSS 4](https://tailwindcss.com/)                                                                                |
| **Data Fetching** | [SWR](https://swr.vercel.app/) with stale-while-revalidate                                                                |
| **Charts**        | [Recharts](https://recharts.org/)                                                                                         |
| **Animations**    | [Framer Motion](https://www.framer.com/motion/)                                                                           |
| **Icons**         | [Lucide React](https://lucide.dev/) + [Heroicons](https://heroicons.com/)                                                 |
| **Testing**       | [Vitest](https://vitest.dev/) + Testing Library (Playwright specs live in `e2e/`)                                         |
| **i18n**          | [next-intl](https://next-intl-docs.vercel.app/) with 18 languages                                                         |
| **Auth**          | Custom session auth (`src/lib/auth.ts`, JWT via jose) with OAuth and magic links                                          |
| **Email**         | [Resend](https://resend.com/) for transactional email                                                                     |
| **Storage**       | [Upstash Redis](https://upstash.com/) with memory fallback                                                                |
| **APIs**          | [CoinGecko](https://www.coingecko.com/) • [DeFiLlama](https://defillama.com/) • [Alternative.me](https://alternative.me/) • [Whale Alert](https://whale-alert.io/) |

### Supported Languages

English • Español • Français • Deutsch • Italiano • Português • Nederlands • Polski • Русский • Türkçe • العربية • 日本語 • 한국어 • 简体中文 • 繁體中文 • Tiếng Việt • ไทย • Indonesia

---

## Caching & Performance

Multi-layer caching strategy for optimal performance and API efficiency.

### Caching Layers

| Layer             | TTL          | Purpose                            |
| ----------------- | ------------ | ---------------------------------- |
| **Memory Cache**  | 30s-5min     | Server-side request deduplication  |
| **SWR Cache**     | Configurable | Client-side stale-while-revalidate |
| **ISR**           | 60s          | Incremental Static Regeneration    |
| **Browser Cache** | Varies       | HTTP cache headers                 |

### Cache TTL by Data Type

| Data Type       | TTL        | Reason                |
| --------------- | ---------- | --------------------- |
| Coin Prices     | 30 seconds | Real-time market data |
| Coin List       | 5 minutes  | Rarely changes        |
| Historical Data | 10 minutes | Immutable past data   |
| DeFi TVL        | 2 minutes  | Updates frequently    |
| Fear & Greed    | 5 minutes  | Daily updates         |
| Categories      | 1 hour     | Rarely changes        |
| Exchanges       | 5 minutes  | Volume updates        |

### Performance Features

- **Request Deduplication**: Multiple simultaneous requests share one API call
- **Stale-While-Revalidate**: Show cached data while fetching fresh
- **Incremental Static Regeneration**: Pages rebuild on-demand
- **Code Splitting**: Load only what's needed

---

## Project Structure

```
crypto-data-aggregator/
├── src/
│   ├── app/                    # Next.js App Router pages
│   │   ├── api/                # 140+ route handlers
│   │   │   ├── market/         # Market data endpoints
│   │   │   ├── v1/             # v1 API (deprecated, API key)
│   │   │   ├── v2/             # v2 API (API key)
│   │   │   ├── premium/        # Key or x402 features (AI, whales, screeners)
│   │   │   ├── auth/           # OAuth & magic links
│   │   │   ├── exchanges/      # Exchange sync
│   │   │   └── webhooks/       # Webhook management
│   │   ├── coin/[coinId]/      # Coin detail pages
│   │   ├── compare/            # Coin comparison
│   │   ├── correlation/        # Correlation matrix
│   │   ├── defi/               # DeFi dashboard
│   │   ├── gas/                # Gas tracker
│   │   ├── heatmap/            # Market heatmap
│   │   ├── liquidations/       # Liquidation feed
│   │   ├── markets/            # Market listings
│   │   ├── portfolio/          # Portfolio tracker
│   │   ├── screener/           # Advanced screener
│   │   ├── sentiment/          # Sentiment analysis
│   │   ├── volatility/         # Volatility analysis
│   │   └── watchlist/          # User watchlist
│   ├── components/             # 100+ React components
│   │   ├── portfolio/          # Portfolio components
│   │   ├── watchlist/          # Watchlist components
│   │   ├── alerts/             # Alert components
│   │   ├── auth/               # Auth UI components
│   │   └── ...                 # Shared components
│   └── lib/                    # 70+ utility modules
│       ├── market-data.ts      # CoinGecko API client
│       ├── cache.ts            # Memory caching layer
│       ├── storage.ts          # Redis/memory storage
│       ├── auth.ts             # Authentication logic
│       ├── email.ts            # Resend email service
│       ├── exchange-sync.ts    # Exchange API integrations
│       └── x402.ts             # x402 micropayments
├── sdk/                        # Official SDKs
│   ├── python/                 # Python SDK
│   ├── typescript/             # TypeScript SDK
│   ├── react/                  # React hooks & components
│   ├── go/                     # Go SDK
│   ├── php/                    # PHP SDK
│   └── javascript/             # Browser/Node.js SDK
├── cli/                        # Command line tool
├── mcp/                        # MCP server for AI agents
├── extension/                  # Chrome browser extension
├── raycast/                    # Raycast extension
├── widget/                     # Embeddable widgets
├── examples/                   # Integration examples
├── chatgpt/                    # ChatGPT plugin
├── docs/                       # Documentation
├── public/                     # Static assets & PWA files
└── scripts/                    # Build & setup scripts
```

---

## Documentation

| Document                                     | Description                                   |
| -------------------------------------------- | --------------------------------------------- |
| [Documentation Index](docs/README.md)        | Full documentation overview                   |
| [API Reference](docs/API.md)                 | Complete endpoint documentation with examples |
| [Architecture](docs/ARCHITECTURE.md)         | System design, data flow & caching strategy   |
| [Tech Stack](docs/TECH_STACK.md)             | Technologies, libraries & tools               |
| [Components](docs/COMPONENTS.md)             | UI component library & usage                  |
| [Data Sources](docs/DATA_SOURCES.md)         | External APIs & caching strategies            |
| [Development](docs/DEVELOPMENT.md)           | Local setup, debugging & workflow             |
| [Testing](docs/TESTING.md)                   | Vitest setup, mocking & coverage              |
| [Deployment](docs/DEPLOYMENT.md)             | Vercel, Railway, Docker, self-hosting         |
| [Performance](docs/PERFORMANCE.md)           | Optimization strategies & monitoring          |
| [Security](docs/SECURITY.md)                 | Security practices & hardening                |
| [Authentication](docs/AUTHENTICATION.md)     | OAuth, magic links & session management       |
| [PWA Guide](docs/PWA.md)                     | Progressive Web App features                  |
| [x402 Integration](docs/X402_INTEGRATION.md) | Micropayments & API monetization              |
| [AI Agents](docs/AI_AGENTS.md)               | MCP server & AI integrations                  |
| [Troubleshooting](docs/TROUBLESHOOTING.md)   | Common issues & solutions                     |
| [Changelog](docs/CHANGELOG.md)               | Version history & upgrades                    |

### Integration Examples

| Example                            | Description                          |
| ---------------------------------- | ------------------------------------ |
| [Discord Bot](examples/discord-bot.js)      | Discord bot for crypto updates       |
| [Slack Bot](examples/slack-bot.js)          | Slack integration for news           |
| [Telegram Bot](examples/telegram-bot.py)    | Telegram bot with Python             |
| [Telegram Digest](examples/telegram-digest.py) | Daily digest bot                    |
| [LangChain Tool](examples/langchain-tool.py)| LangChain integration for AI agents  |
| [x402 Payment](examples/x402-payment.py)    | x402 micropayment example            |
| [Real-time Stream](examples/realtime-stream.js) | WebSocket streaming client       |
| [API Key Usage](examples/api-key-usage.js)  | API key authentication example       |

---

## Development

```bash
# Install dependencies
npm install

# Start development server
npm run dev

# Run tests once
npm run test:run

# Run tests with UI
npm run test:ui

# Type checking
npm run typecheck

# Linting
npm run lint

# Format code
npm run format

# Run all checks
npm run check-all
```

---

## Contributing

Contributions are welcome! See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines.

```bash
# Fork the repository
# Create a feature branch
git checkout -b feature/amazing-feature

# Commit changes
git commit -m 'Add amazing feature'

# Push to branch
git push origin feature/amazing-feature

# Open a Pull Request
```

---

## FAQ

**What is Crypto Data Aggregator?**
A Next.js web app and REST API that shows real-time cryptocurrency prices, DeFi analytics, crypto news, sentiment, portfolio tracking and price alerts, with MCP servers for AI agents. The hosted app is at https://crypto-data-aggregator.modelcontextprotocol.name.

**Is it free?**
Browsing the web app and the `/api/market/*` endpoints needs no account or key. The `/api/v1` and `/api/v2` endpoints need an API key; the free tier is 100 requests per day and 10 per minute. Pro is $29 per month and Enterprise is $99 per month (see [Access and pricing](#access-and-pricing)).

**Do I need an API key?**
Only for `/api/v1/*` and `/api/v2/*` (except `/api/v2`, `/api/v2/health`, `/api/v2/openapi.json` and the GraphQL schema). Get a free key with `POST /api/register`. `/api/premium/*` accepts an API key or an x402 payment.

**Can AI agents pay per request?**
Yes. `/api/premium/*` supports the x402 protocol with USDC on Base, from $0.001 per request. See [AI agents and x402](#ai-agents-and-x402).

**How do I add the MCP server to Claude Code?**
Run `claude mcp add --transport http crypto-data-aggregator https://modelcontextprotocol.name/mcp/crypto-data-aggregator`. See [MCP servers](#mcp-servers) for other clients and for the local news server.

**Where does the data come from?**
Mainly CoinGecko, DeFiLlama and Alternative.me, plus the other sources listed in [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md). Upstream providers rate limit anonymous traffic. Set `COINGECKO_API_KEY` (Demo plan) or `COINGECKO_PRO_API_KEY` to send a key. When the upstream is limited, the data routes (`/api/market/*`, `/api/v1/defi`, `/api/v1/export`, `/api/v2/*` and the rest) serve the last good value if they have one, otherwise they answer HTTP 503 with a `Retry-After` header. Binance and Bybit refuse US-hosted servers (HTTP 451), so the Binance legs fall back to Kraken and Bybit or are dropped; see the region note under Data Sources.

**Can I self-host it?**
Yes, for evaluation and development: `npm install && npm run dev` (Node.js 22.20+ or 24.5+), or the included `Dockerfile`. See [Deployment](#deployment) and the [license](#license).

**Which languages does the UI support?**
18 locales, selectable under `/{locale}` routes.

**What license is it under?**
Proprietary, all rights reserved. See [LICENSE](LICENSE).

---

## License

The source code is proprietary and all rights reserved; see [LICENSE](LICENSE) for the terms. It is not released under an open-source license. The hosted site and API are available under the access rules above.

---

<p align="center">
  <br>
  ⭐ <b>Found this useful? Give it a star!</b> ⭐<br>
  <sub>It helps others discover this project</sub><br><br>
  <a href="https://github.com/nirholas/crypto-data-aggregator/stargazers">
    <img src="https://img.shields.io/github/stars/nirholas/crypto-data-aggregator?style=social" alt="Star on GitHub">
  </a>
</p>

<p align="center">
  <a href="https://github.com/nirholas/crypto-data-aggregator/stargazers">⭐ Star</a> •
  <a href="https://github.com/nirholas/crypto-data-aggregator/issues">🐛 Report Bug</a> •
  <a href="https://github.com/nirholas/crypto-data-aggregator/discussions">💬 Discussions</a>
</p>


---

## Star History

[![Star History Chart](https://api.star-history.com/svg?repos=nirholas/crypto-data-aggregator&type=Date)](https://star-history.com/#nirholas/crypto-data-aggregator&Date)

## Live app and docs site

Live app: **https://crypto-data-aggregator.modelcontextprotocol.name** · Full documentation site: **https://crypto-data-aggregator-docs.modelcontextprotocol.name/** (deployment steps in [docs/guides/docs-deployment.md](docs/guides/docs-deployment.md)).

- [Getting started](docs/getting-started.md) covers install and first run.
- [Examples](docs/examples.md) has copy-paste snippets.

<!-- three.ws:growth -->
## Support the project

If crypto-data-aggregator saves you time, **[star it on GitHub](https://github.com/nirholas/crypto-data-aggregator)**. Stars are how other developers and AI agents find the repositories worth trusting, and they cost you one click.

Know someone who would use it? [Post on X](https://twitter.com/intent/tweet?text=crypto-data-aggregator%3A%20Real-time%20cryptocurrency%20market%20data%20aggregator&url=https%3A%2F%2Fgithub.com%2Fnirholas%2Fcrypto-data-aggregator) · [Share on Bluesky](https://bsky.app/intent/compose?text=crypto-data-aggregator%3A%20Real-time%20cryptocurrency%20market%20data%20aggregator%20https%3A%2F%2Fgithub.com%2Fnirholas%2Fcrypto-data-aggregator) · [Share on LinkedIn](https://www.linkedin.com/sharing/share-offsite/?url=https%3A%2F%2Fgithub.com%2Fnirholas%2Fcrypto-data-aggregator) · [Submit to Hacker News](https://news.ycombinator.com/submitlink?u=https%3A%2F%2Fgithub.com%2Fnirholas%2Fcrypto-data-aggregator&t=crypto-data-aggregator%3A%20Real-time%20cryptocurrency%20market%20data%20aggregator) · [Share on Reddit](https://www.reddit.com/submit?url=https%3A%2F%2Fgithub.com%2Fnirholas%2Fcrypto-data-aggregator&title=crypto-data-aggregator%3A%20Real-time%20cryptocurrency%20market%20data%20aggregator)

## Built for AI agents too

Coding agents and LLM tooling can read this repo directly: [AGENTS.md](./AGENTS.md), [llms.txt](./llms.txt), [llms-full.txt](./llms-full.txt). Point an agent at `https://github.com/nirholas/crypto-data-aggregator` and it has the context it needs.

## More from the same author

- [All repositories by nirholas](https://github.com/nirholas/nirholas#readme): the full catalog, grouped by topic
- [three.ws](https://three.ws): the platform for 3D AI agents with Solana wallets, a skill marketplace and x402 payments
- Questions or ideas: [open an issue](https://github.com/nirholas/crypto-data-aggregator/issues) or [start a discussion](https://github.com/nirholas/crypto-data-aggregator/discussions)

## Contributors

[![Contributors](https://contrib.rocks/image?repo=nirholas/crypto-data-aggregator)](https://github.com/nirholas/crypto-data-aggregator/graphs/contributors)

<!-- /three.ws:growth -->

<!-- nirholas:watermark -->

---

<p align="center">
  Built by <a href="https://github.com/nirholas"><b>nirholas</b></a> · <a href="https://x.com/nichxbt">@nichxbt</a> · <a href="https://github.com/nirholas">github.com/nirholas</a>
</p>

<!-- /nirholas:watermark -->
