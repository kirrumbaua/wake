import { NextRequest, NextResponse } from "next/server";
import { runAutonomousCounterpartyAudit } from "@/lib/agent/engine";
import { isValidSolanaAddress } from "@/lib/agent/policy";
import { DEFAULT_PRESET } from "@/lib/agent/presets";

export const dynamic = "force-dynamic";

function parseFinite(raw: string | null): number | undefined {
  if (raw === null || raw.trim() === "") return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const wallet = (searchParams.get("wallet") ?? DEFAULT_PRESET.address).trim();

  if (!isValidSolanaAddress(wallet)) {
    return NextResponse.json(
      { error: "Invalid Solana wallet address (expected base58 public key)" },
      { status: 400 }
    );
  }

  const maxTokens = parseFinite(searchParams.get("maxTokens"));
  const whaleExitRatioPct = parseFinite(searchParams.get("whaleExitRatioPct"));
  const top10HolderPct = parseFinite(searchParams.get("top10HolderPct"));
  const dexImpactPct = parseFinite(searchParams.get("dexImpactPct"));
  const holderBleed7dPct = parseFinite(searchParams.get("holderBleed7dPct"));
  const bypassCache = searchParams.get("fresh") === "1";

  const origin = req.nextUrl.origin;

  try {
    const report = await runAutonomousCounterpartyAudit({
      walletAddress: wallet,
      maxTokens,
      policy: {
        ...(whaleExitRatioPct !== undefined ? { whaleExitRatioPct } : {}),
        ...(top10HolderPct !== undefined ? { top10HolderPct } : {}),
        ...(dexImpactPct !== undefined ? { dexImpactPct } : {}),
        ...(holderBleed7dPct !== undefined ? { holderBleed7dPct } : {}),
      },
      origin,
      bypassCache,
    });

    const cacheHeaders: Record<string, string> = bypassCache
      ? { "Cache-Control": "no-store" }
      : {
          "Cache-Control": "public, s-maxage=30, stale-while-revalidate=60",
          "Vercel-CDN-Cache-Control":
            "public, s-maxage=30, stale-while-revalidate=60",
        };

    return NextResponse.json(report, {
      status: 200,
      headers: cacheHeaders,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to run autonomous counterparty audit",
      },
      { status: 502 }
    );
  }
}
