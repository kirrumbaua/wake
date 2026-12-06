import {
  DEFAULT_POLICY,
  type HolderPoint,
  type PolicyThresholds,
  type VerdictAction,
  type WalletHolding,
  type WhaleSignal,
} from "./types";

const BASE58_SOLANA_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

const STABLECOIN_SYMBOLS = new Set([
  "USDC",
  "USDT",
  "USDG",
  "PYUSD",
  "DAI",
  "USDS",
  "FDUSD",
  "USDE",
  "JLUSDC",
  "JLJUPUSD",
  "UXD",
]);

export const NATIVE_SOL_MINTS = new Set([
  "11111111111111111111111111111111",
  "So11111111111111111111111111111111111111112",
]);

export function isValidSolanaAddress(input: string): boolean {
  const trimmed = input.trim();
  return BASE58_SOLANA_RE.test(trimmed);
}

export function isStablecoinSymbol(symbol: string): boolean {
  const normalized = symbol.trim().toUpperCase();
  return STABLECOIN_SYMBOLS.has(normalized) || normalized.endsWith("USD");
}

export function selectAuditableHoldings(
  holdings: WalletHolding[],
  maxCount = 3
): WalletHolding[] {
  const nonDust = holdings.filter(
    (h) =>
      !h.isStablecoin &&
      !isStablecoinSymbol(h.symbol) &&
      h.valueUsd >= 10 &&
      h.mint.length >= 32
  );

  // Deduplicate by mint (prefer wrapped SOL over native system address if both exist)
  const byMint = new Map<string, WalletHolding>();
  for (const h of nonDust) {
    const existing = byMint.get(h.mint);
    if (!existing || h.valueUsd > existing.valueUsd) {
      byMint.set(h.mint, h);
    }
  }

  const all = Array.from(byMint.values()).sort(
    (a, b) => b.valueUsd - a.valueUsd
  );

  // Prioritize volatile non-native SPL positions first (they carry counterparty exit risk),
  // then backfill with Wrapped SOL if the wallet holds fewer than maxCount volatile SPL tokens.
  const volatileSpl = all.filter(
    (h) => !h.isNativeSol && !NATIVE_SOL_MINTS.has(h.mint)
  );
  const wrappedSol = all.filter(
    (h) => h.mint === "So11111111111111111111111111111111111111112"
  );

  const picked: WalletHolding[] = [];
  for (const item of volatileSpl) {
    if (picked.length >= maxCount) break;
    picked.push(item);
  }
  for (const item of wrappedSol) {
    if (picked.length >= maxCount) break;
    picked.push(item);
  }
  return picked;
}

export interface WhaleClassifyInput {
  address: string;
  source: "top_trader" | "top_holder";
  tokenRealizedPnlUsd: number | null;
  tokenBuyUsd: number | null;
  tokenSellUsd: number | null;
  buyCount: number;
  sellCount: number;
  tokenBalanceRemaining: number | null;
  walletTotalBalanceUsd: number | null;
  walletTotalRealizedPnlUsd: number | null;
  recentSellCount: number;
  recentBuyCount: number;
}

export function classifyWhaleCounterparty(input: WhaleClassifyInput): {
  signal: WhaleSignal;
  signalReason: string;
  isBotLike: boolean;
} {
  const totalFills = input.buyCount + input.sellCount;
  const isBotLike = totalFills >= 2500;
  const sellRatio =
    input.tokenBuyUsd && input.tokenBuyUsd > 0 && input.tokenSellUsd !== null
      ? input.tokenSellUsd / input.tokenBuyUsd
      : null;

  const remainingZero =
    input.tokenBalanceRemaining === null || input.tokenBalanceRemaining <= 1e-6;

  // Case 1: Profitable top trader who sold out to zero or near-zero remaining token balance
  if (input.source === "top_trader" && remainingZero) {
    const realized = input.tokenRealizedPnlUsd ?? 0;
    const totalBal = input.walletTotalBalanceUsd;
    const totalRealized = input.walletTotalRealizedPnlUsd;

    if (
      totalBal !== null &&
      totalRealized !== null &&
      totalRealized > 100_000 &&
      totalBal < totalRealized * 0.05
    ) {
      return {
        signal: "EXITED",
        signalReason: `Exited token after realizing ${fmtCompactSigned(realized)}; full Solana wallet sits at ${fmtCompactPlain(totalBal)} vs ${fmtCompactSigned(totalRealized)} lifetime PnL`,
        isBotLike,
      };
    }

    if (
      (input.tokenSellUsd ?? 0) > 0 &&
      (sellRatio === null || sellRatio >= 0.85 || input.sellCount > input.buyCount)
    ) {
      return {
        signal: "EXITED",
        signalReason: `Exited position after realizing ${fmtCompactSigned(realized)} (${input.sellCount} sells vs ${input.buyCount} buys, 0 token balance left)`,
        isBotLike,
      };
    }
  }

  // Case 2: Heavy recent sell activity or net seller still trimming remaining tokens
  if (
    input.recentSellCount >= 2 &&
    input.recentSellCount > input.recentBuyCount * 1.5
  ) {
    return {
      signal: "TRIMMING",
      signalReason: `Recent on-chain flow leans sell (${input.recentSellCount} sells vs ${input.recentBuyCount} buys in latest wallet trades)`,
      isBotLike,
    };
  }

  if (
    !remainingZero &&
    sellRatio !== null &&
    sellRatio >= 0.65 &&
    input.sellCount > input.buyCount
  ) {
    return {
      signal: "TRIMMING",
      signalReason: `Distributing into strength (${input.sellCount} sells vs ${input.buyCount} buys while retaining residual inventory)`,
      isBotLike,
    };
  }

  // Case 3: Active accumulation (net buyer holding live inventory)
  if (
    !remainingZero &&
    ((input.recentBuyCount >= 2 && input.recentBuyCount > input.recentSellCount) ||
      (input.buyCount > input.sellCount * 1.4 && (input.tokenBuyUsd ?? 0) > (input.tokenSellUsd ?? 0)))
  ) {
    return {
      signal: "ACCUMULATING",
      signalReason: `Active net accumulation with live token inventory (${input.buyCount} buys vs ${input.sellCount} sells)`,
      isBotLike,
    };
  }

  // Case 4: Still holding live token balance with neutral/low churn
  if (!remainingZero) {
    return {
      signal: "HOLDING",
      signalReason:
        input.walletTotalBalanceUsd !== null
          ? `Holding active balance inside a ${fmtCompactPlain(input.walletTotalBalanceUsd)} Solana portfolio`
          : "Retaining active on-chain token balance",
      isBotLike,
    };
  }

  return {
    signal: "UNKNOWN",
    signalReason: "Insufficient recent trade or remaining balance telemetry",
    isBotLike,
  };
}

