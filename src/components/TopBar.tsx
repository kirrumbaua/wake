"use client";

import { PanelRightOpen, Play, RefreshCw, Wallet, X } from "lucide-react";
import { WakeLockup } from "@/components/WakeMark";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { shortAddr } from "@/lib/agent/format";

export type WakeTab = "console" | "trace" | "policy" | "mcp";

interface TopBarProps {
  solanaSlot: number | null;
  isLoading: boolean;
  traceCount: number;
  connectedWallet: string | null;
  connectingWallet: boolean;
  onAuditMyWallet: () => void;
  onDisconnectWallet: () => void;
  onRunAudit: () => void;
  onOpenMobileRail: () => void;
}

export function TopBar({
  solanaSlot,
  isLoading,
  traceCount,
  connectedWallet,
  connectingWallet,
  onAuditMyWallet,
  onDisconnectWallet,
  onRunAudit,
  onOpenMobileRail,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-40 w-full border-b border-border bg-background/92 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-[1280px] items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-6">
          <WakeLockup markSize={22} />

          <TabsList className="hidden h-14 items-center gap-1 rounded-none bg-transparent p-0 md:inline-flex">
            <TabsTrigger
              value="console"
              className="h-14 rounded-none border-x-0 border-t-0 border-b-2 border-transparent bg-transparent px-3 text-[13px] font-medium text-muted-foreground shadow-none data-active:border-b-foreground data-active:bg-transparent data-active:text-foreground data-active:shadow-none data-[state=active]:border-b-foreground data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none"
            >
              Console
            </TabsTrigger>
            <TabsTrigger
              value="trace"
              className="h-14 rounded-none border-x-0 border-t-0 border-b-2 border-transparent bg-transparent px-3 text-[13px] font-medium text-muted-foreground shadow-none data-active:border-b-foreground data-active:bg-transparent data-active:text-foreground data-active:shadow-none data-[state=active]:border-b-foreground data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none"
            >
              Trace ({traceCount})
            </TabsTrigger>
            <TabsTrigger
              value="policy"
              className="h-14 rounded-none border-x-0 border-t-0 border-b-2 border-transparent bg-transparent px-3 text-[13px] font-medium text-muted-foreground shadow-none data-active:border-b-foreground data-active:bg-transparent data-active:text-foreground data-active:shadow-none data-[state=active]:border-b-foreground data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none"
            >
              Policy &amp; Actions
            </TabsTrigger>
            <TabsTrigger
              value="mcp"
              className="h-14 rounded-none border-x-0 border-t-0 border-b-2 border-transparent bg-transparent px-3 text-[13px] font-medium text-muted-foreground shadow-none data-active:border-b-foreground data-active:bg-transparent data-active:text-foreground data-active:shadow-none data-[state=active]:border-b-foreground data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none"
            >
              CLI &amp; MCP
            </TabsTrigger>
          </TabsList>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
          {solanaSlot !== null && (
            <>
              <div className="hidden items-center text-xs tabular-nums text-muted-foreground lg:flex">
                <span>Slot {solanaSlot.toLocaleString("en-US")}</span>
              </div>
              <Separator
                orientation="vertical"
                className="hidden h-4 lg:block"
              />
            </>
          )}

          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onAuditMyWallet}
              disabled={isLoading || connectingWallet}
              className="h-8 gap-1.5 border-border bg-card px-2.5 text-xs font-medium text-foreground hover:bg-secondary sm:px-3"
            >
              <Wallet className="size-3.5 shrink-0" strokeWidth={1.5} />
              {connectingWallet ? (
                <span>Connecting</span>
              ) : connectedWallet ? (
                <span>{shortAddr(connectedWallet, 4, 4)}</span>
              ) : (
                <>
                  <span className="hidden sm:inline">Audit my wallet</span>
                  <span className="sm:hidden">Wallet</span>
                </>
              )}
            </Button>

            {connectedWallet && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onDisconnectWallet}
                aria-label="Disconnect Solana wallet"
                className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" strokeWidth={1.5} />
              </Button>
            )}
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenMobileRail}
            className="h-8 gap-1.5 border-border bg-card px-2 text-xs sm:px-2.5 xl:hidden"
          >
            <PanelRightOpen className="size-4" strokeWidth={1.5} />
            <span className="hidden sm:inline">Inspector</span>
          </Button>

          <Button
            type="button"
            size="sm"
            onClick={onRunAudit}
            disabled={isLoading}
            className="h-8 gap-1.5 bg-primary px-2.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 sm:px-3.5"
          >
            {isLoading ? (
              <RefreshCw className="size-3.5 animate-spin" strokeWidth={1.5} />
            ) : (
              <Play className="size-3.5 fill-current" strokeWidth={1.5} />
            )}
            <span>{isLoading ? "Auditing" : "Run Audit"}</span>
          </Button>
        </div>
      </div>

      {/* Mobile Tab Strip */}
      <div className="border-t border-border bg-background px-4 py-1.5 md:hidden">
        <TabsList className="grid h-8 w-full grid-cols-4 bg-secondary p-0.5">
          <TabsTrigger value="console" className="px-1 text-xs">
            Console
          </TabsTrigger>
          <TabsTrigger value="trace" className="px-1 text-xs">
            Trace
          </TabsTrigger>
          <TabsTrigger value="policy" className="px-1 text-xs">
            Policy
          </TabsTrigger>
          <TabsTrigger value="mcp" className="px-1 text-xs">
            CLI/MCP
          </TabsTrigger>
        </TabsList>
      </div>
    </header>
  );
}
