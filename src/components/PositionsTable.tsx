"use client";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { fmtPct, fmtUsd } from "@/lib/agent/format";
import type { AuditedTokenReport, VerdictAction } from "@/lib/agent/types";
import { cn } from "@/lib/utils";

interface PositionsTableProps {
  tokens: AuditedTokenReport[];
  selectedMint: string;
  onSelectToken: (mint: string) => void;
}

function verdictStyle(v: VerdictAction): string {
  if (v === "UNWIND") return "text-[#b73408] font-medium";
  if (v === "TRIM") return "text-[#8f5a06] font-medium";
  if (v === "WATCH") return "text-[#8f5a06]";
  return "text-[#097962] font-medium";
}

export function PositionsTable({
  tokens,
  selectedMint,
  onSelectToken,
}: PositionsTableProps) {
  return (
    <section
      aria-label="Audited holdings ledger"
      className="flex flex-col gap-3 border-t border-border pt-6"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[15px] font-medium text-foreground">
          Audited holdings
        </h2>
        <span className="text-xs text-muted-foreground">
          Stablecoins and dust excluded from counterparty exit triggers
        </span>
      </div>

      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="border-border hover:bg-transparent">
              <TableHead className="pl-2 text-xs font-medium text-muted-foreground">
                Position
              </TableHead>
              <TableHead className="text-right text-xs font-medium text-muted-foreground">
                Value
              </TableHead>
              <TableHead className="text-right text-xs font-medium text-muted-foreground">
                Directional exits
              </TableHead>
              <TableHead className="hidden text-right text-xs font-medium text-muted-foreground sm:table-cell">
                Non-LP top 10
              </TableHead>
              <TableHead className="hidden text-right text-xs font-medium text-muted-foreground md:table-cell">
                DEX impact
              </TableHead>
              <TableHead className="pr-2 text-right text-xs font-medium text-muted-foreground">
                Verdict
              </TableHead>
            </TableRow>
          </TableHeader>

          <TableBody className="text-xs tabular-nums">
            {tokens.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={6}
                  className="py-8 text-center text-xs text-muted-foreground"
                >
                  No volatile SPL positions found above $10
                </TableCell>
              </TableRow>
            ) : (
              tokens.map((tok) => {
                const isSel = tok.mint === selectedMint;
                const exiting = tok.exitedCount + tok.trimmingCount;
                return (
                  <TableRow
                    key={tok.mint}
                    onClick={() => onSelectToken(tok.mint)}
                    className={cn(
                      "cursor-pointer border-border transition-colors",
                      isSel ? "bg-secondary/85" : "hover:bg-secondary/45"
                    )}
                  >
                    <TableCell className="py-3 pl-2">
                      <div className="flex flex-col">
                        <span className="font-medium text-foreground">
                          {tok.symbol}
                        </span>
                        <span className="text-[11px] text-muted-foreground">
                          {tok.name}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="py-3 text-right font-medium text-foreground">
                      {fmtUsd(tok.valueUsd)}
                    </TableCell>
                    <TableCell className="py-3 text-right">
                      {tok.directionalWhaleCount > 0 ? (
                        <span
                          className={cn(
                            exiting > 0
                              ? "font-medium text-[#b73408]"
                              : "text-foreground"
                          )}
                        >
                          {exiting}/{tok.directionalWhaleCount} (
                          {Math.round(tok.whaleExitRatioPct)}%)
                        </span>
                      ) : tok.marketMakerCount > 0 ? (
                        <span className="text-muted-foreground">
                          MM only ({tok.marketMakerCount})
                        </span>
                      ) : (
                        <span className="text-muted-foreground">--</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden py-3 text-right text-muted-foreground sm:table-cell">
                      {fmtPct(tok.top10ConcentrationPct, { decimals: 1 })}
                    </TableCell>
                    <TableCell className="hidden py-3 text-right text-muted-foreground md:table-cell">
                      {fmtPct(tok.dexImpactPct, { decimals: 2 })}
                    </TableCell>
                    <TableCell
                      className={cn(
                        "py-3 pr-2 text-right",
                        verdictStyle(tok.verdict)
                      )}
                    >
                      {tok.verdict}
                      {tok.suggestedUnwindPct > 0
                        ? ` ${tok.suggestedUnwindPct}%`
                        : ""}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}
