import fs from "node:fs";
import path from "node:path";

/**
 * Loads COINGECKO_API_KEY and SOLANA_RPC_URL from .env.local/.env for standalone
 * CLI and stdio MCP invocations without bundling fs calls into Next.js routes.
 */
export function loadLocalEnvForCli(): void {
  if (process.env.COINGECKO_API_KEY?.trim()) return;
  for (const candidate of [".env.local", ".env"]) {
    const fp = path.resolve(process.cwd(), candidate);
    if (!fs.existsSync(fp)) continue;
    const text = fs.readFileSync(fp, "utf-8");
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed
        .slice(eq + 1)
        .trim()
        .replace(/^["']|["']$/g, "");
      if (key && val && !process.env[key]) {
        process.env[key] = val;
      }
    }
  }
}
