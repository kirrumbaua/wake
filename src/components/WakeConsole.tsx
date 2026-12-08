"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import NumberFlow, { NumberFlowGroup } from "@number-flow/react";
import { Radio, Search } from "lucide-react";
import { ActionModals } from "@/components/ActionModals";
import { CliMcpView } from "@/components/CliMcpView";
import { CounterpartyGraph } from "@/components/CounterpartyGraph";
import { PolicyActionsView } from "@/components/PolicyActionsView";
import { PositionsTable } from "@/components/PositionsTable";
import { RightInspectorRail } from "@/components/RightInspectorRail";
import { TokenDetailPanel } from "@/components/TokenDetailPanel";
import { TopBar, type WakeTab } from "@/components/TopBar";
import { TraceView } from "@/components/TraceView";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { fmtPct } from "@/lib/agent/format";
import {
  evaluateTokenHypotheses,
  evaluateTokenPolicy,
  highestVerdict,
  isValidSolanaAddress,
} from "@/lib/agent/policy";
import { WALLET_PRESETS } from "@/lib/agent/presets";
import { buildActiveTokenProposal } from "@/lib/agent/squads";
import { diffAuditSnapshots } from "@/lib/agent/watch";
import { useSolanaWallet } from "@/lib/solanaWallet";
import {
  DEFAULT_POLICY,
  type AuditDiffReport,
  type AuditedTokenReport,
  type CounterpartyWhaleAudit,
  type PolicyThresholds,
  type SquadsUnwindProposal,
  type WalletAuditReport,
} from "@/lib/agent/types";
import { cn } from "@/lib/utils";

interface WakeConsoleProps {
  initialReport: WalletAuditReport;
}

function compactMoney(val: number): {
  value: number;
  suffix: string;
  decimals: number;
} {
  const abs = Math.abs(val);
  if (abs >= 1_000_000_000) {
    return { value: val / 1_000_000_000, suffix: "B", decimals: 2 };
  }
  if (abs >= 1_000_000) {
    return { value: val / 1_000_000, suffix: "M", decimals: 2 };
  }
  if (abs >= 1_000) {
    return { value: val / 1_000, suffix: "K", decimals: 1 };
  }
  return { value: val, suffix: "", decimals: 0 };
}

