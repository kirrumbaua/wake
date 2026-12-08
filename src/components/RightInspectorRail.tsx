"use client";

import { useState } from "react";
import { ArrowLeftRight, ArrowUpRight, Braces, ExternalLink, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fmtUsd, shortAddr } from "@/lib/agent/format";
import type {
  AuditedTokenReport,
  CounterpartyWhaleAudit,
  SquadsUnwindProposal,
  TokenHypothesisStatus,
  WalletAuditReport,
} from "@/lib/agent/types";
import { cn } from "@/lib/utils";

interface RightInspectorRailProps {
  report: WalletAuditReport;
  activeToken: AuditedTokenReport | null;
  activeWhale: CounterpartyWhaleAudit | null;
  activeProposal: SquadsUnwindProposal | null;
  onOpenUnwindModal: () => void;
  onOpenBlinkModal: () => void;
  onOpenSquadsModal: () => void;
  className?: string;
}

function hypothesisBadge(status: TokenHypothesisStatus): {
  label: string;
  className: string;
} {
  if (status === "SUPPORTED") {
    return { label: "Supported", className: "text-[#b73408]" };
  }
  if (status === "RULED_OUT") {
    return { label: "Ruled out", className: "text-[#097962]" };
  }
  return { label: "Inconclusive", className: "text-muted-foreground" };
}

