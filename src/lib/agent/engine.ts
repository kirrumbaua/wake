import { fetchCoinGeckoPro } from "@/lib/coingecko";
import { getSolanaChainState } from "@/lib/solanaRpc";
import { fmtUsd, shortAddr } from "./format";
import {
  classifyWhaleCounterparty,
  computeHolderDelta7d,
  computeNonLpTop10Pct,
  evaluateTokenHypotheses,
  evaluateTokenPolicy,
  extractRotationDestinations,
  highestVerdict,
  isMarketMakerFlow,
  isStablecoinSymbol,
  isValidSolanaAddress,
  KNOWN_POOL_OR_PROGRAM_LABELS,
  NATIVE_SOL_MINTS,
  selectAuditableHoldings,
} from "./policy";
import { findPresetLabel } from "./presets";
import { buildBlinkUnwindUrl, buildSquadsUnwindProposal } from "./squads";
import {
  DEFAULT_POLICY,
  type AuditedTokenReport,
  type CounterpartyWhaleAudit,
  type HolderPoint,
  type HopTraceEntry,
  type PolicyThresholds,
  type TokenSecurityInfo,
  type WalletAuditReport,
  type WalletHolding,
} from "./types";

interface RawBalanceRow {
  network?: string;
  address?: string;
  name?: string;
  symbol?: string;
  coingecko_coin_id?: string | null;
  balance?: string | number;
  price_usd?: string | number;
  value_usd?: string | number;
  h24_price_change_percentage?: string | number | null;
}

interface RawWalletBalancesResponse {
  data?: {
    attributes?: {
      total_value_usd?: string | number;
      total_holdings?: number;
      balances?: RawBalanceRow[];
    };
  };
}

interface RawWalletPnlResponse {
  data?: {
    attributes?: {
      total_realized_pnl_usd?: string | number | null;
      total_unrealized_pnl_usd?: string | number | null;
      total_tokens?: number | null;
    };
  };
}

interface RawTopTrader {
  address?: string;
  explorer_url?: string;
  realized_pnl_usd?: string | number | null;
  unrealized_pnl_usd?: string | number | null;
  token_balance?: string | number | null;
  average_buy_price_usd?: string | number | null;
  average_sell_price_usd?: string | number | null;
  total_buy_count?: number;
  total_sell_count?: number;
  total_buy_usd?: string | number | null;
  total_sell_usd?: string | number | null;
}

interface RawTopTradersResponse {
  data?: {
    attributes?: {
      traders?: RawTopTrader[];
    };
  };
}

interface RawTopHolder {
  rank?: number;
  address?: string;
  label?: string | null;
  amount?: string | number;
  percentage?: string | number;
  value?: string | number;
}

interface RawTopHoldersResponse {
  data?: {
    attributes?: {
      holders?: RawTopHolder[];
    };
  };
}

interface RawHoldersChartResponse {
  data?: {
    attributes?: {
      token_holders_list?: Array<[string, number]>;
    };
  };
}

interface RawPoolItem {
  attributes?: {
    address?: string;
    name?: string;
    reserve_in_usd?: string | number;
    volume_usd?: { h24?: string | number };
    transactions?: {
      h24?: { buys?: number; sells?: number };
    };
  };
}

interface RawPoolsResponse {
  data?: RawPoolItem[];
}

interface RawWalletTradeItem {
  attributes?: {
    kind?: string;
    from_token_address?: string;
    to_token_address?: string;
  };
}

interface RawWalletTradesResponse {
  data?: RawWalletTradeItem[];
}

interface RawInsightItem {
  title?: string;
  description?: string;
}

interface RawTokenInfoResponse {
  data?: {
    attributes?: {
      gt_score?: number | string | null;
      mint_authority?: string | null;
      freeze_authority?: string | null;
      launchpad_details?: {
        launchpad?: string | null;
        completed?: boolean | null;
      } | null;
    };
  };
}

