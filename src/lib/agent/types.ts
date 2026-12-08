export type VerdictAction = "HOLD" | "WATCH" | "TRIM" | "UNWIND";

export type WhaleSignal =
  | "EXITED"
  | "TRIMMING"
  | "HOLDING"
  | "ACCUMULATING"
  | "MARKET_MAKER"
  | "UNKNOWN";

export type TokenHypothesisId =
  | "directional_exit"
  | "exit_liquidity"
  | "holder_concentration"
  | "token_security";

export type TokenHypothesisStatus = "SUPPORTED" | "RULED_OUT" | "INCONCLUSIVE";

export interface TokenHypothesis {
  id: TokenHypothesisId;
  title: string;
  status: TokenHypothesisStatus;
  evidence: string;
  endpoint: string;
}

export interface TokenSecurityInfo {
  gtScore: number | null;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  launchpad: string | null;
}

export interface PolicyThresholds {
  whaleExitRatioPct: number;
  top10HolderPct: number;
  dexImpactPct: number;
  holderBleed7dPct: number;
}

export const DEFAULT_POLICY: PolicyThresholds = {
  whaleExitRatioPct: 50,
  top10HolderPct: 45,
  dexImpactPct: 5,
  holderBleed7dPct: -5,
};

export interface HopTraceEntry {
  id: string;
  hop: 1 | 2 | 3 | 4;
  label: string;
  endpoint: string;
  status: number | "cached" | "fallback";
  durationMs: number;
  timestampIso: string;
  detail: string;
}

export interface WalletHolding {
  mint: string;
  symbol: string;
  name: string;
  coingeckoCoinId: string | null;
  balance: number;
  priceUsd: number;
  valueUsd: number;
  h24ChangePct: number | null;
  isStablecoin: boolean;
  isNativeSol: boolean;
}

export interface CounterpartyWhaleAudit {
  address: string;
  explorerUrl: string;
  source: "top_trader" | "top_holder";
  tokenRealizedPnlUsd: number | null;
  tokenBuyUsd: number | null;
  tokenSellUsd: number | null;
  avgBuyUsd: number | null;
  avgSellUsd: number | null;
  buyCount: number;
  sellCount: number;
  tokenBalanceRemaining: number | null;
  holderSupplyPct: number | null;
  walletTotalBalanceUsd: number | null;
  walletTotalRealizedPnlUsd: number | null;
  walletTotalUnrealizedPnlUsd: number | null;
  walletTokensCount: number | null;
  recentSellCount: number;
  recentBuyCount: number;
  signal: WhaleSignal;
  signalReason: string;
  isBotLike: boolean;
  rotatedInto: string[];
  rotationSummary: string | null;
}

export interface HolderPoint {
  ts: string;
  holders: number;
}

export interface AuditedTokenReport {
  mint: string;
  symbol: string;
  name: string;
  coingeckoCoinId: string | null;
  balance: number;
  priceUsd: number;
  valueUsd: number;
  shareOfPortfolioPct: number;
  h24ChangePct: number | null;
  top10ConcentrationPct: number | null;
  topHolderPct: number | null;
  holderCountNow: number | null;
  holderDelta7dPct: number | null;
  holdersSeries7d: HolderPoint[];
  totalDexReserveUsd: number;
  topPoolName: string | null;
  topPoolAddress: string | null;
  volume24hUsd: number;
  dexImpactPct: number | null;
  buys24h: number;
  sells24h: number;
  insightTitle: string | null;
  insightSummary: string | null;
  traderSourceMode: "top_traders" | "top_holders_fallback";
  counterparties: CounterpartyWhaleAudit[];
  exitedCount: number;
  trimmingCount: number;
  holdingCount: number;
  marketMakerCount: number;
  directionalWhaleCount: number;
  rawTop10ConcentrationPct: number | null;
  excludedLpHoldersCount: number;
  rotationConsensus: string | null;
  security: TokenSecurityInfo | null;
  hypotheses: TokenHypothesis[];
  whaleExitRatioPct: number;
  verdict: VerdictAction;
  suggestedUnwindPct: number;
  rationale: string[];
}

export interface SquadsUnwindProposal {
  schema: "squads-v4/proposal-draft@1";
  generatedBy: "wake-agent";
  createdAtIso: string;
  auditHash: string;
  vaultAuthority: string;
  network: "solana-mainnet-beta";
  action: VerdictAction;
  tokenMint: string;
  tokenSymbol: string;
  unwindPercent: number;
  estimatedAmountToken: number;
  estimatedValueUsd: number;
  targetOutputMint: string;
  targetOutputSymbol: "USDC";
  maxSlippageBps: number;
  blinkActionUrl: string;
  evidenceSummary: string;
  provenanceEndpoints: string[];
}

export interface WalletAuditReport {
  schemaVersion: "wake/audit@1";
  auditedAtIso: string;
  walletAddress: string;
  presetLabel: string | null;
  solanaSlot: number | null;
  solanaEpoch: number | null;
  coingeckoTier: "pro";
  portfolioTotalUsd: number;
  walletRealizedPnlUsd: number | null;
  walletUnrealizedPnlUsd: number | null;
  totalHoldingsCount: number;
  auditedExposureUsd: number;
  auditedTokens: AuditedTokenReport[];
  overallVerdict: VerdictAction;
  headline: string;
  summary: string;
  exitedWhalesTotal: number;
  auditedWhalesTotal: number;
  marketMakersExcludedTotal: number;
  maxDexImpactPct: number | null;
  policy: PolicyThresholds;
  trace: HopTraceEntry[];
  topActionMint: string | null;
  blinkUrl: string | null;
  squadsProposal: SquadsUnwindProposal | null;
}

export interface WatchDiffAlert {
  severity: "high" | "medium" | "info";
  tokenSymbol: string;
  message: string;
}

export interface AuditDiffReport {
  prevAtIso: string;
  nextAtIso: string;
  walletAddress: string;
  verdictChanged: boolean;
  prevVerdict: VerdictAction;
  nextVerdict: VerdictAction;
  alerts: WatchDiffAlert[];
}
