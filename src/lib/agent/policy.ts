import {
  DEFAULT_POLICY,
  type HolderPoint,
  type PolicyThresholds,
  type TokenHypothesis,
  type TokenSecurityInfo,
  type VerdictAction,
  type WalletHolding,
  type WhaleSignal,
} from "./types";

const BASE58_SOLANA_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export const KNOWN_POOL_OR_PROGRAM_LABELS =
  /(pool|vault|raydium|orca|meteora|jupiter|binance|okx|bybit|coinbase|kraken|burn|pump\.fun)/i;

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

export function isMarketMakerFlow(
  buyCount: number,
  sellCount: number,
  label?: string | null
): boolean {
  if (label && KNOWN_POOL_OR_PROGRAM_LABELS.test(label)) {
    return true;
  }
  const totalFills = buyCount + sellCount;
  if (totalFills >= 1000) return true;
  if (totalFills >= 400 && sellCount > 0 && buyCount > 0) {
    const ratio = buyCount / sellCount;
    if (ratio >= 0.35 && ratio <= 2.85) return true;
  }
  return false;
}

export function classifyWhaleCounterparty(input: WhaleClassifyInput): {
  signal: WhaleSignal;
  signalReason: string;
  isBotLike: boolean;
} {
  const isBotLike = isMarketMakerFlow(input.buyCount, input.sellCount);

  if (isBotLike) {
    return {
      signal: "MARKET_MAKER",
      signalReason: "High-frequency market maker (excluded from exit score)",
      isBotLike: true,
    };
  }

  const sellRatio =
    input.tokenBuyUsd && input.tokenBuyUsd > 0 && input.tokenSellUsd !== null
      ? input.tokenSellUsd / input.tokenBuyUsd
      : null;

  const remainingZero =
    input.tokenBalanceRemaining === null || input.tokenBalanceRemaining <= 1e-6;

  // Case 1: Profitable top trader who sold out to zero or near-zero remaining token balance
  if (input.source === "top_trader" && remainingZero) {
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
        signalReason: "Exited position and withdrew majority of realized profits",
        isBotLike: false,
      };
    }

    if (
      (input.tokenSellUsd ?? 0) > 0 &&
      (sellRatio === null || sellRatio >= 0.85 || input.sellCount > input.buyCount)
    ) {
      return {
        signal: "EXITED",
        signalReason: "Exited position completely with zero remaining balance",
        isBotLike: false,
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
      signalReason: "Actively trimming via recent on-chain sells",
      isBotLike: false,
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
      signalReason: "Distributing inventory while holding residual tokens",
      isBotLike: false,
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
      signalReason: "Net accumulating with live on-chain inventory",
      isBotLike: false,
    };
  }

  // Case 4: Still holding live token balance with neutral/low churn
  if (!remainingZero) {
    return {
      signal: "HOLDING",
      signalReason: "Holding active on-chain token inventory",
      isBotLike: false,
    };
  }

  return {
    signal: "UNKNOWN",
    signalReason: "Insufficient recent trade or balance telemetry",
    isBotLike: false,
  };
}

export function computeNonLpTop10Pct(
  holders: Array<{ label?: string | null; percentage?: string | number | null }>
): {
  rawTop10Pct: number | null;
  adjustedTop10Pct: number | null;
  excludedPoolCount: number;
} {
  if (holders.length === 0) {
    return { rawTop10Pct: null, adjustedTop10Pct: null, excludedPoolCount: 0 };
  }

  const toPct = (v: string | number | null | undefined): number => {
    if (v === null || v === undefined || v === "") return 0;
    const n = typeof v === "number" ? v : Number(v);
    return Number.isFinite(n) ? n : 0;
  };

  const top10 = holders.slice(0, 10);
  const rawTop10Pct = Number(
    top10.reduce((sum, h) => sum + toPct(h.percentage), 0).toFixed(2)
  );

  let excludedPoolCount = 0;
  const nonPoolTop10: number[] = [];
  for (const h of top10) {
    if (h.label && KNOWN_POOL_OR_PROGRAM_LABELS.test(h.label)) {
      excludedPoolCount += 1;
    } else {
      nonPoolTop10.push(toPct(h.percentage));
    }
  }

  const adjustedTop10Pct =
    nonPoolTop10.length > 0
      ? Number(nonPoolTop10.reduce((sum, p) => sum + p, 0).toFixed(2))
      : 0;

  return { rawTop10Pct, adjustedTop10Pct, excludedPoolCount };
}