function toNum(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

const auditReportCache = new Map<
  string,
  { report: WalletAuditReport; expiresAt: number }
>();

export interface RunAuditOptions {
  walletAddress: string;
  policy?: Partial<PolicyThresholds>;
  maxTokens?: number;
  whalesPerToken?: number;
  origin?: string;
  bypassCache?: boolean;
}

export async function runAutonomousCounterpartyAudit(
  options: RunAuditOptions
): Promise<WalletAuditReport> {
  const walletAddress = options.walletAddress.trim();
  if (!isValidSolanaAddress(walletAddress)) {
    throw new Error("Invalid Solana wallet address (expected base58 public key)");
  }

  const policy: PolicyThresholds = {
    whaleExitRatioPct:
      options.policy?.whaleExitRatioPct ?? DEFAULT_POLICY.whaleExitRatioPct,
    top10HolderPct:
      options.policy?.top10HolderPct ?? DEFAULT_POLICY.top10HolderPct,
    dexImpactPct: options.policy?.dexImpactPct ?? DEFAULT_POLICY.dexImpactPct,
    holderBleed7dPct:
      options.policy?.holderBleed7dPct ?? DEFAULT_POLICY.holderBleed7dPct,
  };

  const maxTokens = Math.max(1, Math.min(4, options.maxTokens ?? 3));
  const whalesPerToken = Math.max(1, Math.min(4, options.whalesPerToken ?? 3));
  const origin =
    options.origin ??
    process.env.NEXT_PUBLIC_SITE_URL ??
    "http://localhost:3000";

  const cacheKey = JSON.stringify({
    walletAddress,
    policy,
    maxTokens,
    whalesPerToken,
  });
  const now = Date.now();
  if (!options.bypassCache) {
    const cached = auditReportCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.report;
    }
  }

  const trace: HopTraceEntry[] = [];
  let traceCounter = 0;
  const pushTrace = (
    hop: 1 | 2 | 3 | 4,
    label: string,
    endpoint: string,
    status: number | "cached" | "fallback",
    durationMs: number,
    timestampIso: string,
    detail: string
  ) => {
    traceCounter += 1;
    trace.push({
      id: `t-${traceCounter}`,
      hop,
      label,
      endpoint,
      status,
      durationMs,
      timestampIso,
      detail,
    });
  };

  // ---- HOP 1: Target Wallet Balances, Lifetime PnL & Live Solana Mainnet RPC ----
  const [balRes, pnlRes, chainState] = await Promise.all([
    fetchCoinGeckoPro<RawWalletBalancesResponse>(
      `/onchain/wallets/${walletAddress}/balances?networks=solana`,
      60_000
    ),
    fetchCoinGeckoPro<RawWalletPnlResponse>(
      `/onchain/wallets/${walletAddress}/pnl?networks=solana`,
      60_000
    ),
    getSolanaChainState(),
  ]);

  if (!balRes.ok || !balRes.data?.data?.attributes) {
    throw new Error(
      `CoinGecko wallet balances failed (${balRes.status}): ${balRes.error ?? "no data"}`
    );
  }

  const balAttrs = balRes.data.data.attributes;
  const portfolioTotalUsd = toNum(balAttrs.total_value_usd) ?? 0;
  const totalHoldingsCount = balAttrs.total_holdings ?? (balAttrs.balances?.length ?? 0);

  pushTrace(
    1,
    "Target wallet balances",
    balRes.endpoint,
    balRes.cached ? "cached" : balRes.status,
    balRes.durationMs,
    balRes.timestampIso,
    `Loaded ${fmtUsd(portfolioTotalUsd)} across ${totalHoldingsCount} Solana holdings`
  );

  const pnlAttrs = pnlRes.data?.data?.attributes;
  const walletRealizedPnlUsd = toNum(pnlAttrs?.total_realized_pnl_usd);
  const walletUnrealizedPnlUsd = toNum(pnlAttrs?.total_unrealized_pnl_usd);

  pushTrace(
    1,
    "Target wallet lifetime PnL",
    pnlRes.endpoint,
    pnlRes.cached ? "cached" : pnlRes.status,
    pnlRes.durationMs,
    pnlRes.timestampIso,
    pnlRes.ok
      ? `Realized ${fmtUsd(walletRealizedPnlUsd, { signed: true })} | Unrealized ${fmtUsd(walletUnrealizedPnlUsd, { signed: true })}`
      : `Unavailable (${pnlRes.status})`
  );

  pushTrace(
    1,
    "Solana Mainnet RPC epoch telemetry",
    chainState.rpcUrl,
    chainState.live ? 200 : "fallback",
    chainState.durationMs,
    new Date().toISOString(),
    chainState.slot
      ? `Verified mainnet slot ${chainState.slot.toLocaleString("en-US")} (epoch ${chainState.epoch})`
      : "Public RPC rate-limited; continuing with CoinGecko on-chain data"
  );

  const rawHoldings: WalletHolding[] = (balAttrs.balances ?? []).map((row) => {
    const symbol = (row.symbol ?? "UNKNOWN").trim();
    const mint = (row.address ?? "").trim();
    return {
      mint,
      symbol,
      name: (row.name ?? symbol).trim(),
      coingeckoCoinId: row.coingecko_coin_id ?? null,
      balance: toNum(row.balance) ?? 0,
      priceUsd: toNum(row.price_usd) ?? 0,
      valueUsd: toNum(row.value_usd) ?? 0,
      h24ChangePct: toNum(row.h24_price_change_percentage),
      isStablecoin: isStablecoinSymbol(symbol),
      isNativeSol: NATIVE_SOL_MINTS.has(mint),
    };
  });

  const selectedHoldings = selectAuditableHoldings(rawHoldings, maxTokens);

  // ---- HOP 2: Token Counterparties, Holder Concentration, 7D Velocity, Pool Depth, Security & Insights ----
  interface Hop2Bundle {
    holding: WalletHolding;
    traderSourceMode: "top_traders" | "top_holders_fallback";
    rawTraders: RawTopTrader[];
    rawHolders: RawTopHolder[];
    top10ConcentrationPct: number | null;
    rawTop10ConcentrationPct: number | null;
    excludedLpHoldersCount: number;
    topHolderPct: number | null;
    holdersSeries7d: HolderPoint[];
    holderCountNow: number | null;
    holderDelta7dPct: number | null;
    totalDexReserveUsd: number;
    topPoolName: string | null;
    topPoolAddress: string | null;
    volume24hUsd: number;
    buys24h: number;
    sells24h: number;
    security: TokenSecurityInfo | null;
    insightTitle: string | null;
    insightSummary: string | null;
  }

  const hop2Bundles: Hop2Bundle[] = await Promise.all(
    selectedHoldings.map(async (holding) => {
      const [tradersRes, holdersRes, chartRes, poolsRes, insightRes, infoRes] =
        await Promise.all([
          fetchCoinGeckoPro<RawTopTradersResponse>(
            `/onchain/networks/solana/tokens/${holding.mint}/top_traders`,
            90_000
          ),
          fetchCoinGeckoPro<RawTopHoldersResponse>(
            `/onchain/networks/solana/tokens/${holding.mint}/top_holders`,
            90_000
          ),
          fetchCoinGeckoPro<RawHoldersChartResponse>(
            `/onchain/networks/solana/tokens/${holding.mint}/holders_chart?days=7`,
            120_000
          ),
          fetchCoinGeckoPro<RawPoolsResponse>(
            `/onchain/networks/solana/tokens/${holding.mint}/pools`,
            90_000
          ),
          fetchCoinGeckoPro<RawInsightItem[]>(
            `/insights?coin_id=${encodeURIComponent(holding.coingeckoCoinId ?? "solana")}`,
            300_000
          ),
          fetchCoinGeckoPro<RawTokenInfoResponse>(
            `/onchain/networks/solana/tokens/${holding.mint}/info`,
            300_000
          ),
        ]);

      const rawTraders =
        tradersRes.ok && Array.isArray(tradersRes.data?.data?.attributes?.traders)
          ? tradersRes.data.data.attributes.traders
          : [];
      const rawHolders =
        holdersRes.ok && Array.isArray(holdersRes.data?.data?.attributes?.holders)
          ? holdersRes.data.data.attributes.holders
          : [];

      const traderSourceMode: "top_traders" | "top_holders_fallback" =
        rawTraders.length > 0 ? "top_traders" : "top_holders_fallback";

      pushTrace(
        2,
        `${holding.symbol} top traders`,
        tradersRes.endpoint,
        rawTraders.length > 0
          ? tradersRes.cached
            ? "cached"
            : tradersRes.status
          : "fallback",
        tradersRes.durationMs,
        tradersRes.timestampIso,
        rawTraders.length > 0
          ? `Indexed ${rawTraders.length} profitable traders on ${holding.symbol}`
          : `Endpoint returned ${tradersRes.status}; autonomously fell back to top_holders (${rawHolders.length} accounts)`
      );

      const concStats = computeNonLpTop10Pct(rawHolders);
      const top10PctSum = concStats.adjustedTop10Pct ?? concStats.rawTop10Pct;
      const topHolderPct =
        rawHolders.length > 0 ? toNum(rawHolders[0]?.percentage) : null;

      pushTrace(
        2,
        `${holding.symbol} holder concentration`,
        holdersRes.endpoint,
        holdersRes.cached ? "cached" : holdersRes.status,
        holdersRes.durationMs,
        holdersRes.timestampIso,
        top10PctSum !== null
          ? concStats.excludedPoolCount > 0 && concStats.rawTop10Pct !== null
            ? `Non-LP top 10 hold ${top10PctSum.toFixed(1)}% (${concStats.rawTop10Pct.toFixed(1)}% raw, ${concStats.excludedPoolCount} LP/vault excluded)`
            : `Top 10 hold ${top10PctSum.toFixed(1)}% (rank #1 holds ${(topHolderPct ?? 0).toFixed(1)}%)`
          : "Top holders unavailable"
      );

      const rawSeries = chartRes.data?.data?.attributes?.token_holders_list ?? [];
      // Downsample cleanly to at most 28 points for smooth chart rendering
      const step = Math.max(1, Math.floor(rawSeries.length / 28));
      const holdersSeries7d: HolderPoint[] = [];
      for (let i = 0; i < rawSeries.length; i += step) {
        const pt = rawSeries[i];
        if (Array.isArray(pt) && pt.length >= 2 && Number.isFinite(pt[1])) {
          holdersSeries7d.push({ ts: String(pt[0]), holders: Number(pt[1]) });
        }
      }
      if (rawSeries.length > 0) {
        const last = rawSeries[rawSeries.length - 1];
        if (
          holdersSeries7d.length === 0 ||
          holdersSeries7d[holdersSeries7d.length - 1].ts !== String(last[0])
        ) {
          holdersSeries7d.push({ ts: String(last[0]), holders: Number(last[1]) });
        }
      }
      const holderCountNow =
        holdersSeries7d.length > 0
          ? holdersSeries7d[holdersSeries7d.length - 1].holders
          : null;
      const holderDelta7dPct = computeHolderDelta7d(holdersSeries7d);

      pushTrace(
        2,
        `${holding.symbol} 7D holder chart`,
        chartRes.endpoint,
        chartRes.cached ? "cached" : chartRes.status,
        chartRes.durationMs,
        chartRes.timestampIso,
        holderCountNow !== null
          ? `${holderCountNow.toLocaleString("en-US")} holders (${holderDelta7dPct !== null ? `${holderDelta7dPct >= 0 ? "+" : ""}${holderDelta7dPct}%` : "--"} 7D)`
          : "Holder chart unavailable"
      );

      const pools = poolsRes.data?.data ?? [];
      const topPools = pools.slice(0, 6);
      const totalDexReserveUsd = topPools.reduce(
        (sum, p) => sum + (toNum(p.attributes?.reserve_in_usd) ?? 0),
        0
      );
      const volume24hUsd = topPools.reduce(
        (sum, p) => sum + (toNum(p.attributes?.volume_usd?.h24) ?? 0),
        0
      );
      const buys24h = topPools.reduce(
        (sum, p) => sum + (p.attributes?.transactions?.h24?.buys ?? 0),
        0
      );
      const sells24h = topPools.reduce(
        (sum, p) => sum + (p.attributes?.transactions?.h24?.sells ?? 0),
        0
      );
      const topPoolName = topPools[0]?.attributes?.name ?? null;
      const topPoolAddress = topPools[0]?.attributes?.address ?? null;

      pushTrace(
        2,
        `${holding.symbol} DEX pool reserves`,
        poolsRes.endpoint,
        poolsRes.cached ? "cached" : poolsRes.status,
        poolsRes.durationMs,
        poolsRes.timestampIso,
        `Top ${topPools.length} pools hold ${fmtUsd(totalDexReserveUsd)} TVL (${fmtUsd(volume24hUsd)} 24h vol)`
      );

      const infoAttrs = infoRes.ok ? infoRes.data?.data?.attributes : undefined;
      const security: TokenSecurityInfo | null = infoAttrs
        ? {
            gtScore: toNum(infoAttrs.gt_score),
            mintAuthority:
              infoAttrs.mint_authority === undefined
                ? null
                : infoAttrs.mint_authority ?? "renounced",
            freezeAuthority:
              infoAttrs.freeze_authority === undefined
                ? null
                : infoAttrs.freeze_authority ?? "renounced",
            launchpad: infoAttrs.launchpad_details?.launchpad ?? null,
          }
        : null;

      pushTrace(
        2,
        `${holding.symbol} token security & metadata`,
        infoRes.endpoint,
        infoRes.cached ? "cached" : infoRes.status,
        infoRes.durationMs,
        infoRes.timestampIso,
        security
          ? `GT score ${security.gtScore !== null ? Math.round(security.gtScore) : "--"} | Mint ${security.mintAuthority ?? "unknown"} | Freeze ${security.freezeAuthority ?? "unknown"}`
          : `Token metadata returned HTTP ${infoRes.status}`
      );

      const insightsArr = Array.isArray(insightRes.data) ? insightRes.data : [];
      const firstInsight = insightsArr[0];
      if (firstInsight?.title) {
        pushTrace(
          2,
          `${holding.symbol} CoinGecko insight`,
          insightRes.endpoint,
          insightRes.cached ? "cached" : insightRes.status,
          insightRes.durationMs,
          insightRes.timestampIso,
          firstInsight.title.slice(0, 96)
        );
      }

      return {
        holding,
        traderSourceMode,
        rawTraders,
        rawHolders,
        top10ConcentrationPct: top10PctSum,
        rawTop10ConcentrationPct: concStats.rawTop10Pct,
        excludedLpHoldersCount: concStats.excludedPoolCount,
        topHolderPct,
        holdersSeries7d,
        holderCountNow,
        holderDelta7dPct,
        totalDexReserveUsd,
        topPoolName,
        topPoolAddress,
        volume24hUsd,
        buys24h,
        sells24h,
        security,
        insightTitle: firstInsight?.title ?? null,
        insightSummary: firstInsight?.description ?? null,
      };
    })
  );

  // ---- HOP 3: Autonomous Whale Self-Audit (Filter MM bots, backfill directional whales, audit /pnl, /balances, /trades) ----
  interface CandidateWhale {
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
  }

  const candidatesByMint = new Map<string, CandidateWhale[]>();
  const excludedMmByMint = new Map<string, number>();
  const uniqueWhaleAddrs = new Set<string>();

  for (const bundle of hop2Bundles) {
    const picked: CandidateWhale[] = [];
    let skippedMm = 0;
    if (bundle.traderSourceMode === "top_traders") {
      const sorted = [...bundle.rawTraders]
        .filter(
          (t) =>
            t.address &&
            t.address !== walletAddress &&
            isValidSolanaAddress(t.address)
        )
        .sort(
          (a, b) =>
            (toNum(b.realized_pnl_usd) ?? 0) - (toNum(a.realized_pnl_usd) ?? 0)
        );

      const directionalCandidates: CandidateWhale[] = [];
      const mmCandidates: CandidateWhale[] = [];

      for (const tr of sorted.slice(0, 12)) {
        const addr = tr.address!;
        const buyCount = tr.total_buy_count ?? 0;
        const sellCount = tr.total_sell_count ?? 0;
        const candidate: CandidateWhale = {
          address: addr,
          explorerUrl:
            tr.explorer_url ?? `https://solscan.io/account/${addr}`,
          source: "top_trader",
          tokenRealizedPnlUsd: toNum(tr.realized_pnl_usd),
          tokenBuyUsd: toNum(tr.total_buy_usd),
          tokenSellUsd: toNum(tr.total_sell_usd),
          avgBuyUsd: toNum(tr.average_buy_price_usd),
          avgSellUsd: toNum(tr.average_sell_price_usd),
          buyCount,
          sellCount,
          tokenBalanceRemaining: toNum(tr.token_balance),
          holderSupplyPct: null,
        };

        if (isMarketMakerFlow(buyCount, sellCount)) {
          skippedMm += 1;
          mmCandidates.push(candidate);
        } else {
          directionalCandidates.push(candidate);
        }
      }

      // Prioritize real directional whales first; keep MM candidates only when directional traders are sparse
      for (const item of directionalCandidates) {
        if (picked.length >= whalesPerToken) break;
        picked.push(item);
        uniqueWhaleAddrs.add(item.address);
      }
      for (const item of mmCandidates) {
        if (picked.length >= whalesPerToken) break;
        picked.push(item);
        uniqueWhaleAddrs.add(item.address);
      }
    } else {
      const eligible = bundle.rawHolders.filter(
        (h) =>
          h.address &&
          h.address !== walletAddress &&
          isValidSolanaAddress(h.address) &&
          !KNOWN_POOL_OR_PROGRAM_LABELS.test(h.label ?? "")
      );
      for (const h of eligible) {
        if (picked.length >= whalesPerToken) break;
        const addr = h.address!;
        picked.push({
          address: addr,
          explorerUrl: `https://solscan.io/account/${addr}`,
          source: "top_holder",
          tokenRealizedPnlUsd: null,
          tokenBuyUsd: null,
          tokenSellUsd: null,
          avgBuyUsd: null,
          avgSellUsd: null,
          buyCount: 0,
          sellCount: 0,
          tokenBalanceRemaining: toNum(h.amount),
          holderSupplyPct: toNum(h.percentage),
        });
        uniqueWhaleAddrs.add(addr);
      }
    }
    candidatesByMint.set(bundle.holding.mint, picked);
    excludedMmByMint.set(bundle.holding.mint, skippedMm);
  }

  interface WhaleHop3Data {
    totalBalanceUsd: number | null;
    totalRealizedPnlUsd: number | null;
    totalUnrealizedPnlUsd: number | null;
    tokensCount: number | null;
    balanceByMint: Map<string, number>;
    rawBalances: Array<{ address?: string; symbol?: string; valueUsd?: number }>;
    recentTrades: Array<{
      kind?: string;
      fromTokenAddress?: string;
      toTokenAddress?: string;
    }>;
    recentSellByMint: Map<string, number>;
    recentBuyByMint: Map<string, number>;
    recentTotalSells: number;
    recentTotalBuys: number;
  }

  const whaleAuditMap = new Map<string, WhaleHop3Data>();
  const whaleAddrList = Array.from(uniqueWhaleAddrs).slice(0, 9);

  await Promise.all(
    whaleAddrList.map(async (whaleAddr) => {
      const [wPnlRes, wBalRes, wTradesRes] = await Promise.all([
        fetchCoinGeckoPro<RawWalletPnlResponse>(
          `/onchain/wallets/${whaleAddr}/pnl?networks=solana`,
          120_000
        ),
        fetchCoinGeckoPro<RawWalletBalancesResponse>(
          `/onchain/wallets/${whaleAddr}/balances?networks=solana`,
          120_000
        ),
        fetchCoinGeckoPro<RawWalletTradesResponse>(
          `/onchain/networks/solana/wallets/${whaleAddr}/trades`,
          90_000
        ),
      ]);

      const totalBalanceUsd = toNum(wBalRes.data?.data?.attributes?.total_value_usd);
      const totalRealizedPnlUsd = toNum(
        wPnlRes.data?.data?.attributes?.total_realized_pnl_usd
      );
      const totalUnrealizedPnlUsd = toNum(
        wPnlRes.data?.data?.attributes?.total_unrealized_pnl_usd
      );
      const tokensCount = wPnlRes.data?.data?.attributes?.total_tokens ?? null;

      const balanceByMint = new Map<string, number>();
      const rawBalances: Array<{
        address?: string;
        symbol?: string;
        valueUsd?: number;
      }> = [];
      for (const b of wBalRes.data?.data?.attributes?.balances ?? []) {
        if (b.address) {
          balanceByMint.set(b.address, toNum(b.balance) ?? 0);
        }
        rawBalances.push({
          address: b.address,
          symbol: b.symbol,
          valueUsd: toNum(b.value_usd) ?? 0,
        });
      }

      const recentSellByMint = new Map<string, number>();
      const recentBuyByMint = new Map<string, number>();
      const recentTrades: Array<{
        kind?: string;
        fromTokenAddress?: string;
        toTokenAddress?: string;
      }> = [];
      let recentTotalSells = 0;
      let recentTotalBuys = 0;
      for (const tr of (wTradesRes.data?.data ?? []).slice(0, 30)) {
        const kind = (tr.attributes?.kind ?? "").toLowerCase();
        const fromAddr = tr.attributes?.from_token_address ?? "";
        const toAddr = tr.attributes?.to_token_address ?? "";
        recentTrades.push({
          kind,
          fromTokenAddress: fromAddr,
          toTokenAddress: toAddr,
        });
        if (kind === "sell") {
          recentTotalSells += 1;
          if (fromAddr) {
            recentSellByMint.set(fromAddr, (recentSellByMint.get(fromAddr) ?? 0) + 1);
          }
        } else if (kind === "buy") {
          recentTotalBuys += 1;
          if (toAddr) {
            recentBuyByMint.set(toAddr, (recentBuyByMint.get(toAddr) ?? 0) + 1);
          }
        }
      }

      whaleAuditMap.set(whaleAddr, {
        totalBalanceUsd,
        totalRealizedPnlUsd,
        totalUnrealizedPnlUsd,
        tokensCount,
        balanceByMint,
        rawBalances,
        recentTrades,
        recentSellByMint,
        recentBuyByMint,
        recentTotalSells,
        recentTotalBuys,
      });

      pushTrace(
        3,
        `Audit counterparty ${shortAddr(whaleAddr)}`,
        `/onchain/wallets/${shortAddr(whaleAddr)}/{pnl,balances,trades}`,
        wPnlRes.cached && wBalRes.cached ? "cached" : wPnlRes.status,
        Math.max(wPnlRes.durationMs, wBalRes.durationMs, wTradesRes.durationMs),
        wPnlRes.timestampIso,
        `Wallet balance ${fmtUsd(totalBalanceUsd)} | Lifetime realized PnL ${fmtUsd(totalRealizedPnlUsd, { signed: true })} | Recent flow ${recentTotalSells}S / ${recentTotalBuys}B`
      );
    })
  );

  // ---- HOP 4: Synthesize Grounded Per-Token & Portfolio Verdicts + Arm Blink & Squads JSON ----
  const auditedTokens: AuditedTokenReport[] = hop2Bundles.map((bundle) => {
    const candidates = candidatesByMint.get(bundle.holding.mint) ?? [];
    const counterparties: CounterpartyWhaleAudit[] = candidates.map((cand) => {
      const hop3 = whaleAuditMap.get(cand.address);
      const balanceFromHop3 = hop3?.balanceByMint.get(bundle.holding.mint);
      const effectiveRemaining =
        balanceFromHop3 !== undefined
          ? balanceFromHop3
          : cand.tokenBalanceRemaining;

      const recentSellCount =
        hop3?.recentSellByMint.get(bundle.holding.mint) ??
        hop3?.recentTotalSells ??
        0;
      const recentBuyCount =
        hop3?.recentBuyByMint.get(bundle.holding.mint) ??
        hop3?.recentTotalBuys ??
        0;

      const classification = classifyWhaleCounterparty({
        address: cand.address,
        source: cand.source,
        tokenRealizedPnlUsd: cand.tokenRealizedPnlUsd,
        tokenBuyUsd: cand.tokenBuyUsd,
        tokenSellUsd: cand.tokenSellUsd,
        buyCount: cand.buyCount,
        sellCount: cand.sellCount,
        tokenBalanceRemaining: effectiveRemaining,
        walletTotalBalanceUsd: hop3?.totalBalanceUsd ?? null,
        walletTotalRealizedPnlUsd: hop3?.totalRealizedPnlUsd ?? null,
        recentSellCount,
        recentBuyCount,
      });

      const rotation =
        (classification.signal === "EXITED" ||
          classification.signal === "TRIMMING") &&
        hop3
          ? extractRotationDestinations({
              targetMint: bundle.holding.mint,
              balances: hop3.rawBalances,
              recentTrades: hop3.recentTrades,
            })
          : { rotatedInto: [], rotationSummary: null };

      return {
        address: cand.address,
        explorerUrl: cand.explorerUrl,
        source: cand.source,
        tokenRealizedPnlUsd: cand.tokenRealizedPnlUsd,
        tokenBuyUsd: cand.tokenBuyUsd,
        tokenSellUsd: cand.tokenSellUsd,
        avgBuyUsd: cand.avgBuyUsd,
        avgSellUsd: cand.avgSellUsd,
        buyCount: cand.buyCount,
        sellCount: cand.sellCount,
        tokenBalanceRemaining: effectiveRemaining,
        holderSupplyPct: cand.holderSupplyPct,
        walletTotalBalanceUsd: hop3?.totalBalanceUsd ?? null,
        walletTotalRealizedPnlUsd: hop3?.totalRealizedPnlUsd ?? null,
        walletTotalUnrealizedPnlUsd: hop3?.totalUnrealizedPnlUsd ?? null,
        walletTokensCount: hop3?.tokensCount ?? null,
        recentSellCount,
        recentBuyCount,
        signal: classification.signal,
        signalReason: classification.signalReason,
        isBotLike: classification.isBotLike,
        rotatedInto: rotation.rotatedInto,
        rotationSummary: rotation.rotationSummary,
      };
    });

    const directionalCounterparties = counterparties.filter(
      (c) => c.signal !== "MARKET_MAKER"
    );
    const inListMmCount = counterparties.filter(
      (c) => c.signal === "MARKET_MAKER"
    ).length;
    const marketMakerCount = Math.max(
      inListMmCount,
      excludedMmByMint.get(bundle.holding.mint) ?? 0
    );
    const directionalWhaleCount = directionalCounterparties.length;

    const exitedCount = directionalCounterparties.filter(
      (c) => c.signal === "EXITED"
    ).length;
    const trimmingCount = directionalCounterparties.filter(
      (c) => c.signal === "TRIMMING"
    ).length;
    const holdingCount = directionalCounterparties.filter(
      (c) => c.signal === "HOLDING" || c.signal === "ACCUMULATING"
    ).length;
    const whaleExitRatioPct =
      directionalWhaleCount > 0
        ? Number(
            (
              ((exitedCount + trimmingCount) / directionalWhaleCount) *
              100
            ).toFixed(1)
          )
        : 0;

    const rotationCounts = new Map<string, number>();
    for (const c of directionalCounterparties) {
      if (c.signal !== "EXITED" && c.signal !== "TRIMMING") continue;
      for (const sym of c.rotatedInto) {
        rotationCounts.set(sym, (rotationCounts.get(sym) ?? 0) + 1);
      }
    }
    const topRotations = Array.from(rotationCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2)
      .map(([sym]) => sym);
    const rotationConsensus =
      topRotations.length > 0 ? `Rotated to ${topRotations.join(", ")}` : null;

    const dexImpactPct =
      bundle.totalDexReserveUsd > 0
        ? Number(
            ((bundle.holding.valueUsd / bundle.totalDexReserveUsd) * 100).toFixed(2)
          )
        : null;

    const policyEval = evaluateTokenPolicy(
      {
        whaleExitRatioPct,
        top10ConcentrationPct: bundle.top10ConcentrationPct,
        dexImpactPct,
        holderDelta7dPct: bundle.holderDelta7dPct,
        exitedCount: exitedCount + trimmingCount,
        auditedWhales: directionalWhaleCount,
        marketMakerCount,
        security: bundle.security,
      },
      policy
    );

    const hypotheses = evaluateTokenHypotheses(
      {
        directionalWhaleCount,
        exitedCount: exitedCount + trimmingCount,
        marketMakerCount,
        whaleExitRatioPct,
        dexImpactPct,
        top10ConcentrationPct: bundle.top10ConcentrationPct,
        rawTop10ConcentrationPct: bundle.rawTop10ConcentrationPct,
        excludedLpHoldersCount: bundle.excludedLpHoldersCount,
        holderDelta7dPct: bundle.holderDelta7dPct,
        security: bundle.security,
        rotationConsensus,
      },
      policy
    );

    return {
      mint: bundle.holding.mint,
      symbol: bundle.holding.symbol,
      name: bundle.holding.name,
      coingeckoCoinId: bundle.holding.coingeckoCoinId,
      balance: bundle.holding.balance,
      priceUsd: bundle.holding.priceUsd,
      valueUsd: bundle.holding.valueUsd,
      shareOfPortfolioPct:
        portfolioTotalUsd > 0
          ? Number(((bundle.holding.valueUsd / portfolioTotalUsd) * 100).toFixed(2))
          : 0,
      h24ChangePct: bundle.holding.h24ChangePct,
      top10ConcentrationPct: bundle.top10ConcentrationPct,
      rawTop10ConcentrationPct: bundle.rawTop10ConcentrationPct,
      excludedLpHoldersCount: bundle.excludedLpHoldersCount,
      topHolderPct: bundle.topHolderPct,
      holderCountNow: bundle.holderCountNow,
      holderDelta7dPct: bundle.holderDelta7dPct,
      holdersSeries7d: bundle.holdersSeries7d,
      totalDexReserveUsd: bundle.totalDexReserveUsd,
      topPoolName: bundle.topPoolName,
      topPoolAddress: bundle.topPoolAddress,
      volume24hUsd: bundle.volume24hUsd,
      dexImpactPct,
      buys24h: bundle.buys24h,
      sells24h: bundle.sells24h,
      insightTitle: bundle.insightTitle,
      insightSummary: bundle.insightSummary,
      traderSourceMode: bundle.traderSourceMode,
      counterparties,
      exitedCount,
      trimmingCount,
      holdingCount,
      marketMakerCount,
      directionalWhaleCount,
      rotationConsensus,
      security: bundle.security,
      hypotheses,
      whaleExitRatioPct,
      verdict: policyEval.verdict,
      suggestedUnwindPct: policyEval.suggestedUnwindPct,
      rationale: policyEval.rationale,
    };
  });

  const auditedExposureUsd = auditedTokens.reduce((s, t) => s + t.valueUsd, 0);
  const exitedWhalesTotal = auditedTokens.reduce(
    (s, t) => s + t.exitedCount + t.trimmingCount,
    0
  );
  const auditedWhalesTotal = auditedTokens.reduce(
    (s, t) => s + t.directionalWhaleCount,
    0
  );
  const marketMakersExcludedTotal = auditedTokens.reduce(
    (s, t) => s + t.marketMakerCount,
    0
  );
  const maxDexImpactPct = auditedTokens.reduce<number | null>((acc, t) => {
    if (t.dexImpactPct === null) return acc;
    return acc === null ? t.dexImpactPct : Math.max(acc, t.dexImpactPct);
  }, null);

  const overallVerdict = highestVerdict(auditedTokens.map((t) => t.verdict));

  // Highest-priority token for armed Blink + Squads proposal
  const verdictWeight = { UNWIND: 3, TRIM: 2, WATCH: 1, HOLD: 0 } as const;
  const prioritizedToken =
    [...auditedTokens].sort(
      (a, b) =>
        verdictWeight[b.verdict] - verdictWeight[a.verdict] ||
        b.whaleExitRatioPct - a.whaleExitRatioPct ||
        b.valueUsd - a.valueUsd
    )[0] ?? null;

  const flaggedTokens = auditedTokens.filter(
    (t) => t.verdict === "UNWIND" || t.verdict === "TRIM"
  );

  const headline =
    flaggedTokens.length > 0
      ? `${flaggedTokens.length} of ${auditedTokens.length} positions show directional whales rotating out`
      : auditedTokens.length > 0
        ? marketMakersExcludedTotal > 0
          ? `No directional whale exits across ${auditedTokens.length} holdings (${marketMakersExcludedTotal} MM bots filtered)`
          : `Directional counterparties remain positioned across ${auditedTokens.length} tracked holdings`
        : "No volatile non-stablecoin positions detected in this wallet";

  const summary = prioritizedToken
    ? prioritizedToken.directionalWhaleCount > 0
      ? `Audited ${shortAddr(walletAddress)} across ${auditedTokens.length} volatile holdings and checked ${auditedWhalesTotal} directional trader wallets. Priority position is ${prioritizedToken.symbol} (${fmtUsd(prioritizedToken.valueUsd)}, ${prioritizedToken.verdict}) with ${prioritizedToken.exitedCount + prioritizedToken.trimmingCount} of ${prioritizedToken.directionalWhaleCount} directional traders exiting.`
      : `Audited ${shortAddr(walletAddress)} across ${auditedTokens.length} volatile holdings (${marketMakersExcludedTotal} high-frequency market makers excluded from exit scoring). Top holding is ${prioritizedToken.symbol} (${fmtUsd(prioritizedToken.valueUsd)}, ${prioritizedToken.verdict}).`
    : `Wallet holds ${fmtUsd(portfolioTotalUsd)} across ${totalHoldingsCount} Solana balances.`;

  const auditedAtIso = new Date().toISOString();
  const blinkUrl = prioritizedToken
    ? buildBlinkUnwindUrl(
        origin,
        walletAddress,
        prioritizedToken.mint,
        prioritizedToken.suggestedUnwindPct || 25,
        prioritizedToken.symbol
      )
    : null;

  const squadsProposal = prioritizedToken
    ? buildSquadsUnwindProposal({
        walletAddress,
        token: prioritizedToken,
        origin,
        endpoints: trace.map((t) => t.endpoint),
        createdAtIso: auditedAtIso,
      })
    : null;

  pushTrace(
    4,
    "Policy verdict & Solana action arming",
    "/api/actions/unwind",
    200,
    2,
    auditedAtIso,
    `Verdict ${overallVerdict}${prioritizedToken ? ` | Armed ${prioritizedToken.symbol} ${prioritizedToken.suggestedUnwindPct || 25}% unwind Blink + Squads v4 proposal (${squadsProposal?.auditHash})` : ""}`
  );

  const report: WalletAuditReport = {
    schemaVersion: "wake/audit@1",
    auditedAtIso,
    walletAddress,
    presetLabel: findPresetLabel(walletAddress),
    solanaSlot: chainState.slot,
    solanaEpoch: chainState.epoch,
    coingeckoTier: "pro",
    portfolioTotalUsd,
    walletRealizedPnlUsd,
    walletUnrealizedPnlUsd,
    totalHoldingsCount,
    auditedExposureUsd,
    auditedTokens,
    overallVerdict,
    headline,
    summary,
    exitedWhalesTotal,
    auditedWhalesTotal,
    marketMakersExcludedTotal,
    maxDexImpactPct,
    policy,
    trace,
    topActionMint: prioritizedToken?.mint ?? null,
    blinkUrl,
    squadsProposal,
  };

  auditReportCache.set(cacheKey, { report, expiresAt: Date.now() + 90_000 });
  return report;
}
