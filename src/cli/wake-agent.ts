#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { loadLocalEnvForCli } from "../lib/loadEnv";
import { runAutonomousCounterpartyAudit } from "../lib/agent/engine";

loadLocalEnvForCli();
import { fmtPct, fmtUsd, shortAddr } from "../lib/agent/format";
import { DEFAULT_PRESET } from "../lib/agent/presets";
import { diffAuditSnapshots } from "../lib/agent/watch";
import type { WalletAuditReport } from "../lib/agent/types";

interface CliArgs {
  wallet: string;
  json: boolean;
  watchSec: number | null;
  maxTokens: number;
  squadsOut: string | null;
  whaleExitThreshold: number | undefined;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    wallet: DEFAULT_PRESET.address,
    json: false,
    watchSec: null,
    maxTokens: 3,
    squadsOut: null,
    whaleExitThreshold: undefined,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === "--wallet" && argv[i + 1]) {
      args.wallet = argv[++i];
    } else if (flag === "--json") {
      args.json = true;
    } else if (flag === "--watch") {
      const next = Number(argv[i + 1]);
      if (Number.isFinite(next) && next >= 10) {
        args.watchSec = Math.round(next);
        i += 1;
      } else {
        args.watchSec = 60;
      }
    } else if (flag === "--max-tokens" && argv[i + 1]) {
      args.maxTokens = Math.max(1, Math.min(4, Number(argv[++i]) || 3));
    } else if (flag === "--squads-out" && argv[i + 1]) {
      args.squadsOut = argv[++i];
    } else if (flag === "--exit-threshold" && argv[i + 1]) {
      const n = Number(argv[++i]);
      if (Number.isFinite(n)) args.whaleExitThreshold = n;
    } else if (flag === "--help" || flag === "-h") {
      printUsage();
      process.exit(0);
    }
  }
  return args;
}

function printUsage(): void {
  console.log(`Wake Autonomous Solana Counterparty Agent (CLI)

Usage:
  npm run agent -- --wallet <SOLANA_ADDRESS> [options]

Options:
  --wallet <addr>          Solana wallet address to audit (default: $3.59M Multi-Asset preset)
  --watch [seconds]        Run autonomous watch loop polling every N seconds (default 60s)
  --max-tokens <1..4>      Number of volatile SPL holdings to trace (default 3)
  --exit-threshold <pct>   Policy threshold for whale exit ratio % (default 50)
  --squads-out <path>      Write Squads v4 multisig unwind proposal JSON to file
  --json                   Emit machine-readable JSON audit report

Data provided by CoinGecko (https://www.coingecko.com/en/api) and Solana Mainnet RPC.`);
}

