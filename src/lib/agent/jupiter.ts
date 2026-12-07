export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const SOL_MINT = "So11111111111111111111111111111111111111112";
export const USDC_DECIMALS = 6;

export const KNOWN_MINT_DECIMALS: Record<string, number> = {
  [SOL_MINT]: 9,
  [USDC_MINT]: 6,
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 6, // USDT
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: 5, // BONK
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: 6, // JUP
  "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R": 6, // RAY
  jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL: 9, // JTO
  EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm: 6, // WIF
  HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3: 6, // PYTH
  mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So: 9, // mSOL
  J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn: 9, // jitoSOL
  bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1: 9, // bSOL
};

export interface JupiterUnwindResponse {
  quoted: boolean;
  txBuilt: boolean;
  executable: boolean;
  simulatedFor: string;
  inputMint: string;
  inputSymbol: string;
  outputMint: string;
  outputSymbol: "USDC";
  decimals: number;
  unwindPct: number;
  requestedUnwindPct: number;
  trancheFallback: boolean;
  tranchesCount: number;
  inAmountUi: number;
  inAmountAtomic: string;
  outAmountUsdc: number;
  priceImpactPct: number;
  slippageBps: number;
  routeLabels: string[];
  txBytes: number;
  computeUnitLimit: number | null;
  unitsConsumed: number | null;
  prioritizationFeeLamports: number | null;
  simulationSlot: number | null;
  lastValidBlockHeight: number | null;
  transactionVersion: string | number;
  simulationError: string | null;
  simulationNote: string | null;
  swapTransaction: string;
}

export function buildCandidateTranchePcts(requestedPct: number): number[] {
  const safeReq = clampUnwindPct(requestedPct);
  const steps = [safeReq, 25, 10, 5, 2, 1];
  const unique: number[] = [];
  for (const pct of steps) {
    if (pct <= safeReq && !unique.includes(pct)) {
      unique.push(pct);
    }
  }
  return unique;
}

export function clampUnwindPct(pct: number): number {
  if (!Number.isFinite(pct)) return 25;
  return Math.max(1, Math.min(100, Math.round(pct)));
}

export function clampSlippageBps(bps: number): number {
  if (!Number.isFinite(bps)) return 150;
  return Math.max(10, Math.min(5000, Math.round(bps)));
}

export function computeUnwindAtomicAmount(
  balanceUi: number,
  unwindPct: number,
  decimals: number
): { inAmountUi: number; inAmountAtomic: string } {
  const safeBalance =
    Number.isFinite(balanceUi) && balanceUi > 0 ? balanceUi : 0;
  const safePct = clampUnwindPct(unwindPct);
  const safeDecimals = Math.max(0, Math.min(12, Math.round(decimals)));
  const inAmountUi = safeBalance * (safePct / 100);
  const scale = 10 ** safeDecimals;
  const atomicNum = Math.floor(inAmountUi * scale);
  const clampedAtomic = Math.max(1, atomicNum);
  return {
    inAmountUi: Number(inAmountUi.toFixed(Math.min(6, safeDecimals))),
    inAmountAtomic: BigInt(clampedAtomic).toString(),
  };
}

export function formatAtomicUsdc(
  outAmountAtomic: string | number | undefined | null
): number {
  if (outAmountAtomic === undefined || outAmountAtomic === null) return 0;
  const n = Number(outAmountAtomic);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Number((n / 10 ** USDC_DECIMALS).toFixed(2));
}

export function buildJupiterQuoteUrl(params: {
  inputMint: string;
  outputMint?: string;
  amountAtomic: string;
  slippageBps: number;
}): string {
  const outputMint = params.outputMint ?? USDC_MINT;
  const slippage = clampSlippageBps(params.slippageBps);
  return `https://lite-api.jup.ag/swap/v1/quote?inputMint=${encodeURIComponent(
    params.inputMint
  )}&outputMint=${encodeURIComponent(outputMint)}&amount=${encodeURIComponent(
    params.amountAtomic
  )}&slippageBps=${slippage}`;
}
