"use client";

import { fmtPct, fmtUsd, shortAddr } from "@/lib/agent/format";
import type {
  AuditedTokenReport,
  CounterpartyWhaleAudit,
  VerdictAction,
  WalletAuditReport,
  WhaleSignal,
} from "@/lib/agent/types";
import { cn } from "@/lib/utils";

interface CounterpartyGraphProps {
  report: WalletAuditReport;
  selectedMint: string;
  selectedWhaleAddress: string | null;
  onSelectToken: (mint: string) => void;
  onSelectWhale: (mint: string, whale: CounterpartyWhaleAudit) => void;
}

function signalTone(signal: WhaleSignal): {
  dot: string;
  text: string;
  edge: string;
  label: string;
} {
  if (signal === "EXITED") {
    return {
      dot: "bg-[#d9481e]",
      text: "text-[#b73408]",
      edge: "#d9481e",
      label: "Exited",
    };
  }
  if (signal === "TRIMMING") {
    return {
      dot: "bg-[#b45309]",
      text: "text-[#8f5a06]",
      edge: "#c26a19",
      label: "Trimming",
    };
  }
  if (signal === "ACCUMULATING" || signal === "HOLDING") {
    return {
      dot: "bg-[#097962]",
      text: "text-[#097962]",
      edge: "#097962",
      label: signal === "ACCUMULATING" ? "Accumulating" : "Holding",
    };
  }
  return {
    dot: "bg-[#8a8880]",
    text: "text-muted-foreground",
    edge: "#c4c2ba",
    label: "Unknown",
  };
}

function verdictTextClass(verdict: VerdictAction): string {
  if (verdict === "UNWIND") return "text-[#b73408]";
  if (verdict === "TRIM") return "text-[#8f5a06]";
  if (verdict === "WATCH") return "text-[#8f5a06]";
  return "text-[#097962]";
}

