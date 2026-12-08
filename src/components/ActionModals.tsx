"use client";

import { useState } from "react";
import { Check, Copy, Download, ExternalLink, Play } from "lucide-react";
import { JupiterUnwindPanel } from "@/components/JupiterUnwindPanel";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type {
  AuditedTokenReport,
  SquadsUnwindProposal,
  WalletAuditReport,
} from "@/lib/agent/types";

interface ActionModalsProps {
  report: WalletAuditReport;
  activeToken: AuditedTokenReport | null;
  proposal: SquadsUnwindProposal | null;
  connectedWallet: string | null;
  connectingWallet: boolean;
  onConnectWallet: () => void;
  onExecuteSwap: (
    swapTransactionBase64: string
  ) => Promise<{ signature: string; explorerUrl: string }>;
  unwindOpen: boolean;
  onUnwindOpenChange: (open: boolean) => void;
  blinkOpen: boolean;
  onBlinkOpenChange: (open: boolean) => void;
  squadsOpen: boolean;
  onSquadsOpenChange: (open: boolean) => void;
}

export function ActionModals({
  report,
  activeToken,
  proposal,
  connectedWallet,
  connectingWallet,
  onConnectWallet,
  onExecuteSwap,
  unwindOpen,
  onUnwindOpenChange,
  blinkOpen,
  onBlinkOpenChange,
  squadsOpen,
  onSquadsOpenChange,
}: ActionModalsProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [blinkTestResult, setBlinkTestResult] = useState<string | null>(null);
  const [testingBlink, setTestingBlink] = useState(false);

  const origin =
    typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";

  const relativeBlinkPath = proposal
    ? `/api/actions/unwind?wallet=${encodeURIComponent(report.walletAddress)}&mint=${encodeURIComponent(proposal.tokenMint)}&pct=${proposal.unwindPercent}&symbol=${encodeURIComponent(proposal.tokenSymbol)}`
    : `/api/actions/unwind?wallet=${encodeURIComponent(report.walletAddress)}`;

  const fullBlinkUrl = `${origin}${relativeBlinkPath}`;
  const proposalJson = proposal ? JSON.stringify(proposal, null, 2) : "{}";

  async function copy(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 1800);
    } catch {
      // Ignore clipboard failures in headless contexts
    }
  }

  function downloadSquadsJson() {
    if (!proposal) return;
    const blob = new Blob([proposalJson + "\n"], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `wake-squads-${proposal.tokenSymbol.toLowerCase()}-${proposal.auditHash}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function testLiveBlinkEnvelope() {
    setTestingBlink(true);
    setBlinkTestResult(null);
    try {
      const res = await fetch(relativeBlinkPath, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account: report.walletAddress }),
      });
      const json = (await res.json()) as {
        message?: string;
        transaction?: string;
        error?: string;
      };
      if (!res.ok) {
        setBlinkTestResult(`HTTP ${res.status}: ${json.error ?? "Failed"}`);
      } else {
        setBlinkTestResult(
          `HTTP 200 OK (v0 tx ${json.transaction?.length ?? 0} b64 chars): ${json.message ?? "Ready"}`
        );
      }
    } catch (err) {
      setBlinkTestResult(
        err instanceof Error ? err.message : "Failed to preview Blink"
      );
    } finally {
      setTestingBlink(false);
    }
  }

  return (
    <>
      <Dialog open={unwindOpen} onOpenChange={onUnwindOpenChange}>
        <DialogContent className="border-border bg-card text-foreground sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="text-base font-medium">
              Jupiter Swap v1 Unwind
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Live Jupiter route and Solana mainnet simulation for{" "}
              {activeToken?.symbol ?? proposal?.tokenSymbol ?? "position"}.
            </DialogDescription>
          </DialogHeader>

          <JupiterUnwindPanel
            key={activeToken?.mint ?? "none"}
            auditedWallet={report.walletAddress}
            auditedTokens={report.auditedTokens}
            targetToken={activeToken}
            proposal={proposal}
            connectedWallet={connectedWallet}
            connectingWallet={connectingWallet}
            onConnectWallet={onConnectWallet}
            onExecuteSwap={onExecuteSwap}
            compact
            embedded
          />
        </DialogContent>
      </Dialog>

      <Dialog open={blinkOpen} onOpenChange={onBlinkOpenChange}>
        <DialogContent className="border-border bg-card text-foreground sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="text-base font-medium">
              Solana Action Blink
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Shareable Action URL for one-click{" "}
              {proposal?.tokenSymbol ?? "position"} unwind signing.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-3">
            <pre className="overflow-x-auto rounded-lg border border-border bg-[#f7f6f2] p-3 font-mono text-xs leading-relaxed text-foreground whitespace-pre-wrap break-all">
              {fullBlinkUrl}
            </pre>

            {blinkTestResult && (
              <div className="rounded-lg border border-border bg-[#f7f6f2] px-3 py-2 font-mono text-xs text-[#097962]">
                {blinkTestResult}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <a
                  href={relativeBlinkPath}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-[#b73408] underline underline-offset-2"
                >
                  GET metadata
                  <ExternalLink className="size-3.5" strokeWidth={1.75} />
                </a>
                <a
                  href="/actions.json"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
                >
                  actions.json
                </a>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={testLiveBlinkEnvelope}
                  disabled={testingBlink}
                  className="h-8 gap-1.5 text-xs"
                >
                  <Play className="size-3.5" strokeWidth={1.75} />
                  {testingBlink ? "Previewing" : "Preview transaction"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => copy("blink", fullBlinkUrl)}
                  className="h-8 gap-1.5 text-xs"
                >
                  {copiedId === "blink" ? (
                    <>
                      <Check className="size-3.5" strokeWidth={1.75} />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="size-3.5" strokeWidth={1.75} />
                      Copy Blink URL
                    </>
                  )}
                </Button>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={squadsOpen} onOpenChange={onSquadsOpenChange}>
        <DialogContent className="border-border bg-card text-foreground sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-medium">
              Squads v4 Proposal
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Signed audit hash and unwind draft for{" "}
              {proposal?.tokenSymbol ?? "position"} ready for Squads v4.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-3">
            <pre className="max-h-[360px] overflow-auto rounded-lg border border-border bg-[#f7f6f2] p-3.5 font-mono text-xs leading-relaxed text-foreground">
              {proposalJson}
            </pre>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={downloadSquadsJson}
                className="h-8 gap-1.5 text-xs"
              >
                <Download className="size-3.5" strokeWidth={1.75} />
                Download JSON
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => copy("squads", proposalJson)}
                className="h-8 gap-1.5 text-xs"
              >
                {copiedId === "squads" ? (
                  <>
                    <Check className="size-3.5" strokeWidth={1.75} />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="size-3.5" strokeWidth={1.75} />
                    Copy Proposal
                  </>
                )}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
