"use client";

import { useState } from "react";
import { ArrowRightLeft, ArrowUpRight, ExternalLink, FileJson, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { fmtUsd, shortAddr } from "@/lib/agent/format";
import type {
  AuditedTokenReport,
  CounterpartyWhaleAudit,
  WalletAuditReport,
} from "@/lib/agent/types";
import { cn } from "@/lib/utils";

interface RightInspectorRailProps {
  report: WalletAuditReport;
  activeToken: AuditedTokenReport | null;
  activeWhale: CounterpartyWhaleAudit | null;
  onOpenUnwindModal: () => void;
  onOpenBlinkModal: () => void;
  onOpenSquadsModal: () => void;
  className?: string;
}

export function RightInspectorRail({
  report,
  activeToken,
  activeWhale,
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
            : "Unclassified";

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
            Hop 3 Dossier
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
                    {activeWhale.source === "top_trader"
                      ? "Top profitable trader"
                      : "Top supply holder"}
                    {activeWhale.isBotLike ? " (high-frequency)" : ""}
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
                  <ExternalLink className="size-3.5 text-muted-foreground" strokeWidth={1.5} />
                </a>
              </div>

              {/* Hop 3 Grounded Finding Callout */}
              <div className="rounded-xl border border-border bg-[#f7f6f2] p-3.5 text-xs leading-relaxed text-foreground">
                {activeWhale.signalReason}
              </div>

              {/* Counterparty Metrics Grid */}
              <div className="grid grid-cols-2 gap-x-4 gap-y-3 border-y border-border py-4 tabular-nums">
                <div className="flex flex-col gap-0.5">
                  <span className="text-[11px] text-muted-foreground">
                    {activeToken?.symbol ?? "Token"} realized PnL
                  </span>
                  <span className="text-sm font-medium text-[#097962]">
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

              {/* Token Policy Rationale */}
              {activeToken && (
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-medium text-foreground">
                    Policy checks on {activeToken.symbol}
                  </span>
                  <ul className="flex flex-col gap-1.5 text-xs leading-relaxed text-muted-foreground">
                    {activeToken.rationale.map((line, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="mt-1.5 size-1 shrink-0 rounded-full bg-[#d9481e]" />
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          ) : (
            <div className="py-6 text-center text-xs text-muted-foreground">
              Select a shared counterparty node on the left to inspect its Hop 3
              wallet audit.
            </div>
          )}
        </div>
      ) : (
        <div className="flex max-h-[420px] flex-col divide-y divide-border overflow-y-auto px-4">
          {report.trace.map((step) => (
            <div key={step.id} className="flex flex-col gap-1 py-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-foreground">
                  Hop {step.hop} {step.label}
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

      {/* Grounded Action Arming Footer */}
      <Separator />
      <div className="flex flex-col gap-3 bg-[#f7f6f2]/80 p-4">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-muted-foreground">Armed autonomous action</span>
          <span className="font-medium text-[#b73408] tabular-nums">
            {report.squadsProposal
              ? `${report.squadsProposal.action} ${report.squadsProposal.unwindPercent}% ${report.squadsProposal.tokenSymbol}`
              : report.overallVerdict}
          </span>
        </div>

        <Button
          type="button"
          size="sm"
          onClick={onOpenUnwindModal}
          className="h-9 w-full gap-1.5 bg-primary text-xs font-medium text-primary-foreground hover:bg-primary/90"
        >
          <ArrowRightLeft className="size-3.5" strokeWidth={1.5} />
          Jupiter Unwind Swap
        </Button>

        <div className="grid grid-cols-2 gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenBlinkModal}
            className="h-8 gap-1.5 border-border bg-card text-xs font-medium text-foreground hover:bg-secondary"
          >
            <Zap className="size-3.5" strokeWidth={1.5} />
            Arm Blink
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenSquadsModal}
            className="h-8 gap-1.5 border-border bg-card text-xs font-medium text-foreground hover:bg-secondary"
          >
            <FileJson className="size-3.5" strokeWidth={1.5} />
            Squads JSON
          </Button>
        </div>

        {report.squadsProposal && (
          <div className="flex items-center justify-between text-[11px] tabular-nums text-muted-foreground">
            <span>Audit hash {report.squadsProposal.auditHash}</span>
            <a
              href="/actions.json"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-0.5 text-[#b73408] underline underline-offset-2"
            >
              actions.json
              <ArrowUpRight className="size-3" strokeWidth={1.5} />
            </a>
          </div>
        )}
      </div>
    </aside>
  );
}