export function extractRotationDestinations(input: {
  targetMint: string;
  balances: Array<{ address?: string; symbol?: string; valueUsd?: number }>;
  recentTrades: Array<{
    kind?: string;
    fromTokenAddress?: string;
    toTokenAddress?: string;
  }>;
}): {
  rotatedInto: string[];
  rotationSummary: string | null;
} {
  const symbolByMint = new Map<string, { symbol: string; valueUsd: number }>();
  for (const b of input.balances) {
    const addr = (b.address ?? "").trim();
    const sym = (b.symbol ?? "").trim();
    if (!addr || !sym || addr === input.targetMint) continue;
    const val = b.valueUsd ?? 0;
    const prev = symbolByMint.get(addr);
    if (!prev || val > prev.valueUsd) {
      symbolByMint.set(addr, { symbol: sym, valueUsd: val });
    }
  }

  const volatileRotations: string[] = [];
  const riskOffAssets: string[] = [];

  const pushDestination = (sym: string) => {
    const upper = sym.toUpperCase();
    if (isStablecoinSymbol(upper) || upper === "SOL" || upper === "WSOL") {
      if (!riskOffAssets.includes(upper)) riskOffAssets.push(upper);
    } else if (!volatileRotations.includes(sym)) {
      volatileRotations.push(sym);
    }
  };

  for (const tr of input.recentTrades) {
    if ((tr.kind ?? "").toLowerCase() !== "buy") continue;
    const toMint = (tr.toTokenAddress ?? "").trim();
    if (!toMint || toMint === input.targetMint) continue;
    const match = symbolByMint.get(toMint);
    if (match && match.valueUsd >= 500) {
      pushDestination(match.symbol);
    }
  }

  const sortedBalances = [...input.balances]
    .filter(
      (b) =>
        b.address &&
        b.address !== input.targetMint &&
        (b.valueUsd ?? 0) >= 500 &&
        Boolean(b.symbol)
    )
    .sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0));

  for (const b of sortedBalances) {
    if (volatileRotations.length >= 3) break;
    pushDestination((b.symbol ?? "").trim());
  }

  if (volatileRotations.length > 0) {
    const top = volatileRotations.slice(0, 2);
    return {
      rotatedInto: top,
      rotationSummary: `Rotated into ${top.join(", ")}`,
    };
  }

  if (riskOffAssets.length > 0) {
    const top = riskOffAssets.slice(0, 2);
    return {
      rotatedInto: top,
      rotationSummary: `Moved to ${top.join(", ")} (risk-off)`,
    };
  }

  return { rotatedInto: [], rotationSummary: null };
}

