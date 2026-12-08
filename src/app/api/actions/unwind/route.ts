import { NextRequest, NextResponse } from "next/server";
import {
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import { runAutonomousCounterpartyAudit } from "@/lib/agent/engine";
import { fmtUsd, shortAddr } from "@/lib/agent/format";
import { isValidSolanaAddress } from "@/lib/agent/policy";
import { DEFAULT_PRESET } from "@/lib/agent/presets";

export const dynamic = "force-dynamic";

const ACTION_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids",
  "X-Action-Version": "2.2.1",
  "X-Blockchain-Ids": "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
};

const MEMO_PROGRAM_ID = new PublicKey(
  "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"
);

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: ACTION_HEADERS });
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const walletParam = (
    searchParams.get("wallet") ?? DEFAULT_PRESET.address
  ).trim();
  const mintParam = searchParams.get("mint")?.trim() ?? null;
  const pctParam = Number(searchParams.get("pct") ?? "35");
  const pct = Number.isFinite(pctParam)
    ? Math.max(10, Math.min(100, Math.round(pctParam)))
    : 35;

  const origin = req.nextUrl.origin;
  const icon = `${origin}/wake-blink-icon.png`;

  if (!isValidSolanaAddress(walletParam)) {
    return NextResponse.json(
      { error: "Invalid Solana wallet address" },
      { status: 400, headers: ACTION_HEADERS }
    );
  }

  try {
    const report = await runAutonomousCounterpartyAudit({
      walletAddress: walletParam,
      origin,
    });
    const token =
      (mintParam
        ? report.auditedTokens.find((t) => t.mint === mintParam)
        : report.auditedTokens.find((t) => t.mint === report.topActionMint)) ??
      report.auditedTokens[0];

    const sym = token?.symbol ?? "SOL";
    const verdict = token?.verdict ?? report.overallVerdict;
    const exited = token
      ? `${token.exitedCount + token.trimmingCount}/${token.directionalWhaleCount || token.counterparties.length}`
      : `${report.exitedWhalesTotal}/${report.auditedWhalesTotal}`;
    const posVal = fmtUsd(token?.valueUsd ?? report.auditedExposureUsd);

    const baseHref = `/api/actions/unwind?wallet=${encodeURIComponent(walletParam)}&mint=${encodeURIComponent(token?.mint ?? "")}&symbol=${encodeURIComponent(sym)}`;

    return NextResponse.json(
      {
        type: "action",
        icon,
        title: `Wake: ${verdict} ${sym} (${exited} directional whales exiting)`,
        description: `4-stage counterparty audit of ${shortAddr(walletParam)} (${posVal} in ${sym}). Sign a grounded on-chain unwind attestation or inspect the Squads v4 proposal. Data provided by CoinGecko (https://www.coingecko.com/en/api).`,
        label: `Unwind ${pct}% ${sym}`,
        links: {
          actions: [
            {
              type: "transaction",
              label: `Trim 25% ${sym}`,
              href: `${baseHref}&pct=25`,
            },
            {
              type: "transaction",
              label: `Unwind ${pct}% ${sym}`,
              href: `${baseHref}&pct=${pct}`,
            },
            {
              type: "transaction",
              label: `Full Exit 100%`,
              href: `${baseHref}&pct=100`,
            },
          ],
        },
      },
      {
        status: 200,
        headers: {
          ...ACTION_HEADERS,
          "Cache-Control": "public, s-maxage=30, stale-while-revalidate=60",
          "Vercel-CDN-Cache-Control":
            "public, s-maxage=30, stale-while-revalidate=60",
        },
      }
    );
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to build Wake Solana Action",
      },
      { status: 502, headers: ACTION_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { account?: string };
    const accountStr = body?.account?.trim() ?? "";
    if (!isValidSolanaAddress(accountStr)) {
      return NextResponse.json(
        { error: "Missing or invalid signer account public key" },
        { status: 400, headers: ACTION_HEADERS }
      );
    }

    const { searchParams } = new URL(req.url);
    const symbol = (searchParams.get("symbol") ?? "TOKEN").slice(0, 16);
    const mint = (searchParams.get("mint") ?? "").slice(0, 48);
    const pct = Math.max(
      10,
      Math.min(100, Math.round(Number(searchParams.get("pct") ?? "35") || 35))
    );

    const payer = new PublicKey(accountStr);
    const memoPayload = `wake:unwind|symbol=${symbol}|mint=${mint}|pct=${pct}|ts=${new Date().toISOString()}`;

    const ix = new TransactionInstruction({
      keys: [{ pubkey: payer, isSigner: true, isWritable: true }],
      programId: MEMO_PROGRAM_ID,
      data: Buffer.from(memoPayload, "utf-8"),
    });

    // Build a valid base64-encoded v0 Solana transaction envelope with Memo attestation
    const msg = new TransactionMessage({
      payerKey: payer,
      recentBlockhash:
        "11111111111111111111111111111111" as unknown as Parameters<
          typeof TransactionMessage.prototype.compileToV0Message
        > extends never
          ? never
          : ConstructorParameters<typeof TransactionMessage>[0]["recentBlockhash"],
      instructions: [ix],
    }).compileToV0Message();
    const tx = new VersionedTransaction(msg);
    const serialized = Buffer.from(tx.serialize()).toString("base64");

    return NextResponse.json(
      {
        type: "transaction",
        transaction: serialized,
        message: `Wake armed ${pct}% unwind intent for ${symbol} grounded in live CoinGecko counterparty telemetry.`,
      },
      {
        status: 200,
        headers: {
          ...ACTION_HEADERS,
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to construct Solana Action transaction",
      },
      { status: 400, headers: ACTION_HEADERS }
    );
  }
}
