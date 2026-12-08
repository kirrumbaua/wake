"use client";

import { useState } from "react";
import { Check, Copy, Terminal } from "lucide-react";
import { Button } from "@/components/ui/button";

interface CliMcpViewProps {
  activeWallet: string;
}

const MCP_TOOLS = [
  {
    name: "audit_wallet_counterparties",
    args: "{ wallet, maxTokens?, whaleExitRatioPct? }",
    desc: "Executes the full 4-stage wallet-to-trader audit via CoinGecko API and returns grounded verdicts, top trader dossiers, execution trace, and armed Blink/Squads payloads.",
  },
  {
    name: "inspect_token_whales",
    args: "{ wallet, mint? }",
    desc: "Returns detailed counterparty whale exit signals, 7-day holder chart velocity, and top DEX pool reserves for a specific SPL mint.",
  },
  {
    name: "build_unwind_proposal",
    args: "{ wallet, mint?, origin? }",
    desc: "Builds a deterministic Squads v4 multisig unwind proposal JSON stamped with a SHA-256 audit hash and Solana Actions Blink URL.",
  },
  {
    name: "watch_wallet_diff",
    args: "{ wallet }",
    desc: "Re-runs a fresh live audit and compares against the prior snapshot to detect new smart-money exits, liquidity drops, or verdict escalations.",
  },
  {
    name: "trace_whale_rotations",
    args: "{ wallet, mint? }",
    desc: "Filters out high-frequency market makers, traces where exiting directional whales rotated capital next, and returns 4 grounded risk hypotheses.",
  },
];

export function CliMcpView({ activeWallet }: CliMcpViewProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const cliSingle = `npm run agent -- --wallet ${activeWallet}`;
  const cliWatch = `npm run agent -- --wallet ${activeWallet} --watch 60 --squads-out ./squads-proposal.json`;
  const mcpConfig = JSON.stringify(
    {
      mcpServers: {
        wake: {
          command: "npx",
          args: ["tsx", "src/mcp/server.ts"],
          cwd: "/path/to/wake",
          env: {
            COINGECKO_API_KEY: "${COINGECKO_API_KEY}",
          },
        },
      },
    },
    null,
    2
  );

  async function copy(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 1800);
    } catch {
      // Ignore clipboard failures
    }
  }

  return (
    <section
      aria-label="Runnable CLI agent and stdio MCP server"
      className="flex flex-col gap-8"
    >
      <div className="flex flex-col gap-1 border-b border-border pb-5">
        <h1 className="text-2xl font-medium tracking-[-0.025em] text-foreground">
          Headless CLI &amp; stdio MCP server
        </h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Wake runs identically outside the browser with only{" "}
          <code className="font-mono text-xs text-foreground">
            COINGECKO_API_KEY
          </code>{" "}
          configured. Run autonomous watch loops in terminal or attach all 5
          tools directly to Claude Desktop, Cursor, or Antigravity via stdio
          MCP.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        {/* Left: Autonomous CLI Commands */}
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground">
                <Terminal className="size-3.5 text-muted-foreground" strokeWidth={1.75} />
                Single-pass grounded audit
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => copy("cli1", cliSingle)}
                className="h-7 gap-1 border-border bg-card px-2.5 text-xs"
              >
                {copiedId === "cli1" ? (
                  <Check className="size-3.5" strokeWidth={1.75} />
                ) : (
                  <Copy className="size-3.5" strokeWidth={1.75} />
                )}
                {copiedId === "cli1" ? "Copied" : "Copy"}
              </Button>
            </div>
            <pre className="overflow-x-auto rounded-xl border border-border bg-card p-4 font-mono text-xs text-foreground whitespace-pre-wrap break-all">
              {cliSingle}
            </pre>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-foreground">
                Autonomous watch loop + Squads v4 export
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => copy("cli2", cliWatch)}
                className="h-7 gap-1 border-border bg-card px-2.5 text-xs"
              >
                {copiedId === "cli2" ? (
                  <Check className="size-3.5" strokeWidth={1.75} />
                ) : (
                  <Copy className="size-3.5" strokeWidth={1.75} />
                )}
                {copiedId === "cli2" ? "Copied" : "Copy"}
              </Button>
            </div>
            <pre className="overflow-x-auto rounded-xl border border-border bg-card p-4 font-mono text-xs text-foreground whitespace-pre-wrap break-all">
              {cliWatch}
            </pre>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-foreground">
                Claude Desktop / Cursor MCP config
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => copy("mcp", mcpConfig)}
                className="h-7 gap-1 border-border bg-card px-2.5 text-xs"
              >
                {copiedId === "mcp" ? (
                  <Check className="size-3.5" strokeWidth={1.75} />
                ) : (
                  <Copy className="size-3.5" strokeWidth={1.75} />
                )}
                {copiedId === "mcp" ? "Copied" : "Copy"}
              </Button>
            </div>
            <pre className="overflow-x-auto rounded-xl border border-border bg-card p-4 font-mono text-xs leading-relaxed text-foreground">
              {mcpConfig}
            </pre>
          </div>
        </div>

        {/* Right: Exposed MCP Tools */}
        <div className="flex flex-col gap-3">
          <h2 className="text-sm font-medium text-foreground">
            Exposed stdio MCP tools (5)
          </h2>
          <div className="divide-y divide-border rounded-2xl border border-border bg-card">
            {MCP_TOOLS.map((tool) => (
              <div key={tool.name} className="flex flex-col gap-1.5 p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-mono text-xs font-medium text-[#b73408]">
                    {tool.name}
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {tool.args}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {tool.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
