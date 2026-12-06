import { describe, expect, it } from "vitest";
import {
  classifyWhaleCounterparty,
  computeHolderDelta7d,
  isValidSolanaAddress,
  selectAuditableHoldings,
} from "@/lib/agent/policy";
import type { WalletHolding } from "@/lib/agent/types";

describe("Solana wallet validation & holding selection", () => {
  it("validates base58 Solana public keys cleanly", () => {
    expect(
      isValidSolanaAddress("4GQeEya6ZTwvXre4Br6ZfDyfe2WQMkcDz2QbkJZazVqS")
    ).toBe(true);
    expect(
      isValidSolanaAddress("8sLbNZoA1cfnvMJLPfp98ZLAnFSYCFApfJKMbiXNLwxj")
    ).toBe(true);
    expect(isValidSolanaAddress("0x1234567890abcdef")).toBe(false);
    expect(isValidSolanaAddress("short")).toBe(false);
    expect(isValidSolanaAddress("invalid-chars-O0Il!")).toBe(false);
  });

  it("filters stablecoins and dust while prioritizing volatile SPL positions", () => {
    const holdings: WalletHolding[] = [
      {
        mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
        symbol: "USDC",
        name: "USD Coin",
        coingeckoCoinId: "usd-coin",
        balance: 1_200_000,
        priceUsd: 1,
        valueUsd: 1_200_000,
        h24ChangePct: 0.01,
        isStablecoin: true,
        isNativeSol: false,
      },
      {
        mint: "8x5VqbHA8D7NkD52uNuS5nnt3PwA8pLD34ymskeSo2Wn",
        symbol: "ZEREBRO",
        name: "Zerebro",
        coingeckoCoinId: "zerebro",
        balance: 5_600_000,
        priceUsd: 0.0234,
        valueUsd: 131_382,
        h24ChangePct: -8.2,
        isStablecoin: false,
        isNativeSol: false,
      },
      {
        mint: "So11111111111111111111111111111111111111112",
        symbol: "SOL",
        name: "Wrapped SOL",
        coingeckoCoinId: "wrapped-solana",
        balance: 4000,
        priceUsd: 59,
        valueUsd: 236_000,
        h24ChangePct: -2.1,
        isStablecoin: false,
        isNativeSol: true,
      },
      {
        mint: "dustMint11111111111111111111111111111111111",
        symbol: "DUST",
        name: "Dust Coin",
        coingeckoCoinId: null,
        balance: 10,
        priceUsd: 0.001,
        valueUsd: 0.01,
        h24ChangePct: null,
        isStablecoin: false,
        isNativeSol: false,
      },
      {
        mint: "Dz9mQ9NzkBcCsuGPFJ3r1bS4wgqKMHBPiVuniW8Mbonk",
        symbol: "USELESS",
        name: "Useless",
        coingeckoCoinId: "useless",
        balance: 1_000_000,
        priceUsd: 0.114,
        valueUsd: 114_256,
        h24ChangePct: 4.5,
        isStablecoin: false,
        isNativeSol: false,
      },
    ];

    const selected = selectAuditableHoldings(holdings, 3);
    // Volatile non-native SPL positions are prioritized first, native SOL included as fallback/anchor, stables and dust excluded
    expect(selected.map((h) => h.symbol)).toEqual(["ZEREBRO", "USELESS", "SOL"]);
  });
});

describe("Hop-3 whale counterparty exit classifier", () => {
  it("flags a profitable whale who sold out to near-zero balance as EXITED", () => {
    const res = classifyWhaleCounterparty({
      address: "BiozYn55Y7p1Sbi83n93zS3Tm5EHHXMGKC9EQfSvg2So",
      source: "top_trader",
      tokenRealizedPnlUsd: 3_330_388,
      tokenBuyUsd: 640_526,
      tokenSellUsd: 3_970_915,
      buyCount: 24,
      sellCount: 85,
      tokenBalanceRemaining: 0,
      walletTotalBalanceUsd: 19_552,
      walletTotalRealizedPnlUsd: 8_761_092,
      recentSellCount: 0,
      recentBuyCount: 0,
    });

    expect(res.signal).toBe("EXITED");
    expect(res.isBotLike).toBe(false);
    expect(res.signalReason.toLowerCase()).toContain("exited");
  });

  it("flags a high-frequency market maker (>2500 fills) as bot-like while still classifying remaining inventory", () => {
    const res = classifyWhaleCounterparty({
      address: "7dGrdJRYtsNR8UYxZ3TnifXGjGc9eRYLq9sELwYpuuUu",
      source: "top_trader",
      tokenRealizedPnlUsd: 3_250_811,
      tokenBuyUsd: 10_793_635,
      tokenSellUsd: 14_044_446,
      buyCount: 12002,
      sellCount: 12639,
      tokenBalanceRemaining: null,
      walletTotalBalanceUsd: 4_100_000,
      walletTotalRealizedPnlUsd: 9_500_000,
      recentSellCount: 4,
      recentBuyCount: 1,
    });

    expect(res.isBotLike).toBe(true);
    expect(res.signal).toBe("EXITED");
  });

  it("flags active net buyers holding live token inventory as ACCUMULATING or HOLDING", () => {
    const acc = classifyWhaleCounterparty({
      address: "WhaleHold1111111111111111111111111111111111",
      source: "top_holder",
      tokenRealizedPnlUsd: 120_000,
      tokenBuyUsd: 500_000,
      tokenSellUsd: 50_000,
      buyCount: 12,
      sellCount: 2,
      tokenBalanceRemaining: 450_000,
      walletTotalBalanceUsd: 2_400_000,
      walletTotalRealizedPnlUsd: 640_000,
      recentSellCount: 0,
      recentBuyCount: 5,
    });
    expect(acc.signal).toBe("ACCUMULATING");
  });

  it("computes 7-day holder count velocity accurately", () => {
    const delta = computeHolderDelta7d([
      { ts: "2026-11-29T00:00:00Z", holders: 10000 },
      { ts: "2026-12-03T00:00:00Z", holders: 9600 },
      { ts: "2026-12-06T00:00:00Z", holders: 9200 },
    ]);
    expect(delta).toBeCloseTo(-8.0, 2);
  });
});
