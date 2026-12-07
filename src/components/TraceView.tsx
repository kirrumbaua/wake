"use client";

import { useState } from "react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { HopTraceEntry } from "@/lib/agent/types";
import { cn } from "@/lib/utils";

interface TraceViewProps {
  trace: HopTraceEntry[];
  auditedAtIso: string;
}

type HopFilter = "all" | 1 | 2 | 3 | 4;

export function TraceView({ trace, auditedAtIso }: TraceViewProps) {
  const [hopFilter, setHopFilter] = useState<HopFilter>("all");

  const filtered =
    hopFilter === "all" ? trace : trace.filter((t) => t.hop === hopFilter);

  const totalMs = trace.reduce((sum, t) => sum + t.durationMs, 0);
  const fallbackCount = trace.filter((t) => t.status === "fallback").length;

  return (
    <section
      aria-label="Grounded 4-stage execution trace"
      className="flex flex-col gap-6"
    >
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-medium tracking-[-0.025em] text-foreground">
            Grounded execution trace
          </h1>
          <p className="text-sm text-muted-foreground">
            Every figure in this audit maps directly to one of {trace.length}{" "}
            CoinGecko API and Solana Mainnet RPC calls logged at{" "}
            {new Date(auditedAtIso).toLocaleTimeString("en-US", {
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
              timeZoneName: "short",
            })}
            .
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums text-muted-foreground">
          <span>{trace.length} calls</span>
          <span>{totalMs.toLocaleString("en-US")}ms cumulative</span>
          <span>{fallbackCount} fallbacks</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            { id: "all", label: `All (${trace.length})` },
            { id: 1, label: "Step 1 Wallet" },
            { id: 2, label: "Step 2 Positions & Depth" },
            { id: 3, label: "Step 3 Trader Audit" },
            { id: 4, label: "Step 4 Policy & Unwind" },
          ] as const
        ).map((item) => (
          <button
            key={String(item.id)}
            type="button"
            onClick={() => setHopFilter(item.id)}
            className={cn(
              "h-8 rounded-lg px-3 text-xs font-medium transition-colors",
              hopFilter === item.id
                ? "bg-primary text-primary-foreground"
                : "bg-secondary text-muted-foreground hover:text-foreground"
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="overflow-x-auto rounded-2xl border border-border bg-card">
        <Table>
          <TableHeader>
            <TableRow className="border-border hover:bg-transparent">
              <TableHead className="pl-4 text-xs font-medium text-muted-foreground">
                Stage
              </TableHead>
              <TableHead className="text-xs font-medium text-muted-foreground">
                Action
              </TableHead>
              <TableHead className="text-xs font-medium text-muted-foreground">
                Endpoint
              </TableHead>
              <TableHead className="text-right text-xs font-medium text-muted-foreground">
                Status
              </TableHead>
              <TableHead className="text-right text-xs font-medium text-muted-foreground">
                Latency
              </TableHead>
              <TableHead className="pr-4 text-xs font-medium text-muted-foreground">
                Observed output
              </TableHead>
            </TableRow>
          </TableHeader>

          <TableBody className="text-xs">
            {filtered.map((row) => (
              <TableRow key={row.id} className="border-border">
                <TableCell className="py-3 pl-4 font-medium tabular-nums text-foreground">
                  Step {row.hop}
                </TableCell>
                <TableCell className="py-3 font-medium text-foreground">
                  {row.label}
                </TableCell>
                <TableCell className="max-w-[280px] truncate py-3 font-mono text-[11px] text-muted-foreground">
                  {row.endpoint}
                </TableCell>
                <TableCell
                  className={cn(
                    "py-3 text-right font-mono text-[11px] tabular-nums",
                    row.status === "fallback"
                      ? "text-[#8f5a06]"
                      : row.status === 200 || row.status === "cached"
                        ? "text-[#097962]"
                        : "text-[#b73408]"
                  )}
                >
                  {row.status}
                </TableCell>
                <TableCell className="py-3 text-right font-mono text-[11px] tabular-nums text-muted-foreground">
                  {row.durationMs}ms
                </TableCell>
                <TableCell className="py-3 pr-4 text-muted-foreground">
                  {row.detail}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}
