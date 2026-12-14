# Harvest — Crypto Tax Filing & Year-End Solana Tax-Loss Harvesting

**Harvest** is a consumer fintech web application built for the **CoinGecko × Superteam "Long Tail: Consumer Apps"** hackathon. It turns messy multi-chain DEX swaps and wallet transfers into a TurboTax-grade **2026 Capital Gains Summary**, identifies **1-click batched tax-loss harvests** on Solana before December 31, and generates **IRS Form 8949 CSV** and **Capital Gains PDF** packets where every line item cites its exact CoinGecko OHLCV timestamp.

---

## Demo & Submission Links

- **Live App (Render):** https://harvest-solana-tax.onrender.com/
- **Demo Video (<= 3 min):** `[Add YouTube / Loom / X link here]`
- **Solana Actions Blink Endpoint:** https://harvest-solana-tax.onrender.com/api/actions/tax-preview (routed via https://harvest-solana-tax.onrender.com/actions.json)

### Screenshots

#### 1. Landing & Interactive Demo CTA
![Harvest Landing & Interactive Demo](docs/screenshots/01-landing.png)

#### 2. Tax-Bill Savings Plan & Method Comparison (FIFO vs LIFO vs HIFO)
![Tax Method Comparison — FIFO vs LIFO vs HIFO](docs/screenshots/02-overview.png)

#### 3. 1-Click Batched Tax-Loss Harvest Queue & Rug Guard
![1-Click Batched Solana Tax-Loss Harvest Queue & Rug Guard](docs/screenshots/03-harvest.png)

#### 4. Form 8949 Audit Trail & CoinGecko Citations
![Form 8949 Audit Trail & CoinGecko Citations](docs/screenshots/04-reports.png)

---

## How CoinGecko API is Used

All CoinGecko calls run **strictly server-side** inside Next.js App Router Route Handlers (`src/lib/coingecko/`) with `x-cg-pro-api-key` never exposed to browser bundles, backed by a `node:sqlite` persistent cache and a single shared WebSocket (`OnchainSimpleTokenPrice` `G1`) with automatic 15-minute idle sleep.

| Feature | CoinGecko Endpoint / Channel | Purpose | Cache TTL |
| :--- | :--- | :--- | :--- |
| **Wallet Balances & Liquidity** | `GET /onchain/wallets/{address}/balances?networks=solana` (and `base` / `eth`) | Live holdings, USD valuations, and pool liquidity | `60s` |
| **Wallet Realized & Unrealized PnL** | `GET /onchain/wallets/{address}/pnl?networks=...` | Per-token average cost basis and unrealized loss screening | `60s` |
| **Solana & EVM Swap History** | `GET /onchain/networks/{network}/wallets/{address}/trades` | Paginated DEX swap history with timestamps & pool addresses | `5m` |
| **Wallet Transfers** | `GET /onchain/networks/{network}/wallets/{address}/transfers` | Incoming/outgoing transfers for complete lot tracking | `5m` |
| **Exact Historical Pricing** | `GET /onchain/networks/{network}/pools/{pool}/ohlcv/{timeframe}` & `/tokens/{token}/ohlcv/{timeframe}` | Exact-timestamp historical pricing for transfers & audit citations | `24h` (SQLite) |
| **Safety & Rug Guard** | `GET /onchain/networks/solana/tokens/{address}?include=top_pools` & `/info` | Enforces pool reserve `>= $10,000` and `gt_score >= 40` plus mint/freeze checks | `5m` |
| **Batch Metadata & FX** | `GET /onchain/networks/{network}/tokens/multi/{addresses}` & `/simple/price` | Token logos and USD → `EUR/GBP/CAD/AUD/NGN` FX rates | `5m` |
| **Live Price Stream** | `wss://stream.coingecko.com/v1` (`OnchainSimpleTokenPrice` `G1`) | 1 shared backend WebSocket fanned out over SSE (`/api/coingecko/stream`) | Live SSE |

---

## How Solana is Used

- **Solana Wallet Integration:** Supports Phantom & Solflare via `@solana/wallet-adapter-react` as well as read-only scanning of any pasted Solana public address.
- **Native + Long-Tail SPL Support:** Normalizes native SOL (`11111111111111111111111111111111`) alongside SPL memecoins, DeFi tokens, and Solana tokenized equities (`NVDAx`), while automatically protecting a `0.05 SOL` gas reserve.
- **1-Click Batched Tax-Loss Harvesting:** Builds ready-to-sign swaps via **Jupiter Swap API v2** (`/swap/v2/order` & `/swap/v2/execute`) into `USDC` (or `USDT`, `jitoSOL`, `mSOL`) so users can lock in realized losses in a single signing flow.
- **"Before You Sell" Solana Blink:** `public/actions.json` + `/api/actions/tax-preview` exposes a Solana Actions v2.2 Blink previewing realized tax gain/loss before selling, with a 1-click **"Harvest Loss to USDC"** action.

---

## Local Setup

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Configure environment variables:**
   Copy `.env.example` to `.env.local` and fill in your server-side API keys:
   ```bash
   cp .env.example .env.local
   ```
   - `COINGECKO_PRO_API_KEY`: Your CoinGecko Analyst / Pro API key (server-only, **never** `NEXT_PUBLIC_`)
   - `JUPITER_API_KEY`: Optional free Jupiter Swap v2 key from `https://portal.jup.ag` (falls back gracefully to CoinGecko spot estimates & Demo Mode simulation if omitted)
   - `SOLANA_MAINNET_RPC_URL` / `NEXT_PUBLIC_SOLANA_RPC_URL`: Solana mainnet RPC URL
   - `NEXT_PUBLIC_APP_URL`: App base URL (`http://localhost:3000` locally, or your Render URL in production)
3. **Run tests & verify live CoinGecko connectivity:**
   ```bash
   npm run test
   npm run verify:live
   ```
4. **Start the development server:**
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000` and click **"Try Live Interactive Demo"** or paste/connect any Solana wallet.

---

## Deploying to Render

This repository includes `render.yaml` and `.node-version` (`22.14.0`):

1. Connect your GitHub repository in Render as a **Web Service** (or use `render.yaml` Blueprint).
2. Set `COINGECKO_PRO_API_KEY`, `NEXT_PUBLIC_APP_URL` (your `https://...onrender.com` URL), and optionally `JUPITER_API_KEY` in Render Environment Variables.
3. Build command: `npm install --include=dev --no-audit --no-fund && npm run build`
4. Start command: `npm run start`
5. Health check path: `/api/health` (supports both `GET` and `HEAD` requests)
6. **Zero cold starts (free tier):** Add a free 5-minute UptimeRobot or cron-job.org HTTP(S) monitor pointing at `https://harvest-solana-tax.onrender.com/api/health` (stays within Render's 750 free hours/month and keeps the CoinGecko WebSocket + SQLite cache warm).

---

## Security & Accounting Integrity

- **Pure Deterministic Math:** All `FIFO`, `LIFO`, `HIFO`, 365-day holding-period classification, FX conversion, and harvest eligibility logic lives in deterministic TypeScript (`src/lib/tax/lotEngine.ts`, `src/lib/harvest/eligibility.ts`) covered by Vitest unit tests. No LLM performs arithmetic.
- **Zero Client Key Exposure:** `COINGECKO_PRO_API_KEY` and `JUPITER_API_KEY` are strictly read server-side.
- **Disclaimer:** Harvest provides informational tax estimates and accounting exports powered by CoinGecko market data and is not licensed CPA or legal advice.