export function RightInspectorRail({
  report,
  activeToken,
  activeWhale,
  activeProposal,
  onOpenUnwindModal,
  onOpenBlinkModal,
  onOpenSquadsModal,
  className,
}: RightInspectorRailProps) {
  const [pane, setPane] = useState<"dossier" | "trace">("dossier");

  const statusColor =
    activeWhale?.signal === "EXITED"
      ? "bg-[#d9481e]"
      : activeWhale?.signal === "TRIMMING"
        ? "bg-[#b45309]"
        : activeWhale?.signal === "HOLDING" ||
            activeWhale?.signal === "ACCUMULATING"
          ? "bg-[#097962]"
          : "bg-[#8a8880]";

  const statusText =
    activeWhale?.signal === "EXITED"
      ? "Exited position"
      : activeWhale?.signal === "TRIMMING"
        ? "Actively trimming"
        : activeWhale?.signal === "ACCUMULATING"
          ? "Accumulating"
          : activeWhale?.signal === "HOLDING"
            ? "Holding inventory"
            : activeWhale?.signal === "MARKET_MAKER"
              ? "Market maker"
              : "Unclassified";

  const isActionableExit =
    activeToken?.verdict === "UNWIND" || activeToken?.verdict === "TRIM";

  const actionTone =
    activeToken?.verdict === "UNWIND"
      ? "text-[#b73408]"
      : activeToken?.verdict === "TRIM" || activeToken?.verdict === "WATCH"
        ? "text-[#8f5a06]"
        : "text-[#097962]";

  const actionSummary = activeToken
    ? isActionableExit
      ? `${activeToken.verdict} ${activeProposal?.unwindPercent ?? activeToken.suggestedUnwindPct}% ${activeToken.symbol}`
      : `${activeToken.verdict} ${activeToken.symbol}`
    : report.overallVerdict;

  return (
    <aside
      aria-label="Counterparty dossier and live execution trace"
      className={cn(
        "flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-[0_1px_2px_rgba(26,26,24,0.04)]",
        className
      )}
    >
      {/* Compact Rail Switcher */}
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div className="inline-flex rounded-lg bg-secondary p-0.5">
          <button
            type="button"
            onClick={() => setPane("dossier")}
            className={cn(
              "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
              pane === "dossier"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            Trader Dossier
          </button>
          <button
            type="button"
            onClick={() => setPane("trace")}
            className={cn(
              "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
              pane === "trace"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            Live Trace ({report.trace.length})
          </button>
        </div>

        <span className="text-[11px] tabular-nums text-muted-foreground">
          {activeToken?.symbol ?? "Wallet"}
        </span>
      </div>

      {/* Main Inspector Body */}
      {pane === "dossier" ? (
        <div className="flex flex-col gap-4 p-5">
          {activeWhale ? (
            <>
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-muted-foreground">
                    {activeWhale.signal === "MARKET_MAKER"
                      ? "Excluded from exit score"
                      : activeWhale.source === "top_trader"
                        ? "Directional trader"
                        : "Top supply holder"}
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                    <span className={cn("size-1.5 rounded-full", statusColor)} />
                    {statusText}
                  </span>
                </div>

                <a
                  href={activeWhale.explorerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex w-fit items-center gap-1.5 font-mono text-sm font-medium text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground"
                >
                  <span>{shortAddr(activeWhale.address, 8, 6)}</span>
                  <ExternalLink
                    className="size-3.5 text-muted-foreground"
                    strokeWidth={1.75}
                  />
                </a>

                {activeWhale.rotationSummary && (
                  <span className="text-xs font-medium text-[#b73408]">
                    {activeWhale.rotationSummary}
                  </span>
                )}
              </div>

              {/* Counterparty Metrics Grid */}
              <div className="grid grid-cols-2 gap-x-4 gap-y-3 border-y border-border py-4 tabular-nums">
                <div className="flex flex-col gap-0.5">
                  <span className="text-[11px] text-muted-foreground">
                    {activeToken?.symbol ?? "Token"} realized PnL
                  </span>
                  <span
                    className={cn(
                      "text-sm font-medium",
                      (activeWhale.tokenRealizedPnlUsd ?? 0) >= 0
                        ? "text-[#097962]"
                        : "text-[#b73408]"
                    )}
                  >
                    {fmtUsd(activeWhale.tokenRealizedPnlUsd, { signed: true })}
                  </span>
                </div>

                <div className="flex flex-col gap-0.5">
                  <span className="text-[11px] text-muted-foreground">
                    Current Solana balance
                  </span>
                  <span className="text-sm font-medium text-foreground">
                    {fmtUsd(activeWhale.walletTotalBalanceUsd)}
                  </span>
                </div>

                <div className="flex flex-col gap-0.5">
                  <span className="text-[11px] text-muted-foreground">
                    Lifetime wallet PnL
                  </span>
                  <span className="text-sm font-medium text-foreground">
                    {fmtUsd(activeWhale.walletTotalRealizedPnlUsd, {
                      signed: true,
                    })}
                  </span>
                </div>

                <div className="flex flex-col gap-0.5">
                  <span className="text-[11px] text-muted-foreground">
                    Buy vs sell fills
                  </span>
                  <span className="text-sm font-medium text-foreground">
                    {activeWhale.buyCount}B / {activeWhale.sellCount}S
                  </span>
                </div>
              </div>

              {/* Grounded 4-Hypothesis Check */}
              {activeToken && activeToken.hypotheses.length > 0 && (
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-medium text-foreground">
                    Checks on {activeToken.symbol}
                  </span>
                  <div className="flex flex-col divide-y divide-border/70">
                    {activeToken.hypotheses.map((hyp) => {
                      const badge = hypothesisBadge(hyp.status);
                      return (
                        <div
                          key={hyp.id}
                          className="flex flex-col gap-0.5 py-2 first:pt-0 last:pb-0"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-medium text-foreground">
                              {hyp.title}
                            </span>
                            <span className={cn("shrink-0 font-medium", badge.className)}>
                              {badge.label}
                            </span>
                          </div>
                          <span className="text-[11px] leading-snug text-muted-foreground">
                            {hyp.evidence}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="py-6 text-center text-xs text-muted-foreground">
              Select a trader node to inspect its PnL, balance, and rotation.
            </div>
          )}
        </div>
      ) : (
        <div className="flex max-h-[420px] flex-col divide-y divide-border overflow-y-auto px-4">
          {report.trace.map((step) => (
            <div key={step.id} className="flex flex-col gap-1 py-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-foreground">
                  Step {step.hop} {step.label}
                </span>
                <span
                  className={cn(
                    "font-mono text-[11px] tabular-nums",
                    step.status === "fallback"
                      ? "text-[#8f5a06]"
                      : "text-muted-foreground"
                  )}
                >
                  {step.status} {step.durationMs}ms
                </span>
              </div>
              <span className="truncate font-mono text-[11px] text-muted-foreground">
                {step.endpoint}
              </span>
              <span className="text-[11px] leading-snug text-muted-foreground">
                {step.detail}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Grounded Action Arming Footer (Always Synced to Selected Token) */}
      <div className="flex flex-col gap-3 border-t border-border p-4">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-muted-foreground">
            {isActionableExit ? "Recommended action" : "Position status"}
          </span>
          <span className={cn("font-medium tabular-nums", actionTone)}>
            {actionSummary}
          </span>
        </div>

        <Button
          type="button"
          size="sm"
          onClick={onOpenUnwindModal}
          className="h-9 w-full gap-1.5 bg-primary text-xs font-medium text-primary-foreground hover:bg-primary/90"
        >
          <ArrowLeftRight className="size-3.5" strokeWidth={1.75} />
          {isActionableExit
            ? "Simulate & execute"
            : `Simulate ${activeToken?.symbol ?? ""} trim`}
        </Button>

        <div className="grid grid-cols-2 gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenBlinkModal}
            className="h-8 gap-1.5 border-border bg-card text-xs font-medium text-foreground hover:bg-secondary"
          >
            <Zap className="size-3.5" strokeWidth={1.75} />
            Arm Blink
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenSquadsModal}
            className="h-8 gap-1.5 border-border bg-card text-xs font-medium text-foreground hover:bg-secondary"
          >
            <Braces className="size-3.5" strokeWidth={1.75} />
            Squads JSON
          </Button>
        </div>

        {activeProposal && (
          <div className="flex items-center justify-between text-[11px] tabular-nums text-muted-foreground">
            <span>Audit hash {activeProposal.auditHash}</span>
            <a
              href="/actions.json"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-0.5 text-[#b73408] underline underline-offset-2"
            >
              actions.json
              <ArrowUpRight className="size-3.5" strokeWidth={1.75} />
            </a>
          </div>
        )}
      </div>
    </aside>
  );
}
