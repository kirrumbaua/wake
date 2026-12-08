"use client";

import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  ChartContainer,
  ChartTooltip,
  type ChartConfig,
} from "@/components/ui/chart";
import { Separator } from "@/components/ui/separator";
import { fmtCount, fmtPct, fmtUsd } from "@/lib/agent/format";
import { hasActiveAuthority } from "@/lib/agent/policy";
import type { AuditedTokenReport } from "@/lib/agent/types";
import { cn } from "@/lib/utils";

interface TokenDetailPanelProps {
  token: AuditedTokenReport | null;
}

const CHART_CONFIG: ChartConfig = {
  holders: {
    label: "Holders",
    color: "#1a1a18",
  },
};

function fmtShortDay(ts: string): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts.slice(5, 10);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function TokenDetailPanel({ token }: TokenDetailPanelProps) {
  if (!token) return null;

  const series = token.holdersSeries7d.map((pt) => ({
    label: fmtShortDay(pt.ts),
    ts: pt.ts,
    holders: pt.holders,
  }));

  const values = series.map((s) => s.holders);
  const minVal = values.length ? Math.min(...values) : 0;
  const maxVal = values.length ? Math.max(...values) : 100;
  const pad = Math.max(1, Math.round((maxVal - minVal) * 0.18));

  const totalTx24h = token.buys24h + token.sells24h;
  const sellSharePct =
    totalTx24h > 0 ? Math.round((token.sells24h / totalTx24h) * 100) : 50;
  const buySharePct = 100 - sellSharePct;

  const deltaPos = (token.holderDelta7dPct ?? 0) >= 0;

  return (
    <section
      aria-label="Selected position holder velocity and DEX exit depth"
      className="grid grid-cols-1 gap-8 border-t border-border pt-6 md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]"
    >
      {/* Left: 7-Day Holder Velocity (CoinGecko /holders_chart) */}
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex flex-col gap-0.5">
            <h3 className="text-sm font-medium text-foreground">
              {token.symbol} 7-day holder base
            </h3>
            <p className="text-xs text-muted-foreground">
              Live CoinGecko API holder trajectory
            </p>
          </div>

          <div className="flex items-baseline gap-2 tabular-nums">
            <span className="text-sm font-medium text-foreground">
              {fmtCount(token.holderCountNow)}
            </span>
            <span
              className={cn(
                "text-xs font-medium",
                deltaPos ? "text-[#097962]" : "text-[#b73408]"
              )}
            >
              {fmtPct(token.holderDelta7dPct, { signed: true, decimals: 2 })}
            </span>
          </div>
        </div>

        <div className="h-[196px] w-full min-w-0">
          {series.length >= 2 ? (
            <ChartContainer
              config={CHART_CONFIG}
              className="aspect-auto h-full w-full"
            >
              <AreaChart
                data={series}
                margin={{ top: 8, right: 6, left: -12, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="wakeHolderFill" x1="0" y1="0" x2="0" y2="1">
                    <stop
                      offset="0%"
                      stopColor={deltaPos ? "#097962" : "#d9481e"}
                      stopOpacity={0.18}
                    />
                    <stop
                      offset="100%"
                      stopColor={deltaPos ? "#097962" : "#d9481e"}
                      stopOpacity={0.01}
                    />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 4"
                  vertical={false}
                  stroke="rgba(26, 26, 24, 0.08)"
                />
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={false}
                  minTickGap={34}
                  tick={{ fill: "#62605b", fontSize: 11 }}
                />
                <YAxis
                  domain={[Math.max(0, minVal - pad), maxVal + pad]}
                  tickLine={false}
                  axisLine={false}
                  width={56}
                  tick={{ fill: "#62605b", fontSize: 11 }}
                  tickFormatter={(v: number) =>
                    v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v)
                  }
                />
                <ChartTooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const row = payload[0].payload as {
                      label: string;
                      holders: number;
                    };
                    return (
                      <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-sm tabular-nums">
                        <div className="text-muted-foreground">{row.label}</div>
                        <div className="font-medium text-foreground">
                          {fmtCount(row.holders)} holders
                        </div>
                      </div>
                    );
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="holders"
                  stroke={deltaPos ? "#097962" : "#d9481e"}
                  strokeWidth={1.75}
                  fill="url(#wakeHolderFill)"
                  isAnimationActive={false}
                />
              </AreaChart>
            </ChartContainer>
          ) : (
            <div className="flex h-full items-center justify-center rounded-xl border border-border text-xs text-muted-foreground">
              7-day holder series unavailable for {token.symbol}
            </div>
          )}
        </div>
      </div>

      {/* Right: DEX Exit Depth + Live CoinGecko Insight */}
      <div className="flex min-w-0 flex-col justify-between gap-4 border-t border-border pt-5 md:border-t-0 md:border-l md:pt-0 md:pl-7">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-medium text-foreground">
              DEX exit liquidity
            </h3>
            <span className="truncate text-xs text-muted-foreground">
              {token.topPoolName ?? "Top Solana pools"}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-4 tabular-nums">
            <div className="flex flex-col gap-0.5">
              <span className="text-xs text-muted-foreground">Pool TVL</span>
              <span className="text-base font-medium text-foreground">
                {fmtUsd(token.totalDexReserveUsd)}
              </span>
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="text-xs text-muted-foreground">
                Wallet exit impact
              </span>
              <span
                className={cn(
                  "text-base font-medium",
                  (token.dexImpactPct ?? 0) >= 5
                    ? "text-[#b73408]"
                    : "text-foreground"
                )}
              >
                {fmtPct(token.dexImpactPct, { decimals: 2 })}
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs tabular-nums text-muted-foreground">
              <span>24h buys {fmtCount(token.buys24h)}</span>
              <span>24h sells {fmtCount(token.sells24h)}</span>
            </div>
            <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-secondary">
              <div
                className="h-full bg-[#097962]"
                style={{ width: `${buySharePct}%` }}
              />
              <div
                className="h-full bg-[#d9481e]"
                style={{ width: `${sellSharePct}%` }}
              />
            </div>
          </div>
        </div>

        <Separator />

        {token.security && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums text-muted-foreground">
            <span>
              GT score{" "}
              <span className="font-medium text-foreground">
                {token.security.gtScore !== null
                  ? `${Math.round(token.security.gtScore)}/100`
                  : "--"}
              </span>
            </span>
            <span>
              Mint{" "}
              {token.security.mintAuthority === null
                ? "unknown"
                : hasActiveAuthority(token.security.mintAuthority)
                  ? "active"
                  : "renounced"}{" "}
              | Freeze{" "}
              {token.security.freezeAuthority === null
                ? "unknown"
                : hasActiveAuthority(token.security.freezeAuthority)
                  ? "active"
                  : "renounced"}
            </span>
          </div>
        )}

        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">
            CoinGecko live insight
          </span>
          {token.insightTitle ? (
            <>
              <p className="text-xs font-medium leading-snug text-foreground">
                {token.insightTitle}
              </p>
              {token.insightSummary && (
                <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                  {token.insightSummary}
                </p>
              )}
            </>
          ) : (
            <p className="text-xs text-muted-foreground">
              Policy rationale: {token.rationale[0]}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
