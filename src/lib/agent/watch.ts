import type {
  AuditDiffReport,
  VerdictAction,
  WalletAuditReport,
  WatchDiffAlert,
} from "./types";

const VERDICT_RANK: Record<VerdictAction, number> = {
  HOLD: 0,
  WATCH: 1,
  TRIM: 2,
  UNWIND: 3,
};

export function diffAuditSnapshots(
  prev: WalletAuditReport,
  next: WalletAuditReport
): AuditDiffReport {
  const alerts: WatchDiffAlert[] = [];
  const prevByMint = new Map(prev.auditedTokens.map((t) => [t.mint, t]));

  for (const curr of next.auditedTokens) {
    const old = prevByMint.get(curr.mint);
    if (!old) {
      alerts.push({
        severity: curr.verdict === "UNWIND" ? "high" : "info",
        tokenSymbol: curr.symbol,
        message: `New audited position ${curr.symbol} entered scope with verdict ${curr.verdict}`,
      });
      continue;
    }

    if (VERDICT_RANK[curr.verdict] > VERDICT_RANK[old.verdict]) {
      alerts.push({
        severity: "high",
        tokenSymbol: curr.symbol,
        message: `${curr.symbol} escalated from ${old.verdict} to ${curr.verdict} (${curr.whaleExitRatioPct}% smart counterparties exiting)`,
      });
    }

    if (curr.exitedCount > old.exitedCount) {
      const delta = curr.exitedCount - old.exitedCount;
      alerts.push({
        severity: "high",
        tokenSymbol: curr.symbol,
        message: `${delta} additional profitable counterparty whale exited ${curr.symbol} (${old.exitedCount} -> ${curr.exitedCount})`,
      });
    }

    if (
      old.totalDexReserveUsd > 0 &&
      curr.totalDexReserveUsd < old.totalDexReserveUsd * 0.85
    ) {
      const dropPct = (
        ((old.totalDexReserveUsd - curr.totalDexReserveUsd) /
          old.totalDexReserveUsd) *
        100
      ).toFixed(1);
      alerts.push({
        severity: "medium",
        tokenSymbol: curr.symbol,
        message: `${curr.symbol} top DEX pool liquidity dropped ${dropPct}% since last check`,
      });
    }
  }

  const verdictChanged = prev.overallVerdict !== next.overallVerdict;
  if (alerts.length === 0) {
    alerts.push({
      severity: "info",
      tokenSymbol: "PORTFOLIO",
      message: `No counterparty exit escalations detected; overall verdict remains ${next.overallVerdict}`,
    });
  }

  return {
    prevAtIso: prev.auditedAtIso,
    nextAtIso: next.auditedAtIso,
    walletAddress: next.walletAddress,
    verdictChanged,
    prevVerdict: prev.overallVerdict,
    nextVerdict: next.overallVerdict,
    alerts,
  };
}
