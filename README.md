# Wake

**Autonomous 4-stage wallet-to-trader counterparty intelligence agent for Solana.**

- **Live App:** [https://wake-green.vercel.app](https://wake-green.vercel.app)
- **Live Solana Actions Blink:** [https://wake-green.vercel.app/api/actions/unwind](https://wake-green.vercel.app/api/actions/unwind)
- **Source Repository:** [https://github.com/kirrumbaua/wake](https://github.com/kirrumbaua/wake)
- **Demo Video:** [https://x.com/0xkakarotsh/status/2130578718909489615](https://x.com/0xkakarotsh/status/2130578718909489615)

Wake runs as a live **Web Agent Console** (with 1-click Phantom/Solflare wallet audit and executable Jupiter Swap v1 unwinds), a headless **CLI agent** (with autonomous watch-mode diff alerts), and a 5-tool **stdio MCP server** for Claude Desktop, Cursor, or custom agent runtimes. All verdicts, market-maker filtering, rotation traces, Jupiter unwind swaps, Solana Actions v2.2.1 Blinks, and Squads v4 proposal drafts are deterministically grounded in live CoinGecko API and Solana Mainnet RPC telemetry.

[Data provided by CoinGecko](https://www.coingecko.com/en/api) and Solana Mainnet RPC.

## Screenshots

| Console & Counterparty Trail | 7-Day Holder Velocity & DEX Exit Liquidity |
|---|---|
| ![Wake Console and Counterparty Trail](docs/screenshots/01_console_counterparty_trail.png) | ![Wake Holder Velocity and DEX Depth](docs/screenshots/02_holder_velocity_dex_depth.png) |

| Jupiter Swap v1 Split-Tranche Unwind Simulation | Policy Rules & Squads v4 Proposal |
|---|---|
| ![Wake Jupiter Split-Tranche Unwind Simulation](docs/screenshots/03_jupiter_split_tranche_unwind.png) | ![Wake Deterministic Policy and Squads v4 Proposal](docs/screenshots/04_policy_squads_v4.png) |

## How Coingecko API is used

Every score, chart, trader dossier, hypothesis check, and rotation trace pulls directly from 8 CoinGecko Pro & Onchain API endpoints (`server-side`, `CLI`, and `stdio MCP`):

1. `/onchain/wallets/{address}/balances?networks=solana` and `/onchain/wallets/{address}/pnl?networks=solana`: discovers the target wallet's live balances, USD exposure, and lifetime PnL while excluding stablecoins and dust.
2. `/onchain/networks/solana/tokens/{mint}/top_traders` (with automatic fallback to `/top_holders`): identifies top profitable traders per volatile SPL holding and filters out high-frequency market makers (`MARKET_MAKER` classification) so bot churn never triggers false unwind alarms.
3. `/onchain/networks/solana/tokens/{mint}/top_holders` and `/holders_chart?days=7`: strips known LP pools and CEX vaults to measure true non-LP top-10 holder concentration alongside 7-day holder velocity.
4. `/onchain/networks/solana/tokens/{mint}/pools` and `/tokens/{mint}/info`: checks top Solana DEX reserve depth (`reserve_in_usd`) for wallet exit impact plus GeckoTerminal GT score, mint authority, and freeze authority risk.
5. `/onchain/wallets/{whale}/pnl`, `/balances`, `/onchain/networks/solana/wallets/{whale}/trades`, and `/insights`: audits each directional trader's own balance and recent swaps to separate exits from holds, trace where exiting whales rotated capital next (`USDC/SOL` risk-off vs new SPL positions), and surface CoinGecko AI Coin Insights.

## How Solana is used

1. **Solana Mainnet RPC Telemetry & Dry-Run Simulation (`@solana/web3.js`):** Fetches live `getEpochInfo()` slot/epoch state and runs `simulateTransaction` on generated v0 unwind swaps to report exact compute units and transaction byte size before signing.
2. **Wallet Connection & Mainnet Signing:** 1-click Phantom / Solflare browser connection via Solana Wallet Standard to audit any connected address or sign executable unwind swaps.
3. **Jupiter Swap v1 Split-Tranche Execution (`POST /api/jupiter/unwind`, `POST /api/solana/send`):** Quotes real Jupiter Swap v1 routes to USDC with automatic split-tranche sizing if pool depth rejects full clips.
4. **Solana Actions v2.2.1 Blink (`GET /actions.json`, `GET | POST | OPTIONS /api/actions/unwind`):** Serves CORS-compliant Action metadata and builds valid base64 `VersionedTransaction` v0 Memo attestations ready for Blinks wallets.
5. **Squads v4 Multisig Unwind Drafts (`src/lib/agent/squads.ts`):** Generates deterministic Squads v4 unwind proposal payloads stamped with a SHA-256 audit hash, DEX-scaled slippage cap, and exact CoinGecko endpoint provenance.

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

Exposed MCP tools (5):
- `audit_wallet_counterparties`: Full 4-stage audit with trace provenance, MM filtering, and armed Solana payloads.
- `inspect_token_whales`: Detailed whale exit audit, 7D holder velocity, and DEX reserves for a mint.
- `build_unwind_proposal`: Deterministic Squads v4 proposal JSON + Solana Blink URL.
- `watch_wallet_diff`: Re-audits live and computes escalation diffs against the previous snapshot.
- `trace_whale_rotations`: Returns non-MM exiting directional whales, where their capital rotated next, and 4 grounded token risk hypotheses.

## Solana Actions & API Routes

- `GET /api/audit?wallet=<SOLANA_ADDRESS>`
- `POST /api/jupiter/unwind` (live Jupiter Swap v1 quote, v0 transaction builder, and Solana Mainnet RPC simulation)
- `POST /api/solana/send` (server-proxied mainnet broadcast for signed unwind swaps)
- `GET /api/health`
- `GET /actions.json` (Solana Actions v2.2.1 manifest)
- `GET | POST | OPTIONS /api/actions/unwind` (Solana Actions v2.2.1 Blink returning a base64 v0 Solana transaction envelope)

## Built from 1 Dec 2026

Built from 1 Dec 2026 for the CoinGecko x Solana Long Tail Hackathon (Track #4: AI Agents).

## Verification

```bash
npm test
npm run lint
npm run build
```

Built by `kakarot.sh` (`@0xkakarotsh`). [Data provided by CoinGecko](https://www.coingecko.com/en/api) and Solana Mainnet RPC.
