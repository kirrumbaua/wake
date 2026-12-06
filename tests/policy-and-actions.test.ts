import { describe, expect, it } from "vitest";
import { evaluateTokenPolicy } from "@/lib/agent/policy";
import { buildSquadsUnwindProposal } from "@/lib/agent/squads";
import { diffAuditSnapshots } from "@/lib/agent/watch";
import {
  DEFAULT_POLICY,
  type AuditedTokenReport,
  type WalletAuditReport,
} from "@/lib/agent/types";

function makeTokenReport(
  overrides: Partial<AuditedTokenReport> = {}
): AuditedTokenReport {
  return {
    mint: "8x5VqbHA8D7NkD52uNuS5nnt3PwA8pLD34ymskeSo2Wn",
    symbol: "ZEREBRO",
    name: "Zerebro",
    coingeckoCoinId: "zerebro",
    balance: 5_600_000,
    priceUsd: 0.0234,
    valueUsd: 131_382,
    shareOfPortfolioPct: 3.65,
    h24ChangePct: -6.4,
    top10ConcentrationPct: 61.2,
    topHolderPct: 46.0,
    holderCountNow: 44100,
    holderDelta7dPct: -6.2,
    holdersSeries7d: [],
    totalDexReserveUsd: 2_061_015,
    topPoolName: "ZEREBRO / SOL",
    topPoolAddress: "3sjNoCnkkhWPVXYGDtem8rCciHSGc9jSFZuUAzKbvRVp",
    volume24hUsd: 2_523_471,
    dexImpactPct: 6.37,
    buys24h: 11771,
    sells24h: 12200,
    insightTitle: null,
    insightSummary: null,
    traderSourceMode: "top_traders",
    counterparties: [],
    exitedCount: 3,
    trimmingCount: 0,
    holdingCount: 1,
    whaleExitRatioPct: 75,
    verdict: "UNWIND",
    suggestedUnwindPct: 75,
    rationale: [],
    ...overrides,
  };
}

describe("Deterministic policy engine & Squads proposal builder", () => {
  it("escalates to UNWIND when majority smart money exited alongside concentrated supply or thin DEX depth", () => {
    const decision = evaluateTokenPolicy(
      {
        whaleExitRatioPct: 75,
        top10ConcentrationPct: 61.2,
        dexImpactPct: 6.37,
        holderDelta7dPct: -6.2,
        exitedCount: 3,
        auditedWhales: 4,
      },
      DEFAULT_POLICY
    );
    expect(decision.verdict).toBe("UNWIND");
    expect(decision.suggestedUnwindPct).toBeGreaterThanOrEqual(50);
    expect(decision.rationale.length).toBeGreaterThanOrEqual(2);
  });

  it("stays HOLD when smart money is holding and pool liquidity is deep", () => {
    const decision = evaluateTokenPolicy(
      {
        whaleExitRatioPct: 0,
        top10ConcentrationPct: 18,
        dexImpactPct: 0.2,
        holderDelta7dPct: 4.1,
        exitedCount: 0,
        auditedWhales: 3,
      },
      DEFAULT_POLICY
    );
    expect(decision.verdict).toBe("HOLD");
    expect(decision.suggestedUnwindPct).toBe(0);
  });

  it("builds a deterministic Squads v4 proposal JSON with grounded hash and Blink link", () => {
    const token = makeTokenReport();
    const proposal = buildSquadsUnwindProposal({
      walletAddress: "4GQeEya6ZTwvXre4Br6ZfDyfe2WQMkcDz2QbkJZazVqS",
      token,
      origin: "https://wake-agent.vercel.app",
      endpoints: [
        "/onchain/wallets/4GQeEya6ZTwvXre4Br6ZfDyfe2WQMkcDz2QbkJZazVqS/balances",
        "/onchain/networks/solana/tokens/8x5VqbHA8D7NkD52uNuS5nnt3PwA8pLD34ymskeSo2Wn/top_traders",
      ],
      createdAtIso: "2026-12-06T04:30:00.000Z",
    });

    expect(proposal.schema).toBe("squads-v4/proposal-draft@1");
    expect(proposal.tokenMint).toBe(token.mint);
    expect(proposal.unwindPercent).toBe(75);
    expect(proposal.auditHash).toHaveLength(16);
    expect(proposal.blinkActionUrl).toContain("/api/actions/unwind");
    expect(proposal.provenanceEndpoints.length).toBe(2);
  });

  it("detects verdict escalations and newly exited whales in watch-mode diff", () => {
    const prevToken = makeTokenReport({
      exitedCount: 1,
      whaleExitRatioPct: 25,
      verdict: "WATCH",
    });
    const nextToken = makeTokenReport({
      exitedCount: 3,
      whaleExitRatioPct: 75,
      verdict: "UNWIND",
    });

    const baseAudit: WalletAuditReport = {
      schemaVersion: "wake/audit@1",
      auditedAtIso: "2026-12-06T04:00:00.000Z",
      walletAddress: "4GQeEya6ZTwvXre4Br6ZfDyfe2WQMkcDz2QbkJZazVqS",
      presetLabel: "Multi-Asset Whale",
      solanaSlot: 478000000,
      solanaEpoch: 910,
      coingeckoTier: "pro",
      portfolioTotalUsd: 3_590_000,
      walletRealizedPnlUsd: 1_295_000_000,
      walletUnrealizedPnlUsd: -255_000_000,
      totalHoldingsCount: 987,
      auditedExposureUsd: 131_382,
      auditedTokens: [prevToken],
      overallVerdict: "WATCH",
      headline: "Watch",
      summary: "Summary",
      exitedWhalesTotal: 1,
      auditedWhalesTotal: 4,
      maxDexImpactPct: 6.37,
      policy: DEFAULT_POLICY,
      trace: [],
      topActionMint: prevToken.mint,
      blinkUrl: null,
      squadsProposal: null,
    };

    const nextAudit: WalletAuditReport = {
      ...baseAudit,
      auditedAtIso: "2026-12-06T04:05:00.000Z",
      auditedTokens: [nextToken],
      overallVerdict: "UNWIND",
      exitedWhalesTotal: 3,
    };

    const diff = diffAuditSnapshots(baseAudit, nextAudit);
    expect(diff.verdictChanged).toBe(true);
    expect(diff.nextVerdict).toBe("UNWIND");
    expect(diff.alerts.some((a) => a.severity === "high")).toBe(true);
  });
});
