import { NextResponse } from "next/server";
import { resolveCoinGeckoApiKey } from "@/lib/coingecko";
import { getSolanaChainState } from "@/lib/solanaRpc";

export const dynamic = "force-dynamic";

export async function GET() {
  const hasKey = resolveCoinGeckoApiKey().length > 0;
  const chain = await getSolanaChainState();
  return NextResponse.json(
    {
      status: hasKey ? "ok" : "missing_key",
      agent: "wake",
      coingeckoTier: hasKey ? "pro" : "unconfigured",
      solanaSlot: chain.slot,
      solanaEpoch: chain.epoch,
      timestampIso: new Date().toISOString(),
    },
    { status: 200 }
  );
}
