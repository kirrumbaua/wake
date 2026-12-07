import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { POST as postJupiterUnwind } from "@/app/api/jupiter/unwind/route";
import { POST as postSolanaSend } from "@/app/api/solana/send/route";
import {
  buildCandidateTranchePcts,
  buildJupiterQuoteUrl,
  clampSlippageBps,
  clampUnwindPct,
  computeUnwindAtomicAmount,
  formatAtomicUsdc,
  SOL_MINT,
  USDC_MINT,
} from "@/lib/agent/jupiter";

describe("Jupiter unwind math and API guards", () => {
  it("builds descending split-tranche fallback schedule for thin pools", () => {
    expect(buildCandidateTranchePcts(75)).toEqual([75, 25, 10, 5, 2, 1]);
    expect(buildCandidateTranchePcts(25)).toEqual([25, 10, 5, 2, 1]);
    expect(buildCandidateTranchePcts(1)).toEqual([1]);
  });

  it("computes atomic unwind quantities accurately across token decimals", () => {
    expect(computeUnwindAtomicAmount(100, 50, 6)).toEqual({
      inAmountUi: 50,
      inAmountAtomic: "50000000",
    });
    expect(computeUnwindAtomicAmount(2.5, 25, 9)).toEqual({
      inAmountUi: 0.625,
      inAmountAtomic: "625000000",
    });
    expect(computeUnwindAtomicAmount(10_000, 150, 5)).toEqual({
      inAmountUi: 10_000,
      inAmountAtomic: "1000000000",
    });
  });

  it("clamps unwind percentages, slippage bps, and formats USDC amounts", () => {
    expect(clampUnwindPct(0)).toBe(1);
    expect(clampUnwindPct(140)).toBe(100);
    expect(clampSlippageBps(2)).toBe(10);
    expect(clampSlippageBps(9999)).toBe(5000);
    expect(formatAtomicUsdc("12450500")).toBe(12.45);
    expect(formatAtomicUsdc(undefined)).toBe(0);

    const url = buildJupiterQuoteUrl({
      inputMint: SOL_MINT,
      amountAtomic: "1000000000",
      slippageBps: 150,
    });
    expect(url).toContain("lite-api.jup.ag/swap/v1/quote");
    expect(url).toContain(`outputMint=${USDC_MINT}`);
    expect(url).toContain("slippageBps=150");
  });

  it("rejects USDC or invalid inputMint on POST /api/jupiter/unwind with HTTP 400", async () => {
    const reqInvalid = new NextRequest("http://localhost:3000/api/jupiter/unwind", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        inputMint: "bad-mint",
        balanceUi: 10,
        unwindPct: 50,
      }),
    });
    expect((await postJupiterUnwind(reqInvalid)).status).toBe(400);

    const reqUsdc = new NextRequest("http://localhost:3000/api/jupiter/unwind", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        inputMint: USDC_MINT,
        balanceUi: 100,
        unwindPct: 50,
      }),
    });
    expect((await postJupiterUnwind(reqUsdc)).status).toBe(400);
  });

  it("rejects empty signedTransaction on POST /api/solana/send with HTTP 400", async () => {
    const req = new NextRequest("http://localhost:3000/api/solana/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ signedTransaction: "" }),
    });
    expect((await postSolanaSend(req)).status).toBe(400);
  });
});