function renderReportText(report: WalletAuditReport): void {
  console.log(`\n========================================================================`);
  console.log(`WAKE AUTONOMOUS COUNTERPARTY AUDIT | ${report.auditedAtIso}`);
  console.log(`========================================================================`);
  console.log(`Wallet:    ${report.walletAddress}${report.presetLabel ? ` (${report.presetLabel})` : ""}`);
  console.log(
    `Portfolio: ${fmtUsd(report.portfolioTotalUsd)} across ${report.totalHoldingsCount} holdings | Solana Slot: ${report.solanaSlot ?? "unavailable"}`
  );
  console.log(`Verdict:   [${report.overallVerdict}] ${report.headline}`);
  console.log(`Summary:   ${report.summary}`);
  console.log(`------------------------------------------------------------------------`);

  for (const tok of report.auditedTokens) {
    console.log(
      `\n[${tok.verdict}] ${tok.symbol} (${shortAddr(tok.mint)}) | Position: ${fmtUsd(tok.valueUsd)} (${fmtPct(tok.shareOfPortfolioPct)} of wallet)`
    );
    console.log(
      `  DEX Depth: ${fmtUsd(tok.totalDexReserveUsd)} (impact ${fmtPct(tok.dexImpactPct, { decimals: 2 })}) | Top-10 Holders: ${fmtPct(tok.top10ConcentrationPct)} | 7D Holders: ${fmtPct(tok.holderDelta7dPct, { signed: true, decimals: 2 })}`
    );
    console.log(
      `  Directional Whales (${tok.traderSourceMode}): ${tok.exitedCount} exited, ${tok.trimmingCount} trimming, ${tok.holdingCount} holding (${tok.whaleExitRatioPct}% exit ratio | ${tok.marketMakerCount} MM excluded)`
    );
    if (tok.rotationConsensus) {
      console.log(`  Rotation Consensus: ${tok.rotationConsensus}`);
    }
    for (const w of tok.counterparties) {
      const mmTag = w.signal === "MARKET_MAKER" ? "/excluded" : "";
      const rotTag = w.rotationSummary ? ` | ${w.rotationSummary}` : "";
      console.log(
        `    - ${shortAddr(w.address, 6, 4)} [${w.signal}${mmTag}] | Token PnL: ${fmtUsd(w.tokenRealizedPnlUsd, { signed: true })} | Wallet Bal: ${fmtUsd(w.walletTotalBalanceUsd)}${rotTag}`
      );
    }
    for (const h of tok.hypotheses) {
      console.log(`  Hypothesis [${h.status}] ${h.title}: ${h.evidence}`);
    }
    for (const r of tok.rationale) {
      console.log(`  Policy: ${r}`);
    }
  }

  console.log(`\n------------------------------------------------------------------------`);
  console.log(`PROVENANCE TRACE (${report.trace.length} grounded calls):`);
  for (const step of report.trace) {
    console.log(
      `  Step ${step.hop} [${step.status}] ${step.durationMs}ms | ${step.endpoint} -> ${step.detail}`
    );
  }

  if (report.squadsProposal) {
    console.log(`\nARMED SOLANA ACTION:`);
    console.log(`  Blink URL:     ${report.blinkUrl}`);
    console.log(
      `  Squads Draft:  ${report.squadsProposal.action} ${report.squadsProposal.unwindPercent}% of ${report.squadsProposal.tokenSymbol} (${fmtUsd(report.squadsProposal.estimatedValueUsd)}) | Hash ${report.squadsProposal.auditHash}`
    );
  }
  console.log(`\nData provided by CoinGecko (https://www.coingecko.com/en/api) and Solana Mainnet RPC.\n`);
}

async function runOnce(
  args: CliArgs,
  prevReport: WalletAuditReport | null
): Promise<WalletAuditReport> {
  const report = await runAutonomousCounterpartyAudit({
    walletAddress: args.wallet,
    maxTokens: args.maxTokens,
    policy:
      args.whaleExitThreshold !== undefined
        ? { whaleExitRatioPct: args.whaleExitThreshold }
        : undefined,
    bypassCache: prevReport !== null,
  });

  if (args.squadsOut && report.squadsProposal) {
    const outPath = path.resolve(process.cwd(), args.squadsOut);
    fs.writeFileSync(
      outPath,
      JSON.stringify(report.squadsProposal, null, 2) + "\n",
      "utf-8"
    );
    if (!args.json) {
      console.log(`Wrote Squads v4 proposal JSON -> ${outPath}`);
    }
  }

  if (args.json) {
    const payload = prevReport
      ? { report, diff: diffAuditSnapshots(prevReport, report) }
      : report;
    console.log(JSON.stringify(payload, null, 2));
  } else {
    renderReportText(report);
    if (prevReport) {
      const diff = diffAuditSnapshots(prevReport, report);
      console.log(`WATCH DIFF (${diff.prevAtIso} -> ${diff.nextAtIso}):`);
      for (const alert of diff.alerts) {
        console.log(`  [${alert.severity.toUpperCase()}] ${alert.tokenSymbol}: ${alert.message}`);
      }
    }
  }

  return report;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  let previous = await runOnce(args, null);

  if (args.watchSec !== null) {
    if (!args.json) {
      console.log(
        `Autonomous watch mode active. Re-auditing every ${args.watchSec}s (Ctrl+C to stop)...`
      );
    }
    while (true) {
      await new Promise((r) => setTimeout(r, args.watchSec! * 1000));
      previous = await runOnce(args, previous);
    }
  }
}

main().catch((err) => {
  console.error("Wake CLI error:", err instanceof Error ? err.message : err);
  process.exit(1);
});