export function CounterpartyGraph({
  report,
  selectedMint,
  selectedWhaleAddress,
  onSelectToken,
  onSelectWhale,
}: CounterpartyGraphProps) {
  const tokens = report.auditedTokens.slice(0, 3);
  const activeToken: AuditedTokenReport | undefined =
    tokens.find((t) => t.mint === selectedMint) ?? tokens[0];
  const activeWhales = activeToken?.counterparties.slice(0, 3) ?? [];

  const activeTokenIdx = Math.max(
    0,
    tokens.findIndex((t) => t.mint === activeToken?.mint)
  );

  // Normalized Y anchors for crisp 3-column SVG Bezier edges (percentage of row stack)
  const tokenY = (idx: number, count: number) => {
    if (count <= 1) return 50;
    if (count === 2) return idx === 0 ? 28 : 72;
    return idx === 0 ? 18 : idx === 1 ? 50 : 82;
  };
  const whaleY = (idx: number, count: number) => {
    if (count <= 1) return 50;
    if (count === 2) return idx === 0 ? 28 : 72;
    return idx === 0 ? 18 : idx === 1 ? 50 : 82;
  };

  const activeTokenAnchorY = tokenY(activeTokenIdx, tokens.length);

  return (
    <section
      aria-label="Multi-hop wallet to whale counterparty graph"
      className="flex flex-col gap-3"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <h2 className="text-[15px] font-medium text-foreground">
            Multi-hop counterparty trail
          </h2>
          <p className="text-xs text-muted-foreground">
            Click any volatile holding or shared whale to inspect its Hop 3 PnL
            and balance audit
          </p>
        </div>

        <div className="flex items-center gap-4 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-[#d9481e]" />
            Exited
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-[#b45309]" />
            Trimming
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-[#097962]" />
            Holding
          </span>
        </div>
      </div>

      {/* The single rich visual centerpiece on warm stone canvas */}
      <div className="relative overflow-hidden rounded-2xl border border-border bg-card p-5 sm:p-6">
        {/* Column Hop Headers */}
        <div className="mb-4 grid grid-cols-1 gap-3 border-b border-border pb-3 text-xs text-muted-foreground sm:grid-cols-[190px_1fr_1fr]">
          <span>Hop 1 Target wallet</span>
          <span>Hop 2 Audited positions ({tokens.length})</span>
          <span>
            Hop 3 Shared whales on {activeToken?.symbol ?? "selection"} (
            {activeWhales.length})
          </span>
        </div>

        {/* Desktop 3-Column Connected Flow */}
        <div className="relative grid grid-cols-1 items-center gap-4 sm:grid-cols-[190px_minmax(0,1fr)_minmax(0,1fr)] sm:gap-10">
          {/* Desktop Bezier Connectors Layer */}
          <svg
            aria-hidden="true"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 hidden h-full w-full sm:block"
          >
            {/* Hop 1 -> Hop 2 curves */}
            {tokens.map((tok, i) => {
              const y2 = tokenY(i, tokens.length);
              const isSel = tok.mint === activeToken?.mint;
              const hasExit = tok.exitedCount + tok.trimmingCount > 0;
              return (
                <path
                  key={`e1-${tok.mint}`}
                  d={`M 24 50 C 31 50, 31 ${y2}, 36 ${y2}`}
                  fill="none"
                  stroke={
                    isSel && hasExit
                      ? "#d9481e"
                      : isSel
                        ? "#1a1a18"
                        : "rgba(26,26,24,0.14)"
                  }
                  strokeWidth={isSel ? 0.55 : 0.35}
                />
              );
            })}

            {/* Hop 2 (selected token) -> Hop 3 whale curves */}
            {activeWhales.map((w, i) => {
              const y3 = whaleY(i, activeWhales.length);
              const tone = signalTone(w.signal);
              const isSelW = w.address === selectedWhaleAddress;
              return (
                <path
                  key={`e2-${w.address}`}
                  d={`M 65 ${activeTokenAnchorY} C 70 ${activeTokenAnchorY}, 70 ${y3}, 74 ${y3}`}
                  fill="none"
                  stroke={tone.edge}
                  strokeOpacity={isSelW ? 1 : 0.65}
                  strokeWidth={isSelW ? 0.6 : 0.4}
                />
              );
            })}
          </svg>

          {/* Column 1: Target Wallet */}
          <div className="relative z-10 flex flex-col gap-2 rounded-xl border border-border bg-[#f7f6f2] p-3.5">
            <span className="text-xs text-muted-foreground">
              {report.presetLabel ?? "Audited wallet"}
            </span>
            <span className="font-mono text-xs font-medium text-foreground">
              {shortAddr(report.walletAddress, 6, 4)}
            </span>
            <div className="mt-1 flex items-baseline justify-between gap-2 border-t border-border pt-2 tabular-nums">
              <span className="text-base font-medium text-foreground">
                {fmtUsd(report.portfolioTotalUsd)}
              </span>
              <span className="text-xs text-muted-foreground">
                {report.totalHoldingsCount} assets
              </span>
            </div>
          </div>

          {/* Column 2: Audited Volatile Tokens */}
          <div className="relative z-10 flex flex-col gap-2.5">
            {tokens.length === 0 ? (
              <div className="rounded-xl border border-border bg-secondary/50 p-4 text-xs text-muted-foreground">
                No volatile non-stablecoin positions above $10
              </div>
            ) : (
              tokens.map((tok) => {
                const isSel = tok.mint === activeToken?.mint;
                const exiting = tok.exitedCount + tok.trimmingCount;
                return (
                  <button
                    key={tok.mint}
                    type="button"
                    onClick={() => onSelectToken(tok.mint)}
                    className={cn(
                      "flex w-full flex-col gap-1.5 rounded-xl border p-3 text-left transition-colors",
                      isSel
                        ? "border-foreground/45 bg-[#f7f6f2]"
                        : "border-border bg-card hover:bg-secondary/50"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-foreground">
                        {tok.symbol}
                      </span>
                      <span
                        className={cn(
                          "text-xs font-medium",
                          verdictTextClass(tok.verdict)
                        )}
                      >
                        {tok.verdict}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs tabular-nums text-muted-foreground">
                      <span>{fmtUsd(tok.valueUsd)}</span>
                      <span>
                        {exiting}/{tok.counterparties.length} exiting
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums text-muted-foreground">
                      <span>
                        DEX impact {fmtPct(tok.dexImpactPct, { decimals: 1 })}
                      </span>
                      <span>
                        Top 10 {fmtPct(tok.top10ConcentrationPct, { decimals: 0 })}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Column 3: Counterparty Whales (Hop 3 Self-Audit) */}
          <div className="relative z-10 flex flex-col gap-2.5">
            {activeWhales.length === 0 ? (
              <div className="rounded-xl border border-border bg-secondary/50 p-4 text-xs text-muted-foreground">
                No counterparties indexed for this holding
              </div>
            ) : (
              activeWhales.map((whale) => {
                const tone = signalTone(whale.signal);
                const isSel = whale.address === selectedWhaleAddress;
                return (
                  <button
                    key={whale.address}
                    type="button"
                    onClick={() =>
                      activeToken && onSelectWhale(activeToken.mint, whale)
                    }
                    className={cn(
                      "flex w-full flex-col gap-1.5 rounded-xl border p-3 text-left transition-colors",
                      isSel
                        ? "border-[#d9481e]/60 bg-[#fff8f6]"
                        : "border-border bg-card hover:bg-secondary/50"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-medium text-foreground">
                        {shortAddr(whale.address, 5, 4)}
                        {whale.isBotLike ? " (MM)" : ""}
                      </span>
                      <span
                        className={cn(
                          "inline-flex items-center gap-1.5 text-xs font-medium",
                          tone.text
                        )}
                      >
                        <span className={cn("size-1.5 rounded-full", tone.dot)} />
                        {tone.label}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs tabular-nums text-muted-foreground">
                      <span>
                        Token PnL{" "}
                        {fmtUsd(whale.tokenRealizedPnlUsd, { signed: true })}
                      </span>
                      <span>Bal {fmtUsd(whale.walletTotalBalanceUsd)}</span>
                    </div>
                    <div className="truncate text-[11px] tabular-nums text-muted-foreground">
                      Lifetime PnL{" "}
                      {fmtUsd(whale.walletTotalRealizedPnlUsd, { signed: true })}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
