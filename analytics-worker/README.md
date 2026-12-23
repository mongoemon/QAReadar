# QAReadar stats worker

Receives the opt-in usage statistics sent by the app (`src/lib/usage.ts`) and stores them in Cloudflare D1.
What is collected, and why it is safe, is written in [docs/PRIVACY.md](../docs/PRIVACY.md).

| Endpoint | Purpose |
|---|---|
| `POST /e` | One event `{ id, tool, platform, version }`. Stored once per UTC day, id and tool. |
| `GET /stats?days=30` | Summary for the owner. Needs `Authorization: Bearer <STATS_TOKEN>`. |

## Deploy

```bash
cd analytics-worker
npx wrangler d1 create qareadar-stats          # paste the printed database_id into wrangler.toml
npx wrangler d1 execute qareadar-stats --remote --file=schema.sql
npx wrangler secret put STATS_TOKEN            # long random string, only you know it
npx wrangler deploy                            # prints https://qareadar-stats.<account>.workers.dev
```

Then put `https://qareadar-stats.<account>.workers.dev/e` in `endpoint` of `createUsageReporter` in `src/main.ts`
and release. While `endpoint` is empty the app never asks and never sends anything.

Recommended: add a Cloudflare rate-limiting rule on `/e` (for example 60 requests per minute per IP) to blunt abuse.

## Read the numbers

```bash
curl -H "Authorization: Bearer $STATS_TOKEN" "https://qareadar-stats.<account>.workers.dev/stats?days=30"
```

Returns `uniqueUsers`, and `perDay`, `perTool`, `perPlatform`, `perVersion` (each with `users`; `perTool` also `opens`).

## Test

`npx vitest run analytics-worker` (also part of `npm test`).
