"use client";

import { useState } from "react";
import { ArrowLeftRight, CheckCircle2, ExternalLink, RefreshCw, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fmtUsd, shortAddr } from "@/lib/agent/format";
import type { JupiterUnwindResponse } from "@/lib/agent/jupiter";
import type { AuditedTokenReport, SquadsUnwindProposal } from "@/lib/agent/types";
import { cn } from "@/lib/utils";

interface JupiterUnwindPanelProps {
  auditedWallet: string;
  auditedTokens: AuditedTokenReport[];
  targetToken: AuditedTokenReport | null;
  proposal: SquadsUnwindProposal | null;
  connectedWallet: string | null;
  connectingWallet: boolean;
  onConnectWallet: () => void;
  onExecuteSwap: (
    swapTransactionBase64: string
  ) => Promise<{ signature: string; explorerUrl: string }>;
  compact?: boolean;
  embedded?: boolean;
}

function fmtComputeUnits(cu: number): string {
  if (cu >= 1000) return `${Math.round(cu / 1000)}k CU`;
  return `${cu} CU`;
}

const PCT_OPTIONS = [25, 50, 100] as const;

export function JupiterUnwindPanel({
  auditedWallet,
  auditedTokens,
  targetToken,
  proposal,
  connectedWallet,
  connectingWallet,
  onConnectWallet,
  onExecuteSwap,
  compact = false,
  embedded = false,
}: JupiterUnwindPanelProps) {
  const defaultPct =
    proposal?.unwindPercent && proposal.unwindPercent > 0
      ? proposal.unwindPercent
      : targetToken?.suggestedUnwindPct && targetToken.suggestedUnwindPct > 0
        ? targetToken.suggestedUnwindPct
        : 50;

  const [selectedTokenMint, setSelectedTokenMint] = useState<string>(
    targetToken?.mint ?? auditedTokens[0]?.mint ?? proposal?.tokenMint ?? ""
  );
  const [unwindPct, setUnwindPct] = useState<number>(defaultPct);
  const [loading, setLoading] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<JupiterUnwindResponse | null>(null);
  const [txConfirmation, setTxConfirmation] = useState<{
    signature: string;
    explorerUrl: string;
  } | null>(null);

  const activeUnwindToken =
    auditedTokens.find((t) => t.mint === selectedTokenMint) ??
    targetToken ??
    auditedTokens[0] ??
    null;

  const mint = activeUnwindToken?.mint ?? proposal?.tokenMint ?? "";
  const symbol = activeUnwindToken?.symbol ?? proposal?.tokenSymbol ?? "TOKEN";
  const balanceUi =
    activeUnwindToken?.balance ??
    (proposal && proposal.unwindPercent > 0
      ? proposal.estimatedAmountToken / (proposal.unwindPercent / 100)
      : 0);

  const estimatedTrimUsd =
    activeUnwindToken !== null
      ? activeUnwindToken.valueUsd * (unwindPct / 100)
      : proposal?.estimatedValueUsd ?? 0;

  const canSimulate = Boolean(mint && balanceUi > 0);
  const isOwnerConnected =
    Boolean(connectedWallet) && connectedWallet === auditedWallet;

  async function handleSimulateUnwind() {
    if (!canSimulate) return;
    setLoading(true);
    setErrorMsg(null);
    setTxConfirmation(null);
    try {
      const res = await fetch("/api/jupiter/unwind", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          inputMint: mint,
          inputSymbol: symbol,
          balanceUi,
          unwindPct,
          slippageBps: proposal?.maxSlippageBps ?? 150,
          userPublicKey: connectedWallet,
          fallbackSimWallet: auditedWallet,
        }),
      });
      const json = (await res.json()) as JupiterUnwindResponse & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error ?? `Unwind quote failed (HTTP ${res.status})`);
      }
      setResult(json);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to quote Jupiter unwind"
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleSignAndExecute() {
    if (!result?.swapTransaction) return;
    setExecuting(true);
    setErrorMsg(null);
    try {
      const confirmation = await onExecuteSwap(result.swapTransaction);
      setTxConfirmation(confirmation);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Swap execution was cancelled or rejected."
      );
    } finally {
      setExecuting(false);
    }
  }

  return (
    <div
      className={cn(
        "flex flex-col gap-3.5",
        !embedded && "rounded-2xl border border-border bg-card",
        !embedded && (compact ? "p-4" : "p-5")
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <span className="text-sm font-medium text-foreground">
            Jupiter Swap v1 unwind
          </span>
          <span className="text-xs text-muted-foreground tabular-nums">
            {canSimulate
              ? `Trim ${unwindPct}% ${symbol} (${fmtUsd(estimatedTrimUsd)}) to USDC`
              : "No volatile non-USDC position available to unwind"}
          </span>
        </div>

        <div className="inline-flex rounded-lg bg-secondary p-0.5">
          {PCT_OPTIONS.map((pct) => (
            <button
              key={pct}
              type="button"
              onClick={() => {
                setUnwindPct(pct);
                setResult(null);
              }}
              className={cn(
                "rounded-md px-2 py-1 text-xs font-medium tabular-nums transition-colors",
                unwindPct === pct
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {pct}%
            </button>
          ))}
        </div>
      </div>

      {auditedTokens.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-muted-foreground">Position:</span>
          {auditedTokens.map((tok) => {
            const active = tok.mint === mint;
            return (
              <button
                key={tok.mint}
                type="button"
                onClick={() => {
                  setSelectedTokenMint(tok.mint);
                  setResult(null);
                  setErrorMsg(null);
                  setTxConfirmation(null);
                }}
                className={cn(
                  "h-6 rounded-md px-2 text-[11px] font-medium transition-colors",
                  active
                    ? "bg-primary text-primary-foreground"
                    : "bg-secondary text-muted-foreground hover:text-foreground"
                )}
              >
                {tok.symbol}
              </button>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          disabled={!canSimulate || loading}
          onClick={() => void handleSimulateUnwind()}
          className="h-8 gap-1.5 bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90"
        >
          {loading ? (
            <RefreshCw className="size-3.5 animate-spin" strokeWidth={1.75} />
          ) : (
            <ArrowLeftRight className="size-3.5" strokeWidth={1.75} />
          )}
          <span>
            {loading
              ? "Simulating on mainnet"
              : connectedWallet
                ? "Quote & simulate swap"
                : "Simulate unwind on mainnet"}
          </span>
        </Button>

        {!connectedWallet ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={connectingWallet}
            onClick={onConnectWallet}
            className="h-8 gap-1.5 border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-secondary"
          >
            <Wallet className="size-3.5" strokeWidth={1.75} />
            {connectingWallet ? "Connecting" : "Connect wallet"}
          </Button>
        ) : (
          result?.txBuilt &&
          result.swapTransaction && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={executing}
              onClick={() => void handleSignAndExecute()}
              className="h-8 gap-1.5 border-[#097962]/40 bg-[#f2fbf8] px-3 text-xs font-medium text-[#097962] hover:bg-[#e5f7f0]"
            >
              <CheckCircle2 className="size-3.5" strokeWidth={1.75} />
              {executing
                ? "Awaiting wallet signature"
                : isOwnerConnected
                  ? "Sign & execute on mainnet"
                  : "Sign swap with connected wallet"}
            </Button>
          )
        )}
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-lg border border-[#d9481e]/35 bg-[#fff5f2] px-3 py-2 text-xs text-[#b73408]"
        >
          {errorMsg}
        </div>
      )}

      {txConfirmation && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#097962]/30 bg-[#f2fbf8] px-3 py-2 text-xs text-[#097962]">
          <span className="font-medium">
            Unwind broadcast: {shortAddr(txConfirmation.signature, 8, 6)}
          </span>
          <a
            href={txConfirmation.explorerUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 underline underline-offset-2"
          >
            View on Solscan
            <ExternalLink className="size-3.5" strokeWidth={1.75} />
          </a>
        </div>
      )}

      {result && (
        <div className="flex flex-col gap-3 rounded-xl border border-border bg-[#f7f6f2] p-3.5 text-xs">
          <div className="grid grid-cols-2 gap-x-6 gap-y-3 tabular-nums">
            <div className="flex flex-col gap-0.5">
              <span className="text-[11px] text-muted-foreground">
                Quoted USDC out
              </span>
              <span className="whitespace-nowrap font-medium text-foreground">
                {fmtUsd(result.outAmountUsdc)}
              </span>
            </div>

            <div className="flex flex-col gap-0.5">
              <span className="text-[11px] text-muted-foreground">
                Jupiter impact
              </span>
              <span
                className={cn(
                  "whitespace-nowrap font-medium",
                  result.priceImpactPct >= 3
                    ? "text-[#b73408]"
                    : "text-foreground"
                )}
              >
                {result.priceImpactPct.toFixed(2)}%
              </span>
            </div>

            <div className="flex flex-col gap-0.5">
              <span className="text-[11px] text-muted-foreground">
                Mainnet slot
              </span>
              <span className="whitespace-nowrap font-mono font-medium text-foreground">
                {result.simulationSlot !== null
                  ? result.simulationSlot.toLocaleString("en-US")
                  : "Quoted"}
              </span>
            </div>

            <div className="flex flex-col gap-0.5">
              <span className="text-[11px] text-muted-foreground">
                v0 tx / compute
              </span>
              <span className="whitespace-nowrap font-mono font-medium text-foreground">
                {result.txBytes > 0 ? `${result.txBytes} B` : "--"}
                {result.unitsConsumed !== null
                  ? ` · ${fmtComputeUnits(result.unitsConsumed)}`
                  : result.computeUnitLimit !== null
                    ? ` · ${fmtComputeUnits(result.computeUnitLimit)}`
                    : ""}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2 text-[11px] text-muted-foreground">
            <span>
              Route:{" "}
              <span className="font-medium text-foreground">
                {result.routeLabels.length > 0
                  ? result.routeLabels.join(", ")
                  : "Jupiter v1 Aggregator"}
              </span>
            </span>
            <span className="font-mono">
              Signer {shortAddr(result.simulatedFor, 4, 4)}
            </span>
          </div>

          {result.simulationNote && (
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              {result.simulationNote}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
