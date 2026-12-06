export interface WalletPreset {
  id: string;
  label: string;
  shortTag: string;
  address: string;
  summary: string;
}

export const WALLET_PRESETS: WalletPreset[] = [
  {
    id: "multi-asset-whale",
    label: "Multi-Asset Whale",
    shortTag: "$3.59M Multi-Asset",
    address: "4GQeEya6ZTwvXre4Br6ZfDyfe2WQMkcDz2QbkJZazVqS",
    summary: "Active multi-token Solana book holding ZEREBRO, AVGOx, SPCXx, and USELESS",
  },
  {
    id: "protocol-whale",
    label: "Protocol Treasury",
    shortTag: "$31.5M Multi-Protocol",
    address: "MfDuWeqSHEqTFVYZ7LoexgAK9dxk7cy4DFJWjWMGVWa",
    summary: "Large multi-protocol wallet holding JLP, WETH, PUMP, and SOL",
  },
  {
    id: "sol-ray-desk",
    label: "SOL Core Desk",
    shortTag: "$277K SOL / RAY",
    address: "8sLbNZoA1cfnvMJLPfp98ZLAnFSYCFApfJKMbiXNLwxj",
    summary: "Concentrated SOL and RAY position testing graceful top-trader fallback",
  },
  {
    id: "defi-lst-wallet",
    label: "DeFi / LST Account",
    shortTag: "$1.5K DeFi / LST",
    address: "CYSsQsbx2YVi1JKiZua1PQubt7QuAFtJ9HY7xYUKGN94",
    summary: "Retail LST and governance book holding hyloSOL, PYTH, and JupSOL",
  },
];

export const DEFAULT_PRESET = WALLET_PRESETS[0];

export function findPresetLabel(address: string): string | null {
  const match = WALLET_PRESETS.find((p) => p.address === address.trim());
  return match ? match.label : null;
}