export function hasActiveAuthority(val: string | null | undefined): boolean {
  if (!val) return false;
  const norm = val.trim().toLowerCase();
  if (
    !norm ||
    norm === "no" ||
    norm === "false" ||
    norm === "null" ||
    norm === "none" ||
    norm === "renounced" ||
    norm === "disabled" ||
    norm === "revoked"
  ) {
    return false;
  }
  return true;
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
  marketMakerCount?: number;
  security?: TokenSecurityInfo | null;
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
  const mmCount = input.marketMakerCount ?? 0;

  if (input.auditedWhales === 0 && mmCount > 0) {
    rationale.push(
      `${mmCount} market maker${mmCount > 1 ? "s" : ""} excluded from exit score; no directional whale exits detected`
    );
  } else if (
    input.auditedWhales > 0 &&
    input.whaleExitRatioPct >= thresholds.whaleExitRatioPct
  ) {
    const heavyExit = input.whaleExitRatioPct >= 66;
    riskScore += heavyExit ? 3 : 2;
    rationale.push(
      `${input.exitedCount} of ${input.auditedWhales} directional whales (${Math.round(input.whaleExitRatioPct)}%) exited above the ${thresholds.whaleExitRatioPct}% limit`
    );
  } else if (input.exitedCount > 0 && input.auditedWhales > 0) {
    riskScore += 1;
    rationale.push(
      `${input.exitedCount} of ${input.auditedWhales} directional whales exited (${Math.round(input.whaleExitRatioPct)}%)`
    );
  }

  if (
    input.top10ConcentrationPct !== null &&
    input.top10ConcentrationPct >= thresholds.top10HolderPct
  ) {
    riskScore += input.top10ConcentrationPct >= 65 ? 2 : 1;
    rationale.push(
      `Non-LP top 10 holders control ${input.top10ConcentrationPct.toFixed(1)}% of supply (limit ${thresholds.top10HolderPct}%)`
    );
  }

  if (
    input.dexImpactPct !== null &&
    input.dexImpactPct >= thresholds.dexImpactPct
  ) {
    riskScore += input.dexImpactPct >= 15 ? 2 : 1;
    rationale.push(
      `Position equals ${input.dexImpactPct.toFixed(2)}% of top DEX pool reserves (limit ${thresholds.dexImpactPct}%)`
    );
  }

  if (
    input.holderDelta7dPct !== null &&
    input.holderDelta7dPct <= thresholds.holderBleed7dPct
  ) {
    riskScore += 1;
    rationale.push(
      `Holder base contracted ${input.holderDelta7dPct.toFixed(2)}% over 7 days (limit ${thresholds.holderBleed7dPct}%)`
    );
  }

  if (
    input.security &&
    (hasActiveAuthority(input.security.mintAuthority) ||
      hasActiveAuthority(input.security.freezeAuthority))
  ) {
    riskScore += 1;
    const flags: string[] = [];
    if (hasActiveAuthority(input.security.mintAuthority)) flags.push("mint authority active");
    if (hasActiveAuthority(input.security.freezeAuthority)) flags.push("freeze authority active");
    rationale.push(`Token security flag: ${flags.join(", ")}`);
  }

  if (rationale.length === 0) {
    rationale.push(
      "Directional counterparties remain positioned and DEX exit depth stays within policy bounds"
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

export interface TokenHypothesesInput {
  directionalWhaleCount: number;
  exitedCount: number;
  marketMakerCount: number;
  whaleExitRatioPct: number;
  dexImpactPct: number | null;
  top10ConcentrationPct: number | null;
  rawTop10ConcentrationPct?: number | null;
  excludedLpHoldersCount?: number;
  holderDelta7dPct: number | null;
  security: TokenSecurityInfo | null;
  rotationConsensus?: string | null;
}

export function evaluateTokenHypotheses(
  input: TokenHypothesesInput,
  thresholds: PolicyThresholds = DEFAULT_POLICY
): TokenHypothesis[] {
  const directionalStatus: TokenHypothesis["status"] =
    input.directionalWhaleCount === 0
      ? "INCONCLUSIVE"
      : input.whaleExitRatioPct >= thresholds.whaleExitRatioPct
        ? "SUPPORTED"
        : "RULED_OUT";

  const directionalEvidence =
    input.directionalWhaleCount === 0
      ? input.marketMakerCount > 0
        ? `${input.marketMakerCount} market makers filtered; 0 directional whales verified`
        : "No directional trader history indexed"
      : `${input.exitedCount}/${input.directionalWhaleCount} directional exited (${Math.round(input.whaleExitRatioPct)}%)${input.rotationConsensus ? `; ${input.rotationConsensus}` : ""}`;

  const liquidityStatus: TokenHypothesis["status"] =
    input.dexImpactPct === null
      ? "INCONCLUSIVE"
      : input.dexImpactPct >= thresholds.dexImpactPct
        ? "SUPPORTED"
        : "RULED_OUT";

  const liquidityEvidence =
    input.dexImpactPct === null
      ? "No active DEX reserve quote indexed"
      : `${input.dexImpactPct.toFixed(2)}% position share of top pool TVL (limit ${thresholds.dexImpactPct}%)`;

  const holderBreach =
    (input.top10ConcentrationPct !== null &&
      input.top10ConcentrationPct >= thresholds.top10HolderPct) ||
    (input.holderDelta7dPct !== null &&
      input.holderDelta7dPct <= thresholds.holderBleed7dPct);

  const holderStatus: TokenHypothesis["status"] =
    input.top10ConcentrationPct === null && input.holderDelta7dPct === null
      ? "INCONCLUSIVE"
      : holderBreach
        ? "SUPPORTED"
        : "RULED_OUT";

  const lpNote =
    input.excludedLpHoldersCount && input.excludedLpHoldersCount > 0
      ? ` (${input.excludedLpHoldersCount} LP excluded)`
      : "";
  const concText =
    input.top10ConcentrationPct !== null
      ? `Top 10 ${input.top10ConcentrationPct.toFixed(1)}%${lpNote}`
      : "Top 10 --";
  const deltaText =
    input.holderDelta7dPct !== null
      ? `${input.holderDelta7dPct >= 0 ? "+" : ""}${input.holderDelta7dPct.toFixed(1)}% 7D holders`
      : "7D holders --";

  let secStatus: TokenHypothesis["status"] = "INCONCLUSIVE";
  let secEvidence = "Token security metadata unavailable";
  if (input.security) {
    const mintActive = hasActiveAuthority(input.security.mintAuthority);
    const freezeActive = hasActiveAuthority(input.security.freezeAuthority);
    if (mintActive || freezeActive) {
      secStatus = "SUPPORTED";
      const active = [mintActive ? "Mint active" : null, freezeActive ? "Freeze active" : null]
        .filter(Boolean)
        .join(", ");
      secEvidence = `${active}${input.security.gtScore !== null ? ` (GT ${Math.round(input.security.gtScore)}/100)` : ""}`;
    } else if (
      input.security.gtScore !== null ||
      input.security.mintAuthority !== null ||
      input.security.freezeAuthority !== null
    ) {
      secStatus = "RULED_OUT";
      secEvidence = `Mint & freeze renounced${input.security.gtScore !== null ? ` (GT ${Math.round(input.security.gtScore)}/100)` : ""}`;
    }
  }

  return [
    {
      id: "directional_exit",
      title: "Directional whale exit",
      status: directionalStatus,
      evidence: directionalEvidence,
      endpoint: "/top_traders + /wallets/{addr}/trades",
    },
    {
      id: "exit_liquidity",
      title: "DEX liquidity bottleneck",
      status: liquidityStatus,
      evidence: liquidityEvidence,
      endpoint: "/tokens/{mint}/pools",
    },
    {
      id: "holder_concentration",
      title: "Supply concentration & bleed",
      status: holderStatus,
      evidence: `${concText}, ${deltaText}`,
      endpoint: "/top_holders + /holders_chart",
    },
    {
      id: "token_security",
      title: "Mint & freeze authority risk",
      status: secStatus,
      evidence: secEvidence,
      endpoint: "/tokens/{mint}/info",
    },
  ];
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
