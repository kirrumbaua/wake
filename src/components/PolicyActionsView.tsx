"use client";

import { useState } from "react";
import { Check, Copy, RotateCcw, Zap } from "lucide-react";
import { JupiterUnwindPanel } from "@/components/JupiterUnwindPanel";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { fmtUsd } from "@/lib/agent/format";
import {
  DEFAULT_POLICY,
  type AuditedTokenReport,
  type PolicyThresholds,
  type SquadsUnwindProposal,
} from "@/lib/agent/types";
import { cn } from "@/lib/utils";

interface PolicyActionsViewProps {
  auditedWallet: string;
  policy: PolicyThresholds;
  onChangePolicy: (next: PolicyThresholds) => void;
  evaluatedTokens: AuditedTokenReport[];
  priorityToken: AuditedTokenReport | null;
  proposal: SquadsUnwindProposal | null;
  connectedWallet: string | null;
  connectingWallet: boolean;
  onConnectWallet: () => void;
  onExecuteSwap: (
    swapTransactionBase64: string
  ) => Promise<{ signature: string; explorerUrl: string }>;
  onOpenBlinkModal: () => void;
}

export function PolicyActionsView({
  auditedWallet,
  policy,
  onChangePolicy,
  evaluatedTokens,
  priorityToken,
  proposal,
  connectedWallet,
  connectingWallet,
  onConnectWallet,
  onExecuteSwap,
  onOpenBlinkModal,
}: PolicyActionsViewProps) {
  const [copied, setCopied] = useState(false);
  const firstNum = (val: number | readonly number[]): number =>
    Array.isArray(val) ? Number(val[0]) : Number(val);

  const proposalJson = proposal ? JSON.stringify(proposal, null, 2) : "{}";

  async function copyJson() {
    try {
      await navigator.clipboard.writeText(proposalJson);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  }

  return (
    <section
      aria-label="Deterministic policy engine and armed Solana actions"
      className="flex flex-col gap-8"
    >
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-medium tracking-[-0.025em] text-foreground">
            Deterministic policy &amp; action armer
          </h1>
          <p className="text-sm text-muted-foreground">
            Zero external LLM key needed. Adjust threshold rules below to
            re-evaluate live CoinGecko findings and regenerate the Squads v4
            multisig unwind proposal immediately.
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onChangePolicy(DEFAULT_POLICY)}
          className="h-8 gap-1.5 border-border bg-card text-xs"
        >
          <RotateCcw className="size-3.5" strokeWidth={1.5} />
          Reset defaults
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
        {/* Left: Threshold Sliders + Live Verdict Impact */}
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-5 rounded-2xl border border-border bg-card p-5">
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-foreground">
                  Smart counterparty exit trigger
                </span>
                <span className="font-mono font-medium tabular-nums text-[#b73408]">
                  {policy.whaleExitRatioPct}%
                </span>
              </div>
              <Slider
                aria-label="Smart counterparty exit ratio threshold"
                min={20}
                max={100}
                step={5}
                value={[policy.whaleExitRatioPct]}
                onValueChange={(v) =>
                  onChangePolicy({ ...policy, whaleExitRatioPct: firstNum(v) })
                }
              />
              <span className="text-[11px] text-muted-foreground">
                Flags token when audited top whales exiting or trimming reach
                this ratio
              </span>
            </div>

            <Separator />

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-foreground">
                  Top-10 holder concentration ceiling
                </span>
                <span className="font-mono font-medium tabular-nums text-foreground">
                  {policy.top10HolderPct}%
                </span>
              </div>
              <Slider
                aria-label="Top 10 holder concentration limit"
                min={15}
                max={95}
                step={5}
                value={[policy.top10HolderPct]}
                onValueChange={(v) =>
                  onChangePolicy({ ...policy, top10HolderPct: firstNum(v) })
                }
              />
              <span className="text-[11px] text-muted-foreground">
                Triggers concentration penalty when top 10 accounts exceed this
                supply share
              </span>
            </div>

            <Separator />

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-foreground">
                  DEX pool exit impact limit
                </span>
                <span className="font-mono font-medium tabular-nums text-foreground">
                  {policy.dexImpactPct}%
                </span>
              </div>
              <Slider
                aria-label="DEX pool exit impact limit"
                min={1}
                max={30}
                step={1}
                value={[policy.dexImpactPct]}
                onValueChange={(v) =>
                  onChangePolicy({ ...policy, dexImpactPct: firstNum(v) })
                }
              />
              <span className="text-[11px] text-muted-foreground">
                Triggers liquidity penalty when your position exceeds this share
                of top DEX pool reserves
              </span>
            </div>

            <Separator />

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-foreground">
                  7-day holder contraction trigger
                </span>
                <span className="font-mono font-medium tabular-nums text-foreground">
                  {policy.holderBleed7dPct}%
                </span>
              </div>
              <Slider
                aria-label="7-day holder contraction trigger"
                min={-25}
                max={0}
                step={1}
                value={[policy.holderBleed7dPct]}
                onValueChange={(v) =>
                  onChangePolicy({ ...policy, holderBleed7dPct: firstNum(v) })
                }
              />
              <span className="text-[11px] text-muted-foreground">
                Flags token when 7-day CoinGecko holder count drops past this
                percentage
              </span>
            </div>
          </div>

          {/* Live Re-Evaluated Token Verdicts */}
          <div className="flex flex-col gap-2.5">
            <h2 className="text-sm font-medium text-foreground">
              Live policy outcome
            </h2>
            <div className="divide-y divide-border rounded-2xl border border-border bg-card">
              {evaluatedTokens.map((tok) => (
                <div
                  key={tok.mint}
                  className="flex items-center justify-between gap-3 px-4 py-3 text-xs tabular-nums"
                >
                  <div className="flex flex-col">
                    <span className="font-medium text-foreground">
                      {tok.symbol}
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      {fmtUsd(tok.valueUsd)} | {Math.round(tok.whaleExitRatioPct)}%
                      whales exiting
                    </span>
                  </div>
                  <span
                    className={cn(
                      "font-medium",
                      tok.verdict === "UNWIND"
                        ? "text-[#b73408]"
                        : tok.verdict === "TRIM" || tok.verdict === "WATCH"
                          ? "text-[#8f5a06]"
                          : "text-[#097962]"
                    )}
                  >
                    {tok.verdict}
                    {tok.suggestedUnwindPct > 0
                      ? ` (${tok.suggestedUnwindPct}%)`
                      : ""}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Executable Jupiter Unwind + Live Squads v4 Proposal JSON */}
        <div className="flex flex-col gap-5">
          <JupiterUnwindPanel
            auditedWallet={auditedWallet}
            auditedTokens={evaluatedTokens}
            targetToken={priorityToken}
            proposal={proposal}
            connectedWallet={connectedWallet}
            connectingWallet={connectingWallet}
            onConnectWallet={onConnectWallet}
            onExecuteSwap={onExecuteSwap}
          />

          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-medium text-foreground">
                Squads v4 unwind proposal draft
              </h2>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onOpenBlinkModal}
                  className="h-8 gap-1.5 border-border bg-card text-xs"
                >
                  <Zap className="size-3.5" strokeWidth={1.5} />
                  Test Blink
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={copyJson}
                  className="h-8 gap-1.5 text-xs"
                >
                  {copied ? (
                    <>
                      <Check className="size-3.5" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="size-3.5" />
                      Copy JSON
                    </>
                  )}
                </Button>
              </div>
            </div>

            <pre className="max-h-[420px] overflow-auto rounded-2xl border border-border bg-card p-5 font-mono text-xs leading-relaxed text-foreground whitespace-pre-wrap break-all">
              {proposalJson}
            </pre>
          </div>
        </div>
      </div>
    </section>
  );
}