export function WakeConsole({ initialReport }: WakeConsoleProps) {
  const [activeTab, setActiveTab] = useState<WakeTab>("console");
  const [report, setReport] = useState<WalletAuditReport>(initialReport);
  const [walletInput, setWalletInput] = useState<string>(
    initialReport.walletAddress
  );
  const [policy, setPolicy] = useState<PolicyThresholds>(
    initialReport.policy ?? DEFAULT_POLICY
  );
  const [selectedMint, setSelectedMint] = useState<string>(
    initialReport.topActionMint ?? initialReport.auditedTokens[0]?.mint ?? ""
  );
  const [selectedWhaleAddr, setSelectedWhaleAddr] = useState<string | null>(
    initialReport.auditedTokens[0]?.counterparties[0]?.address ?? null
  );
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [autoWatch, setAutoWatch] = useState(false);
  const [lastWatchDiff, setLastWatchDiff] = useState<AuditDiffReport | null>(
    null
  );
  const [blinkOpen, setBlinkOpen] = useState(false);
  const [squadsOpen, setSquadsOpen] = useState(false);
  const [unwindOpen, setUnwindOpen] = useState(false);
  const [mobileRailOpen, setMobileRailOpen] = useState(false);

  const wallet = useSolanaWallet();

  // Re-evaluate verdicts and hypotheses live whenever user adjusts Policy thresholds
  const evaluatedReport = useMemo<WalletAuditReport>(() => {
    const tokens: AuditedTokenReport[] = report.auditedTokens.map((tok) => {
      const ev = evaluateTokenPolicy(
        {
          whaleExitRatioPct: tok.whaleExitRatioPct,
          top10ConcentrationPct: tok.top10ConcentrationPct,
          dexImpactPct: tok.dexImpactPct,
          holderDelta7dPct: tok.holderDelta7dPct,
          exitedCount: tok.exitedCount + tok.trimmingCount,
          auditedWhales: tok.directionalWhaleCount,
          marketMakerCount: tok.marketMakerCount,
          security: tok.security,
        },
        policy
      );
      const hypotheses = evaluateTokenHypotheses(
        {
          directionalWhaleCount: tok.directionalWhaleCount,
          exitedCount: tok.exitedCount + tok.trimmingCount,
          marketMakerCount: tok.marketMakerCount,
          whaleExitRatioPct: tok.whaleExitRatioPct,
          dexImpactPct: tok.dexImpactPct,
          top10ConcentrationPct: tok.top10ConcentrationPct,
          rawTop10ConcentrationPct: tok.rawTop10ConcentrationPct,
          excludedLpHoldersCount: tok.excludedLpHoldersCount,
          holderDelta7dPct: tok.holderDelta7dPct,
          security: tok.security,
          rotationConsensus: tok.rotationConsensus,
        },
        policy
      );
      return {
        ...tok,
        verdict: ev.verdict,
        suggestedUnwindPct: ev.suggestedUnwindPct,
        rationale: ev.rationale,
        hypotheses,
      };
    });

    const overallVerdict = highestVerdict(tokens.map((t) => t.verdict));
    const flagged = tokens.filter(
      (t) => t.verdict === "UNWIND" || t.verdict === "TRIM"
    );
    const headline =
      flagged.length > 0
        ? `${flagged.length} of ${tokens.length} positions show directional whales rotating out`
        : tokens.length > 0
          ? report.marketMakersExcludedTotal > 0
            ? `No directional whale exits across ${tokens.length} holdings (${report.marketMakersExcludedTotal} MM bots filtered)`
            : `Directional counterparties remain positioned across ${tokens.length} tracked holdings`
          : "No volatile non-stablecoin positions detected in this wallet";

    const verdictWeight = { UNWIND: 3, TRIM: 2, WATCH: 1, HOLD: 0 } as const;
    const priority =
      [...tokens].sort(
        (a, b) =>
          verdictWeight[b.verdict] - verdictWeight[a.verdict] ||
          b.whaleExitRatioPct - a.whaleExitRatioPct ||
          b.valueUsd - a.valueUsd
      )[0] ?? null;

    return {
      ...report,
      auditedTokens: tokens,
      overallVerdict,
      headline,
      policy,
      topActionMint: priority?.mint ?? null,
    };
  }, [report, policy]);

  const activeToken = useMemo<AuditedTokenReport | null>(() => {
    return (
      evaluatedReport.auditedTokens.find((t) => t.mint === selectedMint) ??
      evaluatedReport.auditedTokens[0] ??
      null
    );
  }, [evaluatedReport.auditedTokens, selectedMint]);

  const activeProposal = useMemo<SquadsUnwindProposal | null>(() => {
    if (!activeToken) return evaluatedReport.squadsProposal;
    const origin =
      typeof window !== "undefined"
        ? window.location.origin
        : "http://localhost:3000";
    return buildActiveTokenProposal({
      walletAddress: evaluatedReport.walletAddress,
      token: activeToken,
      origin,
      endpoints: evaluatedReport.trace.map((t) => t.endpoint),
      createdAtIso: evaluatedReport.auditedAtIso,
    });
  }, [activeToken, evaluatedReport]);

  const activeWhale = useMemo<CounterpartyWhaleAudit | null>(() => {
    if (!activeToken) return null;
    return (
      activeToken.counterparties.find(
        (w) => w.address === selectedWhaleAddr
      ) ??
      activeToken.counterparties[0] ??
      null
    );
  }, [activeToken, selectedWhaleAddr]);

  const runAuditForWallet = useCallback(
    async (targetAddr: string, fresh = false) => {
      const trimmed = targetAddr.trim();
      if (!isValidSolanaAddress(trimmed)) {
        setErrorMsg(
          "Enter a valid base58 Solana wallet address (32 to 44 characters)."
        );
        return;
      }

      setIsLoading(true);
      setErrorMsg(null);
      try {
        const params = new URLSearchParams({
          wallet: trimmed,
          whaleExitRatioPct: String(policy.whaleExitRatioPct),
          top10HolderPct: String(policy.top10HolderPct),
          dexImpactPct: String(policy.dexImpactPct),
          holderBleed7dPct: String(policy.holderBleed7dPct),
        });
        if (fresh) params.set("fresh", "1");

        const res = await fetch(`/api/audit?${params.toString()}`, {
          cache: "no-store",
        });
        const json = (await res.json()) as WalletAuditReport & {
          error?: string;
        };
        if (!res.ok) {
          throw new Error(json.error ?? `Audit failed (HTTP ${res.status})`);
        }

        if (fresh && report.walletAddress === json.walletAddress) {
          setLastWatchDiff(diffAuditSnapshots(report, json));
        } else {
          setLastWatchDiff(null);
        }

        setReport(json);
        setWalletInput(json.walletAddress);
        const nextMint =
          json.topActionMint ?? json.auditedTokens[0]?.mint ?? "";
        setSelectedMint(nextMint);
        const nextTok =
          json.auditedTokens.find((t) => t.mint === nextMint) ??
          json.auditedTokens[0];
        setSelectedWhaleAddr(nextTok?.counterparties[0]?.address ?? null);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : "Failed to run live audit"
        );
      } finally {
        setIsLoading(false);
      }
    },
    [policy, report]
  );

  // Autonomous watch loop (60s polling with live diff alerting)
  useEffect(() => {
    if (!autoWatch) return;
    const timer = setInterval(() => {
      void runAuditForWallet(report.walletAddress, true);
    }, 60_000);
    return () => clearInterval(timer);
  }, [autoWatch, report.walletAddress, runAuditForWallet]);

  async function handleAuditMyWallet() {
    if (wallet.address) {
      setWalletInput(wallet.address);
      await runAuditForWallet(wallet.address, false);
      return;
    }
    const res = await wallet.connect();
    if (!res.ok) {
      setErrorMsg(res.reason);
      return;
    }
    setWalletInput(res.address);
    await runAuditForWallet(res.address, false);
  }

  async function handleConnectOnly() {
    const res = await wallet.connect();
    if (!res.ok) {
      setErrorMsg(res.reason);
    }
  }

  function handleSelectToken(mint: string) {
    setSelectedMint(mint);
    const tok = evaluatedReport.auditedTokens.find((t) => t.mint === mint);
    setSelectedWhaleAddr(tok?.counterparties[0]?.address ?? null);
  }

  function handleSelectWhale(mint: string, whale: CounterpartyWhaleAudit) {
    setSelectedMint(mint);
    setSelectedWhaleAddr(whale.address);
    if (typeof window !== "undefined" && window.innerWidth < 1280) {
      setMobileRailOpen(true);
    }
  }

  const portfolioCompact = compactMoney(evaluatedReport.portfolioTotalUsd);
  const exposureCompact = compactMoney(evaluatedReport.auditedExposureUsd);

  const verdictAccent =
    evaluatedReport.overallVerdict === "UNWIND"
      ? "text-[#b73408]"
      : evaluatedReport.overallVerdict === "TRIM" ||
          evaluatedReport.overallVerdict === "WATCH"
        ? "text-[#8f5a06]"
        : "text-[#097962]";

  return (
    <div className="min-h-screen bg-background text-foreground">
      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as WakeTab)}
        className="flex min-h-screen flex-col gap-0"
      >
        <TopBar
          solanaSlot={evaluatedReport.solanaSlot}
          isLoading={isLoading}
          traceCount={evaluatedReport.trace.length}
          connectedWallet={wallet.address}
          connectingWallet={wallet.connecting}
          onAuditMyWallet={() => void handleAuditMyWallet()}
          onDisconnectWallet={() => void wallet.disconnect()}
          onRunAudit={() => void runAuditForWallet(walletInput, true)}
          onOpenMobileRail={() => setMobileRailOpen(true)}
        />

        <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 pt-5 pb-14 sm:px-6 lg:pt-6">
          {/* Open Wallet Launcher & Preset Strip */}
          <div className="mb-5 flex flex-col gap-2.5 border-b border-border pb-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAuditForWallet(walletInput, false);
              }}
              className="flex flex-col gap-2.5 sm:flex-row sm:items-center"
            >
              <div className="relative min-w-0 w-full sm:flex-1">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground"
                  strokeWidth={1.75}
                />
                <Input
                  value={walletInput}
                  onChange={(e) => setWalletInput(e.target.value)}
                  placeholder="Paste any Solana wallet address"
                  aria-label="Solana wallet address"
                  className="h-9 bg-card pl-9 font-mono text-xs text-foreground"
                />
              </div>

              <div className="flex items-center justify-between gap-2.5 sm:contents">
                <Button
                  type="submit"
                  variant="outline"
                  size="sm"
                  disabled={isLoading}
                  className="h-9 border-border bg-card px-4 text-xs font-medium text-foreground hover:bg-secondary"
                >
                  Trace wallet
                </Button>

                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-muted-foreground sm:ml-auto">
                  <Radio
                    className={cn(
                      "size-3.5",
                      autoWatch ? "text-[#d9481e]" : "text-muted-foreground"
                    )}
                    strokeWidth={1.75}
                  />
                  <span>Auto-watch (60s)</span>
                  <Switch
                    checked={autoWatch}
                    onCheckedChange={setAutoWatch}
                    aria-label="Toggle autonomous 60 second watch mode"
                  />
                </label>
              </div>
            </form>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs text-muted-foreground">
                Live wallets:
              </span>
              {WALLET_PRESETS.map((preset) => {
                const isActive =
                  evaluatedReport.walletAddress === preset.address;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={isLoading}
                    onClick={() => void runAuditForWallet(preset.address, false)}
                    className={cn(
                      "h-7 rounded-lg px-2.5 text-xs transition-colors",
                      isActive
                        ? "bg-primary font-medium text-primary-foreground"
                        : "bg-secondary text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {preset.shortTag}
                  </button>
                );
              })}
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="rounded-lg border border-[#d9481e]/35 bg-[#fff5f2] px-3.5 py-2 text-xs text-[#b73408]"
              >
                {errorMsg}
              </div>
            )}

            {lastWatchDiff && (
              <div className="rounded-lg border border-border bg-card px-3.5 py-2 text-xs text-foreground">
                <span className="font-medium">Watch check:</span>{" "}
                {lastWatchDiff.alerts[0]?.message}
              </div>
            )}
          </div>

          {/* Tab 1: Main Console (Asymmetric Open Stage + ONE Sticky Elevated Card at xl) */}
          <TabsContent value="console" className="mt-0">
            <div className="grid grid-cols-1 items-start gap-8 xl:grid-cols-[minmax(0,1fr)_372px] xl:gap-10">
              <div className="flex min-w-0 flex-col gap-5">
                {/* Editorial Verdict Headline + Hairline-Divided Telemetry (Zero 4-Box KPI Grid) */}
                <NumberFlowGroup>
                  <div className="flex flex-col gap-3.5">
                    <div className="flex flex-col gap-1.5">
                      <div className="flex flex-wrap items-baseline gap-2.5 text-xs">
                        <span className="text-muted-foreground">
                          Autonomous counterparty verdict
                        </span>
                        <span className={cn("font-semibold", verdictAccent)}>
                          {evaluatedReport.overallVerdict}
                        </span>
                      </div>

                      <h1 className="max-w-2xl text-[26px] font-medium leading-[1.2] tracking-[-0.03em] text-foreground sm:text-[32px]">
                        {evaluatedReport.headline}
                      </h1>

                      <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
                        {evaluatedReport.summary}
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-y-4 border-y border-border py-3 sm:grid-cols-4 sm:divide-x sm:divide-border">
                      <div className="flex flex-col gap-1 sm:pr-5">
                        <span className="text-xs text-muted-foreground">
                          Portfolio value
                        </span>
                        <span className="text-lg font-medium tabular-nums text-foreground">
                          <NumberFlow
                            value={portfolioCompact.value}
                            prefix="$"
                            suffix={portfolioCompact.suffix}
                            format={{
                              minimumFractionDigits: portfolioCompact.decimals,
                              maximumFractionDigits: portfolioCompact.decimals,
                            }}
                          />
                        </span>
                        <span className="text-xs tabular-nums text-muted-foreground">
                          {evaluatedReport.totalHoldingsCount} holdings
                        </span>
                      </div>

                      <div className="flex flex-col gap-1 sm:px-5">
                        <span className="text-xs text-muted-foreground">
                          Audited exposure
                        </span>
                        <span className="text-lg font-medium tabular-nums text-foreground">
                          <NumberFlow
                            value={exposureCompact.value}
                            prefix="$"
                            suffix={exposureCompact.suffix}
                            format={{
                              minimumFractionDigits: exposureCompact.decimals,
                              maximumFractionDigits: exposureCompact.decimals,
                            }}
                          />
                        </span>
                        <span className="text-xs tabular-nums text-muted-foreground">
                          {evaluatedReport.auditedTokens.length} volatile SPL
                        </span>
                      </div>

                      <div className="flex flex-col gap-1 sm:px-5">
                        <span className="text-xs text-muted-foreground">
                          Directional exits
                        </span>
                        <span
                          className={cn(
                            "text-lg font-medium tabular-nums",
                            evaluatedReport.exitedWhalesTotal > 0
                              ? "text-[#b73408]"
                              : "text-foreground"
                          )}
                        >
                          {evaluatedReport.exitedWhalesTotal} /{" "}
                          {evaluatedReport.auditedWhalesTotal}
                        </span>
                        <span className="text-xs tabular-nums text-muted-foreground">
                          {evaluatedReport.marketMakersExcludedTotal > 0
                            ? `${evaluatedReport.marketMakersExcludedTotal} MM bots excluded`
                            : "Directional wallets"}
                        </span>
                      </div>

                      <div className="flex flex-col gap-1 sm:pl-5">
                        <span className="text-xs text-muted-foreground">
                          Peak DEX impact
                        </span>
                        <span className="text-lg font-medium tabular-nums text-foreground">
                          {fmtPct(evaluatedReport.maxDexImpactPct, {
                            decimals: 1,
                          })}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          vs top pool reserves
                        </span>
                      </div>
                    </div>
                  </div>
                </NumberFlowGroup>

                {/* Interactive Counterparty Trail Canvas */}
                <CounterpartyGraph
                  report={evaluatedReport}
                  selectedMint={activeToken?.mint ?? ""}
                  selectedWhaleAddress={activeWhale?.address ?? null}
                  onSelectToken={handleSelectToken}
                  onSelectWhale={handleSelectWhale}
                />

                {/* 7-Day Holder Velocity + DEX Depth & CoinGecko Insight */}
                <TokenDetailPanel token={activeToken} />

                {/* Audited Positions Ledger */}
                <PositionsTable
                  tokens={evaluatedReport.auditedTokens}
                  selectedMint={activeToken?.mint ?? ""}
                  onSelectToken={handleSelectToken}
                />
              </div>

              {/* Right Sticky Elevated Card (THE ONLY sticky card on Warm Stone) */}
              <div className="hidden xl:sticky xl:top-20 xl:block">
                <RightInspectorRail
                  report={evaluatedReport}
                  activeToken={activeToken}
                  activeWhale={activeWhale}
                  activeProposal={activeProposal}
                  onOpenUnwindModal={() => setUnwindOpen(true)}
                  onOpenBlinkModal={() => setBlinkOpen(true)}
                  onOpenSquadsModal={() => setSquadsOpen(true)}
                />
              </div>
            </div>
          </TabsContent>

          {/* Tab 2: Grounded Provenance Trace */}
          <TabsContent value="trace" className="mt-0">
            <TraceView
              trace={evaluatedReport.trace}
              auditedAtIso={evaluatedReport.auditedAtIso}
            />
          </TabsContent>

          {/* Tab 3: Deterministic Policy Engine & Armed Actions */}
          <TabsContent value="policy" className="mt-0">
            <PolicyActionsView
              auditedWallet={evaluatedReport.walletAddress}
              policy={policy}
              onChangePolicy={setPolicy}
              evaluatedTokens={evaluatedReport.auditedTokens}
              activeToken={activeToken}
              proposal={activeProposal}
              connectedWallet={wallet.address}
              connectingWallet={wallet.connecting}
              onConnectWallet={() => void handleConnectOnly()}
              onExecuteSwap={wallet.executeSwapTransaction}
              onOpenBlinkModal={() => setBlinkOpen(true)}
            />
          </TabsContent>

          {/* Tab 4: CLI & stdio MCP Server */}
          <TabsContent value="mcp" className="mt-0">
            <CliMcpView activeWallet={evaluatedReport.walletAddress} />
          </TabsContent>

          <Separator className="mt-12 mb-6" />

          <footer className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              Data provided by{" "}
              <a
                href="https://www.coingecko.com/en/api"
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-2 hover:text-foreground"
              >
                CoinGecko
              </a>{" "}
              and Solana Mainnet RPC.
            </span>
            <span>Built by kakarot.sh (@0xkakarotsh)</span>
          </footer>
        </main>
      </Tabs>

      {/* Mobile & Tablet Inspector Sheet */}
      <Sheet open={mobileRailOpen} onOpenChange={setMobileRailOpen}>
        <SheetContent
          side="right"
          className="w-full max-w-[390px] border-l border-border bg-card p-0"
        >
          <SheetHeader className="sr-only">
            <SheetTitle>Trader Dossier</SheetTitle>
            <SheetDescription>
              Top trader audit, execution trace, and Solana unwind actions
            </SheetDescription>
          </SheetHeader>
          <RightInspectorRail
            report={evaluatedReport}
            activeToken={activeToken}
            activeWhale={activeWhale}
            activeProposal={activeProposal}
            onOpenUnwindModal={() => {
              setMobileRailOpen(false);
              setUnwindOpen(true);
            }}
            onOpenBlinkModal={() => {
              setMobileRailOpen(false);
              setBlinkOpen(true);
            }}
            onOpenSquadsModal={() => {
              setMobileRailOpen(false);
              setSquadsOpen(true);
            }}
            className="rounded-none border-0 shadow-none"
          />
        </SheetContent>
      </Sheet>

      <ActionModals
        report={evaluatedReport}
        activeToken={activeToken}
        proposal={activeProposal}
        connectedWallet={wallet.address}
        connectingWallet={wallet.connecting}
        onConnectWallet={() => void handleConnectOnly()}
        onExecuteSwap={wallet.executeSwapTransaction}
        unwindOpen={unwindOpen}
        onUnwindOpenChange={setUnwindOpen}
        blinkOpen={blinkOpen}
        onBlinkOpenChange={setBlinkOpen}
        squadsOpen={squadsOpen}
        onSquadsOpenChange={setSquadsOpen}
      />
    </div>
  );
}
