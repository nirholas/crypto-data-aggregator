# Deployment

How Crypto Data Aggregator is built and deployed. Production for this repository runs on Google Cloud Run behind a Cloudflare Worker, and the documentation site runs on Cloudflare Pages. The same image runs anywhere Docker runs.

| Surface | Host | URL |
|---------|------|-----|
| Web app and API | Cloud Run service `crypto-data-aggregator`, project `aerial-vehicle-466722-p5`, `us-central1` | https://crypto-data-aggregator.modelcontextprotocol.name |
| Documentation site | Cloudflare Pages project `crypto-data-aggregator-docs` | https://crypto-data-aggregator-docs.modelcontextprotocol.name |

## Build the image

`next.config.js` sets `output: 'standalone'`, and the repository `Dockerfile` builds that bundle on Node 24 (Alpine), runs it as a non-root user and starts `node server.js`. The container listens on `PORT` (3000 by default) and exposes `/api/health` for its health check.

```bash
docker build -t crypto-data-aggregator .
docker run -p 3000:3000 crypto-data-aggregator
curl -s http://localhost:3000/api/health
```

`docker compose up` builds the same image and publishes port 3000. The `with-cache` profile adds a Redis container.

## Deploy to Cloud Run

Cloud Build uses the `Dockerfile`. Run from the repository root with an account that can deploy to the project:

```bash
gcloud run deploy crypto-data-aggregator --source . --region us-central1 \
  --project aerial-vehicle-466722-p5 --allow-unauthenticated --memory 1Gi --port 8080 \
  --set-env-vars NEXT_PUBLIC_APP_URL=https://crypto-data-aggregator.modelcontextprotocol.name
```

`--set-env-vars` replaces the whole environment of the service. To add or change a single variable on an existing service, use `--update-env-vars` instead:

```bash
gcloud run services update crypto-data-aggregator --region us-central1 \
  --project aerial-vehicle-466722-p5 --update-env-vars COINGECKO_API_KEY=...
```

Roll back with `gcloud run services update-traffic crypto-data-aggregator --to-revisions=<revision>=100`.

## Environment variables

Every variable is documented in `.env.example`. All of them are optional for a first run. The ones that change behaviour most:

| Variable | Effect when set |
|----------|-----------------|
| `COINGECKO_API_KEY` | Sends the CoinGecko demo key to `api.coingecko.com` (`x-cg-demo-api-key`) |
| `COINGECKO_PRO_API_KEY` | Sends the CoinGecko pro key to `pro-api.coingecko.com` (`x-cg-pro-api-key`); wins when both keys are set |
| `GROQ_API_KEY` | Enables the AI endpoints (`/api/sentiment`, `/api/signals` and the AI pages). Without it they answer 503 with a body naming the missing key |
| `X402_PAY_TO_ADDRESS`, `X402_NETWORK`, `X402_FACILITATOR_URL` | Configure the x402 payment gate for paid routes |
| `NEXT_PUBLIC_APP_URL` | Public origin used for canonical URLs and metadata |

Without a CoinGecko key the market routes call the public keyless API, which rate limits. When CoinGecko answers 429 the market routes serve the last good value if they have one, and otherwise answer 503 with `Retry-After`.

## Real-time WebSocket server

`ws-server.js` is a standalone Node server (default port 8080) with `/health` and `/stats` endpoints. `railway.json` defines it as a Railway service (`node ws-server.js`, health check `/health`). It reads `NEWS_API` for the upstream API origin, which defaults to the production URL above. To run it anywhere else: `PORT=8080 node ws-server.js`.

## Documentation site

The docs are MkDocs Material, built from `docs/` and `mkdocs.yml` into `site/` (not committed) and deployed to Cloudflare Pages by hand. See [docs/guides/docs-deployment.md](docs/guides/docs-deployment.md) for the build, deploy, verify and rollback commands.

## Scheduled jobs

The only cron route in the app is `/api/cron/expire-subscriptions`. `vercel.json` also lists `/api/cron/archive-kv` and `/api/cron/x-sentiment`, which have no route handlers in `src/app/api/cron`, so they would 404 on a host that runs them. On Cloud Run, call the route from Cloud Scheduler if you need it.

## Troubleshooting

- Market endpoints return 503: CoinGecko is rate limiting. Wait for the `Retry-After` interval or set `COINGECKO_API_KEY`.
- AI endpoints return 503: `GROQ_API_KEY` is not set on the server.
- Health check fails after boot: confirm the container listens on the port Cloud Run passes in `PORT` and that `/api/health` answers 200.
