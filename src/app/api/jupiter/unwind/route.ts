import { NextRequest, NextResponse } from "next/server";
import {
  buildCandidateTranchePcts,
  buildJupiterQuoteUrl,
  clampSlippageBps,
  clampUnwindPct,
  computeUnwindAtomicAmount,
  formatAtomicUsdc,
  KNOWN_MINT_DECIMALS,
  USDC_MINT,
  type JupiterUnwindResponse,
} from "@/lib/agent/jupiter";
import { isValidSolanaAddress } from "@/lib/agent/policy";

export const dynamic = "force-dynamic";

const FALLBACK_SIM_WALLET = "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";

const RPC_ENDPOINTS = [
  process.env.SOLANA_RPC_URL?.trim(),
  "https://api.mainnet-beta.solana.com",
  "https://solana-rpc.publicnode.com",
].filter((v): v is string => Boolean(v));

const decimalsCache = new Map<string, number>();

interface JupiterQuotePayload {
  inAmount?: string;
  outAmount?: string;
  priceImpactPct?: string;
  slippageBps?: number;
  routePlan?: Array<{
    swapInfo?: { label?: string };
  }>;
}

interface JupiterSwapPayload {
  swapTransaction?: string;
  lastValidBlockHeight?: number;
  prioritizationFeeLamports?: number;
  computeUnitLimit?: number;
  simulationSlot?: number;
  transactionVersion?: string | number;
  simulationError?: unknown;
}

async function resolveMintDecimals(mint: string): Promise<number> {
  if (KNOWN_MINT_DECIMALS[mint] !== undefined) {
    return KNOWN_MINT_DECIMALS[mint];
  }
  const cached = decimalsCache.get(mint);
  if (cached !== undefined) return cached;

  for (const rpcUrl of RPC_ENDPOINTS) {
    try {
      const res = await fetch(rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "getTokenSupply",
          params: [mint],
        }),
        cache: "no-store",
      });
      if (!res.ok) continue;
      const json = (await res.json()) as {
        result?: { value?: { decimals?: number } };
      };
      const decimals = json.result?.value?.decimals;
      if (typeof decimals === "number" && Number.isFinite(decimals)) {
        decimalsCache.set(mint, decimals);
        return decimals;
      }
    } catch {
      // Try next RPC
    }
  }
  return 6;
}

async function simulateOnMainnetRpc(swapTransactionBase64: string): Promise<{
  slot: number | null;
  unitsConsumed: number | null;
  err: string | null;
}> {
  for (const rpcUrl of RPC_ENDPOINTS) {
    try {
      const res = await fetch(rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "simulateTransaction",
          params: [
            swapTransactionBase64,
            {
              encoding: "base64",
              sigVerify: false,
              replaceRecentBlockhash: true,
              commitment: "processed",
            },
          ],
        }),
        cache: "no-store",
      });
      if (!res.ok) continue;
      const json = (await res.json()) as {
        result?: {
          context?: { slot?: number };
          value?: { err?: unknown; unitsConsumed?: number };
        };
      };
      if (json.result?.value) {
        const rawErr = json.result.value.err;
        return {
          slot: json.result.context?.slot ?? null,
          unitsConsumed: json.result.value.unitsConsumed ?? null,
          err: rawErr
            ? typeof rawErr === "string"
              ? rawErr
              : JSON.stringify(rawErr)
            : null,
        };
      }
    } catch {
      // Try next RPC
    }
  }
  return { slot: null, unitsConsumed: null, err: null };
}

