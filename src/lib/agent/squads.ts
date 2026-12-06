import { createHash } from "node:crypto";
import type { AuditedTokenReport, SquadsUnwindProposal } from "./types";

const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

export interface BuildProposalArgs {
  walletAddress: string;
  token: AuditedTokenReport;
  origin: string;
  endpoints: string[];
  createdAtIso?: string;
}

export function buildBlinkUnwindUrl(
  origin: string,
  walletAddress: string,
  mint: string,
  unwindPercent: number,
  symbol: string
): string {
  const cleanOrigin = origin.replace(/\/+$/, "");
  const params = new URLSearchParams({
    wallet: walletAddress,
    mint,
    pct: String(Math.max(10, Math.min(100, Math.round(unwindPercent)))),
    symbol,
  });
  return `${cleanOrigin}/api/actions/unwind?${params.toString()}`;
}

export function buildSquadsUnwindProposal(
  args: BuildProposalArgs
): SquadsUnwindProposal {
  const createdAtIso = args.createdAtIso ?? new Date().toISOString();
  const unwindPercent =
    args.token.suggestedUnwindPct > 0 ? args.token.suggestedUnwindPct : 25;
  const estimatedAmountToken = Number(
    (args.token.balance * (unwindPercent / 100)).toFixed(4)
  );
  const estimatedValueUsd = Number(
    (args.token.valueUsd * (unwindPercent / 100)).toFixed(2)
  );

  // Scale slippage guard cleanly with live DEX pool impact
  const impact = args.token.dexImpactPct ?? 1;
  const maxSlippageBps =
    impact >= 10 ? 250 : impact >= 3 ? 150 : impact >= 1 ? 100 : 50;

  const blinkActionUrl = buildBlinkUnwindUrl(
    args.origin,
    args.walletAddress,
    args.token.mint,
    unwindPercent,
    args.token.symbol
  );

  const hashSeed = JSON.stringify({
    wallet: args.walletAddress,
    mint: args.token.mint,
    verdict: args.token.verdict,
    unwindPercent,
    whaleExitRatioPct: args.token.whaleExitRatioPct,
    createdAtIso,
  });
  const auditHash = createHash("sha256")
    .update(hashSeed)
    .digest("hex")
    .slice(0, 16);

  const uniqueEndpoints = Array.from(new Set(args.endpoints)).slice(0, 12);

  return {
    schema: "squads-v4/proposal-draft@1",
    generatedBy: "wake-agent",
    createdAtIso,
    auditHash,
    vaultAuthority: args.walletAddress,
    network: "solana-mainnet-beta",
    action: args.token.verdict,
    tokenMint: args.token.mint,
    tokenSymbol: args.token.symbol,
    unwindPercent,
    estimatedAmountToken,
    estimatedValueUsd,
    targetOutputMint: USDC_MINT,
    targetOutputSymbol: "USDC",
    maxSlippageBps,
    blinkActionUrl,
    evidenceSummary:
      args.token.rationale.join("; ") ||
      `${args.token.verdict} ${args.token.symbol} (${unwindPercent}%)`,
    provenanceEndpoints: uniqueEndpoints,
  };
}
