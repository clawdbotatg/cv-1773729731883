# ChainChart V1 — Natural Language On-Chain Analytics

Ask plain English questions about CLAWD token on-chain activity and get AI-rendered charts. $1/query.

## What It Does

ChainChart V1 covers **ERC20 Transfer events only** — burns, transfers, and holder activity for the CLAWD token on Base.

Type a query like:
- "Show daily CLAWD burn volume over the last 30 days"
- "Top 10 CLAWD holders by transfer volume this week"
- "CLAWD transfers per hour for the last 24 hours"

Get back a chart rendered as a PNG.

## Architecture

- **Frontend:** Scaffold-ETH 2 (Next.js) — single-page app
- **AI:** OpenAI API parses natural language → structured chart spec
- **Data:** Alchemy `alchemy_getAssetTransfers` for CLAWD transfer data
- **Charts:** chart.js + node-canvas (with SVG fallback)
- **Cache:** Vercel KV, 15-min TTL keyed by query hash
- **Payment:** $1 flat per chart via x402 (USDC/ETH) or CLAWD burn

### Payment Split
- 80% burned / to ecosystem
- 20% to creator wallet (`0xC99F74bC7c065d8c51BD724Da898d44F775a8a19`)

## Stack

- Scaffold-ETH 2 / Next.js
- Base (Chain ID 8453)
- Alchemy RPC
- OpenAI API (gpt-4o-mini)
- chart.js + chartjs-node-canvas
- Vercel KV (cache + replay protection)

## Setup

```bash
git clone https://github.com/clawdbotatg/cv-1773729731883.git
cd cv-1773729731883
yarn install
```

Copy env:
```bash
cp packages/nextjs/.env.example packages/nextjs/.env.local
# Fill in your API keys
```

Run:
```bash
yarn start
```

## Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `NEXT_PUBLIC_ALCHEMY_API_KEY` | Yes | Alchemy API key |
| `NEXT_PUBLIC_BASE_RPC` | Yes | Base RPC URL |
| `ALCHEMY_BASE_RPC` | Yes | Server-side Alchemy RPC |
| `OPENAI_API_KEY` | Yes | OpenAI API key for inference |
| `KV_REST_API_URL` | Production | Vercel KV URL |
| `KV_REST_API_TOKEN` | Production | Vercel KV token |

## Contracts

None. This is a zero-contract, AI-powered micro-service.

## CLAWD Token

- Address: `0x9f86dB9fc6f7c9408e8Fda3Ff8ce4e78ac7a6b07`
- Chain: Base (8453)

## License

MIT
