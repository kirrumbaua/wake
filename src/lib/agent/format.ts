export function fmtUsd(
  val: number | null | undefined,
  opts?: { signed?: boolean; compact?: boolean }
): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "--";
  const sign = opts?.signed ? (val >= 0 ? "+" : "-") : val < 0 ? "-" : "";
  const abs = Math.abs(val);
  if (opts?.compact !== false) {
    if (abs >= 1_000_000_000) return `${sign}$${(abs / 1_000_000_000).toFixed(2)}B`;
    if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
    if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}K`;
  }
  if (abs >= 1) {
    return `${sign}$${abs.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
  if (abs >= 0.01) return `${sign}$${abs.toFixed(4)}`;
  return `${sign}$${abs.toFixed(6)}`;
}

export function fmtPct(
  val: number | null | undefined,
  opts?: { signed?: boolean; decimals?: number }
): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "--";
  const dec = opts?.decimals ?? 1;
  const sign = opts?.signed && val > 0 ? "+" : "";
  return `${sign}${val.toFixed(dec)}%`;
}

export function shortAddr(addr: string, head = 4, tail = 4): string {
  if (!addr || addr.length <= head + tail + 2) return addr;
  return `${addr.slice(0, head)}...${addr.slice(-tail)}`;
}

export function fmtCount(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "--";
  return Math.round(val).toLocaleString("en-US");
}
