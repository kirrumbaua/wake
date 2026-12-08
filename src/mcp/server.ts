import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { loadLocalEnvForCli } from "../lib/loadEnv";
import { runAutonomousCounterpartyAudit } from "../lib/agent/engine";

loadLocalEnvForCli();
import { isValidSolanaAddress } from "../lib/agent/policy";
import { buildSquadsUnwindProposal } from "../lib/agent/squads";
import { diffAuditSnapshots } from "../lib/agent/watch";
import type { WalletAuditReport } from "../lib/agent/types";

const lastAuditByWallet = new Map<string, WalletAuditReport>();

const server = new McpServer({
  name: "wake-solana-counterparty-agent",
  version: "1.0.0",
});

server.tool(
  "audit_wallet_counterparties",
  "Run Wake's 4-stage Solana wallet-to-trader counterparty audit using live CoinGecko API data and Solana Mainnet RPC. Returns grounded verdicts, top trader PnL exits, DEX impact, and armed Blink/Squads payloads.",
  {
    wallet: z
      .string()
      .describe("Solana wallet base58 public key to audit"),
    maxTokens: z
      .number()
      .int()
      .min(1)
      .max(4)
      .optional()
      .describe("Number of volatile SPL holdings to trace (default 3)"),
    whaleExitRatioPct: z
      .number()
      .min(10)
      .max(100)
      .optional()
      .describe("Policy trigger threshold for % of audited whales exiting (default 50)"),
  },
  async ({ wallet, maxTokens, whaleExitRatioPct }) => {
    if (!isValidSolanaAddress(wallet)) {
      return {
        isError: true,
        content: [
          {
            type: "text" as const,
            text: `Invalid Solana wallet address: ${wallet}`,
          },
        ],
      };
    }
    const report = await runAutonomousCounterpartyAudit({
      walletAddress: wallet,
      maxTokens: maxTokens ?? 3,
      policy:
        whaleExitRatioPct !== undefined ? { whaleExitRatioPct } : undefined,
    });
    lastAuditByWallet.set(wallet.trim(), report);
    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(report, null, 2),
        },
      ],
    };
  }
);

