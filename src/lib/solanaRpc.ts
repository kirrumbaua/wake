import { Connection } from "@solana/web3.js";

export interface SolanaChainState {
  slot: number | null;
  epoch: number | null;
  rpcUrl: string;
  durationMs: number;
  live: boolean;
}

let cachedChain: { value: SolanaChainState; expiresAt: number } | null = null;

export async function getSolanaChainState(): Promise<SolanaChainState> {
  const now = Date.now();
  if (cachedChain && cachedChain.expiresAt > now) {
    return cachedChain.value;
  }

  const rpcUrl =
    process.env.SOLANA_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com";
  const start = Date.now();

  try {
    const conn = new Connection(rpcUrl, "confirmed");
    const epochInfo = await Promise.race([
      conn.getEpochInfo(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("Solana RPC timeout")), 3500)
      ),
    ]);
    const state: SolanaChainState = {
      slot: Number(epochInfo.absoluteSlot),
      epoch: Number(epochInfo.epoch),
      rpcUrl,
      durationMs: Date.now() - start,
      live: true,
    };
    cachedChain = { value: state, expiresAt: now + 30_000 };
    return state;
  } catch {
    return {
      slot: cachedChain?.value.slot ?? null,
      epoch: cachedChain?.value.epoch ?? null,
      rpcUrl,
      durationMs: Date.now() - start,
      live: false,
    };
  }
}
