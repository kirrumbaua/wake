"use client";

import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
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

interface MeasuredEdge {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stroke: string;
  strokeOpacity: number;
  strokeWidth: number;
  emphasize: boolean;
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
  if (signal === "MARKET_MAKER") {
    return {
      dot: "bg-[#8a8880]",
      text: "text-muted-foreground",
      edge: "#c4c2ba",
      label: "Market maker",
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

function cubicPath(x1: number, y1: number, x2: number, y2: number): string {
  const dx = Math.max(12, (x2 - x1) * 0.5);
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + dx).toFixed(1)} ${y1.toFixed(1)}, ${(x2 - dx).toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

export function CounterpartyGraph({
  report,
  selectedMint,
  selectedWhaleAddress,
  onSelectToken,
  onSelectWhale,
}: CounterpartyGraphProps) {
  const tokens = useMemo(
    () => report.auditedTokens.slice(0, 3),
    [report.auditedTokens]
  );
  const activeToken: AuditedTokenReport | undefined = useMemo(
    () => tokens.find((t) => t.mint === selectedMint) ?? tokens[0],
    [tokens, selectedMint]
  );
  const activeWhales = useMemo(
    () => activeToken?.counterparties.slice(0, 3) ?? [],
    [activeToken]
  );

  const flowRef = useRef<HTMLDivElement | null>(null);
  const walletRef = useRef<HTMLDivElement | null>(null);
  const tokenRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const whaleRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const [svgSize, setSvgSize] = useState<{ w: number; h: number }>({
    w: 0,
    h: 0,
  });
  const [edges, setEdges] = useState<MeasuredEdge[]>([]);

  const measureEdges = useCallback(() => {
    const container = flowRef.current;
    const walletEl = walletRef.current;
    if (!container || !walletEl) {
      setEdges([]);
      return;
    }

    const cRect = container.getBoundingClientRect();
    const wRect = walletEl.getBoundingClientRect();

    if (cRect.width <= 0 || cRect.height <= 0) {
      setEdges([]);
      return;
    }

    const nextEdges: MeasuredEdge[] = [];

    // Stage 1 -> Stage 2: Target wallet right edge -> each audited position left edge
    for (const tok of tokens) {
      const tokEl = tokenRefs.current[tok.mint];
      if (!tokEl) continue;
      const tRect = tokEl.getBoundingClientRect();
      // Only draw horizontal curves when columns sit side-by-side
      if (tRect.left <= wRect.right + 4) continue;

      const isSel = tok.mint === activeToken?.mint;
      const hasExit = tok.exitedCount + tok.trimmingCount > 0;
      nextEdges.push({
        id: `e1-${tok.mint}`,
        x1: wRect.right - cRect.left,
        y1: wRect.top + wRect.height / 2 - cRect.top,
        x2: tRect.left - cRect.left,
        y2: tRect.top + tRect.height / 2 - cRect.top,
        stroke:
          isSel && hasExit
            ? "#d9481e"
            : isSel
              ? "#1a1a18"
              : "rgba(26, 26, 24, 0.18)",
        strokeOpacity: isSel ? 1 : 0.85,
        strokeWidth: isSel ? 2 : 1.25,
        emphasize: isSel,
      });
    }

    // Stage 2 (selected position) -> Stage 3: selected position right edge -> each trader left edge
    const activeTokEl = activeToken ? tokenRefs.current[activeToken.mint] : null;
    if (activeTokEl) {
      const sRect = activeTokEl.getBoundingClientRect();
      for (const w of activeWhales) {
        const wNode = whaleRefs.current[w.address];
        if (!wNode) continue;
        const dRect = wNode.getBoundingClientRect();
        if (dRect.left <= sRect.right + 4) continue;

        const tone = signalTone(w.signal);
        const isSelW = w.address === selectedWhaleAddress;
        nextEdges.push({
          id: `e2-${activeToken?.mint}-${w.address}`,
          x1: sRect.right - cRect.left,
          y1: sRect.top + sRect.height / 2 - cRect.top,
          x2: dRect.left - cRect.left,
          y2: dRect.top + dRect.height / 2 - cRect.top,
          stroke: tone.edge,
          strokeOpacity: isSelW ? 1 : 0.72,
          strokeWidth: isSelW ? 2 : 1.35,
          emphasize: isSelW,
        });
      }
    }

    setSvgSize({
      w: Math.round(cRect.width),
      h: Math.round(cRect.height),
    });
    setEdges(nextEdges);
  }, [tokens, activeToken, activeWhales, selectedWhaleAddress]);

  useLayoutEffect(() => {
    const rafId = window.requestAnimationFrame(() => measureEdges());
    const container = flowRef.current;

    let ro: ResizeObserver | null = null;
    if (container && typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => {
        measureEdges();
      });
      ro.observe(container);
    }

    window.addEventListener("resize", measureEdges);
    return () => {
      window.cancelAnimationFrame(rafId);
      ro?.disconnect();
      window.removeEventListener("resize", measureEdges);
    };
  }, [measureEdges]);

  return (
    <section
      aria-label="Wallet to top trader counterparty trail"
      className="flex flex-col gap-3"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <h2 className="text-[15px] font-medium text-foreground">
            Counterparty trail
          </h2>
          <p className="text-xs text-muted-foreground">
            Select a holding or trader to inspect PnL, balance, and rotation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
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
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-[#8a8880]" />
            Market maker
          </span>
        </div>
      </div>

      {/* The single rich visual centerpiece on warm stone canvas */}
      <div className="relative overflow-hidden rounded-2xl border border-border bg-card p-4 sm:p-5 md:p-6">
        {/* Desktop Column Headers (exact same columns & gaps as body grid) */}
        <div className="mb-4 hidden border-b border-border pb-3 text-xs text-muted-foreground md:grid md:grid-cols-[minmax(168px,196px)_minmax(0,1fr)_minmax(0,1fr)] md:gap-7 lg:gap-10">
          <span>Target wallet</span>
          <span>Audited positions ({tokens.length})</span>
          <span className="truncate">
            Top traders on {activeToken?.symbol ?? "selection"} (
            {activeWhales.length})
          </span>
        </div>

        {/* Responsive 3-Column Connected Flow (stacked cleanly below md / 768px) */}
        <div
          ref={flowRef}
          className="relative grid grid-cols-1 items-center gap-5 md:grid-cols-[minmax(168px,196px)_minmax(0,1fr)_minmax(0,1fr)] md:gap-7 lg:gap-10"
        >
          {/* Pixel-Accurate DOM-Measured Bezier Connectors */}
          {svgSize.w > 0 && svgSize.h > 0 && edges.length > 0 && (
            <svg
              aria-hidden="true"
              width={svgSize.w}
              height={svgSize.h}
              viewBox={`0 0 ${svgSize.w} ${svgSize.h}`}
              className="pointer-events-none absolute inset-0 z-20 hidden overflow-visible md:block"
            >
              {edges.map((edge) => (
                <g key={edge.id}>
                  <path
                    d={cubicPath(edge.x1, edge.y1, edge.x2, edge.y2)}
                    fill="none"
                    stroke={edge.stroke}
                    strokeOpacity={edge.strokeOpacity}
                    strokeWidth={edge.strokeWidth}
                    strokeLinecap="round"
                  />
                  <circle
                    cx={edge.x1}
                    cy={edge.y1}
                    r={edge.emphasize ? 2.5 : 2}
                    fill={edge.stroke}
                    fillOpacity={edge.strokeOpacity}
                  />
                  <circle
                    cx={edge.x2}
                    cy={edge.y2}
                    r={edge.emphasize ? 2.5 : 2}
                    fill={edge.stroke}
                    fillOpacity={edge.strokeOpacity}
                  />
                </g>
              ))}
            </svg>
          )}

          {/* Column 1: Target Wallet */}
          <div className="relative z-10 flex flex-col gap-2">
            <span className="text-xs font-medium text-muted-foreground md:hidden">
              Target wallet
            </span>
            <div
              ref={walletRef}
              className="flex flex-col gap-2 rounded-xl border border-border bg-[#f7f6f2] p-3.5"
            >
              <span className="truncate text-xs text-muted-foreground">
                {report.presetLabel ?? "Audited wallet"}
              </span>
              <span className="font-mono text-xs font-medium text-foreground">
                {shortAddr(report.walletAddress, 6, 4)}
              </span>
              <div className="mt-1 flex items-baseline justify-between gap-2 border-t border-border pt-2 tabular-nums">
                <span className="text-base font-medium text-foreground">
                  {fmtUsd(report.portfolioTotalUsd)}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {report.totalHoldingsCount} assets
                </span>
              </div>
            </div>
          </div>

          {/* Column 2: Audited Volatile Positions */}
          <div className="relative z-10 flex min-w-0 flex-col gap-2.5">
            <span className="text-xs font-medium text-muted-foreground md:hidden">
              Audited positions ({tokens.length})
            </span>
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
                    ref={(el) => {
                      tokenRefs.current[tok.mint] = el;
                    }}
                    type="button"
                    onClick={() => onSelectToken(tok.mint)}
                    className={cn(
                      "flex w-full min-w-0 flex-col gap-1.5 rounded-xl border p-3 text-left transition-colors",
                      isSel
                        ? "border-foreground/45 bg-[#f7f6f2]"
                        : "border-border bg-card hover:bg-secondary/50"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium text-foreground">
                        {tok.symbol}
                      </span>
                      <span
                        className={cn(
                          "shrink-0 text-xs font-medium",
                          verdictTextClass(tok.verdict)
                        )}
                      >
                        {tok.verdict}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs tabular-nums text-muted-foreground">
                      <span>{fmtUsd(tok.valueUsd)}</span>
                      <span className="shrink-0">
                        {tok.directionalWhaleCount > 0
                          ? `${exiting}/${tok.directionalWhaleCount} exiting`
                          : tok.marketMakerCount > 0
                            ? `${tok.marketMakerCount} MM excluded`
                            : "0 traders"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums text-muted-foreground">
                      <span className="truncate">
                        DEX impact {fmtPct(tok.dexImpactPct, { decimals: 1 })}
                      </span>
                      <span className="shrink-0">
                        Top 10{" "}
                        {fmtPct(tok.top10ConcentrationPct, { decimals: 0 })}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Column 3: Top Counterparty Traders */}
          <div className="relative z-10 flex min-w-0 flex-col gap-2.5">
            <span className="text-xs font-medium text-muted-foreground md:hidden">
              Top traders on {activeToken?.symbol ?? "selection"} (
              {activeWhales.length})
            </span>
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
                    ref={(el) => {
                      whaleRefs.current[whale.address] = el;
                    }}
                    type="button"
                    onClick={() =>
                      activeToken && onSelectWhale(activeToken.mint, whale)
                    }
                    className={cn(
                      "flex w-full min-w-0 flex-col gap-1.5 rounded-xl border p-3 text-left transition-colors",
                      isSel
                        ? "border-[#d9481e]/60 bg-[#fff8f6]"
                        : "border-border bg-card hover:bg-secondary/50"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-mono text-xs font-medium text-foreground">
                        {shortAddr(whale.address, 5, 4)}
                      </span>
                      <span
                        className={cn(
                          "inline-flex shrink-0 items-center gap-1.5 text-xs font-medium",
                          tone.text
                        )}
                      >
                        <span className={cn("size-1.5 rounded-full", tone.dot)} />
                        {tone.label}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs tabular-nums text-muted-foreground">
                      <span className="truncate">
                        Token PnL{" "}
                        {fmtUsd(whale.tokenRealizedPnlUsd, { signed: true })}
                      </span>
                      <span className="shrink-0">
                        Bal {fmtUsd(whale.walletTotalBalanceUsd)}
                      </span>
                    </div>
                    <div className="truncate text-[11px] tabular-nums text-muted-foreground">
                      {(whale.signal === "EXITED" ||
                        whale.signal === "TRIMMING") &&
                      whale.rotationSummary
                        ? whale.rotationSummary
                        : `Lifetime PnL ${fmtUsd(whale.walletTotalRealizedPnlUsd, { signed: true })}`}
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