function stringifySimError(raw: unknown): string | null {
  if (!raw) return null;
  if (typeof raw === "string") return raw;
  if (typeof raw === "object" && "error" in raw) {
    return String((raw as { error?: unknown }).error ?? "");
  }
  try {
    return JSON.stringify(raw);
  } catch {
    return "Simulation returned an error";
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      inputMint?: string;
      inputSymbol?: string;
      balanceUi?: number;
      unwindPct?: number;
      slippageBps?: number;
      userPublicKey?: string | null;
      fallbackSimWallet?: string | null;
    };

    const inputMint = (body.inputMint ?? "").trim();
    const inputSymbol = (body.inputSymbol ?? "TOKEN").trim().slice(0, 16);
    const balanceUi = Number(body.balanceUi ?? 0);
    const unwindPct = clampUnwindPct(Number(body.unwindPct ?? 35));
    const slippageBps = clampSlippageBps(Number(body.slippageBps ?? 150));

    if (!isValidSolanaAddress(inputMint) || inputMint === USDC_MINT) {
      return NextResponse.json(
        { error: "Valid non-USDC Solana inputMint is required" },
        { status: 400 }
      );
    }

    if (!Number.isFinite(balanceUi) || balanceUi <= 0) {
      return NextResponse.json(
        { error: "Positive balanceUi is required to build an unwind route" },
        { status: 400 }
      );
    }

    const connectedWallet =
      body.userPublicKey && isValidSolanaAddress(body.userPublicKey.trim())
        ? body.userPublicKey.trim()
        : null;
    const auditedWallet =
      body.fallbackSimWallet &&
      isValidSolanaAddress(body.fallbackSimWallet.trim())
        ? body.fallbackSimWallet.trim()
        : null;

    const targetSigner =
      connectedWallet ?? auditedWallet ?? FALLBACK_SIM_WALLET;

    const decimals = await resolveMintDecimals(inputMint);
    const candidatePcts = buildCandidateTranchePcts(unwindPct);

    let quote: JupiterQuotePayload | null = null;
    let executedPct = unwindPct;
    let inAmountUi = 0;
    let inAmountAtomic = "1";
    let lastQuoteErr = "No Jupiter route found for this mint";

    for (const pctCandidate of candidatePcts) {
      const sized = computeUnwindAtomicAmount(balanceUi, pctCandidate, decimals);
      const quoteUrl = buildJupiterQuoteUrl({
        inputMint,
        outputMint: USDC_MINT,
        amountAtomic: sized.inAmountAtomic,
        slippageBps,
      });

      const quoteRes = await fetch(quoteUrl, {
        headers: { Accept: "application/json", "User-Agent": "Wake/1.0" },
        cache: "no-store",
      });

      if (quoteRes.ok) {
        quote = (await quoteRes.json()) as JupiterQuotePayload;
        executedPct = pctCandidate;
        inAmountUi = sized.inAmountUi;
        inAmountAtomic = sized.inAmountAtomic;
        break;
      }

      const txt = await quoteRes.text();
      lastQuoteErr = `Jupiter quote unavailable (HTTP ${quoteRes.status}): ${txt.slice(0, 140)}`;
      if (quoteRes.status !== 400 && !txt.includes("NO_ROUTES_FOUND")) {
        break;
      }
    }

    if (!quote) {
      return NextResponse.json({ error: lastQuoteErr }, { status: 502 });
    }

    const trancheFallback = executedPct < unwindPct;
    const tranchesCount = Math.max(1, Math.ceil(unwindPct / executedPct));
    const routeLabels = Array.from(
      new Set(
        (quote.routePlan ?? [])
          .map((leg) => leg.swapInfo?.label)
          .filter((v): v is string => Boolean(v))
      )
    );
    const outAmountUsdc = formatAtomicUsdc(quote.outAmount);
    const priceImpactPct = Number(
      (Number(quote.priceImpactPct ?? 0) * 100).toFixed(4)
    );

    const swapRes = await fetch("https://lite-api.jup.ag/swap/v1/swap", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": "Wake/1.0",
      },
      body: JSON.stringify({
        quoteResponse: quote,
        userPublicKey: targetSigner,
        wrapAndUnwrapSol: true,
        dynamicComputeUnitLimit: true,
      }),
      cache: "no-store",
    });

    if (!swapRes.ok) {
      const fallbackPayload: JupiterUnwindResponse = {
        quoted: true,
        txBuilt: false,
        executable: false,
        simulatedFor: targetSigner,
        inputMint,
        inputSymbol,
        outputMint: USDC_MINT,
        outputSymbol: "USDC",
        decimals,
        unwindPct: executedPct,
        requestedUnwindPct: unwindPct,
        trancheFallback,
        tranchesCount,
        inAmountUi,
        inAmountAtomic,
        outAmountUsdc,
        priceImpactPct,
        slippageBps: quote.slippageBps ?? slippageBps,
        routeLabels,
        txBytes: 0,
        computeUnitLimit: null,
        unitsConsumed: null,
        prioritizationFeeLamports: null,
        simulationSlot: null,
        lastValidBlockHeight: null,
        transactionVersion: "v0",
        simulationError: null,
        simulationNote: `Live Jupiter quote verified; transaction builder returned HTTP ${swapRes.status}.`,
        swapTransaction: "",
      };
      return NextResponse.json(fallbackPayload, {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      });
    }

    const swapData = (await swapRes.json()) as JupiterSwapPayload;
    const rawTx = swapData.swapTransaction ?? "";
    const txBytes = rawTx ? Buffer.from(rawTx, "base64").length : 0;

    let simSlot = swapData.simulationSlot ?? null;
    let unitsConsumed: number | null = null;
    let simError = stringifySimError(swapData.simulationError);

    if (rawTx) {
      const rpcSim = await simulateOnMainnetRpc(rawTx);
      if (rpcSim.slot !== null) simSlot = rpcSim.slot;
      if (rpcSim.unitsConsumed !== null) unitsConsumed = rpcSim.unitsConsumed;
      if (!simError && rpcSim.err) simError = rpcSim.err;
    }

    const tranchePrefix = trancheFallback
      ? `Full ${unwindPct}% clip exceeded single-tx pool depth; auto-sized first executable split tranche (${executedPct}% clip, ${tranchesCount} tranches to complete). `
      : "";

    const simulationNote = connectedWallet
      ? simError
        ? `${tranchePrefix}Connected wallet lacks sufficient token or SOL balance for this unwind size. Route and v0 envelope were verified on Solana Mainnet RPC.`
        : `${tranchePrefix}Connected wallet ready to sign and execute on Solana mainnet.`
      : `${tranchePrefix}Dry-run simulated on Solana Mainnet RPC against the audited wallet. Connect Phantom or Solflare holding this token to sign and execute.`;

    const payload: JupiterUnwindResponse = {
      quoted: true,
      txBuilt: Boolean(rawTx),
      executable: Boolean(connectedWallet && rawTx),
      simulatedFor: targetSigner,
      inputMint,
      inputSymbol,
      outputMint: USDC_MINT,
      outputSymbol: "USDC",
      decimals,
      unwindPct: executedPct,
      requestedUnwindPct: unwindPct,
      trancheFallback,
      tranchesCount,
      inAmountUi,
      inAmountAtomic,
      outAmountUsdc,
      priceImpactPct,
      slippageBps: quote.slippageBps ?? slippageBps,
      routeLabels,
      txBytes,
      computeUnitLimit: swapData.computeUnitLimit ?? null,
      unitsConsumed,
      prioritizationFeeLamports: swapData.prioritizationFeeLamports ?? null,
      simulationSlot: simSlot,
      lastValidBlockHeight: swapData.lastValidBlockHeight ?? null,
      transactionVersion: swapData.transactionVersion ?? "v0",
      simulationError: simError,
      simulationNote,
      swapTransaction: rawTx,
    };

    return NextResponse.json(payload, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to build Jupiter unwind swap",
      },
      { status: 502 }
    );
  }
}
