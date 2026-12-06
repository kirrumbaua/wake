import { WakeConsole } from "@/components/WakeConsole";
import { runAutonomousCounterpartyAudit } from "@/lib/agent/engine";
import { DEFAULT_PRESET } from "@/lib/agent/presets";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const initialReport = await runAutonomousCounterpartyAudit({
    walletAddress: DEFAULT_PRESET.address,
    origin: process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
  });

  return <WakeConsole initialReport={initialReport} />;
}