export function computeHolderDelta7d(series: HolderPoint[]): number | null {
  if (series.length < 2) return null;
  const first = series[0].holders;
  const last = series[series.length - 1].holders;
  if (!Number.isFinite(first) || first <= 0 || !Number.isFinite(last)) {
    return null;
  }
  return Number((((last - first) / first) * 100).toFixed(2));
}

export interface TokenPolicyInput {
  whaleExitRatioPct: number;
  top10ConcentrationPct: number | null;
  dexImpactPct: number | null;
  holderDelta7dPct: number | null;
  exitedCount: number;
  auditedWhales: number;
}

export function evaluateTokenPolicy(
  input: TokenPolicyInput,
  thresholds: PolicyThresholds = DEFAULT_POLICY
): {
  verdict: VerdictAction;
  suggestedUnwindPct: number;
  rationale: string[];
} {
  const rationale: string[] = [];
  let riskScore = 0;

  if (
    input.auditedWhales > 0 &&
    input.whaleExitRatioPct >= thresholds.whaleExitRatioPct
  ) {
    const heavyExit = input.whaleExitRatioPct >= 66;
    riskScore += heavyExit ? 3 : 2;
    rationale.push(
      `${input.exitedCount} of ${input.auditedWhales} audited smart counterparties (${Math.round(input.whaleExitRatioPct)}%) exited or trimmed above the ${thresholds.whaleExitRatioPct}% policy limit`
    );
  } else if (input.exitedCount > 0 && input.auditedWhales > 0) {
    riskScore += 1;
    rationale.push(
      `${input.exitedCount} of ${input.auditedWhales} audited counterparties exited (${Math.round(input.whaleExitRatioPct)}%)`
    );
  }

  if (
    input.top10ConcentrationPct !== null &&
    input.top10ConcentrationPct >= thresholds.top10HolderPct
  ) {
    riskScore += input.top10ConcentrationPct >= 65 ? 2 : 1;
    rationale.push(
      `Top 10 holders control ${input.top10ConcentrationPct.toFixed(1)}% of supply (policy limit ${thresholds.top10HolderPct}%)`
    );
  }

  if (
    input.dexImpactPct !== null &&
    input.dexImpactPct >= thresholds.dexImpactPct
  ) {
    riskScore += input.dexImpactPct >= 15 ? 2 : 1;
    rationale.push(
      `Position equals ${input.dexImpactPct.toFixed(2)}% of top Solana DEX pool reserves (policy limit ${thresholds.dexImpactPct}%)`
    );
  }

  if (
    input.holderDelta7dPct !== null &&
    input.holderDelta7dPct <= thresholds.holderBleed7dPct
  ) {
    riskScore += 1;
    rationale.push(
      `Holder base contracted ${input.holderDelta7dPct.toFixed(2)}% over 7 days (policy trigger ${thresholds.holderBleed7dPct}%)`
    );
  }

  if (rationale.length === 0) {
    rationale.push(
      "Audited counterparties remain positioned and DEX exit depth stays within policy bounds"
    );
  }

  if (riskScore >= 4) {
    return { verdict: "UNWIND", suggestedUnwindPct: 75, rationale };
  }
  if (riskScore >= 2) {
    return { verdict: "TRIM", suggestedUnwindPct: 35, rationale };
  }
  if (riskScore >= 1) {
    return { verdict: "WATCH", suggestedUnwindPct: 15, rationale };
  }
  return { verdict: "HOLD", suggestedUnwindPct: 0, rationale };
}

export function highestVerdict(verdicts: VerdictAction[]): VerdictAction {
  const rank: Record<VerdictAction, number> = {
    HOLD: 0,
    WATCH: 1,
    TRIM: 2,
    UNWIND: 3,
  };
  let best: VerdictAction = "HOLD";
  for (const v of verdicts) {
    if (rank[v] > rank[best]) best = v;
  }
  return best;
}

function fmtCompactPlain(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  return `$${n.toFixed(0)}`;
}

function fmtCompactSigned(n: number): string {
  const sign = n >= 0 ? "+" : "-";
  return `${sign}${fmtCompactPlain(Math.abs(n))}`;
}