server.tool(
  "inspect_token_whales",
  "Inspect the audited counterparty whales, DEX depth, and 7-day holder velocity for a specific token mint inside a wallet audit.",
  {
    wallet: z.string().describe("Solana wallet base58 public key"),
    mint: z.string().optional().describe("Optional SPL mint to filter on"),
  },
  async ({ wallet, mint }) => {
    const report =
      lastAuditByWallet.get(wallet.trim()) ??
      (await runAutonomousCounterpartyAudit({ walletAddress: wallet }));
    lastAuditByWallet.set(wallet.trim(), report);

    const token = mint
      ? report.auditedTokens.find((t) => t.mint === mint.trim())
      : report.auditedTokens[0];

    if (!token) {
      return {
        isError: true,
        content: [
          {
            type: "text" as const,
            text: `Token mint ${mint ?? "(none)"} was not among audited volatile positions for ${wallet}.`,
          },
        ],
      };
    }

    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(
            {
              wallet: report.walletAddress,
              auditedAtIso: report.auditedAtIso,
              token,
              attribution: "Data provided by CoinGecko (https://www.coingecko.com/en/api)",
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

server.tool(
  "build_unwind_proposal",
  "Generate a grounded Squads v4 multisig unwind proposal JSON and Solana Actions Blink URL for a wallet's highest-risk or specified token.",
  {
    wallet: z.string().describe("Solana wallet / vault authority address"),
    mint: z.string().optional().describe("Optional SPL mint to arm unwind for"),
    origin: z
      .string()
      .optional()
      .describe("Public app origin for the Solana Blink URL"),
  },
  async ({ wallet, mint, origin }) => {
    const report =
      lastAuditByWallet.get(wallet.trim()) ??
      (await runAutonomousCounterpartyAudit({ walletAddress: wallet }));
    lastAuditByWallet.set(wallet.trim(), report);

    const token =
      (mint
        ? report.auditedTokens.find((t) => t.mint === mint.trim())
        : report.auditedTokens.find((t) => t.mint === report.topActionMint)) ??
      report.auditedTokens[0];

    if (!token) {
      return {
        isError: true,
        content: [
          {
            type: "text" as const,
            text: `No auditable volatile token found for ${wallet}.`,
          },
        ],
      };
    }

    const proposal = buildSquadsUnwindProposal({
      walletAddress: report.walletAddress,
      token,
      origin: origin ?? process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
      endpoints: report.trace.map((t) => t.endpoint),
    });

    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(proposal, null, 2),
        },
      ],
    };
  }
);

server.tool(
  "watch_wallet_diff",
  "Re-run a fresh live audit on a Solana wallet and compare against the previous cached snapshot to detect new whale exits or verdict escalations.",
  {
    wallet: z.string().describe("Solana wallet base58 public key to re-audit"),
  },
  async ({ wallet }) => {
    const trimmed = wallet.trim();
    const prev = lastAuditByWallet.get(trimmed) ?? null;
    const next = await runAutonomousCounterpartyAudit({
      walletAddress: trimmed,
      bypassCache: true,
    });
    lastAuditByWallet.set(trimmed, next);

    if (!prev) {
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(
              {
                status: "baseline_recorded",
                wallet: trimmed,
                auditedAtIso: next.auditedAtIso,
                overallVerdict: next.overallVerdict,
                headline: next.headline,
                note: "Call watch_wallet_diff again to compare live changes against this baseline.",
              },
              null,
              2
            ),
          },
        ],
      };
    }

    const diff = diffAuditSnapshots(prev, next);
    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(diff, null, 2),
        },
      ],
    };
  }
);

server.tool(
  "trace_whale_rotations",
  "Filter out market makers and return directional counterparty exits, where those whales rotated capital next, and 4 grounded token risk hypotheses.",
  {
    wallet: z.string().describe("Solana wallet base58 public key"),
    mint: z.string().optional().describe("Optional SPL mint to inspect"),
  },
  async ({ wallet, mint }) => {
    const trimmed = wallet.trim();
    if (!isValidSolanaAddress(trimmed)) {
      return {
        isError: true,
        content: [
          {
            type: "text" as const,
            text: `Invalid Solana wallet address: ${wallet}`,
          },
        ],
      };
    }

    const report =
      lastAuditByWallet.get(trimmed) ??
      (await runAutonomousCounterpartyAudit({ walletAddress: trimmed }));
    lastAuditByWallet.set(trimmed, report);

    const tokens = mint
      ? report.auditedTokens.filter((t) => t.mint === mint.trim())
      : report.auditedTokens;

    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(
            {
              wallet: report.walletAddress,
              auditedAtIso: report.auditedAtIso,
              marketMakersExcludedTotal: report.marketMakersExcludedTotal,
              tokens: tokens.map((tok) => ({
                symbol: tok.symbol,
                mint: tok.mint,
                verdict: tok.verdict,
                directionalWhales: tok.directionalWhaleCount,
                marketMakersExcluded: tok.marketMakerCount,
                rotationConsensus: tok.rotationConsensus,
                hypotheses: tok.hypotheses,
                exitingWhales: tok.counterparties
                  .filter((c) => c.signal === "EXITED" || c.signal === "TRIMMING")
                  .map((c) => ({
                    address: c.address,
                    signal: c.signal,
                    tokenRealizedPnlUsd: c.tokenRealizedPnlUsd,
                    rotatedInto: c.rotatedInto,
                    rotationSummary: c.rotationSummary,
                  })),
              })),
              attribution:
                "Data provided by CoinGecko (https://www.coingecko.com/en/api)",
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("Wake MCP server failed:", err);
  process.exit(1);
});
