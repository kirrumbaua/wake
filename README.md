# Wake

**Autonomous 4-stage wallet-to-trader counterparty intelligence agent for Solana.**

- **Live App:** [https://wake-green.vercel.app](https://wake-green.vercel.app)
- **Live Solana Actions Blink:** [https://wake-green.vercel.app/api/actions/unwind](https://wake-green.vercel.app/api/actions/unwind)
- **Source Repository:** [https://github.com/kirrumbaua/wake](https://github.com/kirrumbaua/wake)

Wake runs as a live **Web Agent Console** (with 1-click Phantom/Solflare wallet audit and executable Jupiter Swap v1 unwinds), a headless **CLI agent** (with autonomous watch-mode diff alerts), and a **stdio MCP server** for Claude Desktop, Cursor, or custom agent runtimes. Zero external LLM API keys are required: all verdicts, Jupiter unwind swaps, Solana Actions v2.2.1 Blinks, and Squads v4 unwind proposal drafts are deterministically grounded in live CoinGecko API and Solana Mainnet RPC telemetry.

Data via CoinGecko API and Solana Mainnet RPC.

## Screenshots

| Console & Counterparty Trail | 7-Day Holder Velocity & DEX Exit Liquidity |
|---|---|
| ![Wake Console and Counterparty Trail](docs/screenshots/01_console_counterparty_trail.png) | ![Wake Holder Velocity and DEX Depth](docs/screenshots/02_holder_velocity_dex_depth.png) |

| Jupiter Swap v1 Split-Tranche Unwind Simulation | Deterministic Policy Sliders & Squads v4 Proposal |
|---|---|
| ![Wake Jupiter Split-Tranche Unwind Simulation](docs/screenshots/03_jupiter_split_tranche_unwind.png) | ![Wake Deterministic Policy and Squads v4 Proposal](docs/screenshots/04_policy_squads_v4.png) |

## How the 4-Stage Audit Pipeline Works

1. **Stage 1 (Target Wallet & Mainnet Telemetry):** Fetches `/onchain/wallets/{address}/balances?networks=solana`, `/onchain/wallets/{address}/pnl?networks=solana`, and live Solana Mainnet RPC `getEpochInfo()` (`@solana/web3.js`). Filters stablecoins and dust to prioritize volatile SPL exposure.
2. **Stage 2 (Top Traders, Liquidity Depth & Insights):** For each audited volatile holding, queries `/onchain/networks/solana/tokens/{mint}/top_traders` (with automatic fallback to `/top_holders` if a legacy mint returns HTTP 404), `/top_holders`, `/holders_chart?days=7`, `/pools` (`reserve_in_usd` exit impact), and `/insights`.
3. **Stage 3 (Top Trader Wallet Audit):** Checks each top profitable trader's **own** `/onchain/wallets/{whale}/pnl?networks=solana`, `/balances?networks=solana`, and `/onchain/networks/solana/wallets/{whale}/trades` to determine whether profitable traders sharing your exact positions are `EXITED`, `TRIMMING`, `HOLDING`, or `ACCUMULATING`.
4. **Stage 4 (Deterministic Policy & Solana Unwind Actions):** Evaluates configurable thresholds (whale exit ratio, top-10 concentration, DEX pool impact, 7-day holder bleed), emits a grounded verdict (`HOLD`, `WATCH`, `TRIM`, `UNWIND`) with full endpoint-by-endpoint trace provenance, and arms an executable Jupiter Swap v1 mainnet unwind (with Solana Mainnet RPC simulation fallback), a Solana Actions v2.2.1 Blink (`/api/actions/unwind`, `/actions.json`), and a deterministic Squads v4 multisig unwind proposal JSON stamped with a SHA-256 audit hash.

## Quickstart

### 1. Install & Configure

```bash
npm install
cp .env.example .env.local
# Add your CoinGecko Pro / Analyst key to .env.local:
# COINGECKO_API_KEY=CG-...
```

### 2. Run the Web Agent Console

```bash
npm run dev
# Open http://localhost:3000
```

### 3. Run the Headless Autonomous CLI Agent

```bash
# Single 4-stage audit on any Solana wallet
npm run agent -- --wallet 4GQeEya6ZTwvXre4Br6ZfDyfe2WQMkcDz2QbkJZazVqS

# Autonomous 60-second watch loop + Squads v4 proposal JSON export
npm run agent -- --wallet 4GQeEya6ZTwvXre4Br6ZfDyfe2WQMkcDz2QbkJZazVqS --watch 60 --squads-out ./squads-proposal.json

# Machine-readable JSON output
npm run agent -- --wallet 8sLbNZoA1cfnvMJLPfp98ZLAnFSYCFApfJKMbiXNLwxj --json
```

### 4. Attach the stdio MCP Server (Claude Desktop / Cursor)

Start directly with `npm run mcp`, or add to your MCP client config:

```json
{
  "mcpServers": {
    "wake": {
      "command": "npx",
      "args": ["tsx", "src/mcp/server.ts"],
      "cwd": "/path/to/wake",
      "env": {
        "COINGECKO_API_KEY": "${COINGECKO_API_KEY}"
      }
    }
  }
}
```

Exposed MCP tools:
- `audit_wallet_counterparties`: Full 4-stage audit with trace provenance and armed Solana payloads.
- `inspect_token_whales`: Detailed whale exit audit, 7D holder velocity, and DEX reserves for a mint.
- `build_unwind_proposal`: Deterministic Squads v4 proposal JSON + Solana Blink URL.
- `watch_wallet_diff`: Re-audits live and computes escalation diffs against the previous snapshot.

## Solana Actions & API Routes

- `GET /api/audit?wallet=<SOLANA_ADDRESS>`
- `POST /api/jupiter/unwind` (live Jupiter Swap v1 quote, v0 transaction builder, and Solana Mainnet RPC simulation)
- `POST /api/solana/send` (server-proxied mainnet broadcast for signed unwind swaps)
- `GET /api/health`
- `GET /actions.json` (Solana Actions v2.2.1 manifest)
- `GET | POST | OPTIONS /api/actions/unwind` (Solana Actions v2.2.1 Blink returning a base64 v0 Solana transaction envelope)

## Verification

```bash
npm test
npm run lint
npm run build
```

Built by `kakarot.sh` (`@0xkakarotsh`). Data via CoinGecko API and Solana Mainnet RPC.
